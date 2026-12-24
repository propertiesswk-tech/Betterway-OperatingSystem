import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Download,
  Eye,
  FileText,
  FolderLock,
  RefreshCw,
  Search,
  ShieldCheck,
  Upload,
  XCircle,
} from 'lucide-react';
import { CORE_DOCUMENT_CHECKLIST } from '@shared/mortgage/workflow';
import { apiGet, apiPatch, downloadAuthFile, uploadFile } from '../../lib/api';
import { fmtMoney } from '../../lib/format';
import { useMeta } from '../../lib/meta';
import { useToast } from '../../lib/toast';
import {
  AnimatedTabRail,
  CorporateActionButton,
  CorporatePageTransition,
  FormProgressStrip,
} from '../../components/motion/CorporatePrimitives21';
import { MetricTile, StatusPill } from '../../components/os/UiKit';
import { DocumentPreviewStudio, type StudioDocumentPayload } from '../../components/studio/DocumentPreviewStudio';
import { CaseDocPreviewModal, type PreviewDocTarget } from '../../components/vault/CaseDocPreviewModal';
import { PageHeader, SectionCard, SkeletonRows, StatusBadge } from '../../ui/kit';
import type { CaseLoginDoc, CaseLoginItem } from './CoordinatorPage';
import { documentOwnerLabel, documentOwnerTabs } from '../../lib/applicants';
import { isLiveReload, useLiveReload } from '../../lib/live';
import { usePaged } from '../../components/paging';
import { useWhose, WhoseChips } from '../../components/staff/whose';
import { getCaseLoginScope } from '@shared/bw-staff-access';

function getRecencyLabel(docName: string): string {
  const lower = docName.toLowerCase();
  const matched = CORE_DOCUMENT_CHECKLIST.find(
    (c) => c.name.toLowerCase() === lower || lower.includes(c.name.toLowerCase().slice(0, 14)),
  );
  const days =
    matched?.recencyDays ??
    (lower.includes('salary') || lower.includes('payslip') || lower.includes('bank statement') || lower.includes('aecb')
      ? 30
      : lower.includes('vat') || lower.includes('mou') || lower.includes('form f')
        ? 90
        : 365);
  return days <= 30 ? 'Recency <= 30d' : days <= 90 ? `Recency <= ${days}d` : 'Valid Copy';
}

export function ClientVaultPage() {
  const { user } = useMeta();
  const whose = useWhose(getCaseLoginScope(user) !== 'CREATOR_ONLY');
  const { holders } = whose;
  const toast = useToast();
  const [cases, setCases] = useState<CaseLoginItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [search, setSearch] = useState('');
  const [completionFilter, setCompletionFilter] = useState<'all' | 'incomplete' | 'ready'>('all');
  const [selectedCaseId, setSelectedCaseId] = useState<string | null>(null);
  /** 'all', or the document owner to show: main_applicant, co_borrower (co-applicant 1), co_borrower_2…, property. */
  const [ownerTab, setOwnerTab] = useState<string>('all');
  const [rejectReasonMap, setRejectReasonMap] = useState<Record<string, string>>({});
  const [rejectingDocId, setRejectingDocId] = useState<string | null>(null);

  const [previewTarget, setPreviewTarget] = useState<PreviewDocTarget | null>(null);
  const [studioDoc, setStudioDoc] = useState<StudioDocumentPayload | null>(null);

  const loadCases = useCallback(async () => {
    if (!isLiveReload()) setLoading(true);
    try {
      const res = await apiGet<{ ok?: boolean; caseLogins?: CaseLoginItem[] }>('/api/v1/case-logins?limit=500');
      const list = Array.isArray(res?.caseLogins) ? res.caseLogins : [];
      setCases(list);
      setSelectedCaseId((prev) => (prev && list.some((c) => String(c.id) === String(prev)) ? prev : list[0]?.id ?? null));
    } catch (err) {
      toast.error(err);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadCases();
  }, [loadCases]);
  useLiveReload(loadCases, ['cases', 'files']);

  const enrichedCases = useMemo(() => {
    return cases.map((c) => {
      const docs = c.documents || [];
      const mandatory = docs.filter((d) => d.mandatory);
      const mandatoryVerified = mandatory.filter((d) => d.status === 'verified').length;
      const pct = mandatory.length > 0 ? Math.round((mandatoryVerified / mandatory.length) * 100) : 100;
      const uploadedPendingReview = docs.filter((d) => d.status === 'uploaded').length;
      const rejectedCount = docs.filter((d) => d.status === 'rejected').length;
      return {
        ...c,
        docsCount: docs.length,
        mandatoryCount: mandatory.length,
        mandatoryVerified,
        completionPct: pct,
        uploadedPendingReview,
        rejectedCount,
      };
    });
  }, [cases]);

  const filteredCases = useMemo(() => {
    const q = search.trim().toLowerCase();
    const people = holders === null ? null : new Set(holders.split(','));
    return enrichedCases.filter((c) => {
      if (people && !people.has(String(c.createdByUserId)) && !people.has(String(c.coordinatorUserId))) return false;
      if (completionFilter === 'incomplete' && c.completionPct >= 100) return false;
      if (completionFilter === 'ready' && c.completionPct < 100) return false;
      if (!q) return true;
      return (
        c.refId.toLowerCase().includes(q) ||
        (c.mainApplicant?.fullName || '').toLowerCase().includes(q) ||
        (c.createdByName || '').toLowerCase().includes(q) ||
        (c.propertyDetails?.community || '').toLowerCase().includes(q)
      );
    });
  }, [enrichedCases, search, completionFilter, holders]);

  const activeCase = useMemo(
    () => enrichedCases.find((c) => String(c.id) === String(selectedCaseId)) || filteredCases[0] || null,
    [enrichedCases, selectedCaseId, filteredCases],
  );

  const activeDocs = activeCase?.documents || [];
  const ownerTabs = documentOwnerTabs(activeDocs);
  const shownOwner = ownerTabs.some((t) => t.owner === ownerTab) ? ownerTab : 'all';
  const visibleDocs = activeDocs.filter((d) => shownOwner === 'all' || d.owner === shownOwner);

  const totalMandatoryVerified = enrichedCases.reduce((s, c) => s + c.mandatoryVerified, 0);
  const totalPendingReview = enrichedCases.reduce((s, c) => s + c.uploadedPendingReview, 0);
  const totalRejected = enrichedCases.reduce((s, c) => s + c.rejectedCount, 0);

  async function handleUpload(caseItem: CaseLoginItem, doc: CaseLoginDoc, file: File) {
    setBusy(true);
    try {
      await uploadFile(`/api/v1/case-logins/${caseItem.id}/documents`, file, { docId: String(doc.id) });
      toast.success(`Uploaded ${file.name} -> ${doc.name}`);
      await loadCases();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  async function handleVerify(caseItem: CaseLoginItem, doc: CaseLoginDoc) {
    setBusy(true);
    try {
      await apiPatch(`/api/v1/case-logins/${caseItem.id}`, {
        documentUpdate: { docId: String(doc.id), status: 'verified' },
      });
      toast.success(`Verified ${doc.name}`);
      await loadCases();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  async function handleReject(caseItem: CaseLoginItem, doc: CaseLoginDoc) {
    const reason = (rejectReasonMap[doc.id] || '').trim() || 'Document expired or unclear — please re-upload';
    setBusy(true);
    try {
      await apiPatch(`/api/v1/case-logins/${caseItem.id}`, {
        documentUpdate: { docId: String(doc.id), status: 'rejected', notes: reason },
      });
      setRejectingDocId(null);
      toast.success(`Rejected ${doc.name} with compliance note`);
      await loadCases();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  function exportVaultComplianceSheet() {
    if (!activeCase) return;
    setStudioDoc({
      title: `Client document check: ${activeCase.mainApplicant?.fullName || 'Client'}`,
      docCategory: 'CLIENT DOCUMENT VAULT COMPLIANCE',
      referenceCode: activeCase.refId,
      clientName: activeCase.mainApplicant?.fullName,
      advisorName: activeCase.createdByName || user?.name || 'Betterway Compliance Desk',
      advisorEmail: user?.email || 'info@betterwaymortgages.ae',
      executiveSummary: `CBUAE Document Vault compliance audit for ${activeCase.refId}. Mandatory completion: ${activeCase.mandatoryVerified}/${activeCase.mandatoryCount} (${activeCase.completionPct}%).`,
      metrics: [
        { label: 'Completion', value: `${activeCase.completionPct}%`, hint: `${activeCase.mandatoryVerified}/${activeCase.mandatoryCount} mandatory` },
        { label: 'Total Docs', value: String(activeDocs.length), hint: 'Main / Co / Property' },
        { label: 'Pending Review', value: String(activeCase.uploadedPendingReview), hint: 'Uploaded awaiting verify' },
        { label: 'Rejected', value: String(activeCase.rejectedCount), hint: 'Requires re-upload' },
      ],
      sections: [
        {
          id: 'vault-table',
          title: 'Complete CBUAE Document Checklist & Recency Compliance',
          type: 'table',
          headers: ['Owner', 'Category', 'Document', 'Recency Rule', 'Status', 'File / Notes'],
          rows: activeDocs.map((d) => [
            documentOwnerLabel(d.owner, activeCase),
            d.category,
            d.name,
            getRecencyLabel(d.name),
            d.status.toUpperCase(),
            [d.fileName, d.notes].filter(Boolean).join(' — ') || '—',
          ]),
        },
      ],
      csvExport: {
        filename: `Betterway-Client-Vault-${activeCase.refId}.csv`,
        headers: ['Ref', 'Owner', 'Category', 'Document', 'Mandatory', 'Recency', 'Status', 'FileName', 'Notes'],
        rows: activeDocs.map((d) => [
          activeCase.refId,
          documentOwnerLabel(d.owner, activeCase),
          d.category,
          d.name,
          d.mandatory ? 'Yes' : 'No',
          getRecencyLabel(d.name),
          d.status,
          d.fileName || '',
          d.notes || '',
        ]),
      },
    });
  }
  const filteredCasesPage = usePaged(filteredCases, { size: 20, key: `${completionFilter}|${search}|${whose.whose}`, open: selectedCaseId });

  return (
    <CorporatePageTransition className="space-y-5">
      <PageHeader
        eyebrow="Leads & Cases"
        title="Client Documents"
        subtitle="Client documents in one place: what is missing, what is out of date and what is approved."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {activeCase && (
              <CorporateActionButton
                variant="obsidian"
                size="sm"
                icon={<FileText className="w-3.5 h-3.5" />}
                onClick={exportVaultComplianceSheet}
              >
                Download the check list
              </CorporateActionButton>
            )}
            <CorporateActionButton variant="secondary" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={loadCases}>
              Refresh
            </CorporateActionButton>
          </div>
        }
      />

      {/* Top KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <MetricTile label="Cases with papers" value={cases.length} hint="Open folders" tone="navy" />
        <MetricTile label="Required papers checked" value={totalMandatoryVerified} hint="Checked papers" tone="emerald" />
        <MetricTile label="Waiting for a check" value={totalPendingReview} hint="Uploaded, not checked yet" tone="gold" />
        <MetricTile label="Rejected" value={totalRejected} hint="Needs a new file" tone={totalRejected > 0 ? 'red' : 'default'} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left Searchable Case Selector */}
        <SectionCard title="Case Folders (BW-REF)" className="lg:col-span-4">
          <div className="space-y-2.5 mb-3 text-xs">
            <WhoseChips state={whose} what="cases" />
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search BW-REF, client, advisor…"
                className="w-full h-9 pl-8 pr-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
            </div>
            <div className="flex gap-1.5">
              {(
                [
                  ['all', 'All'],
                  ['incomplete', '< 100%'],
                  ['ready', '100% Ready'],
                ] as const
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setCompletionFilter(k)}
                  className={`flex-1 py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                    completionFilter === k ? 'bg-[#0E6954] text-white border-[#0E6954]' : 'bg-[var(--bwos-surface-2,#F6F4EF)] border-black/10'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <SkeletonRows rows={5} />
          ) : filteredCases.length === 0 ? (
            <div className="p-6 text-center text-xs opacity-70">No cases match your filter.</div>
          ) : (
            <>
              <div className="space-y-2 max-h-[38rem] overflow-y-auto pr-1 text-xs">
                {filteredCasesPage.rows.map((c) => {
                  const isSel = activeCase && String(c.id) === String(activeCase.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setSelectedCaseId(String(c.id))}
                      className={`w-full text-left p-3 rounded-xl border transition cursor-pointer space-y-1.5 ${
                        isSel
                          ? 'bg-[#070E1A] text-white border-[#D7B158]'
                          : 'bg-[var(--bwos-surface-2,#F6F4EF)] border-[var(--bwos-border,rgba(7,14,26,0.08))] hover:border-[#0E6954]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded bg-[#D7B158]/20 text-[#8A6518] dark:text-[#D7B158]">
                          {c.refId}
                        </span>
                        <span className="font-mono font-bold text-[11px]">{c.completionPct}%</span>
                      </div>
                      <div className="font-bold text-sm truncate">{c.mainApplicant?.fullName || 'Borrower'}</div>
                      <div className="text-[10.5px] opacity-75 truncate">
                        {c.createdByName || 'Advisor'} · {c.propertyDetails?.community || 'Dubai'}
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-white/15 overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-[#0E6954] to-[#D7B158]"
                          style={{ width: `${c.completionPct}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
              {filteredCasesPage.pager}
            </>
          )}
        </SectionCard>

        {/* Right CBUAE Document Compliance Workspace */}
        <SectionCard
          className="lg:col-span-8"
          title={
            activeCase ? (
              <div className="flex flex-wrap items-center gap-2">
                <FolderLock className="w-4 h-4 text-[#0E6954]" />
                <span className="font-mono text-xs px-2 py-0.5 rounded bg-[#070E1A] text-[#D7B158]">{activeCase.refId}</span>
                <span>{activeCase.mainApplicant?.fullName}</span>
              </div>
            ) : (
              'Select a Case Folder'
            )
          }
          subtitle={
            activeCase
              ? `${activeCase.propertyDetails?.community || 'Dubai'} · Requested Loan ${fmtMoney(activeCase.propertyDetails?.requestedLoanAed || 0)} · Advisor: ${activeCase.createdByName || 'Desk'}`
              : 'Pick a borrower folder on the left to manage its 18-document CBUAE compliance vault.'
          }
        >
          {!activeCase ? (
            <div className="p-8 text-center text-xs opacity-70">No case chosen. Open a case in Mortgage Applications first.</div>
          ) : (
            <div className="space-y-4">
              <FormProgressStrip
                completed={activeCase.mandatoryVerified}
                total={Math.max(1, activeCase.mandatoryCount)}
                label="Required papers checked"
              />

              <AnimatedTabRail
                layoutIdPrefix="client-vault-owner-tabs"
                value={shownOwner}
                onChange={setOwnerTab}
                tabs={[
                  { id: 'all', label: 'All papers', count: activeDocs.length },
                  ...ownerTabs.map((t) => ({ id: t.owner, label: t.label, count: t.count })),
                ]}
              />

              {visibleDocs.length === 0 ? (
                <div className="p-6 text-center text-xs opacity-70 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                  No documents in this category.
                </div>
              ) : (
                <div className="space-y-2.5 text-xs">
                  {visibleDocs.map((doc) => {
                    const fileUrl = `/api/v1/case-logins/${encodeURIComponent(activeCase.id)}/documents/${encodeURIComponent(doc.id)}/file`;
                    const isRejecting = rejectingDocId === doc.id;
                    return (
                      <div
                        key={doc.id}
                        className="p-3.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.08))] space-y-2"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-bold text-sm">{doc.name}</span>
                              {doc.mandatory ? (
                                <StatusPill label="Mandatory" tone="gold" />
                              ) : (
                                <StatusPill label="Optional" tone="slate" />
                              )}
                              <span className="inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded-full bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.12))]">
                                <Clock className="w-2.5 h-2.5 text-[#0E6954]" /> {getRecencyLabel(doc.name)}
                              </span>
                            </div>
                            <div className="text-[11px] opacity-75 mt-1">
                              {documentOwnerLabel(doc.owner, activeCase)} · {doc.category}
                              {doc.fileName ? ` · Uploaded: ${doc.fileName}` : ' · No file uploaded yet'}
                              {doc.uploadedAt ? ` (${String(doc.uploadedAt).slice(0, 10)})` : ''}
                            </div>
                            {doc.notes && (
                              <div className="mt-1 text-[11px] font-medium text-rose-700 bg-rose-50 px-2.5 py-1 rounded-lg border border-rose-200 inline-block">
                                Note: {doc.notes}
                              </div>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <StatusBadge status={doc.status} />
                            <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-black/15 font-semibold cursor-pointer hover:border-[#0E6954]">
                              <Upload className="w-3.5 h-3.5 text-[#0E6954]" /> Upload
                              <input
                                type="file"
                                className="hidden"
                                aria-label={`Upload ${doc.name} for ${documentOwnerLabel(doc.owner, activeCase)}`}
                                disabled={busy}
                                onChange={(ev) => {
                                  const f = ev.target.files?.[0];
                                  if (f) handleUpload(activeCase, doc, f);
                                  ev.target.value = '';
                                }}
                              />
                            </label>
                            {doc.hasFile && (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPreviewTarget({
                                      caseId: activeCase.id,
                                      docId: doc.id,
                                      docName: doc.name,
                                      fileName: doc.fileName,
                                      mimeType: doc.mimeType,
                                    })
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-black/15 font-semibold cursor-pointer hover:border-[#0E6954]"
                                >
                                  <Eye className="w-3.5 h-3.5" /> Preview
                                </button>
                                <button
                                  type="button"
                                  onClick={() => downloadAuthFile(fileUrl, doc.fileName || 'document.pdf').catch((e) => toast.error(e))}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-black/15 font-semibold cursor-pointer"
                                  title="Download file"
                                >
                                  <Download className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleVerify(activeCase, doc)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0E6954] text-white font-semibold cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" /> Verify
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => setRejectingDocId(isRejecting ? null : doc.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-600 text-white font-semibold cursor-pointer"
                            >
                              <XCircle className="w-3.5 h-3.5" /> Reject
                            </button>
                          </div>
                        </div>

                        {isRejecting && (
                          <div className="pt-2 border-t border-black/10 flex flex-wrap items-center gap-2">
                            <input
                              value={rejectReasonMap[doc.id] || ''}
                              onChange={(e) => setRejectReasonMap((prev) => ({ ...prev, [doc.id]: e.target.value }))}
                              placeholder="Enter rejection reason (e.g. Salary cert older than 30 days)…"
                              className="flex-1 min-w-[200px] h-8 px-2.5 rounded-lg bg-white border"
                            />
                            <CorporateActionButton
                              variant="secondary"
                              size="sm"
                              loading={busy}
                              onClick={() => handleReject(activeCase, doc)}
                            >
                              Confirm Rejection
                            </CorporateActionButton>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </SectionCard>
      </div>

      <CaseDocPreviewModal target={previewTarget} onClose={() => setPreviewTarget(null)} />
      <DocumentPreviewStudio
        open={Boolean(studioDoc)}
        onClose={() => setStudioDoc(null)}
        document={studioDoc}
        onToast={(msg) => toast.success(msg)}
      />
    </CorporatePageTransition>
  );
}
