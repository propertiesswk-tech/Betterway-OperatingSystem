import React, { useCallback, useEffect, useState } from 'react';
import { Download, FileText, RotateCcw, Save } from 'lucide-react';
import { type DesignEdits, editQuery, isEdited, onlyChanges, startOf } from '@shared/card-edits';
import { type KitDesign, KitProblem, LatePicture, LookChoice, saveFile } from '../../components/BrandKit';
import { DesignFields } from '../../components/DesignEditor';
import { apiDelete, apiGet, apiPut } from '../../lib/api';
import { useToast } from '../../lib/toast';
import { PageHeader } from '../../ui/kit';
import type { PartnerSession } from './types';
import { Card, Field, inputClass, MainButton, PP, QuietButton } from './ui';

const BASE = '/api/v1/partner-portal/designs';
const CONTACT = { name: 'Name', company: 'Company', phone: 'Phone', email: 'E-mail' } as const;
type Contact = Record<keyof typeof CONTACT, string>;
interface Saved { designs: KitDesign[]; contact: Contact; edits: Record<string, DesignEdits>; version: string }

/** Betterway's designs with the partner's own details, words and pictures. Kept on the server, so they are there next time. */
export function DigitalAssetsView({ session }: { session: PartnerSession }) {
  const toast = useToast();
  const [saved, setSaved] = useState<Saved | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [id, setId] = useState('share');
  const [look, setLook] = useState<'light' | 'dark'>('light');
  /** What was typed and is not saved yet, by design. */
  const [typed, setTyped] = useState<Record<string, DesignEdits>>({});
  const [contact, setContact] = useState<Contact | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    await apiGet<Saved>(BASE).then(setSaved).catch(setError);
  }, []);
  useEffect(() => void load(), [load]);
  const d = saved?.designs.find((x) => x.id === id) ?? saved?.designs[0];
  if (!saved || !d) return <Page><KitProblem error={error} retry={() => void load()} /></Page>;

  const details = contact ?? saved.contact;
  const value = typed[d.id] ?? startOf(d, saved.edits[d.id]);
  const forget = () => setTyped(({ [d.id]: _, ...rest }) => rest);
  const dirty = Boolean(Object.keys(typed).length || contact);
  const address = (x: KitDesign, ext: 'png' | 'pdf') =>
    `${BASE}/${x.id}.${ext}?look=${look}&v=${saved.version}${contact ? `&${new URLSearchParams(contact)}` : ''}${editQuery(typed[x.id] ? onlyChanges(x, typed[x.id]) : null)}`;

  async function run(job: () => Promise<unknown>, done: string, after: () => void) {
    setBusy(true);
    try {
      await job();
      await load();
      after();
      toast.success(done);
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }
  const save = () => run(async () => {
    if (contact) await apiPut(`${BASE}/contact`, contact);
    // Also what was typed on another design before this one was opened.
    for (const x of saved.designs) if (typed[x.id]) await apiPut(`${BASE}/${x.id}`, { edits: onlyChanges(x, typed[x.id]) });
  }, 'Saved. It is here again next time.', () => {
    setTyped({});
    setContact(null);
  });

  return (
    <Page>
      <ul className="-m-1 flex gap-3 overflow-x-auto p-1" aria-label="Designs">
        {saved.designs.map((x) => (
          <li key={x.id} className="shrink-0">
            <button
              type="button"
              aria-pressed={x.id === d.id}
              onClick={() => setId(x.id)}
              className="w-[150px] cursor-pointer rounded-2xl border p-2.5 text-left"
              style={{ background: PP.card, borderColor: x.id === d.id ? '#0E6954' : PP.line, boxShadow: x.id === d.id ? '0 0 0 2px #0E6954' : undefined }}
            >
              <span className="grid h-[120px] place-items-center overflow-hidden rounded-lg" style={{ background: 'var(--bwos-surface-2,#EAE6DC)' }}>
                <img src={`${BASE}/${x.id}.png?look=${look}&small=1&v=${saved.version}`} alt="" loading="lazy" className="max-h-[112px] w-auto max-w-[120px] object-contain" />
              </span>
              <span className="mt-2 block text-[13px] font-semibold" style={{ color: PP.ink }}>{x.name}</span>
            </button>
          </li>
        ))}
      </ul>

      <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
        <Card title="Your words and details" subtitle="Your profile at Betterway stays as it is.">
          <div className="space-y-4">
            <LookChoice value={look} onChange={setLook} />
            <DesignFields key={d.id} d={d} value={value} onChange={(v) => setTyped((t) => ({ ...t, [d.id]: v }))} pictureAddress={`${BASE}/${d.id}/picture`} />
            {(Object.keys(CONTACT) as Array<keyof Contact>).map((k) => (
              <Field key={k} label={CONTACT[k]}>
                <input value={details[k]} maxLength={80} onChange={(e) => setContact({ ...details, [k]: e.target.value })} className={inputClass} />
              </Field>
            ))}
            {!session.clientLink && (
              <p className="rounded-xl px-3 py-2 text-[12.5px]" style={{ background: PP.warnTint, color: PP.warn }}>
                Your plan has no personal client link, so the pictures show your details without a QR code.
              </p>
            )}
            <MainButton onClick={() => void save()} disabled={!dirty || busy || !details.name.trim()} className="w-full">
              <Save className="h-4 w-4" /> Save my changes
            </MainButton>
            {(typed[d.id] || isEdited(saved.edits[d.id])) && (
              <QuietButton onClick={() => (isEdited(saved.edits[d.id]) ? void run(() => apiDelete(`${BASE}/${d.id}`), 'The Betterway design is back.', forget) : forget())} disabled={busy} className="w-full">
                <RotateCcw className="h-4 w-4" /> Back to the Betterway design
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
    </Page>
  );
}

function Page({ children }: { children: React.ReactNode }) {
  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Tools" title="Cards & social posts" subtitle="Betterway designs with your name, number and QR code. Change the words, look at the result, then save it." />
      {children}
    </div>
  );
}
