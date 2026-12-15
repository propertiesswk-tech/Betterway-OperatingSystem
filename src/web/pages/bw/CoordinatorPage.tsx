import React, { useCallback, useEffect, useState } from 'react';
import { ClipboardCheck, Plus, RefreshCw } from 'lucide-react';
import { apiGet, apiPatch, apiPost } from '../../lib/api';
import { fmtDate, fmtMoney } from '../../lib/format';
import { useMeta } from '../../lib/meta';
import { useToast } from '../../lib/toast';
import { getCaseLoginScope } from '@shared/bw-staff-access';
import { ActionButton, PageHeader, SectionCard, SkeletonRows, StatusBadge } from '../../ui/kit';

export function CoordinatorPage() {
  const { user } = useMeta();
  const toast = useToast();
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);
  const [clientName, setClientName] = useState('');
  const [bankName, setBankName] = useState('Emirates NBD');
  const [loanAed, setLoanAed] = useState('2200000');

  const scope = getCaseLoginScope(user);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiGet<{ logins?: Array<Record<string, unknown>>; rows?: Array<Record<string, unknown>>; items?: Array<Record<string, unknown>> }>(
        '/api/v1/case-logins',
      );
      setRows(res?.logins || res?.rows || res?.items || []);
    } catch (err) {
      toast.error(err);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  async function createLogin(e: React.FormEvent) {
    e.preventDefault();
    if (!clientName.trim()) return;
    try {
      await apiPost('/api/v1/case-logins', {
        client_name: clientName.trim(),
        bank_name: bankName,
        loan_amount_aed: Number(loanAed) || 0,
        stage: 'PRE_APPROVAL',
      });
      setClientName('');
      toast.success('Bank case login registered');
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  async function advanceStage(row: Record<string, unknown>, stage: string) {
    try {
      await apiPatch(`/api/v1/case-logins/${encodeURIComponent(String(row.id))}`, { stage });
      toast.success(`Updated to ${stage.replace(/_/g, ' ')}`);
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
        subtitle="Role-scoped coordinator and advisor submissions across 24 UAE mortgage banks."
        badge={<StatusBadge status="ACTIVE" label={`Scope: ${String(scope).toUpperCase()}`} />}
        actions={
          <ActionButton variant="secondary" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={load}>
            Refresh
          </ActionButton>
        }
      />

      <SectionCard title="Submit New Bank Case Login">
        <form onSubmit={createLogin} className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
          <input
            required
            value={clientName}
            onChange={(e) => setClientName(e.target.value)}
            placeholder="Borrower Full Name"
            className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
          />
          <select
            value={bankName}
            onChange={(e) => setBankName(e.target.value)}
            className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
          >
            {['Emirates NBD', 'ADCB', 'DIB', 'Mashreq', 'FAB', 'HSBC', 'ADIB', 'RAKBank', 'CBD', 'Emirates Islamic'].map((b) => (
              <option key={b} value={b}>{b}</option>
            ))}
          </select>
          <input
            type="number"
            value={loanAed}
            onChange={(e) => setLoanAed(e.target.value)}
            placeholder="Loan AED"
            className="h-10 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
          />
          <ActionButton type="submit" variant="primary" icon={<Plus className="w-3.5 h-3.5" />}>
            Create Case Login
          </ActionButton>
        </form>
      </SectionCard>

      <SectionCard
        title={
          <span className="inline-flex items-center gap-2">
            <ClipboardCheck className="w-4 h-4 text-[#0E6954]" />
            Active Bank Submissions ({rows.length})
          </span>
        }
      >
        {loading ? (
          <SkeletonRows rows={5} />
        ) : (
          <div className="space-y-2 text-xs">
            {rows.map((r, i) => (
              <div
                key={String(r.id || i)}
                className="p-3.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="font-bold">
                    {String(r.client_name || r.borrower_name || 'Application')} —{' '}
                    <span className="text-[#0E6954] dark:text-[#D7B158]">{String(r.bank_name || 'UAE Lender')}</span>
                  </div>
                  <div className="text-[11px] opacity-75">
                    Ref: {String(r.bank_ref || r.reference_no || r.id || 'Pending')} • Loan: {fmtMoney(r.loan_amount_aed || 0)}
                    {Boolean(r.fol_expiry_date) && ` • FOL Exp: ${fmtDate(r.fol_expiry_date)}`}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={r.stage || r.status || 'PRE_APPROVAL'} />
                  <select
                    value={String(r.stage || 'PRE_APPROVAL')}
                    onChange={(e) => advanceStage(r, e.target.value)}
                    className="h-8 px-2 rounded-lg bg-white dark:bg-[#0C1524] border border-[var(--bwos-border,rgba(7,14,26,0.14))] text-[11px]"
                  >
                    <option value="PRE_APPROVAL">Pre-Approval</option>
                    <option value="PROPERTY_VALUATION">Property Valuation</option>
                    <option value="FOL_PROCESSING">FOL Processing</option>
                    <option value="BANK_SIGNING">Bank Signing</option>
                    <option value="DLD_TRANSFER">DLD Transfer</option>
                    <option value="DISBURSED">Disbursed</option>
                  </select>
                </div>
              </div>
            ))}
          </div>
        )}
      </SectionCard>
    </div>
  );
}
