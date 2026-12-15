import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, KeyRound, Lock, Mail, QrCode, ShieldCheck, Smartphone } from 'lucide-react';
import { BwLogo } from '../components/BwBrand';
import { apiGet, apiPost } from '../lib/api';
import { extractErrorMessage } from '../lib/http-messages';
import { useMeta } from '../lib/meta';
import { useUiCustomization } from '../lib/uiCustomization';
import { isOwnerBwUser } from '@shared/bw-staff-access';
import {
  BW_COMPANY_ADDRESS,
  BW_COMPANY_NAME,
  BW_COMPANY_PHONE,
  BW_DET_LICENCE,
  BW_DUL_NUMBER,
} from '@shared/corporate-footer';
import { ActionButton } from '../ui/kit';
import { NoticePanel } from '../components/NoticePanel';

export function Login() {
  const { authenticated, isOwner, loginWithToken } = useMeta();
  const { prefs, toggleTheme } = useUiCustomization();
  const navigate = useNavigate();
  const [params] = useSearchParams();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totp, setTotp] = useState('');
  const [needsTotp, setNeedsTotp] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [qrCode, setQrCode] = useState<string | null>(null);
  const [demoMode, setDemoMode] = useState(false);

  useEffect(() => {
    if (authenticated) {
      const next = params.get('next');
      if (next && next.startsWith('/') && !next.startsWith('/login')) {
        navigate(next, { replace: true });
      } else {
        navigate(isOwner ? '/owner' : '/home', { replace: true });
      }
    }
  }, [authenticated, isOwner, navigate, params]);

  useEffect(() => {
    apiGet<{ ok?: boolean; demo?: boolean }>('/api/auth/branding')
      .then((res) => setDemoMode(Boolean(res?.demo)))
      .catch(() => undefined);
  }, []);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await apiPost<{
        ok?: boolean;
        token?: string;
        user?: { role?: string; bw_role?: string; email?: string };
        needsTotp?: boolean;
        error?: string;
      }>('/api/auth/login', {
        email: email.trim(),
        password,
        totp: totp.trim() || undefined,
      });

      if (res?.needsTotp && !res?.token) {
        setNeedsTotp(true);
        setSubmitting(false);
        return;
      }

      if (!res?.token) {
        setErrorMsg(res?.error || 'Invalid email or password.');
        setSubmitting(false);
        return;
      }

      await loginWithToken(res.token);
      const next = params.get('next');
      if (next && next.startsWith('/') && !next.startsWith('/login')) {
        navigate(next, { replace: true });
      } else {
        navigate(isOwnerBwUser(res.user) ? '/owner' : '/home', { replace: true });
      }
    } catch (err) {
      setErrorMsg(extractErrorMessage(err, 'Unable to sign in. Check your credentials.'));
    } finally {
      setSubmitting(false);
    }
  }

  async function generateQrLogin() {
    try {
      const res = await apiPost<{ ok?: boolean; code?: string }>('/api/auth/qr-session', {});
      if (res?.code) setQrCode(res.code);
    } catch {
      setErrorMsg('QR login could not be initialised right now.');
    }
  }

  useEffect(() => {
    if (!qrCode) return;
    const id = window.setInterval(async () => {
      try {
        const res = await apiGet<{ ok?: boolean; status?: string; token?: string; user?: { role?: string; bw_role?: string; email?: string } }>(
          `/api/auth/qr-session/${encodeURIComponent(qrCode)}`,
        );
        if (res?.token) {
          await loginWithToken(res.token);
          navigate(isOwnerBwUser(res.user) ? '/owner' : '/home', { replace: true });
        }
      } catch {
        // continue polling
      }
    }, 2500);
    return () => window.clearInterval(id);
  }, [qrCode, loginWithToken, navigate]);

  return (
    <div className="min-h-screen w-full bg-[var(--bwos-bg,#F1EFE9)] text-[var(--bwos-ink,#070E1A)] flex flex-col lg:flex-row">
      {/* Left DIFC Architectural Hero */}
      <div className="relative lg:w-[48%] bg-[#070E1A] text-white p-6 sm:p-10 lg:p-14 flex flex-col justify-between overflow-hidden">
        <img
          src="/images/hero-dubai-residence.webp"
          alt="Dubai DIFC Skyline"
          className="absolute inset-0 w-full h-full object-cover opacity-25 pointer-events-none"
        />
        <div className="absolute inset-0 bg-gradient-to-br from-[#070E1A]/95 via-[#070E1A]/85 to-[#0E6954]/60 pointer-events-none" />

        <div className="relative z-10 flex items-center justify-between">
          <BwLogo variant="master" style={{ height: 34 }} tone="dark" />
          <span className="px-3 py-1 rounded-full bg-[#D7B158]/15 border border-[#D7B158]/40 text-[#D7B158] text-[10px] font-bold uppercase tracking-[0.16em]">
            DIFC Regulated
          </span>
        </div>

        <div className="relative z-10 my-10 lg:my-0 space-y-4 max-w-lg">
          <div className="text-xs font-semibold uppercase tracking-[0.18em] text-[#D7B158]">
            UAE Mortgage Brokerage Operating System
          </div>
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight leading-[1.15]">
            Sovereign Precision Across Every UAE Home Loan.
          </h1>
          <p className="text-sm text-slate-300 leading-relaxed">
            CBUAE-compliant eligibility sizing, 24-bank EIBOR margin intelligence, live coordinator logins, and dual Co-Owner governance under {BW_COMPANY_NAME}.
          </p>
          <div className="grid grid-cols-3 gap-3 pt-3">
            <div className="p-3 rounded-2xl bg-white/8 border border-white/10">
              <div className="text-lg font-bold font-mono text-[#D7B158]">24</div>
              <div className="text-[11px] text-slate-300">UAE Lenders</div>
            </div>
            <div className="p-3 rounded-2xl bg-white/8 border border-white/10">
              <div className="text-lg font-bold font-mono text-emerald-300">40</div>
              <div className="text-[11px] text-slate-300">Studio Templates</div>
            </div>
            <div className="p-3 rounded-2xl bg-white/8 border border-white/10">
              <div className="text-lg font-bold font-mono text-white">12</div>
              <div className="text-[11px] text-slate-300">UAE Calculators</div>
            </div>
          </div>
        </div>

        <div className="relative z-10 text-[11px] text-slate-300 space-y-1">
          <div className="font-semibold text-white">{BW_COMPANY_NAME}</div>
          <div>DET Licence {BW_DET_LICENCE} • DUL {BW_DUL_NUMBER} • {BW_COMPANY_PHONE}</div>
          <div>{BW_COMPANY_ADDRESS}</div>
        </div>
      </div>

      {/* Right Sign-In Form */}
      <div className="flex-1 flex flex-col justify-center items-center p-6 sm:p-10">
        <div className="w-full max-w-md space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-2xl font-bold tracking-tight">Sign in to Betterway OS</h2>
              <p className="text-xs text-[var(--bwos-muted,#5E6B7B)] mt-1">
                Authorized brokerage staff & leadership access
              </p>
            </div>
            <button
              type="button"
              onClick={toggleTheme}
              className="px-2.5 py-1 rounded-lg border border-[var(--bwos-border,rgba(7,14,26,0.14))] text-xs font-medium cursor-pointer"
            >
              {prefs.theme === 'dark' ? 'Light' : 'Dark'}
            </button>
          </div>

          {errorMsg && <NoticePanel tone="error" title="Sign-in failed" message={errorMsg} />}

          <form onSubmit={handleLogin} className="rounded-3xl bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.1))] p-6 shadow-sm space-y-4">
            <div>
              <label htmlFor="bw-login-email" className="block text-xs font-semibold mb-1.5">
                Corporate Email
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-[var(--bwos-muted,#5E6B7B)] absolute left-3 top-3" />
                <input
                  id="bw-login-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@betterwaymortgages.ae"
                  className="w-full h-10 pl-9 pr-3 rounded-xl text-sm bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="bw-login-password" className="block text-xs font-semibold">
                  Password
                </label>
                <Link to="/forgot-password" className="text-[11px] font-semibold text-[#0E6954] dark:text-[#D7B158] hover:underline">
                  Forgot password?
                </Link>
              </div>
              <div className="relative">
                <Lock className="w-4 h-4 text-[var(--bwos-muted,#5E6B7B)] absolute left-3 top-3" />
                <input
                  id="bw-login-password"
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your Betterway OS password"
                  className="w-full h-10 pl-9 pr-3 rounded-xl text-sm bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
              </div>
            </div>

            {needsTotp && (
              <div>
                <label htmlFor="bw-login-totp" className="block text-xs font-semibold mb-1.5">
                  Two-Factor Authenticator Code (6 digits)
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-[#0E6954] absolute left-3 top-3" />
                  <input
                    id="bw-login-totp"
                    type="text"
                    inputMode="numeric"
                    value={totp}
                    onChange={(e) => setTotp(e.target.value)}
                    placeholder="123456"
                    className="w-full h-10 pl-9 pr-3 rounded-xl text-sm font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[#0E6954]"
                  />
                </div>
              </div>
            )}

            <ActionButton
              type="submit"
              variant="primary"
              size="lg"
              loading={submitting}
              className="w-full"
              icon={<ArrowRight className="w-4 h-4" />}
            >
              Sign In to Betterway OS
            </ActionButton>

            {demoMode && (
              <div className="pt-2 text-[11px] text-[var(--bwos-muted,#5E6B7B)] flex items-center justify-between">
                <span>Demo environment active</span>
                <button
                  type="button"
                  onClick={() => {
                    setEmail('warda.kapadia@betterwaymortgages.ae');
                    setPassword('Betterway!2026');
                  }}
                  className="font-semibold text-[#0E6954] dark:text-[#D7B158] hover:underline cursor-pointer"
                >
                  Fill Co-Owner Demo
                </button>
              </div>
            )}
          </form>

          {/* QR Login + Companion Links */}
          <div className="rounded-2xl bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.1))] p-4 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-semibold">
                <QrCode className="w-4 h-4 text-[#0E6954]" />
                <span>Pair via Betterway ONE Phone Session</span>
              </div>
              <button
                type="button"
                onClick={generateQrLogin}
                className="text-[#0E6954] dark:text-[#D7B158] font-semibold hover:underline cursor-pointer"
              >
                {qrCode ? 'Refresh Code' : 'Generate Code'}
              </button>
            </div>
            {qrCode && (
              <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex items-center justify-between">
                <span className="text-[11px] text-[var(--bwos-muted,#5E6B7B)]">Approve on your signed-in mobile:</span>
                <span className="font-mono font-bold text-sm tracking-widest text-[#0E6954]">{qrCode}</span>
              </div>
            )}

            <div className="pt-2 border-t border-[var(--bwos-border,rgba(7,14,26,0.08))] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--bwos-muted,#5E6B7B)]">
              <div className="flex flex-wrap items-center gap-3">
                <Link to="/get-app" className="inline-flex items-center gap-1 hover:text-[#0E6954]">
                  <Smartphone className="w-3.5 h-3.5" />
                  Get Betterway ONE
                </Link>
                <Link to="/get-inside" className="hover:text-[#0E6954]">
                  Get Inside App
                </Link>
                <Link to="/portal" className="hover:text-[#0E6954]">
                  Client Portal
                </Link>
              </div>
              <Link to="/privacy" className="inline-flex items-center gap-1 hover:text-[#0E6954]">
                <ShieldCheck className="w-3.5 h-3.5" />
                Privacy
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
