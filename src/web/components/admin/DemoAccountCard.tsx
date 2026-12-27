import React, { useCallback, useEffect, useState } from 'react';
import { apiGet, apiPost, apiPut } from '../../lib/api';
import { fmtDateTime } from '../../lib/format';
import { extractErrorMessage } from '../../lib/http-messages';
import { useMeta } from '../../lib/meta';
import { useToast } from '../../lib/toast';
import { ActionButton, ErrorBox, SectionCard, SkeletonRows } from '../../ui/kit';
import { Field, INPUT, MUTED, Pill } from '../staff/bits';

interface Status {
  on: boolean;
  email: string;
  hasPassword: boolean;
  from: 'owner' | 'server' | 'never';
  changedBy?: string;
  changedAt?: string;
  signInAt: string;
}

/** Owners switch the demo account on here and choose its password. */
export function DemoAccountCard() {
  const toast = useToast();
  const { isOwner, demo } = useMeta();
  const [data, setData] = useState<Status | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const show = isOwner && !demo;

  const load = useCallback(async () => {
    try {
      setData(await apiGet<Status>('/api/demo-account'));
      setError(null);
    } catch (e) {
      setError(extractErrorMessage(e, 'Could not load the demo account'));
    }
  }, []);
  useEffect(() => {
    if (show) void load();
  }, [show, load]);
  if (!show) return null;

  async function run(work: () => Promise<unknown>, said: string) {
    setBusy(true);
    try {
      await work();
      toast.success(said);
      setPassword('');
      await load();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  }
  const save = (on: boolean, said: string) => run(() => apiPut('/api/demo-account', { on, password: password || undefined }), said);
  const tooShort = password.length > 0 && password.length < 12;

  return (
    <SectionCard
      title="Demo account"
      subtitle="A second, invented company to show and to practise with. It has its own data: nobody in the demo can see or change a real client, and nothing is sent to anybody."
      actions={data ? <Pill tone={data.on ? 'emerald' : 'slate'}>{data.on ? 'On' : 'Off'}</Pill> : undefined}
      testId="demo-account-card"
    >
      {error ? <ErrorBox message={error} onRetry={() => void load()} /> : null}
      {!data && !error ? <SkeletonRows rows={2} /> : null}
      {data ? (
        <div className="space-y-4 text-sm">
          <p>
            Sign in on the web or in both phone apps with <strong>{data.email}</strong> and the password below. Everybody who has the password can open the demo, try every page as an Owner, manager or advisor, and start again.
          </p>
          {data.from === 'server' ? <p className={MUTED}>It is on because of the server’s settings, with the password set there. What you save here is used instead.</p> : null}
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void save(true, data.on ? 'The new password is saved. Everybody in the demo has to sign in again.' : 'The demo account is on');
            }}
          >
            <Field label={data.hasPassword ? 'New password' : 'Password'} hint={tooShort ? 'At least 12 characters' : 'At least 12 characters, with a capital letter, a small letter and a number. Not one that is used anywhere else.'} className="flex-1 min-w-60 max-w-md">
              <input className={INPUT} type="text" autoComplete="off" spellCheck={false} value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
            <ActionButton type="submit" variant="primary" disabled={busy || tooShort || (!password && (data.on || !data.hasPassword))}>
              {data.on ? 'Change password' : 'Switch the demo on'}
            </ActionButton>
          </form>
          {data.on ? (
            <div className="flex flex-wrap gap-2">
              <ActionButton variant="secondary" disabled={busy} onClick={() => void run(() => apiPost('/api/demo-account/start-again', {}), 'The demo is as it was at the beginning')}>Bring the demo back to the start</ActionButton>
              <ActionButton variant="secondary" disabled={busy} onClick={() => void save(false, 'The demo account is off')}>Switch the demo off</ActionButton>
            </div>
          ) : null}
          {data.changedBy ? <p className={`text-xs ${MUTED}`}>Last changed by {data.changedBy}{data.changedAt ? `, ${fmtDateTime(data.changedAt)}` : ''}</p> : null}
        </div>
      ) : null}
    </SectionCard>
  );
}
