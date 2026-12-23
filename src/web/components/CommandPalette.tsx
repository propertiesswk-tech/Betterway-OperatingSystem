import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Search, X } from 'lucide-react';
import { BW_NAV, canAccessNavItem } from '../bw/nav';
import { useMeta } from '../lib/meta';
import { apiPost } from '../lib/api';

interface SearchHit {
  id: string;
  entity: string;
  label: string;
  subtitle?: string;
  path: string;
}

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { user, rbacPermissions, openEntities, hasPerm } = useMeta();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [remoteHits, setRemoteHits] = useState<SearchHit[]>([]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (open) onClose();
      } else if (e.key === 'Escape' && open) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setRemoteHits([]);
    }
  }, [open]);

  useEffect(() => {
    if (!open || query.trim().length < 2) {
      setRemoteHits([]);
      return;
    }
    const timer = window.setTimeout(async () => {
      try {
        const res = await apiPost<{
          ok?: boolean;
          cases?: Array<Record<string, unknown>>;
          leads?: Array<Record<string, unknown>>;
        }>('/api/utilities/search', {
          q: query.trim(),
        });
        const hits: SearchHit[] = [];
        if (Array.isArray(res?.cases) && hasPerm(['pipeline.stage_advance', 'cases.login_create', 'cases.login_view_all'])) {
          for (const c of res.cases.slice(0, 5)) {
            hits.push({
              id: `case-${String(c.id)}`,
              entity: 'mortgage_cases',
              label: String(c.case_number || c.client_name || c.title || `Case #${c.id}`),
              subtitle: c.stage ? `${String(c.stage)} • ${String(c.bank_name || '')}` : undefined,
              path: `/e/mortgage_cases/${String(c.id)}`,
            });
          }
        }
        if (Array.isArray(res?.leads) && hasPerm(['crm.leads_create_edit', 'crm.leads_view_all'])) {
          for (const l of res.leads.slice(0, 5)) {
            hits.push({
              id: `lead-${String(l.id)}`,
              entity: 'leads',
              label: String(l.name || l.client_name || `Lead #${l.id}`),
              subtitle: l.phone ? String(l.phone) : l.community ? String(l.community) : undefined,
              path: `/e/leads/${String(l.id)}`,
            });
          }
        }
        setRemoteHits(hits);
      } catch {
        // ignore search errors while typing
      }
    }, 220);
    return () => window.clearTimeout(timer);
  }, [open, query, hasPerm]);

  const navMatches = useMemo(() => {
    const q = query.trim().toLowerCase();
    const visible = BW_NAV.filter((n) => canAccessNavItem(n, user, rbacPermissions, openEntities));
    if (!q) return visible.slice(0, 12);
    return visible
      .filter((n) => {
        const hay = `${n.label} ${n.description} ${n.path} ${(n.keywords || []).join(' ')}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 12);
  }, [query, user, rbacPermissions, openEntities]);

  if (!open) return null;

  function go(path: string) {
    onClose();
    navigate(path);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-14 md:pt-20 px-3 bg-slate-950/60 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Command Palette"
    >
      <div
        className="w-full max-w-2xl rounded-2xl bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.16))] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-[var(--bwos-border,rgba(7,14,26,0.1))]">
          <Search className="w-4 h-4 text-[#0E6954] shrink-0" />
          <input
            autoFocus
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to any Eligibility & Bank Offers tool, borrower, deal, bank, or calculator…"
            className="flex-1 bg-transparent text-sm text-[var(--bwos-ink,#070E1A)] outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-[var(--bwos-surface-2,#F1EFE9)] text-[var(--bwos-muted,#5E6B7B)]"
            aria-label="Close Search"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[65vh] overflow-y-auto p-2 space-y-3">
          {remoteHits.length > 0 && (
            <div>
              <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-[#0E6954] dark:text-[#D7B158]">
                Records found
              </div>
              {remoteHits.map((hit) => (
                <button
                  key={`${hit.entity}-${hit.id}`}
                  type="button"
                  onClick={() => go(hit.path)}
                  className="w-full text-left px-3 py-2 rounded-xl hover:bg-[var(--bwos-surface-2,#F5F2EB)] flex items-center justify-between gap-2 cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate">{hit.label}</div>
                    {hit.subtitle && <div className="text-[11px] text-[var(--bwos-muted,#5E6B7B)] truncate">{hit.subtitle}</div>}
                  </div>
                  <span className="text-[10px] uppercase font-semibold px-2 py-0.5 rounded bg-[#0E6954]/10 text-[#0E6954]">
                    {hit.entity}
                  </span>
                </button>
              ))}
            </div>
          )}

          <div>
            <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-[var(--bwos-muted,#5E6B7B)]">
              Workspaces & Desks
            </div>
            {navMatches.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => go(item.path)}
                  className="w-full text-left px-3 py-2 rounded-xl hover:bg-[var(--bwos-surface-2,#F5F2EB)] flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Icon className="w-4 h-4 text-[#0E6954] dark:text-[#D7B158] shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[var(--bwos-ink,#070E1A)] truncate">{item.label}</div>
                      <div className="text-[11px] text-[var(--bwos-muted,#5E6B7B)] truncate">{item.description}</div>
                    </div>
                  </div>
                  <ArrowRight className="w-3.5 h-3.5 opacity-45 shrink-0" />
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
