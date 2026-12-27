import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search } from 'lucide-react';
import { getVisibleNavItems } from '../../bw/nav';
import { apiPost } from '../../lib/api';
import { useMeta } from '../../lib/meta';
import { extractErrorMessage } from '../../lib/http-messages';
import { ActionButton, ErrorBox, PageHeader, SectionCard, StatusBadge } from '../../ui/kit';
import { usePaged } from '../../components/paging';

export function UnifiedSearchPage() {
  const { user, rbacPermissions, openEntities, hasPerm } = useMeta();
  const [params, setParams] = useSearchParams();
  const asked = params.get('q')?.trim() ?? '';
  const [query, setQuery] = useState(asked);
  const [error, setError] = useState<string | null>(null);
  const [cases, setCases] = useState<Array<{ id: number; case_no?: string; client_name?: string; stage?: string }>>([]);
  const [leads, setLeads] = useState<Array<{ id: number; lead_no?: string; company?: string; status?: string }>>([]);
  const [searched, setSearched] = useState(false);

  const canSeeCases = hasPerm(['pipeline.stage_advance', 'cases.login_create', 'cases.login_view_all']);
  const canSeeLeads = hasPerm(['crm.leads_create_edit', 'crm.leads_view_all']);

  const matchingDesks = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return getVisibleNavItems(user, rbacPermissions, openEntities)
      .filter((item) => `${item.label} ${item.description} ${(item.keywords || []).join(' ')}`.toLowerCase().includes(q))
      .slice(0, 8);
  }, [query, user, rbacPermissions, openEntities]);

  const search = useCallback(
    async (q: string) => {
      try {
        const res = await apiPost<{ cases?: typeof cases; leads?: typeof leads }>('/api/utilities/search', { q });
        setCases(canSeeCases && Array.isArray(res?.cases) ? res.cases : []);
        setLeads(canSeeLeads && Array.isArray(res?.leads) ? res.leads : []);
        setError(null);
        setSearched(true);
      } catch (e) {
        setError(extractErrorMessage(e, 'The search did not work'));
      }
    },
    [canSeeCases, canSeeLeads],
  );
  // The words are in the address, so a search can be linked to and "back" brings the results again.
  useEffect(() => {
    setQuery(asked);
    if (asked) void search(asked);
    else setSearched(false);
  }, [asked, search]);

  function runSearch(e: React.FormEvent) {
    e.preventDefault();
    const q = query.trim();
    if (!q) return;
    if (q === asked) void search(q);
    else setParams({ q });
  }

  const casesPage = usePaged(cases);
  const leadsPage = usePaged(leads);

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Tools" title="Search Everything" subtitle="Find a client, lead, case or page with one search." />
      <SectionCard>
        <form onSubmit={runSearch} className="flex gap-2 mb-4">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[var(--bwos-muted,#516075)] absolute left-3 top-3" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              type="search"
              aria-label="What to search for"
              placeholder="Search borrower name, company, case number, or desk…"
              className="w-full h-10 pl-9 pr-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
            />
          </div>
          <ActionButton type="submit" variant="primary">
            Search
          </ActionButton>
        </form>
        {error ? <ErrorBox message={error} onRetry={() => void search(asked)} /> : null}
        {searched && !error && (
          <div className="space-y-4 text-xs">
            {cases.length === 0 && leads.length === 0 && matchingDesks.length === 0 ? (
              <div className="py-6 text-center text-[var(--bwos-muted,#516075)]">Nothing found for &ldquo;{asked}&rdquo;. Try part of the name, the phone number or the case number.</div>
            ) : (
              <>
                {matchingDesks.length > 0 && (
                  <div className="space-y-2">
                    <div className="font-bold uppercase tracking-wider text-[10px] text-[#0E6954]">Pages ({matchingDesks.length})</div>
                    {matchingDesks.map((desk) => (
                      <Link
                        key={`d-${desk.id}`}
                        to={desk.path}
                        className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between items-center hover:border-[#0E6954] border border-transparent"
                      >
                        <div>
                          <div className="font-bold">{desk.label}</div>
                          <div className="text-[11px] opacity-75">{desk.description}</div>
                        </div>
                      </Link>
                    ))}
                  </div>
                )}
                {cases.length > 0 && (
                  <>
                    <div className="space-y-2">
                      <div className="font-bold uppercase tracking-wider text-[10px] text-[#0E6954]">Mortgage Cases ({cases.length})</div>
                      {casesPage.rows.map((c) => (
                        <Link
                          key={`c-${c.id}`}
                          to={`/e/mortgage_cases/${c.id}`}
                          className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between items-center hover:border-[#0E6954] border border-transparent"
                        >
                          <div>
                            <div className="font-bold">{c.client_name || c.case_no || `Case ${c.id}`}</div>
                            <div className="text-[11px] font-mono opacity-75">{c.case_no}</div>
                          </div>
                          <StatusBadge status={c.stage || '01_ENQUIRY'} />
                        </Link>
                      ))}
                    </div>
                    {casesPage.pager}
                  </>
                )}
                {leads.length > 0 && (
                  <>
                    <div className="space-y-2">
                      <div className="font-bold uppercase tracking-wider text-[10px] text-[#0E6954]">CRM Leads ({leads.length})</div>
                      {leadsPage.rows.map((l) => (
                        <Link
                          key={`l-${l.id}`}
                          to={`/e/leads/${l.id}`}
                          className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between items-center hover:border-[#0E6954] border border-transparent"
                        >
                          <div>
                            <div className="font-bold">{l.company || l.lead_no || `Lead ${l.id}`}</div>
                            <div className="text-[11px] font-mono opacity-75">{l.lead_no}</div>
                          </div>
                          <StatusBadge status={l.status || 'New'} />
                        </Link>
                      ))}
                    </div>
                    {leadsPage.pager}
                  </>
                )}
              </>
            )}
          </div>
        )}
      </SectionCard>
    </div>
  );
}
