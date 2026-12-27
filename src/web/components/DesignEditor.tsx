import React, { useId, useRef, useState } from 'react';
import { ImagePlus, Undo2 } from 'lucide-react';
import { type DesignEdits, type EditableDesign, isEdited, onlyChanges, startOf } from '@shared/card-edits';
import { uploadFile } from '../lib/api';
import { useToast } from '../lib/toast';
import { ActionButton, ModalDialog } from '../ui/kit';
import { MUTED } from './staff/bits';

const inputClass = 'w-full rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.14))] bg-[var(--bwos-surface,#FFFFFF)] px-3 text-sm';

function Words({ label, value, most, rows = 1, hint, onChange }: { label: string; value: string; most: number; rows?: number; hint?: string; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <div className="text-xs">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="font-semibold">{label}</label>
        {/* Only when it gets tight, so the form stays quiet. */}
        {value.length > most * 0.8 && <span className={MUTED}>{value.length} of {most}</span>}
      </div>
      {rows > 1 ? (
        <textarea id={id} dir="auto" rows={rows} maxLength={most} value={value} onChange={(e) => onChange(e.target.value)} className={`${inputClass} mt-1 py-2`} />
      ) : (
        <input id={id} dir="auto" maxLength={most} value={value} onChange={(e) => onChange(e.target.value)} className={`${inputClass} mt-1 h-11`} />
      )}
      {hint && <p className={`mt-1 ${MUTED}`}>{hint}</p>}
    </div>
  );
}

/** The fields of one design: its words, an own picture and what is shown. Used in the OS and in the Betterway Hub. */
export function DesignFields({ d, value, onChange, pictureAddress, missing = [] }: { d: EditableDesign; value: DesignEdits; onChange: (v: DesignEdits) => void; pictureAddress: string; missing?: readonly string[] }) {
  const toast = useToast();
  const picker = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const set = (v: Partial<DesignEdits>) => onChange({ ...value, ...v });

  async function choose(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    try {
      const { picture } = await uploadFile<{ picture: string }>(pictureAddress, file);
      onChange({ ...value, picture, at: 0.5 });
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      {d.headline !== null && <Words label="Headline" rows={2} most={90} value={value.headline ?? ''} onChange={(headline) => set({ headline })} />}
      {d.subline !== null && <Words label="Line below" rows={3} most={180} value={value.subline ?? ''} onChange={(subline) => set({ subline })} hint="Please do not promise a rate or an approval. The bank decides." />}
      {d.line > 0 && <Words label="Extra line" most={d.line} value={value.line ?? ''} onChange={(line) => set({ line })} hint="For example the languages you speak. Empty: no line." />}
      {value.points?.map((p, i) => {
        const put = (k: 0 | 1, text: string) => set({ points: value.points!.map((q, j) => (j === i ? (k === 0 ? [text, q[1]] : [q[0], text]) : q)) });
        return (
          <fieldset key={i} className="space-y-2 rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.12))] p-3">
            <legend className="px-1 text-xs font-semibold">Point {i + 1}</legend>
            <Words label="Title of the point" most={40} value={p[0]} onChange={(v) => put(0, v)} />
            <Words label="Text of the point" most={90} value={p[1]} onChange={(v) => put(1, v)} />
          </fieldset>
        );
      })}
      {d.picture && (
        <div className="space-y-2 text-xs">
          <p className="font-semibold">Picture</p>
          <input ref={picker} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" tabIndex={-1} aria-label="Choose a picture" onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = ''; }} />
          <div className="flex flex-wrap gap-2">
            <ActionButton size="sm" loading={busy} icon={<ImagePlus className="h-3.5 w-3.5" />} onClick={() => picker.current?.click()}>Use my own picture</ActionButton>
            {value.picture && <ActionButton size="sm" variant="ghost" icon={<Undo2 className="h-3.5 w-3.5" />} onClick={() => set({ picture: '', at: 0.5 })}>Use the Betterway picture</ActionButton>}
          </div>
          {value.picture ? (
            <label className="flex min-h-10 items-center gap-2 font-semibold">
              <span className="whitespace-nowrap">Move it</span>
              <input type="range" min={0} max={1} step={0.05} value={value.at ?? 0.5} onChange={(e) => set({ at: Number(e.target.value) })} className="w-full accent-[#0E6954]" />
            </label>
          ) : (
            <p className={MUTED}>A picture you took yourself or may use, at least 600 dots wide and high.</p>
          )}
        </div>
      )}
      {d.parts.length > 0 && (
        <fieldset>
          <legend className="text-xs font-semibold">Show on it</legend>
          <div className="mt-1 grid gap-x-4 sm:grid-cols-2">
            {d.parts.map((p) => (
              <label key={p.id} className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm">
                <input type="checkbox" checked={value.show?.[p.id] ?? p.on} onChange={(e) => set({ show: { ...value.show, [p.id]: e.target.checked } })} className="h-4.5 w-4.5 accent-[#0E6954]" />
                <span>{p.label}{missing.includes(p.id) && <span className={`block text-xs ${MUTED}`}>Not filled in yet, see “Edit details and photo”</span>}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
    </div>
  );
}

/** Edits one design next to how it looks. Saved for the person, so every screen, file and app shows the same. */
export function DesignEditor({ d, edits, preview, tools, pictureAddress, missing, onSave, onClose }: {
  d: EditableDesign;
  edits: DesignEdits | undefined;
  /** How it looks with these changes. */
  preview: (e: DesignEdits) => React.ReactNode;
  /** Shown above the preview, for example light and dark. */
  tools?: React.ReactNode;
  pictureAddress: string;
  /** Parts the person has not filled in, so ticking them shows nothing yet. */
  missing?: readonly string[];
  /** `null` brings our own design back. */
  onSave: (e: DesignEdits | null) => Promise<void>;
  onClose: () => void;
}) {
  const toast = useToast();
  const [value, setValue] = useState(() => startOf(d, edits));
  const [busy, setBusy] = useState<'save' | 'reset' | null>(null);
  const run = async (what: 'save' | 'reset') => {
    setBusy(what);
    try {
      await onSave(what === 'reset' ? null : onlyChanges(d, value));
      toast.success(what === 'reset' ? 'The Betterway design is back.' : 'Saved. It is the same in the phone app and in the files.');
      onClose();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(null);
    }
  };
  return (
    <ModalDialog
      open
      onClose={onClose}
      title={`Edit: ${d.name}`}
      subtitle="The logo, the licence and the company name always stay."
      maxWidth="max-w-4xl"
      footer={
        <>
          {isEdited(edits) && <ActionButton variant="ghost" loading={busy === 'reset'} disabled={busy !== null} icon={<Undo2 className="h-4 w-4" />} onClick={() => void run('reset')}>Back to the Betterway design</ActionButton>}
          <ActionButton onClick={onClose}>Cancel</ActionButton>
          <ActionButton variant="primary" loading={busy === 'save'} disabled={busy !== null || (d.headline !== null && !value.headline?.trim())} onClick={() => void run('save')}>Save</ActionButton>
        </>
      }
    >
      <div className="grid gap-6 md:grid-cols-2">
        <div className="min-w-0 space-y-3 md:order-2">
          {tools}
          {preview(onlyChanges(d, value))}
        </div>
        <DesignFields d={d} value={value} onChange={setValue} pictureAddress={pictureAddress} missing={missing} />
      </div>
    </ModalDialog>
  );
}
