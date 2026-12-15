import React, { useEffect, useState } from 'react';
import { RefreshCw, Save, Webhook } from 'lucide-react';
import { apiGet, apiPost, apiPut } from '../lib/api';
import { useToast } from '../lib/toast';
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

export function IntegrationsPage() {
  const toast = useToast();
  const [sections, setSections] = useState<ConnectorSection[]>([]);
  const [settings, setSettings] = useState<Record<string, unknown>>({});

  async function load() {
    try {
      const [intRes, setRes] = await Promise.all([
        apiGet<{ sections?: ConnectorSection[] }>('/api/admin/integrations'),
        apiGet<{ settings?: Record<string, unknown> }>('/api/admin/settings').catch(() => null),
      ]);
      setSections(Array.isArray(intRes?.sections) ? intRes.sections : []);
      if (setRes?.settings) setSettings(setRes.settings);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    load();
  }, []);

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

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Connectivity"
        title="Integrations & Bank Mail Webhooks"
        subtitle="Cloud PBX, WhatsApp Cloud API, Bank RM Mail Webhook, SMTP & Meta Lead Ads."
        actions={
          <ActionButton variant="secondary" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={load}>
            Refresh Status
          </ActionButton>
        }
      />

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
