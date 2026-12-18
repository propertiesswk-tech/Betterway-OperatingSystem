import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, Download, MessageSquareText, Search, Send } from 'lucide-react';
import QRCode from 'qrcode';
import { apiPost } from '../../lib/api';
import { extractErrorMessage } from '../../lib/http-messages';
import type { PartnerClient, PartnerSession } from './types';
import { aed, Card, CopyField, EmptyNote, GhostButton, GoldButton, inputClass, LoadState, PayoutPill, PP, StageTracker, shortDate, usePortalData } from './ui';

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'active', label: 'In progress' },
  { id: 'disbursed', label: 'Disbursed' },
  { id: 'closed', label: 'Closed' },
] as const;

export function ClientsView({ session, onRefer, refreshKey }: { session: PartnerSession; onRefer: () => void; refreshKey: number }) {
  const { data, error, loading, reload } = usePortalData<{ clients: PartnerClient[] }>('/api/v1/partner-portal/clients');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['id']>('all');
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    if (refreshKey) reload();
  }, [refreshKey, reload]);

  const clients = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (data?.clients ?? []).filter(c => {
      if (filter === 'active' && (c.milestoneKey === 'disbursed' || c.milestoneKey === 'closed')) return false;
      if (filter === 'disbursed' && c.milestoneKey !== 'disbursed') return false;
      if (filter === 'closed' && c.milestoneKey !== 'closed') return false;
      return !q || c.clientFirstName.toLowerCase().includes(q) || c.ref.toLowerCase().includes(q);
    });
  }, [data, query, filter]);

  const counts = useMemo(() => {
    const all = data?.clients ?? [];
    return {
      all: all.length,
      active: all.filter(c => c.milestoneKey !== 'disbursed' && c.milestoneKey !== 'closed').length,
      disbursed: all.filter(c => c.milestoneKey === 'disbursed').length,
      closed: all.filter(c => c.milestoneKey === 'closed').length,
    };
  }, [data]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-semibold tracking-tight" style={{ color: PP.ink }}>Clients</h1>
          <p className="mt-1 text-[14px]" style={{ color: PP.muted }}>
            Every client you introduced, where their mortgage is and what you will earn.
          </p>
        </div>
        <GoldButton onClick={onRefer}>
          <Send className="h-4 w-4" /> Refer a client
        </GoldButton>
      </div>

      {session.clientLink && <ClientLinkCard link={session.clientLink} code={session.partner.partnerCode} />}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Filter clients">
          {FILTERS.map(f => (
            <button
              key={f.id}
              type="button"
              role="tab"
              aria-selected={filter === f.id}
              onClick={() => setFilter(f.id)}
              className="rounded-full border px-3 py-1.5 text-[13px] font-medium transition-colors"
              style={filter === f.id ? { background: PP.navy, borderColor: PP.navy, color: '#fff' } : { borderColor: PP.line, color: PP.body, background: '#fff' }}
            >
              {f.label} <span className="tabular-nums opacity-70">{counts[f.id]}</span>
            </button>
          ))}
        </div>
        <label className="relative block sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2" style={{ color: PP.muted }} />
          <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search name or reference" className={`${inputClass} pl-9`} aria-label="Search clients" />
        </label>
      </div>

      <LoadState loading={loading && !data} error={error} onRetry={reload} />

      {data && !data.clients.length && (
        <EmptyNote title="No clients yet" action={<GoldButton onClick={onRefer}>Refer your first client</GoldButton>}>
          Refer a client, or share your personal link. Each client appears here with a live tracker.
        </EmptyNote>
      )}
      {data && data.clients.length > 0 && !clients.length && <EmptyNote title="No clients match">Try another name, reference or filter.</EmptyNote>}

      {clients.length > 0 && (
        <Card padded={false}>
          <div className="hidden grid-cols-[1.3fr_2fr_1fr_1fr_auto] gap-4 border-b px-5 py-3 text-[12.5px] font-medium lg:grid" style={{ borderColor: PP.line, color: PP.muted }}>
            <span>Client</span>
            <span>Progress</span>
            <span className="text-right">Loan</span>
            <span className="text-right">Your payout</span>
            <span className="w-5" />
          </div>
          <ul>
            {clients.map(c => (
              <ClientRow key={c.ref} client={c} expanded={open === c.ref} onToggle={() => setOpen(open === c.ref ? null : c.ref)} canAsk={session.features.update_requests} showBank={session.features.lender_names} />
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

function ClientRow({
  client: c,
  expanded,
  onToggle,
  canAsk,
  showBank,
}: {
  client: PartnerClient;
  expanded: boolean;
  onToggle: () => void;
  canAsk: boolean;
  showBank: boolean;
}) {
  return (
    <li className="border-b last:border-b-0" style={{ borderColor: PP.line }}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        className="grid w-full grid-cols-1 gap-3 px-5 py-4 text-left transition-colors hover:bg-[#FBFAF7] lg:grid-cols-[1.3fr_2fr_1fr_1fr_auto] lg:items-center lg:gap-4"
      >
        <span className="min-w-0">
          <span className="block truncate text-[14.5px] font-semibold" style={{ color: PP.ink }}>{c.clientFirstName}</span>
          <span className="block text-[12px]" style={{ color: PP.muted }}>{c.ref} · {c.source}</span>
        </span>
        <span className="min-w-0">
          <StageTracker milestoneKey={c.milestoneKey} />
          <span className="mt-1 block text-[12px]" style={{ color: PP.muted }}>
            Step {Math.min(c.step, c.totalSteps)} of {c.totalSteps}: {c.stage}
          </span>
        </span>
        <span className="text-[14px] tabular-nums lg:text-right" style={{ color: PP.ink }}>
          <span className="mr-2 text-[12px] lg:hidden" style={{ color: PP.muted }}>Loan</span>
          {aed(c.loanAed, { compact: true })}
        </span>
        <span className="flex items-center gap-2 lg:flex-col lg:items-end lg:gap-1">
          <span className="text-[14px] font-semibold tabular-nums" style={{ color: PP.ink }}>
            {c.paidAed > 0 ? aed(c.paidAed) : c.expectedPayoutAed !== null ? aed(c.expectedPayoutAed) : '—'}
          </span>
          <PayoutPill state={c.payoutState} />
        </span>
        <ChevronDown className={`hidden h-5 w-5 transition-transform lg:block ${expanded ? 'rotate-180' : ''}`} style={{ color: PP.muted }} />
      </button>
      {expanded && <ClientDetail client={c} canAsk={canAsk} showBank={showBank} />}
    </li>
  );
}

function ClientDetail({ client: c, canAsk, showBank }: { client: PartnerClient; canAsk: boolean; showBank: boolean }) {
  const [message, setMessage] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [err, setErr] = useState<string | null>(null);

  async function ask() {
    setState('sending');
    setErr(null);
    try {
      await apiPost(`/api/v1/partner-portal/clients/${encodeURIComponent(c.ref)}/update-request`, { message: message.trim() || undefined }, { skipAuth: true });
      setState('sent');
    } catch (e) {
      setErr(extractErrorMessage(e));
      setState('idle');
    }
  }

  return (
    <div className="grid gap-5 px-5 pb-5 lg:grid-cols-[1.4fr_1fr]" style={{ background: '#FBFAF7' }}>
      <div className="pt-4">
        <p className="text-[13px] font-semibold" style={{ color: PP.ink }}>What happens next</p>
        <p className="mt-1 text-[13.5px]" style={{ color: PP.body }}>{c.nextStep}</p>
        <dl className="mt-4 grid grid-cols-2 gap-3 text-[13px] sm:grid-cols-3">
          <Detail label="Referred" value={shortDate(c.submittedAt)} />
          <Detail label="Last update" value={shortDate(c.updatedAt)} />
          <Detail label="Disbursed" value={shortDate(c.disbursedAt)} />
          {c.payoutDueOn && <Detail label="Payout due by" value={shortDate(c.payoutDueOn)} />}
          {c.paidAed > 0 && <Detail label="Paid to you" value={aed(c.paidAed)} />}
          {showBank && c.bankName && <Detail label="Bank" value={c.bankName} />}
        </dl>
      </div>
      {canAsk && c.milestoneKey !== 'closed' && (
        <div className="rounded-xl border bg-white p-4 lg:mt-4" style={{ borderColor: PP.line }}>
          <p className="flex items-center gap-2 text-[13.5px] font-semibold" style={{ color: PP.ink }}>
            <MessageSquareText className="h-4 w-4" style={{ color: PP.goldText }} /> Ask for an update
          </p>
          {state === 'sent' ? (
            <p className="mt-2 text-[13px]" role="status" style={{ color: PP.good }}>Sent. The Betterway team will get back to you.</p>
          ) : (
            <>
              <textarea value={message} onChange={e => setMessage(e.target.value)} maxLength={500} rows={2} placeholder="Optional note for the team" className={`${inputClass} mt-2 resize-none`} aria-label="Note for the Betterway team" />
              {err && <p className="mt-1 text-[12.5px]" style={{ color: '#8A2A17' }}>{err}</p>}
              <GhostButton onClick={ask} disabled={state === 'sending'} className="mt-2 w-full">
                {state === 'sending' ? 'Sending…' : 'Send request'}
              </GhostButton>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt style={{ color: PP.muted }}>{label}</dt>
      <dd className="font-medium" style={{ color: PP.ink }}>{value}</dd>
    </div>
  );
}

function ClientLinkCard({ link, code }: { link: string; code: string }) {
  const [qr, setQr] = useState<string | null>(null);
  useEffect(() => {
    QRCode.toDataURL(link, { margin: 1, width: 360, color: { dark: '#070E1A', light: '#FFFFFF' } })
      .then(setQr)
      .catch(() => setQr(null));
  }, [link]);
  return (
    <Card padded>
      <div className="grid items-center gap-5 sm:grid-cols-[1fr_auto]">
        <div>
          <p className="text-[15px] font-semibold" style={{ color: PP.ink }}>Your personal client link</p>
          <p className="mb-3 mt-1 text-[13px]" style={{ color: PP.muted }}>
            Put it on WhatsApp, your listings or your email signature. Anyone who applies through it is linked to you as {code}.
          </p>
          <CopyField label="Link" value={link} />
        </div>
        {qr && (
          <div className="flex flex-col items-center gap-2">
            <img src={qr} alt="QR code for your client link" width={112} height={112} className="rounded-lg border" style={{ borderColor: PP.line }} />
            <a href={qr} download={`betterway-${code}-qr.png`} className="inline-flex items-center gap-1 text-[12.5px] font-semibold" style={{ color: PP.goldText }}>
              <Download className="h-3.5 w-3.5" /> Download QR
            </a>
          </div>
        )}
      </div>
    </Card>
  );
}
