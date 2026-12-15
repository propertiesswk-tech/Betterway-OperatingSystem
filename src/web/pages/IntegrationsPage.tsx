import React, { useEffect, useState } from 'react';
import { RefreshCw, Webhook } from 'lucide-react';
import { apiGet, apiPost } from '../lib/api';
import { useToast } from '../lib/toast';
import { ActionButton, PageHeader, SectionCard, StatusBadge } from '../ui/kit';

export function IntegrationsPage() {
  const toast = useToast();
  const [items, setItems] = useState<Array<{ key: string; name: string; configured: boolean; status?: string; detail?: string }>>([]);

  async function load() {
    try {
      const res = await apiGet<{ integrations?: Array<{ key: string; name: string; configured: boolean; status?: string; detail?: string }> }>(
        '/api/admin/integrations',
      );
      setItems(Array.isArray(res?.integrations) ? res.integrations : []);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function testIntegration(key: string) {
    try {
      const res = await apiPost<{ ok?: boolean; message?: string }>('/api/admin/integrations/test', { key });
      toast.success(res?.message || `${key} check completed`);
    } catch (err) {
      toast.error(err);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Connectivity"
        title="Integrations & Bank Mail Webhooks"
        subtitle="Cloud PBX, WhatsApp Cloud API, Bank RM Mail Webhook, SMTP & CBUAE EIBOR feeds."
        actions={
          <ActionButton variant="secondary" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={load}>
            Refresh Status
          </ActionButton>
        }
      />

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {items.map((item) => (
          <SectionCard
            key={item.key}
            title={
              <span className="inline-flex items-center gap-2">
                <Webhook className="w-4 h-4 text-[#0E6954]" />
                {item.name}
              </span>
            }
            actions={<StatusBadge status={item.configured ? 'ACTIVE' : 'PENDING'} label={item.configured ? 'Connected' : 'Ready'} />}
          >
            <p className="text-xs text-[var(--bwos-muted,#5E6B7B)] mb-3">
              {item.detail || 'Configured via Betterway OS environment or DIFC gateway.'}
            </p>
            <ActionButton variant="secondary" size="sm" onClick={() => testIntegration(item.key)}>
              Test Connection
            </ActionButton>
          </SectionCard>
        ))}
      </div>
    </div>
  );
}
