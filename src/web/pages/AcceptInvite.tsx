import React, { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { UserCheck } from 'lucide-react';
import { BwLogo } from '../components/BwBrand';
import { apiPost } from '../lib/api';
import { extractErrorMessage } from '../lib/http-messages';
import { useMeta } from '../lib/meta';
import { ActionButton } from '../ui/kit';
import { NoticePanel } from '../components/NoticePanel';

export function AcceptInvite() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { loginWithToken } = useMeta();
  const [token, setToken] = useState(params.get('token') || '');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const res = await apiPost<{ ok?: boolean; token?: string }>('/api/auth/accept-invite', {
        token: token.trim(),
        name: name.trim(),
        password,
      }, { skipAuth: true });
      if (res?.token) {
        await loginWithToken(res.token);
        navigate('/home');
      } else {
        navigate('/login');
      }
    } catch (error) {
      setErr(extractErrorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-[var(--bwos-bg,#F1EFE9)] p-4">
      <div className="w-full max-w-md rounded-3xl bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.1))] p-6 sm:p-8 shadow-md space-y-5">
        <BwLogo variant="master" style={{ height: 28 }} />
        <div>
          <h1 className="text-xl font-bold">Activate Betterway OS Account</h1>
          <p className="text-xs text-[var(--bwos-muted,#5E6B7B)] mt-1">Complete your onboarding credentials.</p>
        </div>
        {err && <NoticePanel tone="error" title="Activation failed" message={err} />}
        <form onSubmit={submit} className="space-y-4">
          <input
            type="text"
            required
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="Invitation token"
            className="w-full h-10 px-3 rounded-xl text-sm font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
          />
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Full Legal Name"
            className="w-full h-10 px-3 rounded-xl text-sm bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
          />
          <input
            type="password"
            required
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Create password"
            className="w-full h-10 px-3 rounded-xl text-sm bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
          />
          <ActionButton type="submit" variant="primary" loading={busy} className="w-full" icon={<UserCheck className="w-4 h-4" />}>
            Activate Workspace Access
          </ActionButton>
        </form>
      </div>
    </div>
  );
}
