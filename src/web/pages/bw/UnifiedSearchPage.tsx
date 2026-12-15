import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Search } from 'lucide-react';
import { apiPost } from '../../lib/api';
import { ActionButton, PageHeader, SectionCard, StatusBadge } from '../../ui/kit';

export function UnifiedSearchPage() {
  const [query, setQuery] = useState('');
  const [cases, setCases] = useState<Array<{ id: number; case_no?: string; client_name?: string; stage?: string }>>([]);
  const [leads, setLeads] = useState<Array<{ id: number; lead_no?: string; company?: string; status?: string }>>([]);
  const [searched, setSearched] = useState(false);

  async function runSearch(e: React.FormEvent) {
    e.preventDefault();
    if (!query.trim()) return;
    const res = await apiPost<{ cases?: typeof cases; leads?: typeof leads }>('/api/utilities/search', {
      q: query.trim(),
    }).catch(() => ({ cases: [], leads: [] }));
    setCases(Array.isArray(res?.cases) ? res.cases : []);
    setLeads(Array.isArray(res?.leads) ? res.leads : []);
    setSearched(true);
  }

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Cross-Ledger Lookup" title="Unified Betterway Search" subtitle="Search mortgage cases, borrower leads & case reference numbers in one query." />
      <SectionCard>
        <form onSubmit={runSearch} className="flex gap-2 mb-4">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[var(--bwos-muted,#516075)] absolute left-3 top-3" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search borrower name, company or case number…"
              className="w-full h-10 pl-9 pr-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
            />
          </div>
          <ActionButton type="submit" variant="primary">
            Search
          </ActionButton>
        </form>
        {searched && (
          <div className="space-y-4 text-xs">
            {cases.length === 0 && leads.length === 0 ? (
              <div className="py-6 text-center text-[var(--bwos-muted,#516075)]">No records matched &ldquo;{query}&rdquo;.</div>
            ) : (
              <>
                {cases.length > 0 && (
                  <div className="space-y-2">
                    <div className="font-bold uppercase tracking-wider text-[10px] text-[#0E6954]">Mortgage Cases ({cases.length})</div>
                    {cases.map((c) => (
                      <Link
                        key={`c-${c.id}`}
                        to={`/e/mortgage_cases/${c.id}`}
                        className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between items-center hover:border-[#0E6954] border border-transparent"
                      >
                        <div>
                          <div className="font-bold">{c.client_name || c.case_no || `Case #${c.id}`}</div>
                          <div className="text-[11px] font-mono opacity-75">{c.case_no}</div>
                        </div>
                        <StatusBadge status={c.stage || '01_ENQUIRY'} />
                      </Link>
                    ))}
                  </div>
                )}
                {leads.length > 0 && (
                  <div className="space-y-2">
                    <div className="font-bold uppercase tracking-wider text-[10px] text-[#0E6954]">CRM Leads ({leads.length})</div>
                    {leads.map((l) => (
                      <Link
                        key={`l-${l.id}`}
                        to={`/e/leads/${l.id}`}
                        className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between items-center hover:border-[#0E6954] border border-transparent"
                      >
                        <div>
                          <div className="font-bold">{l.company || l.lead_no || `Lead #${l.id}`}</div>
                          <div className="text-[11px] font-mono opacity-75">{l.lead_no}</div>
                        </div>
                        <StatusBadge status={l.status || 'New'} />
                      </Link>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </SectionCard>
    </div>
  );
}
