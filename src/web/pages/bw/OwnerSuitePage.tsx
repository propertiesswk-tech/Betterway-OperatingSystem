import React, { useCallback, useEffect, useState } from 'react';
import { Briefcase, Crown, Lock, Plus, ShieldCheck } from 'lucide-react';
import { apiGet, apiPost } from '../../lib/api';
import { fmtDateTime, fmtMoney } from '../../lib/format';
import { useMeta } from '../../lib/meta';
import { useToast } from '../../lib/toast';
import { getOwnerSuiteTitle } from '@shared/bw-staff-access';
import { ActionButton, PageHeader, SectionCard, StatusBadge, TabsBar } from '../../ui/kit';
import { OwnerDecisionList } from '../../components/OwnerDecisionList';
import { fetchPendingDecisions, type OwnerDecisionItem } from '../../lib/ownerDecisions';

export function OwnerSuitePage() {
  const { user } = useMeta();
  const toast = useToast();
  const [tab, setTab] = useState<'privacy' | 'seals' | 'dossiers' | 'quorum'>('privacy');
  const [privacyRows, setPrivacyRows] = useState<Array<Record<string, unknown>>>([]);
  const [seals, setSeals] = useState<Array<Record<string, unknown>>>([]);
  const [dossiers, setDossiers] = useState<Array<Record<string, unknown>>>([]);
  const [decisions, setDecisions] = useState<OwnerDecisionItem[]>([]);

  const [clientName, setClientName] = useState('');
  const [propertyLabel, setPropertyLabel] = useState('');
  const [sealTitle, setSealTitle] = useState('');
  const [dossierTitle, setDossierTitle] = useState('');

  const loadAll = useCallback(async () => {
    const [priv, sl, dos, dec] = await Promise.all([
      apiGet<{ items?: Array<Record<string, unknown>>; rows?: Array<Record<string, unknown>> }>('/api/privacy-fast-track').catch(() => null),
      apiGet<{ seals?: Array<Record<string, unknown>>; rows?: Array<Record<string, unknown>> }>('/api/seal-approvals').catch(() => null),
      apiGet<{ dossiers?: Array<Record<string, unknown>>; rows?: Array<Record<string, unknown>> }>('/api/owner-suite/closing-dossiers').catch(() => null),
      fetchPendingDecisions().catch(() => null),
    ]);
    if (priv) setPrivacyRows(priv.items || priv.rows || []);
    if (sl) setSeals(sl.seals || sl.rows || []);
    if (dos) setDossiers(dos.dossiers || dos.rows || []);
    if (dec) setDecisions(dec.decisions || []);
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function addPrivacy(e: React.FormEvent) {
    e.preventDefault();
    if (!clientName.trim()) return;
    try {
      await apiPost('/api/privacy-fast-track', {
        client_name: clientName.trim(),
        property_label: propertyLabel.trim() || 'Private Dubai Acquisition',
        private: true,
      });
      setClientName('');
      setPropertyLabel('');
      toast.success('VIP Privacy Fast-Track file opened');
      loadAll();
    } catch (err) {
      toast.error(err);
    }
  }

  async function requestSeal(e: React.FormEvent) {
    e.preventDefault();
    if (!sealTitle.trim()) return;
    try {
      await apiPost('/api/seal-approvals', { title: sealTitle.trim(), document_type: 'BANK_UNDERTAKING' });
      setSealTitle('');
      toast.success('Company seal request logged');
      loadAll();
    } catch (err) {
      toast.error(err);
    }
  }

  async function createDossier(e: React.FormEvent) {
    e.preventDefault();
    if (!dossierTitle.trim()) return;
    try {
      await apiPost('/api/owner-suite/closing-dossiers', { title: dossierTitle.trim(), status: 'OPEN' });
      setDossierTitle('');
      toast.success('Closing dossier created');
      loadAll();
    } catch (err) {
      toast.error(err);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Co-Owner Executive Vault"
        title={getOwnerSuiteTitle(user)}
        subtitle="VIP Privacy Fast-Track deals, Official Company Seal registry, Closing Cheque Dossiers & Dual Quorum."
        badge={<Crown className="w-5 h-5 text-[#D7B158]" />}
      />

      <TabsBar
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'privacy', label: 'Privacy Fast-Track', count: privacyRows.length },
          { id: 'seals', label: 'Company Seals', count: seals.length },
          { id: 'dossiers', label: 'Closing Dossiers', count: dossiers.length },
          { id: 'quorum', label: '2-of-2 Quorum', count: decisions.length },
        ]}
      />

      {tab === 'privacy' && (
        <SectionCard title="Confidential HNW Privacy Fast-Track" subtitle="Restricted visibility cases known solely to Co-Owners">
          <form onSubmit={addPrivacy} className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
            <input
              required
              value={clientName}
              onChange={(e) => setClientName(e.target.value)}
              placeholder="VIP Client Name / Codename"
              className="h-10 px-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
            />
            <input
              value={propertyLabel}
              onChange={(e) => setPropertyLabel(e.target.value)}
              placeholder="Property / Emirate"
              className="h-10 px-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
            />
            <ActionButton type="submit" variant="primary" icon={<Lock className="w-3.5 h-3.5" />}>
              Create Private File
            </ActionButton>
          </form>
          <div className="space-y-2 text-xs">
            {privacyRows.map((p, i) => (
              <div key={String(p.id || i)} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex items-center justify-between">
                <div>
                  <div className="font-bold">{String(p.client_name || p.title)}</div>
                  <div className="text-[11px] opacity-75">{String(p.property_label || 'Confidential')}</div>
                </div>
                <StatusBadge status={p.status || 'ACTIVE'} />
              </div>
            ))}
          </div>
        </SectionCard>
      )}

      {tab === 'seals' && (
        <SectionCard title="Official Corporate Seal Registry" subtitle="Track Betterway corporate stamp issuances across bank undertakings">
          <form onSubmit={requestSeal} className="flex gap-2 mb-4">
            <input
              required
              value={sealTitle}
              onChange={(e) => setSealTitle(e.target.value)}
              placeholder="Document / Bank Undertaking requiring Company Seal…"
              className="flex-1 h-10 px-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
            />
            <ActionButton type="submit" variant="gold" icon={<ShieldCheck className="w-3.5 h-3.5" />}>
              Log Seal
            </ActionButton>
          </form>
          <div className="space-y-2 text-xs">
            {seals.map((s, i) => (
              <div key={String(s.id || i)} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex items-center justify-between">
                <div>
                  <div className="font-bold">{String(s.title || s.document_type || 'Seal Request')}</div>
                  <div className="text-[11px] opacity-70">{fmtDateTime(s.created_at)}</div>
                </div>
                <StatusBadge status={s.status || 'PENDING'} />
              </div>
            ))}
          </div>
        </SectionCard>
      )}

      {tab === 'dossiers' && (
        <SectionCard title="Trustee & Manager's Cheque Closing Dossiers">
          <form onSubmit={createDossier} className="flex gap-2 mb-4">
            <input
              required
              value={dossierTitle}
              onChange={(e) => setDossierTitle(e.target.value)}
              placeholder="Closing Dossier Title (e.g. Downtown Villa DLD Transfer)…"
              className="flex-1 h-10 px-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
            />
            <ActionButton type="submit" variant="primary" icon={<Plus className="w-3.5 h-3.5" />}>
              Open Dossier
            </ActionButton>
          </form>
          <div className="space-y-2 text-xs">
            {dossiers.map((d, i) => (
              <div key={String(d.id || i)} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <Briefcase className="w-4 h-4 text-[#0E6954]" />
                  <div>
                    <div className="font-bold">{String(d.title || 'Dossier')}</div>
                    {Boolean(d.total_aed) && <div className="text-[11px] font-mono">{fmtMoney(d.total_aed)}</div>}
                  </div>
                </div>
                <StatusBadge status={d.status || 'OPEN'} />
              </div>
            ))}
          </div>
        </SectionCard>
      )}

      {tab === 'quorum' && (
        <SectionCard title="Co-Owner Governance Queue">
          <OwnerDecisionList decisions={decisions} onDecided={loadAll} />
        </SectionCard>
      )}
    </div>
  );
}
