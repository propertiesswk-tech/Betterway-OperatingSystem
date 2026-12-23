import React, { useEffect, useState } from 'react';
import { byDepartment, type GivePerson, type GiveResult, type WorkKind } from '@shared/give-out';
import { apiGet, apiPost } from '../../lib/api';
import { useMeta } from '../../lib/meta';
import { useToast } from '../../lib/toast';

// The "Give to" choice on one lead, number or enquiry. The Owners, HR and the office admin see everybody, managers see
// their own people, and nobody else has the choice.

export interface GiveChoice {
  me: number;
  people: GivePerson[];
}

/** Who this person may give work to; null while loading and for those who do not give work. */
export function useGiveChoice(): GiveChoice | null {
  const { hasPerm } = useMeta();
  const may = hasPerm(['crm.calling_lists_manage', 'crm.leads_view_all']);
  const [choice, setChoice] = useState<GiveChoice | null>(null);
  useEffect(() => {
    if (!may) return;
    let on = true;
    apiGet<GiveChoice>('/api/v1/assign-work/people').then((r) => on && setChoice(r)).catch(() => undefined);
    return () => { on = false; };
  }, [may]);
  return choice;
}

export function PeopleOptions({ people, me }: GiveChoice) {
  return (
    <>
      {byDepartment(people, me).map((g) => (
        <optgroup key={g.department} label={g.department}>
          {g.people.map((p) => <option key={p.id} value={p.id}>{p.name}{p.job ? `, ${p.job}` : ''}</option>)}
        </optgroup>
      ))}
    </>
  );
}

/** Shows who has it and gives it to someone else on choosing a name. */
export function GiveTo({ kind, id, name, holder, holderName, choice, onGiven, className = '' }: {
  kind: WorkKind;
  id: number;
  /** The client, for the label read aloud and the message. */
  name: string;
  holder: number | null;
  holderName: string;
  choice: GiveChoice | null;
  onGiven: () => void;
  className?: string;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  if (!choice) return <span className="whitespace-nowrap">{holderName || 'Nobody yet'}</span>;
  const listed = choice.people.some((p) => p.id === holder);
  async function give(to: number) {
    setBusy(true);
    try {
      const r = await apiPost<GiveResult>('/api/v1/assign-work', { kind, ids: [id], userIds: [to] });
      if (r.changed) toast.success(`${name} is now with ${r.given[0]?.name}`);
      else toast.warn(`${name} was not moved. It is closed, or it is with someone outside your team.`);
      onGiven();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <select
      value={holder ?? ''}
      disabled={busy}
      onChange={(e) => void give(Number(e.target.value))}
      aria-label={`Who takes ${name} forward`}
      className={`h-8 max-w-[190px] rounded-lg border border-[var(--bwos-border,rgba(7,14,26,0.14))] bg-[var(--bwos-surface,#FFFFFF)] px-2 text-xs text-[var(--bwos-ink,#070E1A)] ${className}`}
    >
      {!listed ? <option value={holder ?? ''} disabled>{holderName || 'Nobody yet'}</option> : null}
      <PeopleOptions {...choice} />
    </select>
  );
}
