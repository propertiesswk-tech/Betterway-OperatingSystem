import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { FileSpreadsheet, Printer, Save, Table2, Trash2 } from 'lucide-react';
import {
  AMORT_MAX_MONTHS,
  calcAmortSheet,
  defaultAmortSheet,
  normalizeAmortSheet,
  type AmortBank,
  type AmortSheet,
} from '@shared/mortgage/amortization-sheet';
import { apiDelete, apiGet, apiPatch, apiPost, downloadAuthPostFile } from '../../lib/api';
import { fmtDate, fmtMoney, fmtNumber, fmtPct } from '../../lib/format';
import { useMeta } from '../../lib/meta';
import { useToast } from '../../lib/toast';
import { DocumentPreviewStudio, type StudioDocumentPayload } from '../../components/studio/DocumentPreviewStudio';
import { ActionButton, PageHeader, SectionCard, StatTile, TabsBar } from '../../ui/kit';

type Tab = 'costs' | '0' | '1' | '2';
interface SavedSheet {
  id: number;
  title: string;
  updated_at: string;
}
type SavedDocument = SavedSheet & { sheet: AmortSheet };

const DEFAULT_TITLE = 'Amortization sheet';
const aed = (n: number) => fmtMoney(n, 'AED', 2);
const plain = (n: number | null) => (n == null ? '' : fmtNumber(n, 2));
const CELL =
  'h-8 px-2 rounded-lg text-xs bg-[#FDF8EB] dark:bg-[#D7B158]/10 text-[var(--bwos-ink,#070E1A)] border border-[#D7B158]/50 focus:outline-none focus:ring-2 focus:ring-[#0E6954]/40';
const TH = 'py-2 px-2.5 font-semibold';
const NUM = 'py-1.5 px-2.5 font-mono text-right whitespace-nowrap';

/** A number that can be typed freely; the sheet follows while typing and the figure is tidied up on leaving the box. */
function NumInput({
  label,
  value,
  onChange,
  max,
  min = 0,
  integer = false,
  blankZero = false,
  className = 'w-24',
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
  max: number;
  min?: number;
  integer?: boolean;
  blankZero?: boolean;
  className?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const ref = useRef<HTMLInputElement | null>(null);
  const editing = draft !== null;
  // Selects the figure before the next key can arrive, so typing replaces it.
  useLayoutEffect(() => {
    if (editing) ref.current?.select();
  }, [editing]);
  const shown = blankZero && !value ? '' : new Intl.NumberFormat('en-US', { maximumFractionDigits: 4 }).format(value);
  return (
    <input
      aria-label={label}
      inputMode={integer ? 'numeric' : 'decimal'}
      value={draft ?? shown}
      ref={ref}
      onFocus={() => setDraft(shown.replace(/,/g, ''))}
      onChange={(e) => {
        const raw = e.target.value.replace(/,/g, '');
        if (!/^\d*\.?\d*$/.test(raw)) return;
        setDraft(raw);
        const n = Number(raw || 0);
        if (raw === '' && !blankZero) return;
        if (Number.isFinite(n) && n >= min) onChange(Math.min(max, integer ? Math.round(n) : n));
      }}
      onBlur={() => setDraft(null)}
      className={`${CELL} font-mono text-right ${className}`}
    />
  );
}

export function AmortizationSheetPage() {
  const toast = useToast();
  const { user } = useMeta();
  const [sheet, setSheet] = useState<AmortSheet>(defaultAmortSheet);
  const [title, setTitle] = useState(DEFAULT_TITLE);
  const [savedId, setSavedId] = useState<number | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saved, setSaved] = useState<SavedSheet[]>([]);
  const [tab, setTab] = useState<Tab>('costs');
  const [busy, setBusy] = useState<null | 'save' | 'excel' | 'open'>(null);
  const [studioDoc, setStudioDoc] = useState<StudioDocumentPayload | null>(null);

  const result = useMemo(() => calcAmortSheet(sheet), [sheet]);
  const { costs, banks } = result;

  async function loadSaved() {
    try {
      const res = await apiGet<{ sheets: SavedSheet[] }>('/api/utilities/amortization');
      setSaved(res.sheets);
    } catch (err) {
      toast.error(err);
    }
  }
  useEffect(() => {
    void loadSaved();
  }, []);

  const change = (patch: Partial<AmortSheet>) => {
    setSheet((s) => ({ ...s, ...patch }));
    setDirty(true);
  };
  const changeBank = (index: number, patch: Partial<AmortBank>) => {
    setSheet((s) => ({ ...s, banks: s.banks.map((b, i) => (i === index ? { ...b, ...patch } : b)) }));
    setDirty(true);
  };
  // As in the workbook, the bank's share of the two fees follows its share of the price until it gets its own figure.
  const changeBankPct = (bankPct: number) => {
    setSheet((s) => ({
      ...s,
      bankPct,
      dldBankPct: s.dldBankPct === s.bankPct ? bankPct : s.dldBankPct,
      agentBankPct: s.agentBankPct === s.bankPct ? bankPct : s.agentBankPct,
    }));
    setDirty(true);
  };
  const changeLumpSum = (index: number, month: number, amount: number) => {
    const lumpSums = { ...sheet.banks[index]!.lumpSums };
    if (amount > 0) lumpSums[String(month)] = amount;
    else delete lumpSums[String(month)];
    changeBank(index, { lumpSums });
  };

  function newSheet() {
    setSheet(defaultAmortSheet());
    setTitle(DEFAULT_TITLE);
    setSavedId(null);
    setDirty(false);
    setTab('costs');
  }

  async function openSaved(id: number) {
    setBusy('open');
    try {
      const { document: d } = await apiGet<{ document: SavedDocument }>(`/api/utilities/amortization/${id}`);
      setSheet(normalizeAmortSheet(d.sheet));
      setTitle(d.title);
      setSavedId(d.id);
      setDirty(false);
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    setBusy('save');
    try {
      const payload = { title, sheet };
      const { document: d } = savedId
        ? await apiPatch<{ document: SavedDocument }>(`/api/utilities/amortization/${savedId}`, payload)
        : await apiPost<{ document: SavedDocument }>('/api/utilities/amortization', payload);
      setSavedId(d.id);
      setTitle(d.title);
      setDirty(false);
      toast.success('Sheet saved');
      await loadSaved();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(null);
    }
  }

  async function remove(id: number) {
    try {
      await apiDelete(`/api/utilities/amortization/${id}`);
      if (savedId === id) {
        setSavedId(null);
        setDirty(true);
      }
      toast.success('Sheet deleted');
      await loadSaved();
    } catch (err) {
      toast.error(err);
    }
  }

  async function downloadExcel() {
    setBusy('excel');
    try {
      const name = title.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '') || 'Amortization';
      await downloadAuthPostFile('/api/utilities/amortization-excel', { title, sheet }, `Betterway-${name}.xlsx`);
      toast.success('Excel file downloaded');
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(null);
    }
  }

  function openPrint() {
    const base = {
      title,
      docCategory: 'MORTGAGE AMORTIZATION',
      referenceCode: `BW-REF-${new Date().getFullYear()}-AMORT`,
      advisorName: user?.name || 'Betterway Advisory Desk',
      advisorEmail: user?.email || undefined,
    };
    const notes = sheet.notes.filter((n) => n.trim());
    const noteSection = notes.length ? [{ id: 'notes', title: 'Notes', type: 'bullets' as const, bullets: notes }] : [];
    if (tab === 'costs') {
      setStudioDoc({
        ...base,
        subtitle: 'Costs of buying and bank comparison',
        metrics: [
          { label: 'Property value', value: aed(sheet.propertyValueAed) },
          { label: 'Mortgage loan', value: aed(costs.loanAed) },
          { label: 'Customer pays', value: aed(costs.customerPaysAed) },
        ],
        sections: [
          {
            id: 'costs',
            title: 'Costs of buying (AED)',
            type: 'table',
            headers: ['Details', 'Total amount', 'Bank %', 'Bank pays', 'Customer pays'],
            rows: [
              ...costs.lines.map((l) => [l.label, plain(l.total), l.bankPct == null ? '' : fmtPct(l.bankPct), plain(l.bank), plain(l.customer)]),
              ['Total price', plain(costs.totalAed), '', plain(costs.loanAed), plain(costs.customerPaysAed)],
            ],
          },
          {
            id: 'banks',
            title: 'Mortgage options (AED)',
            type: 'table',
            headers: ['Bank', 'Loan amount', 'Months', 'Fixed rate', 'Variable rate', 'First EMI', 'Total interest'],
            rows: sheet.banks.map((b, i) => [
              b.name,
              plain(costs.loanAed),
              String(b.tenorMonths),
              `${fmtPct(b.fixedRatePct)} for ${b.fixedMonths} months`,
              fmtPct(b.variableRatePct),
              plain(banks[i]!.firstEmiAed),
              plain(banks[i]!.totalInterestAed),
            ]),
          },
          ...noteSection,
        ],
      });
      return;
    }
    const i = Number(tab);
    const b = sheet.banks[i]!;
    const r = banks[i]!;
    setStudioDoc({
      ...base,
      subtitle: `${b.name}: monthly payments`,
      metrics: [
        { label: 'Loan amount', value: aed(costs.loanAed) },
        { label: 'First EMI', value: aed(r.firstEmiAed), hint: 'With life insurance' },
        { label: 'Total interest', value: aed(r.totalInterestAed) },
      ],
      sections: [
        {
          id: 'terms',
          title: 'Loan terms',
          type: 'kv',
          kv: [
            { label: 'Loan tenor', value: `${b.tenorMonths} months` },
            { label: 'Fixed rate', value: `${fmtPct(b.fixedRatePct)} for ${b.fixedMonths} months` },
            { label: 'Variable rate', value: fmtPct(b.variableRatePct) },
            { label: 'Life insurance a year', value: `${fmtPct(b.lifeInsurancePct)} of the balance` },
            ...(b.note.trim() ? [{ label: 'Note', value: b.note }] : []),
          ],
        },
        {
          id: 'schedule',
          title: 'Monthly payments (AED)',
          type: 'table',
          headers: ['Month', 'Rate', 'Total EMI', 'EMI', 'Life insurance', 'Interest', 'Principal', 'Lump sum', 'Balance'],
          rows: r.rows.map((x) => [
            String(x.month),
            fmtPct(x.ratePct),
            plain(x.totalEmi),
            plain(x.emi),
            plain(x.lifeInsurance),
            plain(x.interest),
            plain(x.principal),
            x.lumpSum ? plain(x.lumpSum) : '',
            plain(x.balance),
          ]),
        },
        ...noteSection,
      ],
    });
  }

  const pctInput = (label: string, key: 'dldPct' | 'agentPct' | 'registrationPct' | 'processingPct' | 'brokerPct') => (
    <span className="inline-flex items-center gap-1">
      <NumInput label={`${label} %`} value={sheet[key]} max={100} onChange={(n) => change({ [key]: n })} className="w-16" />%
    </span>
  );
  const aedInput = (label: string, key: 'propertyValueAed' | 'trusteeAed' | 'titleDeedAed' | 'valuationAed') => (
    <NumInput label={`${label} AED`} value={sheet[key]} max={1_000_000_000} onChange={(n) => change({ [key]: n })} className="w-32" />
  );
  const rateOf: Record<string, React.ReactNode> = {
    dld: pctInput('DLD fee', 'dldPct'),
    agent: pctInput('Real estate agent', 'agentPct'),
    registration: pctInput('Mortgage registration', 'registrationPct'),
    processing: pctInput('Bank processing fee', 'processingPct'),
    broker: pctInput('Broker fee', 'brokerPct'),
  };
  const amountOf: Record<string, React.ReactNode> = {
    property: aedInput('Property value', 'propertyValueAed'),
    trustee: aedInput('Trustee fee', 'trusteeAed'),
    titleDeed: aedInput('Title deed fee', 'titleDeedAed'),
    valuation: aedInput('Valuation fee', 'valuationAed'),
  };
  const bankPctOf: Record<string, [string, (n: number) => void]> = {
    property: ['Bank share of the price %', changeBankPct],
    dld: ['Bank share of the DLD fee %', (n) => change({ dldBankPct: n })],
    agent: ['Bank share of the agent fee %', (n) => change({ agentBankPct: n })],
  };

  const bankIndex = tab === 'costs' ? null : Number(tab);
  const activeBank = bankIndex == null ? null : sheet.banks[bankIndex]!;
  const activeResult = bankIndex == null ? null : banks[bankIndex]!;

  const termInputs = (b: AmortBank, i: number) => [
    { label: 'Fixed rate %', el: <NumInput label={`${b.name}: fixed rate %`} value={b.fixedRatePct} max={100} onChange={(n) => changeBank(i, { fixedRatePct: n })} /> },
    { label: 'Fixed months', el: <NumInput label={`${b.name}: fixed months`} value={b.fixedMonths} max={AMORT_MAX_MONTHS} integer onChange={(n) => changeBank(i, { fixedMonths: n })} /> },
    { label: 'Variable rate %', el: <NumInput label={`${b.name}: variable rate %`} value={b.variableRatePct} max={100} onChange={(n) => changeBank(i, { variableRatePct: n })} /> },
    { label: 'Life insurance % a year', el: <NumInput label={`${b.name}: life insurance %`} value={b.lifeInsurancePct} max={100} onChange={(n) => changeBank(i, { lifeInsurancePct: n })} /> },
    { label: 'Tenor in months', el: <NumInput label={`${b.name}: tenor in months`} value={b.tenorMonths} min={1} max={AMORT_MAX_MONTHS} integer onChange={(n) => changeBank(i, { tenorMonths: n })} /> },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Tools"
        title="Amortization Sheet"
        subtitle="Costs of buying, three banks side by side and every monthly payment. Change any yellow box and the rest follows."
        actions={
          <>
            <ActionButton size="sm" onClick={newSheet}>
              New Sheet
            </ActionButton>
            <ActionButton size="sm" loading={busy === 'excel'} icon={<FileSpreadsheet className="w-3.5 h-3.5" />} onClick={downloadExcel}>
              Download Excel
            </ActionButton>
            <ActionButton variant="gold" size="sm" icon={<Printer className="w-3.5 h-3.5" />} onClick={openPrint}>
              Print, PDF or Word
            </ActionButton>
          </>
        }
      />

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-9 space-y-4 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <input
              aria-label="Sheet name"
              value={title}
              maxLength={200}
              onChange={(e) => {
                setTitle(e.target.value);
                setDirty(true);
              }}
              className="flex-1 min-w-52 h-10 px-3 rounded-xl text-sm font-bold bg-[var(--bwos-surface,#FFFFFF)] text-[var(--bwos-ink,#070E1A)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
            />
            <ActionButton variant="primary" loading={busy === 'save'} icon={<Save className="w-3.5 h-3.5" />} onClick={save}>
              {savedId ? 'Update Saved Sheet' : 'Save Sheet'}
            </ActionButton>
            {dirty && <span className="text-xs text-[#8A6518] dark:text-[#D7B158]">Changes not saved</span>}
          </div>

          <TabsBar<Tab>
            value={tab}
            onChange={setTab}
            tabs={[
              { id: 'costs', label: 'Costs and Banks', testId: 'amort-tab-costs' },
              ...sheet.banks.map((b, i) => ({ id: String(i) as Tab, label: b.name, testId: `amort-tab-bank-${i + 1}` })),
            ]}
          />

          {bankIndex == null || !activeBank || !activeResult ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <StatTile label="Property value" value={aed(sheet.propertyValueAed)} />
                <StatTile label="Mortgage loan" value={aed(costs.loanAed)} tone="emerald" />
                <StatTile label="Customer pays" value={aed(costs.customerPaysAed)} tone="gold" hint="Without the broker fee" />
              </div>

              <SectionCard title="Costs of buying" subtitle="Amounts in AED" noPad>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs" data-testid="amort-costs">
                    <thead className="border-b border-[var(--bwos-border,rgba(7,14,26,0.08))] text-[var(--bwos-muted,#516075)]">
                      <tr>
                        <th className={TH}>Details</th>
                        <th className={TH}>Rate</th>
                        <th className={`${TH} text-right`}>Total amount</th>
                        <th className={`${TH} text-right`}>Bank %</th>
                        <th className={`${TH} text-right`}>Bank pays</th>
                        <th className={`${TH} text-right`}>Customer pays</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--bwos-border,rgba(7,14,26,0.06))]">
                      {costs.lines.map((l) => {
                        const share = bankPctOf[l.key];
                        return (
                          <tr key={l.key}>
                            <td className="py-1.5 px-2.5 font-semibold">{l.label}</td>
                            <td className="py-1.5 px-2.5 whitespace-nowrap">{rateOf[l.key]}</td>
                            <td className={NUM}>{amountOf[l.key] ?? plain(l.total)}</td>
                            <td className={NUM}>
                              {share && l.bankPct != null && <NumInput label={share[0]} value={l.bankPct} max={100} onChange={share[1]} className="w-16" />}
                            </td>
                            <td className={NUM}>{plain(l.bank)}</td>
                            <td className={NUM}>{plain(l.customer)}</td>
                          </tr>
                        );
                      })}
                      <tr className="font-bold bg-[var(--bwos-surface-2,#F6F4EF)]">
                        <td className="py-2 px-2.5" colSpan={2}>
                          Total price
                        </td>
                        <td className={NUM}>{plain(costs.totalAed)}</td>
                        <td />
                        <td className={NUM}>{plain(costs.loanAed)}</td>
                        <td className={NUM}>{plain(costs.customerPaysAed)}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </SectionCard>

              <SectionCard title="Three banks side by side" subtitle={`Loan of ${aed(costs.loanAed)}`}>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {sheet.banks.map((b, i) => (
                    <div key={i} className="p-3 rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.12))] space-y-2 text-xs">
                      <input
                        aria-label={`Name of bank ${i + 1}`}
                        value={b.name}
                        maxLength={60}
                        onChange={(e) => changeBank(i, { name: e.target.value })}
                        className={`${CELL} w-full font-bold`}
                      />
                      {termInputs(b, i).map((t) => (
                        <div key={t.label} className="flex items-center justify-between gap-2">
                          <span className="text-[var(--bwos-muted,#516075)]">{t.label}</span>
                          {t.el}
                        </div>
                      ))}
                      <dl className="pt-2 border-t border-[var(--bwos-border,rgba(7,14,26,0.1))] space-y-1" data-testid={`amort-bank-result-${i + 1}`}>
                        <div className="flex justify-between gap-2">
                          <dt>First EMI</dt>
                          <dd className="font-mono font-bold text-[var(--bwos-emerald,#0E6954)]">{aed(banks[i]!.firstEmiAed)}</dd>
                        </div>
                        <div className="flex justify-between gap-2">
                          <dt>Total interest</dt>
                          <dd className="font-mono font-bold">{aed(banks[i]!.totalInterestAed)}</dd>
                        </div>
                      </dl>
                    </div>
                  ))}
                </div>
              </SectionCard>

              <SectionCard title="Notes" subtitle="One note on each line. They are printed under the figures.">
                <textarea
                  aria-label="Notes"
                  rows={4}
                  value={sheet.notes.join('\n')}
                  onChange={(e) => change({ notes: e.target.value.split('\n').slice(0, 12).map((n) => n.slice(0, 400)) })}
                  className={`${CELL} w-full h-auto py-2 leading-relaxed`}
                />
              </SectionCard>
            </>
          ) : (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <StatTile label="First EMI" value={aed(activeResult.firstEmiAed)} tone="emerald" hint="With life insurance" />
                <StatTile
                  label="EMI after fixed period"
                  value={activeResult.variableEmiAed == null ? '—' : aed(activeResult.variableEmiAed)}
                  hint="With life insurance"
                />
                <StatTile label="Total interest" value={aed(activeResult.totalInterestAed)} tone="gold" />
                <StatTile label="Total life insurance" value={aed(activeResult.totalInsuranceAed)} />
              </div>
              <SectionCard title="Loan terms" subtitle={`Loan amount ${aed(costs.loanAed)}, from the first tab`}>
                <div className="flex flex-wrap gap-4 text-xs">
                  {termInputs(activeBank, bankIndex).map((t) => (
                    <div key={t.label} className="space-y-1">
                      <div className="text-[var(--bwos-muted,#516075)]">{t.label}</div>
                      {t.el}
                    </div>
                  ))}
                  <div className="space-y-1 flex-1 min-w-56">
                    <div className="text-[var(--bwos-muted,#516075)]">Note</div>
                    <input
                      aria-label={`${activeBank.name}: note`}
                      value={activeBank.note}
                      maxLength={300}
                      onChange={(e) => changeBank(bankIndex, { note: e.target.value })}
                      className={`${CELL} w-full`}
                    />
                  </div>
                </div>
              </SectionCard>
              <SectionCard title="Monthly payments" subtitle="Amounts in AED. A lump sum lowers the next EMI; the number of months stays." noPad>
                <div className="overflow-auto max-h-[70vh]">
                  <table className="w-full text-left text-xs" data-testid="amort-schedule">
                    <thead className="sticky top-0 z-10 bg-[var(--bwos-surface,#FFFFFF)] border-b border-[var(--bwos-border,rgba(7,14,26,0.12))] text-[var(--bwos-muted,#516075)]">
                      <tr>
                        <th className={TH}>Month</th>
                        {['Rate', 'Total EMI', 'EMI', 'Life insurance', 'Interest', 'Principal', 'Balance', 'Lump sum'].map((h) => (
                          <th key={h} className={`${TH} text-right`}>
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--bwos-border,rgba(7,14,26,0.06))]">
                      {activeResult.rows.map((r) => (
                        <tr key={r.month}>
                          <td className="py-1.5 px-2.5 font-mono font-bold">{r.month}</td>
                          <td className={NUM}>{fmtPct(r.ratePct)}</td>
                          <td className={`${NUM} font-bold`}>{plain(r.totalEmi)}</td>
                          <td className={NUM}>{plain(r.emi)}</td>
                          <td className={NUM}>{plain(r.lifeInsurance)}</td>
                          <td className={NUM}>{plain(r.interest)}</td>
                          <td className={NUM}>{plain(r.principal)}</td>
                          <td className={`${NUM} font-semibold`}>{plain(r.balance)}</td>
                          <td className={NUM}>
                            <NumInput
                              label={`Lump sum in month ${r.month}`}
                              value={r.lumpSum}
                              max={1_000_000_000}
                              blankZero
                              onChange={(n) => changeLumpSum(bankIndex, r.month, n)}
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </SectionCard>
            </>
          )}
        </div>

        <div className="xl:col-span-3">
          <SectionCard title={`Saved sheets (${saved.length})`} subtitle="Only you see them">
            <div className="space-y-2 text-xs max-h-[560px] overflow-y-auto">
              {saved.length === 0 && <p className="text-[var(--bwos-muted,#516075)]">Nothing saved yet.</p>}
              {saved.map((d) => (
                <div
                  key={d.id}
                  className={`p-1 rounded-xl border flex items-center gap-1 ${
                    savedId === d.id ? 'border-[#0E6954] bg-[#0E6954]/8' : 'bg-[var(--bwos-surface-2,#F6F4EF)] border-transparent hover:border-[#0E6954]'
                  }`}
                >
                  <button type="button" disabled={busy === 'open'} onClick={() => openSaved(d.id)} className="flex-1 min-w-0 p-2 text-left cursor-pointer">
                    <span className="font-bold flex items-center gap-1.5">
                      <Table2 className="w-3.5 h-3.5 text-[#0E6954] shrink-0" />
                      <span className="truncate">{d.title}</span>
                    </span>
                    <span className="block text-[10.5px] opacity-65 mt-0.5">{fmtDate(d.updated_at)}</span>
                  </button>
                  <button
                    type="button"
                    aria-label="Delete sheet"
                    onClick={() => remove(d.id)}
                    className="p-2 rounded-lg hover:bg-rose-500/15 text-rose-600 cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </SectionCard>
        </div>
      </div>

      <DocumentPreviewStudio open={Boolean(studioDoc)} onClose={() => setStudioDoc(null)} document={studioDoc} onToast={(msg) => toast.success(msg)} />
    </div>
  );
}
