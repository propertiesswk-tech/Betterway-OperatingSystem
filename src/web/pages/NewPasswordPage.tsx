import React, { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { BwLogo } from '../components/BwBrand';
import { NoticePanel } from '../components/NoticePanel';
import { apiPost } from '../lib/api';
import { extractErrorMessage } from '../lib/http-messages';
import { useMeta } from '../lib/meta';
import { ActionButton } from '../ui/kit';

const FIELD =
  'w-full h-11 px-3 rounded-xl text-sm bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]';

/** Shown in place of the app while a person is signed in with a temporary password. */
export function NewPasswordPage() {
  const { user, completeSignIn, logout } = useMeta();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (next !== again) {
      setErr('The two new passwords do not match.');
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      await apiPost('/api/auth/change-password', { currentPassword: current, newPassword: next });
      await completeSignIn();
    } catch (error) {
      setErr(extractErrorMessage(error));
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-[var(--bwos-bg,#F1EFE9)] text-[var(--bwos-ink,#070E1A)] p-4">
      <div className="w-full max-w-md rounded-3xl bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.1))] p-6 sm:p-8 shadow-md space-y-5">
        <BwLogo variant="master" style={{ height: 28 }} />
        <div>
          <h1 className="text-xl font-bold">Choose your own password</h1>
          <p className="text-sm text-[var(--bwos-muted,#5E6B7B)] mt-1">
            {user?.name ? `${user.name}, you` : 'You'} signed in with a temporary password. Replace it to open Betterway OS.
          </p>
        </div>
        {err && <NoticePanel tone="error" title="Password not changed" message={err} />}
        <form onSubmit={submit} className="space-y-3">
          <label className="block text-xs font-semibold space-y-1">
            <span>Temporary password</span>
            <input type="password" required autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} className={FIELD} />
          </label>
          <label className="block text-xs font-semibold space-y-1">
            <span>New password</span>
            <input type="password" required minLength={10} autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} className={FIELD} />
            <span className="block font-normal text-[var(--bwos-muted,#5E6B7B)]">
              At least 10 characters, with upper and lower case letters and a number or symbol.
            </span>
          </label>
          <label className="block text-xs font-semibold space-y-1">
            <span>New password again</span>
            <input type="password" required minLength={10} autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} className={FIELD} />
          </label>
          <ActionButton type="submit" variant="primary" loading={busy} className="w-full" icon={<KeyRound className="w-4 h-4" />}>
            Save and continue
          </ActionButton>
        </form>
        <button type="button" onClick={() => void logout()} className="text-sm font-semibold text-[#0E6954]">
          Sign out
        </button>
      </div>
    </div>
  );
}
