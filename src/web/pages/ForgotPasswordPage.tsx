import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Mail } from 'lucide-react';
import { BwLogo } from '../components/BwBrand';
import { apiPost } from '../lib/api';
import { extractErrorMessage } from '../lib/http-messages';
import { ActionButton } from '../ui/kit';
import { NoticePanel } from '../components/NoticePanel';

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState<{ emailed?: boolean; message?: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      setSent(await apiPost<{ emailed?: boolean; message?: string }>('/api/auth/forgot-password', { email: email.trim() }, { skipAuth: true }));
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
          <h1 className="text-xl font-bold">Reset Corporate Password</h1>
          <p className="text-xs text-[var(--bwos-muted,#5E6B7B)] mt-1">
            Enter your @betterwaymortgages.ae email to receive a recovery link.
          </p>
        </div>

        {err && <NoticePanel tone="error" title="Could not send reset link" message={err} />}
        {sent ? (
          <NoticePanel
            tone={sent.emailed ? 'success' : 'info'}
            title={sent.emailed ? 'Check your email' : 'Ask an Owner to reset it'}
            message={sent.message || 'If that email has an active Betterway account, a reset link is on its way.'}
          />
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@betterwaymortgages.ae"
              className="w-full h-10 px-3 rounded-xl text-sm bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
            />
            <ActionButton type="submit" variant="primary" loading={busy} className="w-full" icon={<Mail className="w-4 h-4" />}>
              Send Recovery Instructions
            </ActionButton>
          </form>
        )}

        <Link to="/login" className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0E6954]">
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Sign In
        </Link>
      </div>
    </div>
  );
}
