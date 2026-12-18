import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, X } from 'lucide-react';
import { apiPost } from '../../lib/api';
import { extractErrorMessage } from '../../lib/http-messages';
import type { PartnerSession } from './types';
import { Field, GhostButton, GoldButton, inputClass, PP } from './ui';

export function ReferClientDialog({
  session,
  open,
  onClose,
  onDone,
}: {
  session: PartnerSession;
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [form, setForm] = useState({ clientName: '', clientPhone: '', clientEmail: '', propertyPriceAed: '', propertyCommunity: '', note: '' });
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const affiliate = session.partner.partnerType === 'Affiliate';

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  function reset() {
    setForm({ clientName: '', clientPhone: '', clientEmail: '', propertyPriceAed: '', propertyCommunity: '', note: '' });
    setConsent(false);
    setErr(null);
    setDone(null);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const price = Number(String(form.propertyPriceAed).replace(/[^\d.]/g, ''));
      const res = await apiPost<{ referenceCode: string }>(
        '/api/v1/partner-portal/referrals',
        {
          clientName: form.clientName.trim(),
          clientPhone: form.clientPhone.trim(),
          clientEmail: form.clientEmail.trim() || undefined,
          propertyPriceAed: price > 0 ? price : undefined,
          propertyCommunity: form.propertyCommunity.trim() || undefined,
          note: form.note.trim() || undefined,
          clientConsent: consent,
        },
        { skipAuth: true },
      );
      setDone(res.referenceCode);
      onDone();
    } catch (error) {
      setErr(extractErrorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm(f => ({ ...f, [k]: e.target.value }));

  return (
    <dialog
      ref={ref}
      onClose={() => {
        reset();
        onClose();
      }}
      className="m-auto w-[min(560px,calc(100vw-24px))] rounded-2xl p-0 backdrop:bg-[#070E1A]/60 backdrop:backdrop-blur-[2px]"
      aria-labelledby="refer-title"
    >
      <div className="flex items-start justify-between gap-4 border-b px-6 py-5" style={{ borderColor: PP.line }}>
        <div>
          <h2 id="refer-title" className="text-[18px] font-semibold" style={{ color: PP.ink }}>Refer a client</h2>
          <p className="mt-0.5 text-[13px]" style={{ color: PP.muted }}>A Betterway adviser will contact them and keep you updated here.</p>
        </div>
        <button type="button" onClick={() => ref.current?.close()} className="rounded-lg p-1.5 hover:bg-[#F1EFE9]" aria-label="Close">
          <X className="h-5 w-5" style={{ color: PP.muted }} />
        </button>
      </div>

      {done ? (
        <div className="px-6 py-8 text-center">
          <CheckCircle2 className="mx-auto h-10 w-10" style={{ color: PP.good }} />
          <p className="mt-3 text-[16px] font-semibold" style={{ color: PP.ink }}>Referral received</p>
          <p className="mt-1 text-[13.5px]" style={{ color: PP.muted }}>
            Reference <span className="font-mono font-semibold" style={{ color: PP.ink }}>{done}</span>. It is time-stamped to you and now shows under Clients.
          </p>
          <div className="mt-6 flex justify-center gap-2">
            <GhostButton onClick={reset}>Refer another</GhostButton>
            <GoldButton onClick={() => ref.current?.close()}>Done</GoldButton>
          </div>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4 px-6 py-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Client's full name">
              <input required minLength={2} maxLength={120} value={form.clientName} onChange={set('clientName')} className={inputClass} autoComplete="off" />
            </Field>
            <Field label="Mobile or WhatsApp">
              <input required type="tel" minLength={7} maxLength={40} value={form.clientPhone} onChange={set('clientPhone')} placeholder="+971 5x xxx xxxx" className={inputClass} autoComplete="off" />
            </Field>
            <Field label="Email (optional)">
              <input type="email" maxLength={160} value={form.clientEmail} onChange={set('clientEmail')} className={inputClass} autoComplete="off" />
            </Field>
            <Field label="Property price, AED (optional)">
              <input inputMode="numeric" value={form.propertyPriceAed} onChange={set('propertyPriceAed')} placeholder="e.g. 2,000,000" className={inputClass} />
            </Field>
          </div>
          <Field label="Community or project (optional)">
            <input maxLength={120} value={form.propertyCommunity} onChange={set('propertyCommunity')} className={inputClass} />
          </Field>
          <Field label="Anything the adviser should know? (optional)">
            <textarea maxLength={800} rows={2} value={form.note} onChange={set('note')} className={`${inputClass} resize-none`} />
          </Field>
          <label className="flex items-start gap-3 rounded-xl border p-3 text-[13px]" style={{ borderColor: PP.line, color: PP.body }}>
            <input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} required className="mt-0.5 h-4 w-4 accent-[#8A6518]" />
            <span>The client agreed that Betterway Mortgages may contact them about a mortgage.</span>
          </label>
          {affiliate && (
            <p className="rounded-xl px-3 py-2 text-[12.5px]" style={{ background: PP.goldTint, color: PP.goldText }}>
              As an affiliate you introduce the client only. Leave mortgage advice and rates to the Betterway adviser.
            </p>
          )}
          {err && <p className="text-[13px]" role="alert" style={{ color: '#8A2A17' }}>{err}</p>}
          <div className="flex justify-end gap-2 pt-1">
            <GhostButton onClick={() => ref.current?.close()}>Cancel</GhostButton>
            <GoldButton type="submit" disabled={busy || !consent}>{busy ? 'Sending…' : 'Send referral'}</GoldButton>
          </div>
        </form>
      )}
    </dialog>
  );
}
