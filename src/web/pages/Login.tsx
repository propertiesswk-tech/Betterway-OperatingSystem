import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  Building2,
  KeyRound,
  Landmark,
  Lock,
  Mail,
  QrCode,
  Scale,
  ShieldCheck,
  Smartphone,
  TrendingUp,
} from 'lucide-react';
import { BwEmblem, BwLogo } from '../components/BwBrand';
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
import { NoticePanel } from '../components/NoticePanel';
import {
  AnimatedTabRail,
  BorderBeam,
  CorporateActionButton,
  DIFC_EASE,
  InteractiveField,
  SpotlightSurface,
} from '../components/motion/CorporatePrimitives21';
import { BoxReveal, TechOrbitDisplay, type OrbitIconSpec } from '../components/motion/ModernAnimatedSignIn';
import { QrCodeScanLogin } from '../components/motion/QrCodeScanLogin';
import { LogoAmbientBackground } from '../components/motion/LogoAmbientBackground';

export function Login() {
  const { authenticated, isOwner, loginWithToken } = useMeta();
  const { prefs, toggleTheme } = useUiCustomization();
  const navigate = useNavigate();
  const [params] = useSearchParams();

  const [authTab, setAuthTab] = useState<'password' | 'qr'>('password');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totp, setTotp] = useState('');
  const [needsTotp, setNeedsTotp] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [demoMode, setDemoMode] = useState(false);

  const navigateAfterAuth = useCallback(
    (user?: { role?: string; bw_role?: string; email?: string }) => {
      const next = params.get('next');
      if (next && next.startsWith('/') && !next.startsWith('/login')) {
        navigate(next, { replace: true });
      } else {
        navigate(isOwnerBwUser(user) ? '/owner' : '/home', { replace: true });
      }
    },
    [navigate, params],
  );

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
      navigateAfterAuth(res.user);
    } catch (err) {
      setErrorMsg(extractErrorMessage(err, 'Unable to sign in. Check your credentials.'));
    } finally {
      setSubmitting(false);
    }
  }

  const handleQrAuthenticated = useCallback(
    async (token: string, user?: { role?: string; bw_role?: string; email?: string }) => {
      await loginWithToken(token);
      navigateAfterAuth(user);
    },
    [loginWithToken, navigateAfterAuth],
  );

  const orbitPillars = useMemo<OrbitIconSpec[]>(
    () => [
      {
        id: 'cbuae',
        label: 'CBUAE 50% DBR & LTV Engine',
        icon: <Scale className="w-4 h-4" />,
        radius: 108,
        duration: 28,
        delay: 0,
      },
      {
        id: 'dld',
        label: 'DLD Title & Mortgage Registration',
        icon: <Building2 className="w-4 h-4" />,
        radius: 108,
        duration: 28,
        delay: 14,
      },
      {
        id: 'eibor',
        label: 'Live CBUAE EIBOR Curve',
        icon: <TrendingUp className="w-4 h-4" />,
        radius: 158,
        duration: 36,
        delay: 6,
        reverse: true,
      },
      {
        id: 'banks',
        label: '24 UAE Partner Lenders',
        icon: <Landmark className="w-4 h-4" />,
        radius: 158,
        duration: 36,
        delay: 24,
        reverse: true,
      },
    ],
    [],
  );

  return (
    <div className="relative min-h-screen w-full bg-[var(--bwos-bg,#F1EFE9)] text-[var(--bwos-ink,#070E1A)] flex flex-col lg:flex-row overflow-x-hidden">
      <LogoAmbientBackground variant="login" />

      {/* Left DIFC Architectural Hero with ModernAnimatedSignIn TechOrbitDisplay */}
      <div className="relative z-10 lg:w-[49%] bg-[#070E1A] text-white p-6 sm:p-10 lg:p-12 flex flex-col justify-between overflow-hidden border-b lg:border-b-0 lg:border-r border-[#D7B158]/25">
        <img
          src="/images/hero-dubai-residence.webp"
          alt="Dubai DIFC Skyline"
          className="absolute inset-0 w-full h-full object-cover opacity-20 pointer-events-none"
        />
        <div className="absolute inset-0 bg-gradient-to-br from-[#070E1A]/95 via-[#071A24]/90 to-[#0E6954]/65 pointer-events-none" />

        <div className="relative z-10 flex items-center justify-between gap-2">
          <BwLogo variant="master" style={{ height: 34 }} tone="dark" />
          <span className="px-3 py-1 rounded-full bg-[#D7B158]/15 border border-[#D7B158]/40 text-[#D7B158] text-[10px] font-bold uppercase tracking-[0.16em]">
            DIFC Regulated
          </span>
        </div>

        {/* Interactive Orbital Regulatory Architecture Display (desktop & tablet) */}
        <div className="relative z-10 my-8 lg:my-2 flex-1 flex flex-col justify-center">
          <div className="hidden sm:block relative h-[320px] w-full mb-4">
            <TechOrbitDisplay
              iconsArray={orbitPillars}
              centerContent={
                <div className="flex flex-col items-center gap-2.5">
                  <div className="w-16 h-16 rounded-2xl bg-[#070E1A]/90 border border-[#D7B158]/45 shadow-xl flex items-center justify-center p-2.5">
                    <BwEmblem detail="master" className="w-full h-full" />
                  </div>
                  <div className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#D7B158]">
                    CBUAE · DLD · EIBOR · 24 Banks
                  </div>
                </div>
              }
            />
          </div>

          <div className="space-y-3 max-w-lg mx-auto lg:mx-0">
            <BoxReveal delay={0.04}>
              <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#D7B158]">
                UAE Mortgage Brokerage Operating System
              </div>
            </BoxReveal>
            <BoxReveal delay={0.1}>
              <h1 className="text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight leading-[1.14]">
                Sovereign Precision Across Every UAE Home Loan.
              </h1>
            </BoxReveal>
            <BoxReveal delay={0.16} width="100%">
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                CBUAE-compliant eligibility sizing, 24-bank EIBOR margin intelligence, live coordinator logins, and dual
                Co-Owner governance under {BW_COMPANY_NAME}.
              </p>
            </BoxReveal>

            <div className="grid grid-cols-3 gap-2.5 pt-2">
              <div className="p-3 rounded-2xl bg-white/8 border border-white/12 backdrop-blur-xs">
                <div className="text-lg font-bold font-mono-num text-[#D7B158]">24</div>
                <div className="text-[11px] text-slate-300">UAE Lenders</div>
              </div>
              <div className="p-3 rounded-2xl bg-white/8 border border-white/12 backdrop-blur-xs">
                <div className="text-lg font-bold font-mono-num text-emerald-300">40</div>
                <div className="text-[11px] text-slate-300">Studio Templates</div>
              </div>
              <div className="p-3 rounded-2xl bg-white/8 border border-white/12 backdrop-blur-xs">
                <div className="text-lg font-bold font-mono-num text-white">12</div>
                <div className="text-[11px] text-slate-300">UAE Calculators</div>
              </div>
            </div>
          </div>
        </div>

        <div className="relative z-10 text-[11px] text-slate-300 space-y-0.5 pt-4 border-t border-white/10">
          <div className="font-semibold text-white">{BW_COMPANY_NAME}</div>
          <div>
            DET Licence {BW_DET_LICENCE} • DUL {BW_DUL_NUMBER} • {BW_COMPANY_PHONE}
          </div>
          <div className="opacity-85">{BW_COMPANY_ADDRESS}</div>
        </div>
      </div>

      {/* Right Sign-In Vault Panel */}
      <div className="relative z-10 flex-1 flex flex-col justify-center items-center p-6 sm:p-10">
        <div className="w-full max-w-md space-y-5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-2xl font-bold tracking-tight">Sign in to Betterway OS</h2>
              <p className="text-xs text-[var(--bwos-muted,#5E6B7B)] mt-1">
                Authorized brokerage staff &amp; leadership access
              </p>
            </div>
            <button
              type="button"
              onClick={toggleTheme}
              className="px-2.5 py-1.5 rounded-xl bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))] text-xs font-semibold cursor-pointer hover:border-[#0E6954] transition-colors"
            >
              {prefs.theme === 'dark' ? 'Light' : 'Dark'}
            </button>
          </div>

          {/* Animated Password / QR Scan Tab Switch */}
          <AnimatedTabRail
            layoutIdPrefix="bw-login-auth-tab"
            className="w-full grid grid-cols-2"
            value={authTab}
            onChange={(next) => {
              setAuthTab(next);
              setErrorMsg(null);
            }}
            tabs={[
              {
                id: 'password',
                label: 'Password',
                icon: <Lock className="w-3.5 h-3.5" />,
                testId: 'login-tab-password',
              },
              {
                id: 'qr',
                label: 'QR Scan',
                icon: <QrCode className="w-3.5 h-3.5" />,
                testId: 'login-tab-qr',
              },
            ]}
          />

          {errorMsg && <NoticePanel tone="error" title="Sign-in failed" message={errorMsg} />}

          {/* Spotlight Vault Card with Champagne-Gold BorderBeam */}
          <BorderBeam radius="rounded-3xl">
            <SpotlightSurface
              lift={false}
              className="rounded-3xl bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.1))] p-6 shadow-md"
            >
              <AnimatePresence mode="wait" initial={false}>
                {authTab === 'password' ? (
                  <motion.form
                    key="password-form"
                    onSubmit={handleLogin}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.2, ease: DIFC_EASE }}
                    className="space-y-4"
                  >
                    <InteractiveField
                      label="Corporate Email"
                      htmlFor="bw-login-email"
                      icon={<Mail className="w-4 h-4" />}
                      required
                    >
                      <input
                        id="bw-login-email"
                        type="email"
                        required
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="name@betterwaymortgages.com"
                        className="w-full h-10 pl-9 pr-3 rounded-xl text-sm bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))] focus:outline-none focus:border-[#0E6954] transition-colors"
                      />
                    </InteractiveField>

                    <InteractiveField
                      label="Password"
                      htmlFor="bw-login-password"
                      icon={<Lock className="w-4 h-4" />}
                      required
                      rightSlot={
                        <Link
                          to="/forgot-password"
                          className="text-[11px] font-semibold text-[#0E6954] dark:text-[#D7B158] hover:underline"
                        >
                          Forgot password?
                        </Link>
                      }
                    >
                      <input
                        id="bw-login-password"
                        type="password"
                        required
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter your Betterway OS password"
                        className="w-full h-10 pl-9 pr-3 rounded-xl text-sm bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))] focus:outline-none focus:border-[#0E6954] transition-colors"
                      />
                    </InteractiveField>

                    {needsTotp && (
                      <InteractiveField
                        label="Two-Factor Authenticator Code (6 digits)"
                        htmlFor="bw-login-totp"
                        icon={<KeyRound className="w-4 h-4 text-[#0E6954]" />}
                      >
                        <input
                          id="bw-login-totp"
                          type="text"
                          inputMode="numeric"
                          value={totp}
                          onChange={(e) => setTotp(e.target.value)}
                          placeholder="123456"
                          className="w-full h-10 pl-9 pr-3 rounded-xl text-sm font-mono-num bg-[var(--bwos-surface-2,#F6F4EF)] border border-[#0E6954] focus:outline-none"
                        />
                      </InteractiveField>
                    )}

                    <CorporateActionButton
                      type="submit"
                      variant="primary"
                      size="lg"
                      loading={submitting}
                      className="w-full"
                      icon={<ArrowRight className="w-4 h-4" />}
                    >
                      Sign In to Betterway OS
                    </CorporateActionButton>

                    {demoMode && (
                      <div className="pt-2 text-[11px] text-[var(--bwos-muted,#5E6B7B)] flex items-center justify-between border-t border-[var(--bwos-border,rgba(7,14,26,0.08))]">
                        <span>Demo environment active</span>
                        <button
                          type="button"
                          onClick={() => {
                            setEmail('warda@betterwaymortgages.com');
                            setPassword('Betterway!2026');
                          }}
                          className="font-semibold text-[#0E6954] dark:text-[#D7B158] hover:underline cursor-pointer"
                        >
                          Fill Co-Owner Demo
                        </button>
                      </div>
                    )}
                  </motion.form>
                ) : (
                  <motion.div
                    key="qr-login-panel"
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.2, ease: DIFC_EASE }}
                  >
                    <QrCodeScanLogin onAuthenticated={handleQrAuthenticated} />
                  </motion.div>
                )}
              </AnimatePresence>
            </SpotlightSurface>
          </BorderBeam>

          {/* Companion Apps & Governance Links */}
          <div className="rounded-2xl bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.1))] px-4 py-3 text-[11px] text-[var(--bwos-muted,#5E6B7B)] flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-3">
              <Link to="/get-app" className="inline-flex items-center gap-1 hover:text-[#0E6954] dark:hover:text-[#D7B158]">
                <Smartphone className="w-3.5 h-3.5" />
                Get Betterway ONE
              </Link>
              <Link to="/get-inside" className="hover:text-[#0E6954] dark:hover:text-[#D7B158]">
                Get Inside App
              </Link>
              <Link to="/portal" className="hover:text-[#0E6954] dark:hover:text-[#D7B158]">
                Client Portal
              </Link>
            </div>
            <Link to="/privacy" className="inline-flex items-center gap-1 hover:text-[#0E6954] dark:hover:text-[#D7B158]">
              <ShieldCheck className="w-3.5 h-3.5" />
              Privacy
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
