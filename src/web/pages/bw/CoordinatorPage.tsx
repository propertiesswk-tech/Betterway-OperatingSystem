import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ChevronDown, ChevronUp, ClipboardCheck, Plus, RefreshCw, Users } from 'lucide-react';
import { PIPELINE_STAGES } from '@shared/mortgage/workflow';
import { getCaseLoginScope } from '@shared/bw-staff-access';
import { apiGet, apiPatch, apiPost } from '../../lib/api';
import { fmtMoney } from '../../lib/format';
import { useMeta } from '../../lib/meta';
import { useToast } from '../../lib/toast';
import { ActionButton, PageHeader, SectionCard, SkeletonRows, StatusBadge } from '../../ui/kit';

interface CaseLoginDoc {
  id: number;
  docKey: string;
  owner: 'MAIN' | 'CO_BORROWER' | 'PROPERTY';
  category: string;
  name: string;
  mandatory: boolean;
  status: 'pending' | 'uploaded' | 'verified' | 'rejected';
  fileName?: string;
}

interface CaseLoginItem {
  id: number;
  refId: string;
  pipelineStage: string;
  propertyDetails: {
    emirate?: string;
    community?: string;
    projectOrBuilding?: string;
    propertyValueAed?: number;
    requestedLoanAed?: number;
    preferredBanks?: string[];
  };
  mainApplicant: {
    fullName: string;
    phone: string;
    email?: string;
    employmentType?: string;
  };
  coBorrower?: {
    fullName?: string;
    relationshipToMain?: string;
  } | null;
  documents?: CaseLoginDoc[];
  bankLogins?: Array<{ bankName?: string; status?: string; bankPortalRef?: string }>;
}

export function CoordinatorPage() {
  const { user } = useMeta();
  const toast = useToast();
  const [searchParams] = useSearchParams();
  const [rows, setRows] = useState<CaseLoginItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState<number | null>(null);

  const [preferredRefId, setPreferredRefId] = useState(() => (searchParams.get('ref') || '').trim().toUpperCase());
  const [sourceLeadId, setSourceLeadId] = useState<number | null>(null);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('+971 50 555 0199');
  const [email, setEmail] = useState('');
  const [community, setCommunity] = useState('Dubai Hills Estate');
  const [propertyValueAed, setPropertyValueAed] = useState('2750000');
  const [requestedLoanAed, setRequestedLoanAed] = useState('2200000');
  const [preferredBank, setPreferredBank] = useState('Emirates NBD');
  const [includeCoBorrower, setIncludeCoBorrower] = useState(false);
  const [coName, setCoName] = useState('');
  const [coRelation, setCoRelation] = useState('Spouse');
  const [createdNotice, setCreatedNotice] = useState<string | null>(null);

  const scope = getCaseLoginScope(user);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiGet<{ ok?: boolean; caseLogins?: CaseLoginItem[] }>('/api/v1/case-logins');
      setRows(Array.isArray(res?.caseLogins) ? res.caseLogins : []);
    } catch (err) {
      toast.error(err);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const urlRef = (searchParams.get('ref') || '').trim().toUpperCase();
    if (!urlRef) return;
    setPreferredRefId(urlRef);
    apiGet<{
      found?: boolean;
      lead?: {
        id?: number;
        company?: string;
        phone?: string;
        email?: string;
        target_community?: string;
        property_value_aed?: number;
        est_value?: number;
      };
    }>(`/api/v1/permanent-ref/${encodeURIComponent(urlRef)}`)
      .then((res) => {
        if (!res?.found || !res.lead) return;
        if (res.lead.id) setSourceLeadId(res.lead.id);
        if (res.lead.company) setFullName(res.lead.company);
        if (res.lead.phone) setPhone(res.lead.phone);
        if (res.lead.email) setEmail(res.lead.email);
        if (res.lead.target_community) setCommunity(res.lead.target_community);
        if (res.lead.property_value_aed && Number(res.lead.property_value_aed) > 0) {
          setPropertyValueAed(String(Math.round(Number(res.lead.property_value_aed))));
        }
        if (res.lead.est_value && Number(res.lead.est_value) > 0) {
          setRequestedLoanAed(String(Math.round(Number(res.lead.est_value))));
        }
      })
      .catch(() => {});
  }, [searchParams]);

  async function createLogin(e: React.FormEvent) {
    e.preventDefault();
    if (!fullName.trim()) return;
    try {
      const res = await apiPost<{ ok?: boolean; caseLogin?: CaseLoginItem; tempPassword?: string }>('/api/v1/case-logins', {
        preferredRefId: preferredRefId.trim().toUpperCase() || undefined,
        sourceLeadId: sourceLeadId ?? undefined,
        propertyDetails: {
          emirate: 'Dubai',
          community: community.trim() || 'Dubai',
          propertyValueAed: Number(propertyValueAed) || 2500000,
          requestedLoanAed: Number(requestedLoanAed) || 2000000,
          preferredBanks: [preferredBank],
          tenureYears: 25,
          isFirstHome: true,
          isOffPlan: false,
        },
        mainApplicant: {
          fullName: fullName.trim(),
          phone: phone.trim(),
          email: email.trim() || undefined,
          residency: 'UAE Resident (Expat)',
          employmentType: 'Salaried',
        },
        coBorrower:
          includeCoBorrower && coName.trim()
            ? {
                fullName: coName.trim(),
                relationshipToMain: coRelation,
                employmentType: 'Salaried',
              }
            : null,
        pipelineStage: '05_SUBMIT',
      });
      setFullName('');
      setCoName('');
      setPreferredRefId('');
      setSourceLeadId(null);
      setCreatedNotice(
        `Created ${res?.caseLogin?.refId || 'Case Login'}${res?.tempPassword ? ` • Portal Temp Password: ${res.tempPassword}` : ''}`,
      );
      toast.success(`Case Login ${res?.caseLogin?.refId || ''} registered`);
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  async function advanceStage(row: CaseLoginItem, pipelineStage: string) {
    try {
      await apiPatch(`/api/v1/case-logins/${row.id}`, {
        pipelineStage,
        allowStageRollback: true,
      });
      toast.success(`${row.refId} updated to ${pipelineStage}`);
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  async function toggleDocStatus(row: CaseLoginItem, doc: CaseLoginDoc) {
    const next = doc.status === 'verified' ? 'pending' : 'verified';
    try {
      await apiPatch(`/api/v1/case-logins/${row.id}`, {
        documentUpdate: { docId: String(doc.id), status: next },
      });
      toast.success(`${doc.name} marked ${next}`);
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Coordinator Operations Desk"
        title="Case Logins & Bank Portal Tracker"
        subtitle="Role-scoped borrower + co-borrower applications, 18-doc dual checklist & Client Portal Ref IDs across 24 UAE lenders."
        badge={<StatusBadge status="ACTIVE" label={`Scope: ${String(scope).toUpperCase()}`} />}
        actions={
          <ActionButton variant="secondary" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={load}>
            Refresh
          </ActionButton>
        }
      />

      {createdNotice && (
        <div className="rounded-2xl border border-[#0E6954]/30 bg-[#0E6954]/10 p-3.5 text-xs font-mono flex items-center justify-between">
          <span>{createdNotice}</span>
          <button type="button" onClick={() => setCreatedNotice(null)} className="underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      <SectionCard title="Submit New Case Login (Main Applicant + Optional Co-Borrower)">
        <form onSubmit={createLogin} className="space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
            <input
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Main Applicant Full Name"
              className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
            />
            <input
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="UAE Mobile"
              className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
            />
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Applicant Email (optional)"
              className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
            />
            <select
              value={preferredBank}
              onChange={(e) => setPreferredBank(e.target.value)}
              className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
            >
              {['Emirates NBD', 'ADCB', 'DIB', 'Mashreq', 'FAB', 'HSBC', 'ADIB', 'RAKBank', 'CBD', 'Emirates Islamic'].map((b) => (
                <option key={b} value={b}>{b}</option>
              ))}
            </select>
            <input
              type="number"
              value={propertyValueAed}
              onChange={(e) => setPropertyValueAed(e.target.value)}
              placeholder="Property AED"
              className="h-10 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
            />
            <input
              type="number"
              value={requestedLoanAed}
              onChange={(e) => setRequestedLoanAed(e.target.value)}
              placeholder="Requested Loan AED"
              className="h-10 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <input
                value={preferredRefId}
                onChange={(e) => setPreferredRefId(e.target.value.toUpperCase())}
                placeholder="Permanent Ref # (BW-REF-…)"
                aria-label="Permanent Ref #"
                className="h-9 w-48 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
              <input
                value={community}
                onChange={(e) => setCommunity(e.target.value)}
                placeholder="Community / Project"
                className="h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
              <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold">
                <input
                  type="checkbox"
                  checked={includeCoBorrower}
                  onChange={(e) => setIncludeCoBorrower(e.target.checked)}
                  className="accent-[#0E6954]"
                />
                <Users className="w-3.5 h-3.5 text-[#0E6954]" />
                Joint Application (Add Co-Borrower)
              </label>
              {includeCoBorrower && (
                <>
                  <input
                    required
                    value={coName}
                    onChange={(e) => setCoName(e.target.value)}
                    placeholder="Co-Borrower Full Name"
                    className="h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  />
                  <input
                    value={coRelation}
                    onChange={(e) => setCoRelation(e.target.value)}
                    placeholder="Relationship"
                    className="h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  />
                </>
              )}
            </div>
            <ActionButton type="submit" variant="primary" icon={<Plus className="w-3.5 h-3.5" />}>
              Create Case Login
            </ActionButton>
          </div>
        </form>
      </SectionCard>

      <SectionCard
        title={
          <span className="inline-flex items-center gap-2">
            <ClipboardCheck className="w-4 h-4 text-[#0E6954]" />
            Active Case Logins ({rows.length})
          </span>
        }
      >
        {loading ? (
          <SkeletonRows rows={5} />
        ) : (
          <div className="space-y-3 text-xs">
            {rows.map((r) => {
              const isExpanded = expandedId === r.id;
              const docs = r.documents || [];
              const verifiedCount = docs.filter((d) => d.status === 'verified').length;
              return (
                <div
                  key={r.id}
                  className="p-3.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.08))] space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2 py-0.5 rounded bg-[#070E1A] text-[#D7B158] font-mono text-[10px] font-bold">
                          {r.refId}
                        </span>
                        <span className="font-bold text-sm">{r.mainApplicant?.fullName || 'Borrower'}</span>
                        {r.coBorrower?.fullName && (
                          <span className="text-[11px] opacity-80">+ {r.coBorrower.fullName}</span>
                        )}
                      </div>
                      <div className="text-[11px] opacity-75 mt-1">
                        {r.propertyDetails?.community || 'UAE'} • Value: {fmtMoney(r.propertyDetails?.propertyValueAed || 0)} •{' '}
                        Loan: <strong>{fmtMoney(r.propertyDetails?.requestedLoanAed || 0)}</strong> • Docs: {verifiedCount}/{docs.length}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge status={r.pipelineStage} />
                      <select
                        value={r.pipelineStage}
                        onChange={(e) => advanceStage(r, e.target.value)}
                        className="h-8 px-2 rounded-lg bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))] text-[11px]"
                      >
                        {PIPELINE_STAGES.map((st) => (
                          <option key={st.code} value={st.code}>
                            {st.shortLabel}
                          </option>
                        ))}
                      </select>
                      <ActionButton
                        variant="secondary"
                        size="sm"
                        icon={isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                        onClick={() => setExpandedId(isExpanded ? null : r.id)}
                      >
                        Checklist ({docs.length})
                      </ActionButton>
                    </div>
                  </div>

                  {isExpanded && docs.length > 0 && (
                    <div className="pt-2 border-t border-[var(--bwos-border,rgba(7,14,26,0.1))] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                      {docs.map((doc) => (
                        <button
                          key={doc.id}
                          type="button"
                          onClick={() => toggleDocStatus(r, doc)}
                          className="p-2 rounded-lg bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.08))] flex items-center justify-between gap-2 text-left cursor-pointer hover:border-[#0E6954]"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold truncate">{doc.name}</div>
                            <div className="text-[10px] opacity-65">
                              {doc.owner} • {doc.category}
                            </div>
                          </div>
                          <StatusBadge status={doc.status} />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </SectionCard>
    </div>
  );
}
