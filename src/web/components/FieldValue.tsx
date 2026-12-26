import React from 'react';
import { fmtDate, fmtDateTime, fmtMoney, fmtPhone } from '../lib/format';
import type { WebEntityField } from '../lib/meta';
import { StatusBadge } from '../ui/kit';

export const isEmptyValue = (v: unknown) => v === null || v === undefined || v === '';

/** One field of a record in words: the linked record's name, the choice's name, Yes or No, a date, an amount. */
export function FieldValue({ field, value, label, plain, currency = 'AED' }: { field: WebEntityField; value: unknown; label?: string; plain?: boolean; currency?: string }) {
  if (label) return <>{label}</>;
  if (isEmptyValue(value)) return <>—</>;
  const chosen = field.options?.find((o) => typeof o !== 'string' && o.value === value);
  if (chosen && typeof chosen !== 'string') return <>{chosen.label ?? chosen.value}</>;
  const { type, name } = field;
  if (type === 'bool') return <>{value === true || value === 1 || value === '1' ? 'Yes' : 'No'}</>;
  // A hidden amount arrives as dots, not as a number.
  if (type === 'money') return <>{Number.isFinite(Number(value)) ? fmtMoney(value, currency, Number.isInteger(Number(value)) ? 0 : 2) : String(value)}</>;
  if (type === 'percent') return <>{Number.isFinite(Number(value)) ? `${value}%` : String(value)}</>;
  if (type === 'datetime' || /_at$/i.test(name)) return <>{fmtDateTime(value)}</>;
  if (type === 'date' || /date$/i.test(name)) return <>{fmtDate(value)}</>;
  if (type === 'phone') return <>{fmtPhone(value)}</>;
  if (/status|stage|state$/i.test(name)) return plain ? <>{String(value).replace(/_/g, ' ')}</> : <StatusBadge status={value} />;
  if (type === 'url' && /^https?:\/\//i.test(String(value))) {
    return (
      <a href={String(value)} target="_blank" rel="noopener noreferrer" className="text-[var(--bwos-emerald,#0E6954)] underline break-all">
        {String(value)}
      </a>
    );
  }
  if (typeof value === 'object') {
    const list = Array.isArray(value) ? value : null;
    if (list?.every((x) => typeof x !== 'object')) return <>{list.length ? list.join(', ') : '—'}</>;
    return <pre className="whitespace-pre-wrap break-words font-mono text-[11px] max-h-64 overflow-auto">{JSON.stringify(value, null, 2)}</pre>;
  }
  // A stored code such as "expat_resident".
  if (type === 'select' && /^[a-z]+(_[a-z0-9]+)*$/.test(String(value))) {
    const words = String(value).replace(/_/g, ' ');
    return <>{words[0]!.toUpperCase() + words.slice(1)}</>;
  }
  return <span className="whitespace-pre-line">{String(value)}</span>;
}
