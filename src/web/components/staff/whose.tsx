import React from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMeta, type WebEntityDef } from '../../lib/meta';
import { Chips } from './bits';
import { useGiveChoice } from './give-to';

/** Whose records a manager looks at. It only narrows what the server lets them see. */
export type Whose = 'all' | 'mine' | 'team';

/**
 * The choice All, mine or my team's above a list. It is kept in the address, so it is still there after opening a
 * record and going back. `may` is for the people who see more than their own records.
 */
export function useWhose(may: boolean) {
  const { user } = useMeta();
  const choice = useGiveChoice();
  const [params, setParams] = useSearchParams();
  const asked = params.get('show');
  const whose: Whose = may && (asked === 'mine' || asked === 'team') ? asked : 'all';
  const myId = Number(user?.id) || 0;
  const team = (choice?.people ?? []).map((p) => p.id).filter((id) => id !== myId).join(',');
  /** The people whose records to ask for: null for no limit, empty when there is nobody (or the names are still loading). */
  const holders = whose === 'mine' ? String(myId) : whose === 'team' ? team : null;
  const ids = holders === null ? null : new Set(holders.split(',').filter(Boolean));
  return {
    whose,
    may,
    choice,
    holders,
    /** For a list that is already loaded: does a record with one of these people belong to the choice? */
    keeps: (...people: unknown[]) => !ids || people.some((p) => p != null && ids.has(String(p))),
    setWhose: (v: Whose) =>
      setParams((prev) => {
        const next = new URLSearchParams(prev);
        if (v === 'all') next.delete('show');
        else next.set('show', v);
        return next;
      }, { replace: true }),
  };
}

/** The people who give work to others see more than their own records. */
export const useMayChoose = () => useMeta().hasPerm(['crm.calling_lists_manage', 'crm.leads_view_all']);

const PERSON_FIELDS = ['owner_id', 'assigned_to', 'advisor_id', 'salesperson_id', 'assignee_id', 'assigned_user_id', 'user_id'];
/** The field that says whose a record is, for kinds of records that belong to a person. */
export const personField = (def?: WebEntityDef) => PERSON_FIELDS.find((name) => def?.fields.some((f) => f.name === name && (f.ref ?? f.refEntity) === 'users'));

export function WhoseChips({ state, what }: { state: Pick<ReturnType<typeof useWhose>, 'whose' | 'setWhose' | 'may'>; what: 'leads' | 'cases' | 'numbers' | 'records' }) {
  if (!state.may) return null;
  return (
    <div data-testid="whose">
      <Chips<Whose>
        label={`Whose ${what}`}
        value={state.whose}
        onChange={state.setWhose}
        options={[{ value: 'all', label: 'All' }, { value: 'mine', label: `My ${what}` }, { value: 'team', label: `My team’s ${what}` }]}
      />
    </div>
  );
}
