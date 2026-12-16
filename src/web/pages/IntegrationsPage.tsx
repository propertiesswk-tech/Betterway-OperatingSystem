import React, { useEffect, useState } from 'react';
import {
  CalendarDays,
  Check,
  CheckCircle2,
  Copy,
  Globe,
  KeyRound,
  Mail,
  RefreshCw,
  Save,
  ShieldCheck,
  Upload,
  Users,
  Webhook,
} from 'lucide-react';
import { apiGet, apiPost, apiPut } from '../lib/api';
import { useToast } from '../lib/toast';
import { AiOmniRouteStudio } from '../components/integrations/AiOmniRouteStudio';
import { ActionButton, PageHeader, SectionCard, StatusBadge } from '../ui/kit';

interface ConnectorField {
  key: string;
  label: string;
  type: 'text' | 'password' | 'select' | 'bool' | 'number' | 'textarea';
  placeholder?: string;
}

interface ConnectorSection {
  key: string;
  title: string;
  summary: string;
  configured: boolean;
  fields: ConnectorField[];
}

interface GoogleWorkspaceAdminConfig {
  domain: string;
  clientId: string;
  clientSecret: string;
  hasClientSecret: boolean;
  serviceAccountJson: string;
  hasServiceAccount: boolean;
  serviceAccountEmail: string;
  adminEmail: string;
  ssoEnabled: boolean;
  gmailEnabled: boolean;
  calendarEnabled: boolean;
  directorySyncEnabled: boolean;
  callbackUrl: string;
  lastSyncAt: string | null;
  lastSyncCount: number;
  syncedEmailsCount: number;
}

export function IntegrationsPage() {
  const toast = useToast();
  const [sections, setSections] = useState<ConnectorSection[]>([]);
  const [settings, setSettings] = useState<Record<string, unknown>>({});

  // Google Workspace Integration Studio state
  const [gws, setGws] = useState<GoogleWorkspaceAdminConfig>({
    domain: 'betterwaymortgages.ae',
    clientId: '',
    clientSecret: '',
    hasClientSecret: false,
    serviceAccountJson: '',
    hasServiceAccount: false,
    serviceAccountEmail: '',
    adminEmail: 'warda@betterwaymortgages.ae',
    ssoEnabled: false,
    gmailEnabled: false,
    calendarEnabled: false,
    directorySyncEnabled: false,
    callbackUrl: 'https://os.betterwaymortgages.ae/api/auth/google/callback',
    lastSyncAt: null,
    lastSyncCount: 0,
    syncedEmailsCount: 0,
  });
  const [savingGws, setSavingGws] = useState(false);
  const [testingGws, setTestingGws] = useState(false);
  const [syncingDir, setSyncingDir] = useState(false);
  const [copiedUri, setCopiedUri] = useState(false);
  const [gwsResult, setGwsResult] = useState<{
    tone: 'ok' | 'info' | 'warn';
    title: string;
    lines: string[];
  } | null>(null);

  async function load() {
    try {
      const [intRes, setRes, gwsRes] = await Promise.all([
        apiGet<{ sections?: ConnectorSection[] }>('/api/admin/integrations'),
        apiGet<{ settings?: Record<string, unknown> }>('/api/admin/settings').catch(() => null),
        apiGet<{ ok?: boolean; config?: GoogleWorkspaceAdminConfig }>('/api/integrations/google-workspace').catch(() => null),
      ]);
      setSections(Array.isArray(intRes?.sections) ? intRes.sections : []);
      if (setRes?.settings) setSettings(setRes.settings);
      if (gwsRes?.config) setGws(gwsRes.config);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function saveGoogleWorkspace() {
    setSavingGws(true);
    try {
      const res = await apiPut<{ ok?: boolean; config?: GoogleWorkspaceAdminConfig }>('/api/integrations/google-workspace', {
        domain: gws.domain,
        clientId: gws.clientId,
        clientSecret: gws.clientSecret,
        serviceAccountJson: gws.serviceAccountJson,
        adminEmail: gws.adminEmail,
        ssoEnabled: gws.ssoEnabled,
        gmailEnabled: gws.gmailEnabled,
        calendarEnabled: gws.calendarEnabled,
        directorySyncEnabled: gws.directorySyncEnabled,
      });
      if (res?.config) setGws(res.config);
      toast.success('Google Workspace configuration saved & secrets encrypted');
    } catch (err) {
      toast.error(err);
    } finally {
      setSavingGws(false);
    }
  }

  async function testGoogleWorkspace() {
    setTestingGws(true);
    try {
      const res = await apiPost<{
        ok?: boolean;
        readyForSso?: boolean;
        checks?: Array<{ name: string; ok: boolean; detail: string }>;
      }>('/api/integrations/google-workspace/test', {});
      const lines = (res?.checks || []).map((c) => `${c.ok ? '✓' : '✗'} ${c.name}: ${c.detail}`);
      setGwsResult({
        tone: res?.readyForSso ? 'ok' : 'info',
        title: res?.readyForSso ? 'Google Workspace OAuth Ready' : 'Google Workspace Diagnostic Summary',
        lines,
      });
      toast.success('Google Workspace connection check completed');
    } catch (err) {
      toast.error(err);
    } finally {
      setTestingGws(false);
    }
  }

  async function syncWorkspaceDirectory() {
    setSyncingDir(true);
    try {
      const res = await apiPost<{
        ok?: boolean;
        setupRequired?: boolean;
        message?: string;
        guidance?: string[];
        totalFetched?: number;
        created?: number;
        updated?: number;
      }>('/api/integrations/google-workspace/sync-directory', {});
      if (res?.setupRequired) {
        setGwsResult({
          tone: 'warn',
          title: 'Domain-Wide Delegation Service Account Needed',
          lines: [res.message || 'Upload Service Account JSON to enable Admin SDK Directory sync.', ...(res.guidance || [])],
        });
        toast.info('Service Account JSON required for Admin SDK Directory Sync');
      } else {
        setGwsResult({
          tone: 'ok',
          title: `Directory Synced (${res?.totalFetched ?? 0} Workspace users)`,
          lines: [`Created ${res?.created ?? 0} new seats · Updated ${res?.updated ?? 0} existing seats.`],
        });
        toast.success('Google Workspace directory synced cleanly');
        load();
      }
    } catch (err) {
      toast.error(err);
    } finally {
      setSyncingDir(false);
    }
  }

  async function triggerGmailTest() {
    try {
      const res = await apiPost<{ ok?: boolean; setupRequired?: boolean; message?: string; messageId?: string }>(
        '/api/integrations/google-workspace/gmail-test',
        { to: gws.adminEmail },
      );
      if (res?.setupRequired) {
        setGwsResult({
          tone: 'warn',
          title: 'Gmail API Setup Required',
          lines: [res.message || 'Upload Service Account JSON with gmail.send scope.'],
        });
      } else {
        toast.success(`Gmail test sent (${res?.messageId || 'OK'})`);
      }
    } catch (err) {
      toast.error(err);
    }
  }

  async function triggerCalendarTest() {
    try {
      const res = await apiPost<{ ok?: boolean; setupRequired?: boolean; message?: string; eventId?: string }>(
        '/api/integrations/google-workspace/calendar-sync',
        { summary: 'Betterway OS — Calendar Connectivity Verification' },
      );
      if (res?.setupRequired) {
        setGwsResult({
          tone: 'warn',
          title: 'Google Calendar API Setup Required',
          lines: [res.message || 'Upload Service Account JSON with calendar.events scope.'],
        });
      } else {
        toast.success(`Google Calendar event created (${res?.eventId || 'OK'})`);
      }
    } catch (err) {
      toast.error(err);
    }
  }

  function handleServiceAccountUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setGws((prev) => ({ ...prev, serviceAccountJson: reader.result as string }));
        toast.success(`Loaded ${file.name} — click Save Configuration to encrypt & persist`);
      }
    };
    reader.readAsText(file);
  }

  async function copyRedirectUri() {
    try {
      await navigator.clipboard.writeText(gws.callbackUrl);
      setCopiedUri(true);
      toast.success('Authorized Redirect URI copied to clipboard');
      window.setTimeout(() => setCopiedUri(false), 2000);
    } catch {
      toast.error('Clipboard unavailable in this browser');
    }
  }

  async function saveSection(sec: ConnectorSection) {
    try {
      const patch: Record<string, unknown> = {};
      sec.fields.forEach((f) => {
        if (f.key in settings) patch[f.key] = settings[f.key];
      });
      await apiPut('/api/admin/settings', patch);
      toast.success(`${sec.title} configuration saved`);
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  async function testIntegration(key: string) {
    try {
      const res = await apiPost<{ ok?: boolean; note?: string; status?: number }>('/api/admin/integrations/test', { key });
      toast.success(res?.note || `${key} check completed (${res?.status || 'OK'})`);
    } catch (err) {
      toast.error(err);
    }
  }

  const gwsConnected = Boolean(gws.clientId && gws.hasClientSecret);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Connectivity"
        title="Integrations, AI Omni-Route & Google Workspace"
        subtitle="Multi-provider AI Models & Omni-Route Studio (7 providers), Google Workspace (@betterwaymortgages.ae) OIDC SSO / Gmail / Calendar / Directory, Cloud PBX, WhatsApp Cloud API & Bank Webhooks."
        actions={
          <ActionButton variant="secondary" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={load}>
            Refresh Status
          </ActionButton>
        }
      />

      {/* Multi-Provider AI Models & Omni-Route Studio */}
      <AiOmniRouteStudio />

      {/* Prominent Google Workspace (betterwaymortgages.ae) Integration Studio Card */}
      <SectionCard
        title={
          <span className="inline-flex items-center gap-2">
            <Globe className="w-4 h-4 text-[#0E6954]" />
            <span>Google Workspace ({gws.domain}) Integration Studio</span>
          </span>
        }
        subtitle="1-click @betterwaymortgages.ae OIDC Single Sign-On, Admin SDK Directory Sync, Gmail API outbound & Google Calendar scheduling. All secrets AES-256-GCM encrypted at rest."
        actions={
          <StatusBadge
            status={gws.ssoEnabled && gwsConnected ? 'ACTIVE' : gwsConnected ? 'READY' : 'PENDING'}
            label={gws.ssoEnabled && gwsConnected ? 'SSO Active' : gwsConnected ? 'Configured' : 'Setup Ready'}
          />
        }
      >
        <div className="space-y-4 text-xs" data-testid="google-workspace-card">
          {/* Redirect URI Copy Banner */}
          <div className="p-3 rounded-xl bg-[#070E1A] text-white flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[10px] uppercase tracking-wider text-[#D7B158] font-bold">
                Authorized Redirect URI (Google Cloud Console → OAuth 2.0 Client)
              </div>
              <div className="font-mono text-xs mt-0.5 break-all">{gws.callbackUrl}</div>
            </div>
            <ActionButton
              variant="gold"
              size="sm"
              icon={copiedUri ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              onClick={copyRedirectUri}
            >
              {copiedUri ? 'Copied URI' : 'Copy Redirect URI'}
            </ActionButton>
          </div>

          {/* Core OAuth & Domain Fields */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold mb-1">Workspace Domain (strict `hd` enforcement)</label>
              <input
                value={gws.domain}
                onChange={(e) => setGws((p) => ({ ...p, domain: e.target.value }))}
                placeholder="betterwaymortgages.ae"
                className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">Workspace Admin Email (for DWD Sync &amp; Gmail)</label>
              <input
                type="email"
                value={gws.adminEmail}
                onChange={(e) => setGws((p) => ({ ...p, adminEmail: e.target.value }))}
                placeholder="warda@betterwaymortgages.ae"
                className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">OAuth 2.0 Client ID</label>
              <input
                value={gws.clientId}
                onChange={(e) => setGws((p) => ({ ...p, clientId: e.target.value }))}
                placeholder="1234567890-xxxx.apps.googleusercontent.com"
                className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">
                OAuth 2.0 Client Secret {gws.hasClientSecret && <span className="text-[#0E6954] font-normal">(Encrypted)</span>}
              </label>
              <input
                type="password"
                value={gws.clientSecret}
                onChange={(e) => setGws((p) => ({ ...p, clientSecret: e.target.value }))}
                placeholder="GOCSPX-..."
                className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
            </div>
          </div>

          {/* Optional Service Account JSON */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
              <label className="font-semibold">
                Optional Service Account JSON (Domain-Wide Delegation for Directory, Calendar &amp; Gmail)
                {gws.serviceAccountEmail && (
                  <span className="ml-2 font-mono text-[10.5px] text-[#0E6954]">{gws.serviceAccountEmail}</span>
                )}
              </label>
              <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))] text-[11px] font-semibold cursor-pointer hover:border-[#0E6954]">
                <Upload className="w-3 h-3 text-[#0E6954]" />
                Upload .json key
                <input type="file" accept=".json,application/json" onChange={handleServiceAccountUpload} className="hidden" />
              </label>
            </div>
            <textarea
              rows={3}
              value={gws.serviceAccountJson}
              onChange={(e) => setGws((p) => ({ ...p, serviceAccountJson: e.target.value }))}
              placeholder='Paste Google Cloud Service Account JSON ({"type":"service_account","client_email":"...","private_key":"..."})'
              className="w-full p-2.5 rounded-xl font-mono text-[11px] bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
            />
          </div>

          {/* 4 Feature Toggle Switches */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {[
              { key: 'ssoEnabled', label: 'Google Workspace SSO Login', icon: KeyRound, desc: `Restricts login to @${gws.domain}` },
              { key: 'gmailEnabled', label: 'Gmail Outbound Sync', icon: Mail, desc: 'Send client & bank emails via Gmail API' },
              { key: 'calendarEnabled', label: 'Google Calendar Sync', icon: CalendarDays, desc: 'Sync valuations, FOL & RM meetings' },
              { key: 'directorySyncEnabled', label: 'Admin SDK Directory Sync', icon: Users, desc: `Pull @${gws.domain} seats into OS` },
            ].map((sw) => {
              const Icon = sw.icon;
              const checked = Boolean(gws[sw.key as keyof GoogleWorkspaceAdminConfig]);
              return (
                <label
                  key={sw.key}
                  className={`p-3 rounded-xl border flex items-start gap-2.5 cursor-pointer transition-colors ${
                    checked
                      ? 'border-[#0E6954] bg-[#0E6954]/8'
                      : 'border-[var(--bwos-border,rgba(7,14,26,0.12))] bg-[var(--bwos-surface-2,#F6F4EF)]'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) => setGws((p) => ({ ...p, [sw.key]: e.target.checked }))}
                    className="mt-0.5 accent-[#0E6954]"
                  />
                  <div className="min-w-0">
                    <div className="font-bold flex items-center gap-1">
                      <Icon className="w-3.5 h-3.5 text-[#0E6954] shrink-0" />
                      <span className="truncate">{sw.label}</span>
                    </div>
                    <div className="text-[10.5px] opacity-70 mt-0.5">{sw.desc}</div>
                  </div>
                </label>
              );
            })}
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap gap-2">
              <ActionButton
                variant="primary"
                size="sm"
                loading={savingGws}
                icon={<Save className="w-3.5 h-3.5" />}
                onClick={saveGoogleWorkspace}
                data-testid="gws-save-btn"
              >
                Save Configuration
              </ActionButton>
              <ActionButton
                variant="secondary"
                size="sm"
                loading={testingGws}
                icon={<ShieldCheck className="w-3.5 h-3.5" />}
                onClick={testGoogleWorkspace}
                data-testid="gws-test-btn"
              >
                Test Connection
              </ActionButton>
              <ActionButton
                variant="gold"
                size="sm"
                loading={syncingDir}
                icon={<Users className="w-3.5 h-3.5" />}
                onClick={syncWorkspaceDirectory}
                data-testid="gws-sync-dir-btn"
              >
                Sync Workspace Directory
              </ActionButton>
              {gws.gmailEnabled && (
                <ActionButton variant="secondary" size="sm" icon={<Mail className="w-3.5 h-3.5" />} onClick={triggerGmailTest}>
                  Gmail Test
                </ActionButton>
              )}
              {gws.calendarEnabled && (
                <ActionButton variant="secondary" size="sm" icon={<CalendarDays className="w-3.5 h-3.5" />} onClick={triggerCalendarTest}>
                  Calendar Sync Test
                </ActionButton>
              )}
            </div>
            {gws.lastSyncAt && (
              <span className="text-[11px] font-mono opacity-70 inline-flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#0E6954]" />
                Last sync: {gws.lastSyncAt.slice(0, 16).replace('T', ' ')} ({gws.syncedEmailsCount} synced)
              </span>
            )}
          </div>

          {gwsResult && (
            <div
              className={`p-3 rounded-xl border text-[11.5px] space-y-1 ${
                gwsResult.tone === 'ok'
                  ? 'bg-[#0E6954]/10 border-[#0E6954]/30'
                  : gwsResult.tone === 'warn'
                    ? 'bg-amber-500/10 border-amber-500/30'
                    : 'bg-[var(--bwos-surface-2,#F6F4EF)] border-[var(--bwos-border,rgba(7,14,26,0.14))]'
              }`}
            >
              <div className="font-bold">{gwsResult.title}</div>
              {gwsResult.lines.map((line, i) => (
                <div key={i} className="opacity-85">
                  {line}
                </div>
              ))}
            </div>
          )}
        </div>
      </SectionCard>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {sections.map((sec) => (
          <SectionCard
            key={sec.key}
            title={
              <span className="inline-flex items-center gap-2">
                <Webhook className="w-4 h-4 text-[#0E6954]" />
                {sec.title}
              </span>
            }
            actions={<StatusBadge status={sec.configured ? 'ACTIVE' : 'PENDING'} label={sec.configured ? 'Connected' : 'Ready'} />}
          >
            <p className="text-xs text-[var(--bwos-muted,#516075)] mb-3">{sec.summary}</p>
            <div className="space-y-2 mb-3 text-xs">
              {sec.fields.slice(0, 4).map((f) => (
                <div key={f.key} className="flex items-center justify-between gap-2">
                  <label className="w-40 truncate font-medium">{f.label}</label>
                  {f.type === 'bool' ? (
                    <input
                      type="checkbox"
                      checked={Boolean(settings[f.key])}
                      onChange={(e) => setSettings((prev) => ({ ...prev, [f.key]: e.target.checked }))}
                      className="accent-[#0E6954]"
                    />
                  ) : (
                    <input
                      type={f.type === 'password' ? 'password' : 'text'}
                      value={String(settings[f.key] ?? '')}
                      onChange={(e) => setSettings((prev) => ({ ...prev, [f.key]: e.target.value }))}
                      placeholder={f.placeholder || f.label}
                      className="flex-1 h-8 px-2.5 rounded-lg bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.12))]"
                    />
                  )}
                </div>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <ActionButton variant="primary" size="sm" icon={<Save className="w-3.5 h-3.5" />} onClick={() => saveSection(sec)}>
                Save
              </ActionButton>
              <ActionButton variant="secondary" size="sm" onClick={() => testIntegration(sec.key)}>
                Test Connection
              </ActionButton>
            </div>
          </SectionCard>
        ))}
      </div>
    </div>
  );
}
