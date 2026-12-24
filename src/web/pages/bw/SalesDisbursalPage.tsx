import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Landmark, Plus, RefreshCw, TrendingUp } from 'lucide-react';
import { apiGet } from '../../lib/api';
import { useMeta } from '../../lib/meta';
import { fmtCompactMoney, fmtDate, fmtMoney } from '../../lib/format';
import { ActionButton, PageHeader, SectionCard, StatTile, StatusBadge, TabsBar } from '../../ui/kit';
import { isLiveReload, useLiveReload } from '../../lib/live';
import { usePaged } from '../../components/paging';
import { personField, useMayChoose, useWhose, WhoseChips } from '../../components/staff/whose';

type ClosingTabKey =
  | 'mandates'
  | 'consultations'
  | 'preapprovals'
  | 'form_f'
  | 'nocs'
  | 'dld'
  | 'fols'
  | 'ratereset'
  | 'cheques'
  | 'withdrawals';

const CLOSING_TABS: Array<{ id: ClosingTabKey; label: string; entity: string; titleField: string; amountField?: string; dateField?: string }> = [
  { id: 'mandates', label: 'Client Agreement & KFS', entity: 'client_mandates', titleField: 'mandate_no', amountField: 'requested_loan_aed', dateField: 'mandate_date' },
  { id: 'consultations', label: 'Bank Consultations', entity: 'bank_consultations', titleField: 'consultation_no', dateField: 'scheduled_at' },
  { id: 'preapprovals', label: 'Pre-Approval Offers', entity: 'bank_submissions', titleField: 'submission_no', amountField: 'loan_amount_aed', dateField: 'aip_expiry_date' },
  { id: 'form_f', label: 'Form F', entity: 'contracts', titleField: 'contract_no', amountField: 'property_price_aed', dateField: 'signed_date' },
  { id: 'nocs', label: 'Developer NOC', entity: 'developer_nocs', titleField: 'noc_no', amountField: 'soa_balance_aed', dateField: 'issued_date' },
  { id: 'dld', label: 'Property Transfer', entity: 'dld_mortgage_filings', titleField: 'filing_no', amountField: 'fee_amount', dateField: 'due_date' },
  { id: 'fols', label: 'Final Offers', entity: 'fol_records', titleField: 'fol_no', amountField: 'approved_loan_aed', dateField: 'expiry_date' },
  { id: 'ratereset', label: 'Fixed Rate Ending', entity: 'rate_reset_schedules', titleField: 'schedule_no', amountField: 'loan_amount_aed', dateField: 'fixed_end_date' },
  { id: 'cheques', label: 'Manager’s Cheques', entity: 'manager_cheques', titleField: 'cheque_no', amountField: 'amount_aed', dateField: 'trustee_date' },
  { id: 'withdrawals', label: 'Withdrawals', entity: 'deal_withdrawals', titleField: 'withdrawal_no', amountField: 'refundable_amount_to_client' },
];

export function SalesDisbursalPage() {
  const { openEntities, entities } = useMeta();
  const whose = useWhose(useMayChoose());
  const visibleTabs = CLOSING_TABS.filter((t) => !openEntities || openEntities.has(t.entity));
  const [tab, setTab] = useState<ClosingTabKey>('mandates');
  const [deals, setDeals] = useState<Array<Record<string, unknown>>>([]);
  const [records, setRecords] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(false);

  const activeMeta = CLOSING_TABS.find((t) => t.id === tab)!;

  useEffect(() => {
    apiGet<{ rows?: Array<Record<string, unknown>> }>('/api/e/mortgage_cases?limit=2000')
      .then((res) => setDeals(res?.rows || []))
      .catch(() => undefined);
  }, []);

  const loadTab = useCallback(async () => {
    if (!isLiveReload()) setLoading(true);
    try {
      const res = await apiGet<{ rows?: Array<Record<string, unknown>> }>(`/api/e/${activeMeta.entity}?limit=2000`);
      setRecords(Array.isArray(res?.rows) ? res.rows : []);
    } catch {
      setRecords([]);
    } finally {
      setLoading(false);
    }
  }, [activeMeta.entity]);

  useEffect(() => {
    loadTab();
  }, [loadTab]);
  useLiveReload(loadTab, ['cases', 'finance']);

  const disbursed = deals.filter((d) => ['10_DISBURSAL', '11_COMMISSION', '12_CLIENT_CARE'].includes(String(d.stage || '')));
  const totalVol = disbursed.reduce((sum, d) => sum + Number(d.loan_amount_aed || 0), 0);

  const person = personField(entities[activeMeta.entity]);
  const shown = person ? records.filter((r) => whose.keeps(r[person])) : records;
  const shownPage = usePaged(shown, { key: `${tab}|${whose.whose}` });

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Leads & Cases"
        title="Approval to Payout"
        subtitle="Everything between the bank’s approval and the loan being paid: agreement, Form F, developer NOC, valuation, final offer, cheques and transfer."
        actions={
          <div className="flex items-center gap-2">
            <ActionButton variant="secondary" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={loadTab}>
              Refresh
            </ActionButton>
            <Link to={`/e/${activeMeta.entity}/new`}>
              <ActionButton variant="primary" size="sm" icon={<Plus className="w-3.5 h-3.5" />}>
                New {activeMeta.label}
              </ActionButton>
            </Link>
          </div>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatTile label="Disbursed & Care Cases" value={disbursed.length} tone="emerald" icon={<Landmark className="w-4 h-4" />} />
        <StatTile label="Loans paid out" value={fmtCompactMoney(totalVol)} tone="gold" icon={<TrendingUp className="w-4 h-4" />} />
        <StatTile label="Est. Bank DSA (0.85%)" value={fmtCompactMoney(totalVol * 0.0085)} tone="navy" />
      </div>

      <TabsBar
        value={tab}
        onChange={setTab}
        tabs={visibleTabs.map((t) => ({ id: t.id, label: t.label }))}
      />

      <SectionCard title={`${activeMeta.label} (${shown.length})`} subtitle={`Entity: ${activeMeta.entity}`}>
        {person ? <div className="mb-3 empty:hidden"><WhoseChips state={whose} what="records" /></div> : null}
        <div className="space-y-2 text-xs">
          {loading ? (
            <div className="py-6 text-center text-[var(--bwos-muted,#516075)]">Loading {activeMeta.label}…</div>
          ) : shown.length === 0 ? (
            <div className="py-6 text-center text-[var(--bwos-muted,#516075)]">
              {records.length ? 'Nothing here. Choose “All” to see every record.' : `No ${activeMeta.label} records logged yet. Use “New ${activeMeta.label}” above to create one.`}
            </div>
          ) : (
            shownPage.rows.map((r, i) => {
              const rawAmt = activeMeta.amountField ? Number(r[activeMeta.amountField] || 0) : 0;
              const amtAed = rawAmt > 0 ? rawAmt : 0;
              return (
                <Link
                  key={String(r.id || i)}
                  to={`/e/${activeMeta.entity}/${r.id}`}
                  className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] hover:border-[#0E6954] border border-transparent flex flex-wrap items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="font-bold truncate">
                      {String(r[activeMeta.titleField] || r.client_name || r.payee_name || `#${r.id}`)}
                      {Boolean(r.client_name || r.payee_name || r.unit_ref) && (
                        <span className="font-normal opacity-80 ml-2">
                          — {String(r.client_name || r.payee_name || r.unit_ref)}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] opacity-70">
                      {amtAed > 0 ? fmtMoney(amtAed) : 'No financial sum'}
                      {activeMeta.dateField && r[activeMeta.dateField] ? ` • Date: ${fmtDate(r[activeMeta.dateField])}` : ''}
                    </div>
                  </div>
                  <StatusBadge status={r.status || 'Active'} />
                </Link>
              );
            })
          )}
        </div>
        {shownPage.pager}
      </SectionCard>
    </div>
  );
}
