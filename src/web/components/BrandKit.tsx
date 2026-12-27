import React, { useCallback, useEffect, useState } from 'react';
import DOMPurify from 'dompurify';
import { Archive, Check, Copy, Download, ExternalLink, PencilLine, Printer, Send } from 'lucide-react';
import { type DesignEdits, type EditableDesign, editQuery, isEdited } from '@shared/card-edits';
import { apiDelete, apiGet, apiPut } from '../lib/api';
import { useLiveReload } from '../lib/live';
import { useToast } from '../lib/toast';
import { ActionButton, ErrorBox, SectionCard, SkeletonRows } from '../ui/kit';
import { DesignEditor } from './DesignEditor';

export interface KitPerson {
  slug: string; name: string; nameAr: string; title: string; phone: string; email: string; linkedin: string; staffNo: string; link: string; mine: boolean;
  photo: string;
  /** False when the photo came with the system, so there is nothing to remove. */
  ownPhoto: boolean;
  /** The photo that is shown after the person's own one is removed. Empty: the first letters of the name. */
  photoWithout: string;
  /** What you may change: everything, only the personal part of your own card, or nothing. */
  right: 'all' | 'own' | '';
  /** The person's own changes, by design. */
  edits: Record<string, DesignEdits>;
  /** Changes with every detail, photo and edited design: part of each picture's address, so a new number shows at once. */
  version: string;
}
export interface KitDesign extends EditableDesign { use: string; w: number; h: number; group: 'card' | 'profile' | 'post'; print: boolean }
export interface KitData { mine: string | null; people: KitPerson[]; designs: KitDesign[]; signature: EditableDesign; canAdd: boolean }
type Look = 'light' | 'dark';

export const boxClass = 'w-full rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.14))] bg-[var(--bwos-surface,#FFFFFF)] px-3 text-sm';

/** Saves a file from our own server under its own name. */
export function saveFile(url: string): void {
  const a = document.createElement('a');
  a.href = `${url}${url.includes('?') ? '&' : '?'}save=1`;
  a.download = '';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export function useBrandKit() {
  const [data, setData] = useState<KitData | null>(null);
  const [error, setError] = useState<unknown>(null);
  const reload = useCallback(() => {
    apiGet<KitData>('/api/v1/brand-kit').then((d) => { setData(d); setError(null); }).catch(setError);
  }, []);
  useEffect(reload, [reload]);
  useLiveReload(reload, ['digital_cards', 'users']);
  return { data, error, reload };
}

/** Light or dark: the two colours every design has. */
export function LookChoice({ value, onChange }: { value: Look; onChange: (l: Look) => void }) {
  return (
    <div role="group" aria-label="Colour" className="inline-flex rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.14))] p-1">
      {(['light', 'dark'] as const).map((l) => (
        <button key={l} type="button" aria-pressed={value === l} onClick={() => onChange(l)} className={`inline-flex min-h-9 items-center gap-2 rounded-lg px-3 text-xs font-semibold cursor-pointer ${value === l ? 'bg-[#0E6954] text-white' : 'text-[var(--bwos-ink,#070E1A)]'}`}>
          <span aria-hidden="true" className={`h-3 w-3 rounded-full border border-[#516075]/40 ${l === 'light' ? 'bg-white' : 'bg-[#070E1A]'}`} />
          {l === 'light' ? 'Light' : 'Dark'}
        </button>
      ))}
    </div>
  );
}

/** A design with its own proportions, so the page does not jump while the picture loads. */
export function DesignPicture({ src, d, alt, className = '' }: { src: string; d: { w: number; h: number }; alt: string; className?: string }) {
  return <img src={src} width={d.w} height={d.h} alt={alt} loading="lazy" className={`block h-auto w-full border border-[var(--bwos-border,rgba(7,14,26,0.12))] bg-[var(--bwos-surface-2,#EAE6DC)] ${className}`} style={{ aspectRatio: `${d.w} / ${d.h}` }} />;
}

/** Cards, badge, banners, posts and e-mail signature of one person. */
export function BrandKit({ person, designs, signatureDesign, onChanged }: { person: KitPerson; designs: KitDesign[]; signatureDesign: EditableDesign; onChanged: () => void }) {
  const toast = useToast();
  const [look, setLook] = useState<Look>('light');
  const [editing, setEditing] = useState<EditableDesign | null>(null);
  const [signature, setSignature] = useState('');
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const base = `/api/v1/brand-kit/${encodeURIComponent(person.slug)}`;
  const { version, edits } = person;

  useEffect(() => {
    let alive = true;
    setSignature('');
    apiGet<{ html: string }>(`${base}/signature`).then((r) => alive && setSignature(r.html)).catch(() => undefined);
    return () => { alive = false; };
  }, [base, version]);

  const address = (file: string) => `${base}/${file}?look=${look}&v=${version}`;
  const preview = (id: string, typed: DesignEdits | null = null) => `${address(`${id}.png`)}&small=1${editQuery(typed)}`;
  async function saveDesign(id: string, e: DesignEdits | null) {
    const at = `${base}/designs/${id}`;
    await (e && isEdited(e) ? apiPut(at, { edits: e }) : apiDelete(at));
    onChanged();
  }

  async function send() {
    setBusy(true);
    try {
      const blob = await (await fetch(address('share.png'), { credentials: 'same-origin' })).blob();
      const file = new File([blob], `${person.slug}.png`, { type: 'image/png' });
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: person.name, text: person.link });
      else {
        await navigator.clipboard.writeText(person.link);
        toast.success('Link copied. Paste it in WhatsApp or an e-mail.');
      }
    } catch (err) {
      // Closing the share window is not a mistake.
      if ((err as Error)?.name !== 'AbortError') toast.error('Your browser could not send it. Save the picture and send that.');
    } finally {
      setBusy(false);
    }
  }
  async function copyLink() {
    await navigator.clipboard.writeText(person.link).then(() => toast.success('Link copied'), () => toast.error('Could not copy. Open the page and copy its address.'));
  }
  async function copySignature() {
    try {
      const make = (type: string) => new Blob([signature], { type });
      await navigator.clipboard.write([new ClipboardItem({ 'text/html': make('text/html'), 'text/plain': make('text/plain') })]);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
      toast.success('Signature copied. Paste it in the settings of your e-mail.');
    } catch {
      toast.error('Could not copy. Select the signature with the mouse and copy it.');
    }
  }

  const get = (id: string) => designs.find((d) => d.id === id);
  const sides = [get('card-front'), get('card-back')].filter((d): d is KitDesign => Boolean(d));
  const tile = (d: KitDesign) => (
    <li key={d.id} className="mb-6 break-inside-avoid">
      <DesignPicture src={preview(d.id)} d={d} alt={`${d.name} of ${person.name}`} className="rounded-xl" />
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-bold">{d.name}</p>
          <p className="text-xs text-[var(--bwos-muted,#516075)]">{d.use}{isEdited(edits[d.id]) && <span className="font-semibold text-[#0E6954] dark:text-[#5FAE95]"> · edited</span>}</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {person.right && <ActionButton size="sm" variant="ghost" aria-label={`Edit: ${d.name}`} data-guide="Edit this design" icon={<PencilLine className="h-3.5 w-3.5" />} onClick={() => setEditing(d)}>Edit</ActionButton>}
          {d.print && <ActionButton size="sm" icon={<Printer className="h-3.5 w-3.5" />} onClick={() => saveFile(address(`print/${d.id}.pdf`))}>Save PDF</ActionButton>}
          <ActionButton size="sm" icon={<Download className="h-3.5 w-3.5" />} onClick={() => saveFile(address(`${d.id}.png`))}>Save picture</ActionButton>
        </div>
      </div>
    </li>
  );
  const group = (title: string, subtitle: string, items: KitDesign[], cols: string) => (
    <SectionCard title={title} subtitle={subtitle}>
      <ul className={`gap-6 ${cols}`}>{items.map(tile)}</ul>
    </SectionCard>
  );

  return (
    <div className="space-y-5" data-testid="brand-kit">
      <SectionCard title="Business card" subtitle="85 × 55 mm. The code opens your page, where people save your number." actions={<LookChoice value={look} onChange={setLook} />}>
        <div className="grid gap-5 md:grid-cols-2">
          {sides.map((d) => <DesignPicture key={d.id} src={preview(d.id)} d={d} alt={`${d.name} of ${person.name}`} className="rounded-lg shadow-md" />)}
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <ActionButton variant="primary" loading={busy} icon={<Send className="h-4 w-4" />} onClick={() => void send()}>Send to a client</ActionButton>
          <ActionButton icon={<Copy className="h-4 w-4" />} onClick={() => void copyLink()}>Copy link</ActionButton>
          <ActionButton icon={<Printer className="h-4 w-4" />} onClick={() => saveFile(address('print/card.pdf'))}>Save for printing</ActionButton>
          {person.right && sides.map((d) => <ActionButton key={`edit-${d.id}`} icon={<PencilLine className="h-4 w-4" />} onClick={() => setEditing(d)}>{d.id === 'card-front' ? 'Edit the front' : 'Edit the back'}</ActionButton>)}
          {sides.map((d) => <ActionButton key={d.id} icon={<Download className="h-4 w-4" />} onClick={() => saveFile(address(`${d.id}.png`))}>{d.id === 'card-front' ? 'Save the front' : 'Save the back'}</ActionButton>)}
          <ActionButton variant="ghost" icon={<ExternalLink className="h-4 w-4" />} onClick={() => window.open(`/card/${encodeURIComponent(person.slug)}`, '_blank', 'noopener')}>Open my page</ActionButton>
        </div>
      </SectionCard>

      {group('Card to send, badge and profile', 'For your phone, your office badge, LinkedIn and video calls.', designs.filter((d) => d.group !== 'post' && !d.id.startsWith('card-')), 'sm:columns-2 xl:columns-3')}
      {group('Posts for your clients', 'With your name, number and code. Rates carry their date.', designs.filter((d) => d.group === 'post'), 'sm:columns-2 xl:columns-3')}

      <SectionCard
        title="E-mail signature"
        subtitle="Gmail: Settings, See all settings, Signature. Paste it and save."
        actions={
          <div className="flex flex-wrap gap-2">
            {person.right && <ActionButton size="sm" icon={<PencilLine className="h-3.5 w-3.5" />} onClick={() => setEditing(signatureDesign)}>Edit signature</ActionButton>}
            <ActionButton variant="primary" size="sm" disabled={!signature} icon={copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />} onClick={() => void copySignature()}>{copied ? 'Copied' : 'Copy signature'}</ActionButton>
          </div>
        }
      >
        {signature ? <Signature html={signature} /> : <SkeletonRows rows={3} />}
      </SectionCard>

      <SectionCard title="Everything in one file" subtitle="All pictures in light and dark, the files for the print shop and the signature.">
        <ActionButton icon={<Archive className="h-4 w-4" />} data-testid="download-all-digital-assets-btn" onClick={() => { saveFile(`${base}/all.zip`); toast.success('Your file is being made. It takes a few seconds.'); }}>
          Save everything
        </ActionButton>
      </SectionCard>

      {editing && (
        <DesignEditor
          key={editing.id}
          d={editing}
          edits={edits[editing.id]}
          missing={(['photo', 'nameAr', 'linkedin'] as const).filter((k) => !person[k])}
          pictureAddress={`${base}/designs/${editing.id}/picture`}
          tools={editing.id === signatureDesign.id ? null : <LookChoice value={look} onChange={setLook} />}
          preview={(e) => {
            const picture = designs.find((d) => d.id === editing.id);
            return picture ? <LatePicture src={preview(picture.id, e)} d={picture} /> : <LateSignature address={`${base}/signature?v=${version}${editQuery(e)}`} />;
          }}
          onSave={(e) => saveDesign(editing.id, e)}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

/** The signature with the pictures of this server; the copied one keeps the full address, as mail programs need it. */
function Signature({ html }: { html: string }) {
  return <div data-keep-white className="overflow-x-auto rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.12))] bg-white p-5" dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(html.replace(/src="https?:\/\/[^"/]+\/(brand|api\/v1\/public)\//g, 'src="/$1/')) }} />;
}
function LateSignature({ address }: { address: string }) {
  const shown = useLate(address);
  const [html, setHtml] = useState('');
  useEffect(() => {
    let alive = true;
    apiGet<{ html: string }>(shown).then((r) => alive && setHtml(r.html)).catch(() => undefined);
    return () => { alive = false; };
  }, [shown]);
  return html ? <Signature html={html} /> : <SkeletonRows rows={3} />;
}

/** The value half a second after the last key, so nothing is drawn on every key. */
function useLate(value: string): string {
  const [shown, setShown] = useState(value);
  useEffect(() => {
    const id = window.setTimeout(() => setShown(value), 500);
    return () => window.clearTimeout(id);
  }, [value]);
  return shown;
}
export function LatePicture({ src, d }: { src: string; d: { w: number; h: number; name: string } }) {
  const shown = useLate(src);
  return <DesignPicture src={shown} d={d} alt={`${d.name}, preview`} className="rounded-xl" />;
}

export function KitProblem({ error, retry }: { error: unknown; retry: () => void }) {
  return error ? <ErrorBox title="The cards did not load" message={error instanceof Error ? error.message : 'Please try again.'} onRetry={retry} /> : <SkeletonRows rows={6} />;
}
