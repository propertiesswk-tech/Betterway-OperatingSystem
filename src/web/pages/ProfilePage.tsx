import React, { useEffect, useState } from 'react';
import { KeyRound, ShieldCheck, Smartphone, Trash2 } from 'lucide-react';
import { apiDelete, apiGet, apiPost } from '../lib/api';
import { fmtDateTime } from '../lib/format';
import { useMeta } from '../lib/meta';
import { useToast } from '../lib/toast';
import { StaffPhoto } from '../components/ui/staff-photo';
import { ActionButton, PageHeader, SectionCard, StatusBadge } from '../ui/kit';

export function ProfilePage() {
  const { user, bwRole, totpEnabled, refreshMeta } = useMeta();
  const toast = useToast();

  const [sessions, setSessions] = useState<Array<Record<string, unknown>>>([]);
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [totpSecret, setTotpSecret] = useState<{ secret?: string; otpauthUrl?: string } | null>(null);
  const [totpCode, setTotpCode] = useState('');

  async function loadSessions() {
    try {
      const res = await apiGet<{ sessions?: Array<Record<string, unknown>> }>('/api/auth/sessions');
      setSessions(res?.sessions || []);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    loadSessions();
  }, []);

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiPost('/api/auth/change-password', { currentPassword: oldPassword, newPassword });
      setOldPassword('');
      setNewPassword('');
      toast.success('Password updated');
    } catch (err) {
      toast.error(err);
    }
  }

  async function startTotp() {
    try {
      const res = await apiPost<{ secret?: string; otpauthUrl?: string }>('/api/auth/totp/setup', {});
      setTotpSecret(res);
    } catch (err) {
      toast.error(err);
    }
  }

  async function enableTotp(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiPost('/api/auth/totp/enable', { code: totpCode.trim() });
      setTotpSecret(null);
      setTotpCode('');
      toast.success('2FA Authenticator enabled');
      refreshMeta();
    } catch (err) {
      toast.error(err);
    }
  }

  async function disableTotp() {
    try {
      await apiPost('/api/auth/totp/disable', { code: totpCode.trim() || undefined });
      toast.success('2FA disabled');
      refreshMeta();
    } catch (err) {
      toast.error(err);
    }
  }

  async function revokeOtherSessions() {
    await apiPost('/api/auth/revoke-others', {}).catch(() => undefined);
    toast.success('Other sessions revoked');
    loadSessions();
  }

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Account Security" title="My Profile, 2FA & Active Devices" />

      <SectionCard>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <StaffPhoto name={user?.name} email={user?.email} size={64} />
            <div>
              <div className="text-lg font-bold">{user?.name}</div>
              <div className="text-xs text-[var(--bwos-muted,#5E6B7B)]">{user?.email}</div>
              <div className="text-xs font-semibold text-[#0E6954] mt-0.5">{bwRole || user?.role}</div>
            </div>
          </div>
          <StatusBadge status={totpEnabled ? 'VERIFIED' : 'PENDING'} label={totpEnabled ? '2FA Active' : '2FA Optional'} />
        </div>
      </SectionCard>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <SectionCard title="Change Password">
          <form onSubmit={changePassword} className="space-y-3 text-xs">
            <input
              type="password"
              required
              value={oldPassword}
              onChange={(e) => setOldPassword(e.target.value)}
              placeholder="Current password"
              className="w-full h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
            />
            <input
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="New strong password (min 8 chars)"
              className="w-full h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
            />
            <ActionButton type="submit" variant="primary" size="sm" icon={<KeyRound className="w-3.5 h-3.5" />}>
              Update Password
            </ActionButton>
          </form>
        </SectionCard>

        <SectionCard title="Two-Factor Authentication (TOTP)">
          {totpEnabled ? (
            <div className="space-y-3 text-xs">
              <div className="flex items-center gap-2 text-emerald-700 font-semibold">
                <ShieldCheck className="w-4 h-4" />
                Authenticator 2FA is active on your account.
              </div>
              <ActionButton variant="danger" size="sm" onClick={disableTotp}>
                Disable 2FA
              </ActionButton>
            </div>
          ) : totpSecret ? (
            <form onSubmit={enableTotp} className="space-y-3 text-xs">
              <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] font-mono break-all">
                Secret: <strong>{totpSecret.secret}</strong>
              </div>
              <input
                type="text"
                required
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
                placeholder="Enter 6-digit verification code"
                className="w-full h-10 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
              <ActionButton type="submit" variant="primary" size="sm">
                Verify & Activate 2FA
              </ActionButton>
            </form>
          ) : (
            <ActionButton variant="secondary" size="sm" onClick={startTotp}>
              Configure Authenticator App
            </ActionButton>
          )}
        </SectionCard>
      </div>

      <SectionCard
        title="Active Sessions"
        actions={
          <ActionButton variant="secondary" size="sm" onClick={revokeOtherSessions}>
            Sign Out Other Devices
          </ActionButton>
        }
      >
        <div className="space-y-2 text-xs">
          {sessions.map((s, i) => (
            <div key={String(s.prefix || i)} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-[#0E6954]" />
                <div>
                  <div className="font-semibold">{String(s.user_agent || s.client || 'Browser Session')}</div>
                  <div className="text-[11px] opacity-70">{fmtDateTime(s.created_at)}</div>
                </div>
              </div>
              {Boolean(s.prefix) && (
                <button
                  type="button"
                  onClick={() => apiDelete(`/api/auth/sessions/${encodeURIComponent(String(s.prefix))}`).then(loadSessions)}
                  className="text-rose-600 p-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>
      </SectionCard>
    </div>
  );
}
