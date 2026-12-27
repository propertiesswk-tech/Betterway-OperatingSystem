import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { useNavigate } from 'react-router-dom';
import { IdCard, KeyRound, PencilLine, ShieldCheck, Smartphone, Trash2 } from 'lucide-react';
import { apiDelete, apiGet, apiPost } from '../lib/api';
import { deviceName } from '../lib/device';
import { fmtDateTime } from '../lib/format';
import { useMeta } from '../lib/meta';
import { useToast } from '../lib/toast';
import { EditablePhoto } from '../components/PhotoEditor';
import { ActionButton, PageHeader, SectionCard, StatusBadge } from '../ui/kit';

interface SessionRow {
  id: string;
  current?: boolean;
  ip?: string | null;
  userAgent?: string | null;
  deviceId?: string | null;
  createdAt?: string | null;
  lastSeen?: string | null;
}

export function ProfilePage() {
  const { user, bwRole, totpEnabled, refreshMeta } = useMeta();
  const toast = useToast();
  const navigate = useNavigate();

  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [totpSecret, setTotpSecret] = useState<{ secret?: string; otpauthUrl?: string } | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [totpPassword, setTotpPassword] = useState('');
  const [totpQr, setTotpQr] = useState('');
  const [disablePassword, setDisablePassword] = useState('');

  async function loadSessions() {
    try {
      const res = await apiGet<{ sessions?: SessionRow[] }>('/api/auth/sessions');
      setSessions(Array.isArray(res?.sessions) ? res.sessions : []);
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
      setTotpQr(res?.otpauthUrl ? await QRCode.toDataURL(res.otpauthUrl, { width: 176, margin: 1 }) : '');
    } catch (err) {
      toast.error(err);
    }
  }

  async function enableTotp(e: React.FormEvent) {
    e.preventDefault();
    if (!totpSecret?.secret) {
      toast.error('Start 2FA setup first to obtain your secret key');
      return;
    }
    try {
      await apiPost('/api/auth/totp/enable', {
        secret: totpSecret.secret,
        code: totpCode.trim(),
        password: totpPassword,
      });
      setTotpSecret(null);
      setTotpCode('');
      setTotpPassword('');
      toast.success('2FA Authenticator enabled');
      refreshMeta();
    } catch (err) {
      toast.error(err);
    }
  }

  async function disableTotp(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiPost('/api/auth/totp/disable', { password: disablePassword });
      setDisablePassword('');
      toast.success('2FA disabled');
      refreshMeta();
    } catch (err) {
      toast.error(err);
    }
  }

  async function revokeOtherSessions() {
    try {
      const res = await apiPost<{ revoked?: number }>('/api/auth/revoke-others', {});
      toast.success(res?.revoked ? `Signed out ${res.revoked} other device${res.revoked === 1 ? '' : 's'}` : 'No other device was signed in');
      loadSessions();
    } catch (err) {
      toast.error(err);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="My account" title="My Profile" />

      <SectionCard>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <EditablePhoto name={user?.name} email={user?.email} photo={user?.avatar_url ?? undefined} size={72} />
            <div>
              <div className="text-lg font-bold">{user?.name}</div>
              <div className="text-xs text-[var(--bwos-muted,#516075)]">{user?.email}</div>
              <div className="text-xs font-semibold text-[#0E6954] mt-0.5">{bwRole || user?.role}</div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <ActionButton size="sm" icon={<PencilLine className="w-3.5 h-3.5" />} onClick={() => navigate('/digital-cards?edit=1')}>Change my number</ActionButton>
            <ActionButton size="sm" icon={<IdCard className="w-3.5 h-3.5" />} onClick={() => navigate('/digital-cards')}>My card and posts</ActionButton>
            <StatusBadge status={totpEnabled ? 'VERIFIED' : 'PENDING'} label={totpEnabled ? '2FA Active' : '2FA Optional'} />
          </div>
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
              minLength={10}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="New password (10 or more, upper and lower case, and a number)"
              className="w-full h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
            />
            <ActionButton type="submit" variant="primary" size="sm" icon={<KeyRound className="w-3.5 h-3.5" />}>
              Update Password
            </ActionButton>
          </form>
        </SectionCard>

        <SectionCard title="Two-Factor Authentication (TOTP)">
          {totpEnabled ? (
            <form onSubmit={disableTotp} className="space-y-3 text-xs">
              <div className="flex items-center gap-2 text-emerald-700 font-semibold">
                <ShieldCheck className="w-4 h-4" />
                Authenticator 2FA is active on your account.
              </div>
              <input
                type="password"
                required
                value={disablePassword}
                onChange={(e) => setDisablePassword(e.target.value)}
                placeholder="Confirm password to disable 2FA"
                className="w-full h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
              <ActionButton type="submit" variant="danger" size="sm">
                Turn off the sign-in code
              </ActionButton>
            </form>
          ) : totpSecret ? (
            <form onSubmit={enableTotp} className="space-y-3 text-xs">
              <p>Scan this code with an authenticator app on your phone, then enter the 6-digit code it shows.</p>
              {totpQr && <img src={totpQr} alt="Code to scan with your authenticator app" width={176} height={176} className="rounded-xl bg-white p-2" />}
              <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] font-mono break-all">
                Or type this key: <strong>{totpSecret.secret}</strong>
              </div>
              <input
                type="text"
                required
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
                placeholder="Enter 6-digit verification code"
                className="w-full h-10 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
              <input
                type="password"
                required
                autoComplete="current-password"
                value={totpPassword}
                onChange={(e) => setTotpPassword(e.target.value)}
                placeholder="Your current password"
                className="w-full h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
              <ActionButton type="submit" variant="primary" size="sm">
                Turn on
              </ActionButton>
            </form>
          ) : (
            <ActionButton variant="secondary" size="sm" onClick={startTotp}>
              Set up the sign-in code app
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
          {sessions.map((s) => (
            <div key={s.id} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Smartphone className="w-4 h-4 text-[#0E6954] shrink-0" />
                <div className="min-w-0">
                  <div className="font-semibold truncate">
                    {deviceName(s.userAgent)}{' '}
                    {s.current && (
                      <span className="ml-1.5 px-1.5 py-0.2 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px]">
                        Current
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] opacity-70">
                    {s.ip ? `${s.ip} • ` : ''}
                    Started {fmtDateTime(s.createdAt)}
                  </div>
                </div>
              </div>
              {!s.current && (
                <button
                  type="button"
                  onClick={() => apiDelete(`/api/auth/sessions/${encodeURIComponent(String(s.id))}`).then(loadSessions)}
                  className="text-rose-600 p-1 cursor-pointer"
                  aria-label="Sign out this device"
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
