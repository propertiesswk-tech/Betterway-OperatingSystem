import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { KeyRound } from 'lucide-react';
import { BwLogo } from '../components/BwBrand';
import { apiPost } from '../lib/api';
import { extractErrorMessage } from '../lib/http-messages';
import { ActionButton } from '../ui/kit';
import { NoticePanel } from '../components/NoticePanel';

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [token, setToken] = useState(params.get('token') || '');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await apiPost('/api/auth/reset-password', { token: token.trim(), newPassword: password }, { skipAuth: true });
      navigate('/login');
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
        <h1 className="text-xl font-bold">Choose New Password</h1>
        {err && <NoticePanel tone="error" title="Reset failed" message={err} />}
        <form onSubmit={submit} className="space-y-4">
          <input
            type="text"
            required
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="Code from your email"
            className="w-full h-10 px-3 rounded-xl text-sm font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
          />
          <input
            type="password"
            required
            minLength={10}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="New password (10 or more, upper and lower case, and a number)"
            className="w-full h-10 px-3 rounded-xl text-sm bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
          />
          <ActionButton type="submit" variant="primary" loading={busy} className="w-full" icon={<KeyRound className="w-4 h-4" />}>
            Update Password
          </ActionButton>
        </form>
        <Link to="/login" className="text-xs font-semibold text-[#0E6954]">
          Back to Sign In
        </Link>
      </div>
    </div>
  );
}
