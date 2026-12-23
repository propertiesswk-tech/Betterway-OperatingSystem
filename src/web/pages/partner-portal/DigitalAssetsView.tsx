import React, { useEffect, useState } from 'react';
import { Download, FileText, RotateCcw } from 'lucide-react';
import { type KitDesign, KitProblem, LatePicture, LookChoice, saveFile } from '../../components/BrandKit';
import { apiGet } from '../../lib/api';
import { PageHeader } from '../../ui/kit';
import type { PartnerSession } from './types';
import { Card, Field, inputClass, MainButton, PP, QuietButton } from './ui';

type Words = { headline: string; subline: string };

/** Betterway's designs with the partner's own name, number and client link. The pictures come from the server. */
export function DigitalAssetsView({ session }: { session: PartnerSession }) {
  const p = session.partner;
  const [designs, setDesigns] = useState<KitDesign[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [id, setId] = useState('share');
  const [look, setLook] = useState<'light' | 'dark'>('light');
  const [edits, setEdits] = useState<Record<string, Words>>({});
  const [contact, setContact] = useState({
    name: p.contactName || p.companyName || '',
    company: p.companyName && p.companyName !== p.contactName ? p.companyName : '',
    phone: p.phone || '',
    email: p.email || '',
  });

  const load = () => {
    setError(null);
    apiGet<{ designs: KitDesign[] }>('/api/v1/partner-portal/designs').then((r) => setDesigns(r.designs)).catch(setError);
  };
  useEffect(load, []);
  const d = designs?.find((x) => x.id === id) ?? designs?.[0];

  const address = (x: KitDesign, ext: 'png' | 'pdf') => {
    const words = edits[x.id];
    return `/api/v1/partner-portal/designs/${x.id}.${ext}?${new URLSearchParams({ look, ...contact, ...words })}`;
  };
  const words: Words = (d && edits[d.id]) ?? { headline: d?.headline ?? '', subline: d?.subline ?? '' };
  const setWord = (k: keyof Words, v: string) => d && setEdits((e) => ({ ...e, [d.id]: { ...words, [k]: v } }));

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Tools" title="Cards & social posts" subtitle="Betterway designs with your name, number and QR code. Change the words, look at the result, then save it." />
      {!designs || !d ? (
        <KitProblem error={error} retry={load} />
      ) : (
        <>
          <ul className="flex gap-3 overflow-x-auto pb-1" aria-label="Designs">
            {designs.map((x) => (
              <li key={x.id} className="shrink-0">
                <button
                  type="button"
                  aria-pressed={x.id === d.id}
                  onClick={() => setId(x.id)}
                  className="w-[150px] cursor-pointer rounded-2xl border p-2.5 text-left"
                  style={{ background: PP.card, borderColor: x.id === d.id ? '#0E6954' : PP.line, boxShadow: x.id === d.id ? '0 0 0 2px #0E6954' : undefined }}
                >
                  <span className="grid h-[120px] place-items-center overflow-hidden rounded-lg" style={{ background: 'var(--bwos-surface-2,#EAE6DC)' }}>
                    <img src={`/api/v1/partner-portal/designs/${x.id}.png?look=${look}&small=1`} alt="" loading="lazy" className="max-h-[112px] w-auto max-w-[120px] object-contain" />
                  </span>
                  <span className="mt-2 block text-[13px] font-semibold" style={{ color: PP.ink }}>{x.name}</span>
                </button>
              </li>
            ))}
          </ul>

          <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
            <Card title="Your words and details" subtitle="Only for these pictures. Your profile stays as it is.">
              <div className="space-y-3.5">
                <LookChoice value={look} onChange={setLook} />
                {d.headline && (
                  <>
                    <Field label="Headline">
                      <textarea rows={2} maxLength={90} value={words.headline} onChange={(e) => setWord('headline', e.target.value)} className={inputClass} />
                    </Field>
                    <Field label="Line below">
                      <textarea rows={3} maxLength={180} value={words.subline} onChange={(e) => setWord('subline', e.target.value)} className={inputClass} />
                    </Field>
                  </>
                )}
                {(['name', 'company', 'phone', 'email'] as const).map((k) => (
                  <Field key={k} label={{ name: 'Name', company: 'Company', phone: 'Phone', email: 'E-mail' }[k]}>
                    <input value={contact[k]} maxLength={80} onChange={(e) => setContact((c) => ({ ...c, [k]: e.target.value }))} className={inputClass} />
                  </Field>
                ))}
                {!session.clientLink && (
                  <p className="rounded-xl px-3 py-2 text-[12.5px]" style={{ background: PP.warnTint, color: PP.warn }}>
                    Your plan has no personal client link, so the pictures show your details without a QR code.
                  </p>
                )}
                {edits[d.id] && (
                  <QuietButton onClick={() => setEdits(({ [d.id]: _, ...rest }) => rest)} className="w-full">
                    <RotateCcw className="h-4 w-4" /> Use our words
                  </QuietButton>
                )}
              </div>
            </Card>

            <Card
              title={d.name}
              subtitle={d.use}
              action={
                <div className="flex flex-wrap gap-2">
                  {d.print && (
                    <QuietButton onClick={() => saveFile(address(d, 'pdf'))}>
                      <FileText className="h-4 w-4" /> Save PDF
                    </QuietButton>
                  )}
                  <MainButton onClick={() => saveFile(address(d, 'png'))}>
                    <Download className="h-4 w-4" /> Save picture
                  </MainButton>
                </div>
              }
            >
              <div className="mx-auto" style={{ maxWidth: d.w >= d.h ? 760 : Math.round((620 * d.w) / d.h) }}>
                <LatePicture key={d.id} src={`${address(d, 'png')}&small=1`} d={d} />
              </div>
              <p className="mt-3 text-[12.5px]" style={{ color: PP.muted }}>
                Please leave the Betterway name and licence line on every picture.
              </p>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
