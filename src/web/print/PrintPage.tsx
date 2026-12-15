import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Eye, EyeOff, Printer } from 'lucide-react';
import { BwLogo } from '../components/BwBrand';
import { apiGet } from '../lib/api';
import { fmtDateTime, fmtMoney } from '../lib/format';
import { ActionButton, CorporateFooterBar } from '../ui/kit';
import { SovereignMonogramSeal } from '../components/ui/CorporatePrimitives21';

export function PrintPage() {
  const { entity = 'mortgage_cases', id = '' } = useParams();
  const navigate = useNavigate();
  const [record, setRecord] = useState<Record<string, unknown> | null>(null);
  const [blindMode, setBlindMode] = useState(false);

  useEffect(() => {
    if (!id) return;
    apiGet<{ row?: Record<string, unknown>; item?: Record<string, unknown> }>(
      `/api/e/${encodeURIComponent(entity)}/${encodeURIComponent(id)}`,
    )
      .then((res) => setRecord(res?.row || res?.item || (res as Record<string, unknown>)))
      .catch(() => setRecord(null));
  }, [entity, id]);

  const entries = record
    ? Object.entries(record).filter(([k]) => !['password_hash', 'totp_secret'].includes(k))
    : [];

  return (
    <div className="min-h-screen bg-slate-100 text-[#070E1A] p-4 sm:p-8 print:bg-white print:p-0">
      <div className="max-w-4xl mx-auto mb-4 flex flex-wrap items-center justify-between gap-2 print:hidden">
        <ActionButton variant="secondary" size="sm" icon={<ArrowLeft className="w-3.5 h-3.5" />} onClick={() => navigate(-1)}>
          Back
        </ActionButton>
        <div className="flex items-center gap-2">
          <ActionButton
            variant="secondary"
            size="sm"
            icon={blindMode ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            onClick={() => setBlindMode((v) => !v)}
          >
            {blindMode ? 'Show Contact Details' : 'Blind Client Copy'}
          </ActionButton>
          <ActionButton variant="primary" size="sm" icon={<Printer className="w-3.5 h-3.5" />} onClick={() => window.print()}>
            Print / Save PDF
          </ActionButton>
        </div>
      </div>

      <article className="max-w-4xl mx-auto bg-white p-8 rounded-2xl shadow-lg border border-slate-200 print:shadow-none print:border-0">
        <div className="flex items-start justify-between pb-6 border-b border-slate-200 mb-6">
          <div className="space-y-2">
            <BwLogo variant="master" style={{ height: 32 }} tone="light" />
            <div className="text-xs uppercase tracking-[0.16em] text-[#0E6954] font-bold">
              Official Sovereign Summary Packet — {entity.replace(/_/g, ' ')}
            </div>
          </div>
          <SovereignMonogramSeal />
        </div>

        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs mb-8">
          {entries.map(([k, v]) => {
            const isSensitive = /phone|email|passport|emirates_id/i.test(k);
            const display =
              blindMode && isSensitive
                ? '•••••••• (Redacted in Blind Copy)'
                : v === null || v === undefined || v === ''
                  ? '—'
                  : /amount|price|salary|loan|fee|aed/i.test(k) && !Number.isNaN(Number(v))
                    ? fmtMoney(Number(v))
                    : /_at$|date$/i.test(k) && typeof v === 'string'
                      ? fmtDateTime(v)
                      : typeof v === 'object'
                        ? JSON.stringify(v)
                        : String(v);
            return (
              <div key={k} className="p-3 rounded-lg border border-slate-200">
                <dt className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">
                  {k.replace(/_/g, ' ')}
                </dt>
                <dd className="mt-0.5 font-semibold">{display}</dd>
              </div>
            );
          })}
        </dl>

        <CorporateFooterBar />
      </article>
    </div>
  );
}
