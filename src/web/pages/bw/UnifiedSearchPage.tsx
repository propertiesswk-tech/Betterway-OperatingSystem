import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Search } from 'lucide-react';
import { apiPost } from '../../lib/api';
import { ActionButton, PageHeader, SectionCard } from '../../ui/kit';

export function UnifiedSearchPage() {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Array<Record<string, unknown>>>([]);
  const [searched, setSearched] = useState(false);

  async function runSearch(e: React.FormEvent) {
    e.preventDefault();
    if (!query.trim()) return;
    const res = await apiPost<{ results?: Array<Record<string, unknown>> }>('/api/utilities/search', { query: query.trim(), limit: 40 }).catch(() => ({ results: [] }));
    setResults(res?.results || []);
    setSearched(true);
  }

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Cross-Ledger Lookup" title="Unified Betterway Search" subtitle="Search deals, borrower leads, contacts, case logins & bank offers in one query." />
      <SectionCard>
        <form onSubmit={runSearch} className="flex gap-2 mb-4">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[var(--bwos-muted,#5E6B7B)] absolute left-3 top-3" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search borrower name, mobile, Emirates NBD, case ref…"
              className="w-full h-10 pl-9 pr-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
            />
          </div>
          <ActionButton type="submit" variant="primary">Search</ActionButton>
        </form>
        {searched && (
          <div className="space-y-2 text-xs">
            {results.length === 0 ? (
              <div className="py-6 text-center text-[var(--bwos-muted,#5E6B7B)]">No records matched &ldquo;{query}&rdquo;.</div>
            ) : (
              results.map((r, i) => (
                <Link
                  key={String(r.id || i)}
                  to={r.path ? String(r.path) : r.entity && r.id ? `/e/${r.entity}/${r.id}` : '/home'}
                  className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between items-center hover:border-[#0E6954] border border-transparent"
                >
                  <div>
                    <div className="font-bold">{String(r.title || r.name || r.client_name || 'Record')}</div>
                    {Boolean(r.subtitle) && <div className="text-[11px] opacity-75">{String(r.subtitle)}</div>}
                  </div>
                  <span className="px-2 py-0.5 rounded bg-[#0E6954]/10 text-[#0E6954] text-[10px] font-bold uppercase">
                    {String(r.entity || r.type || 'match')}
                  </span>
                </Link>
              ))
            )}
          </div>
        )}
      </SectionCard>
    </div>
  );
}
