import React, { useEffect, useRef, useState } from 'react';
import { Camera, Trash2, Undo2 } from 'lucide-react';
import { apiDelete, apiPut, uploadFile } from '../lib/api';
import { useToast } from '../lib/toast';
import { ActionButton, ModalDialog } from '../ui/kit';
import type { KitPerson } from './BrandKit';
import { Field, INPUT, MUTED } from './staff/bits';
import { StaffPhoto } from './ui/staff-photo';

const BOX = 208;
const SIDE = 1080;
interface Cut { x: number; y: number; zoom: number }

/** The square of the photo that will be used, in dots of the photo itself. */
function square(img: HTMLImageElement, cut: Cut) {
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const side = Math.min(w, h) / cut.zoom;
  const inside = (v: number, most: number) => Math.min(Math.max(v, 0), most);
  return { w, h, side, left: inside(cut.x * w - side / 2, w - side), top: inside(cut.y * h - side / 2, h - side) };
}

function cutOut(img: HTMLImageElement, cut: Cut): Promise<File> {
  const s = square(img, cut);
  const c = document.createElement('canvas');
  c.width = c.height = Math.round(Math.min(SIDE, Math.max(200, s.side)));
  c.getContext('2d')?.drawImage(img, s.left, s.top, s.side, s.side, 0, 0, c.width, c.height);
  return new Promise((done, failed) => c.toBlob((b) => (b ? done(new File([b], 'photo.jpg', { type: 'image/jpeg' })) : failed(new Error('This photo could not be opened. Choose another one.'))), 'image/jpeg', 0.92));
}

/** Drag the photo and zoom until the face is in the middle. */
function PhotoCutter({ img, cut, onChange }: { img: HTMLImageElement; cut: Cut; onChange: (c: Cut) => void }) {
  const held = useRef<{ x: number; y: number } | null>(null);
  const s = square(img, cut);
  const k = BOX / s.side;
  const move = (dx: number, dy: number) => onChange({ ...cut, x: (s.left - dx / k + s.side / 2) / s.w, y: (s.top - dy / k + s.side / 2) / s.h });
  return (
    <div className="space-y-2" style={{ width: BOX }}>
      <div
        role="group"
        tabIndex={0}
        aria-label="Your photo. Drag it, or use the arrow keys, until the face is in the middle."
        className="relative cursor-grab touch-none select-none overflow-hidden rounded-full border-2 border-[#0E6954] bg-[var(--bwos-surface-2,#EAE6DC)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0E6954] active:cursor-grabbing"
        style={{ width: BOX, height: BOX }}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); held.current = { x: e.clientX, y: e.clientY }; }}
        onPointerMove={(e) => {
          if (!held.current) return;
          move(e.clientX - held.current.x, e.clientY - held.current.y);
          held.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerUp={() => { held.current = null; }}
        onPointerCancel={() => { held.current = null; }}
        onKeyDown={(e) => {
          const step = ({ ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, -8], ArrowDown: [0, 8] } as Record<string, [number, number]>)[e.key];
          if (step) { e.preventDefault(); move(...step); }
        }}
      >
        <img src={img.src} alt="" draggable={false} className="absolute max-w-none" style={{ width: s.w * k, height: s.h * k, left: -s.left * k, top: -s.top * k }} />
      </div>
      <label className="flex min-h-10 items-center gap-2 text-xs font-semibold">
        Size
        <input type="range" min={1} max={4} step={0.05} value={cut.zoom} onChange={(e) => onChange({ ...cut, zoom: Number(e.target.value) })} className="w-full accent-[#0E6954]" />
      </label>
    </div>
  );
}

/** Changes name, title, number, e-mail and photo of a card. Every design, the public page and the app follow. */
export function EditCard({ person, onClose, onSaved }: { person: KitPerson; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const all = person.right === 'all';
  const [form, setForm] = useState({ name: person.name, nameAr: person.nameAr, title: person.title, phone: person.phone, email: person.email, linkedin: person.linkedin });
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [cut, setCut] = useState<Cut>({ x: 0.5, y: 0.4, zoom: 1 });
  const [removed, setRemoved] = useState(false);
  const [busy, setBusy] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const text = (k: keyof typeof form) => ({ value: form[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value }), className: `${INPUT} h-11` });

  useEffect(() => () => { if (img) URL.revokeObjectURL(img.src); }, [img]);

  function choose(file: File | undefined) {
    if (!file) return;
    const next = new Image();
    next.onload = () => {
      if (Math.min(next.naturalWidth, next.naturalHeight) < 200) return toast.error('This photo is too small. Choose one of at least 200 by 200 dots.');
      setRemoved(false);
      // On a tall photo the face is above the middle.
      setCut({ x: 0.5, y: next.naturalHeight > next.naturalWidth ? 0.4 : 0.5, zoom: 1 });
      setImg(next);
    };
    next.onerror = () => { URL.revokeObjectURL(next.src); toast.error('This photo could not be opened. Choose a JPG, PNG or WebP photo.'); };
    next.src = URL.createObjectURL(file);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const address = `/api/v1/brand-kit/${encodeURIComponent(person.slug)}`;
    try {
      const { name, title, email, ...own } = form;
      await apiPut(address, all ? form : own);
      if (img) await uploadFile(`${address}/photo`, await cutOut(img, cut));
      else if (removed) await apiDelete(`${address}/photo`);
      toast.success(person.mine ? 'Saved. Your cards and posts are new now.' : `Saved. The cards of ${name.trim()} are new now.`);
      onSaved();
      onClose();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <ModalDialog
      open
      onClose={onClose}
      title={person.mine ? 'Edit my details' : `Edit the details of ${person.name}`}
      subtitle="Saved once, changed everywhere: cards, badge, posts, signature, the page behind the code and the phone app."
      maxWidth="max-w-3xl"
      footer={
        <>
          <ActionButton onClick={onClose}>Cancel</ActionButton>
          <ActionButton type="submit" form="edit-card" variant="primary" loading={busy}>Save</ActionButton>
        </>
      }
    >
      <form id="edit-card" onSubmit={(e) => void save(e)} className="grid gap-6 sm:grid-cols-[208px_1fr]">
        <div className="flex flex-col items-center gap-3">
          {img ? <PhotoCutter img={img} cut={cut} onChange={setCut} /> : <StaffPhoto name={person.name} photo={removed ? person.photoWithout : person.photo} exact size={BOX} />}
          <input ref={picker} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" tabIndex={-1} aria-label="Choose a photo" onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ''; }} />
          <div className="flex flex-wrap justify-center gap-2">
            <ActionButton size="sm" icon={<Camera className="h-3.5 w-3.5" />} onClick={() => picker.current?.click()}>{img || person.photo ? 'Change photo' : 'Add a photo'}</ActionButton>
            {img || removed ? (
              <ActionButton size="sm" variant="ghost" icon={<Undo2 className="h-3.5 w-3.5" />} onClick={() => { setImg(null); setRemoved(false); }}>Undo</ActionButton>
            ) : person.ownPhoto ? (
              <ActionButton size="sm" variant="ghost" icon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => setRemoved(true)}>Remove</ActionButton>
            ) : null}
          </div>
          <p className={`text-center text-xs ${MUTED}`}>{img ? 'Drag the photo until the face is in the middle.' : removed ? 'The photo goes away when you save.' : 'A clear photo of the face, JPG, PNG or WebP.'}</p>
        </div>

        <div className="grid content-start gap-4 sm:grid-cols-2">
          {all ? (
            <>
              <Field label="Full name"><input required minLength={2} maxLength={90} autoComplete="off" {...text('name')} /></Field>
              <Field label="Job title"><input required minLength={2} maxLength={90} autoComplete="off" {...text('title')} /></Field>
            </>
          ) : (
            <p className="rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] p-3 text-sm sm:col-span-2">
              <strong className="block">{person.name}</strong>
              {person.title}
              <span className="block break-all">{person.email}</span>
              <span className={`mt-1 block text-xs ${MUTED}`}>HR or the office admin changes your name, job title and e-mail address.</span>
            </p>
          )}
          <Field label="Mobile and WhatsApp number" hint="With the country code, for example +971 50 123 4567."><input required type="tel" inputMode="tel" autoComplete="off" {...text('phone')} /></Field>
          {all && <Field label="E-mail address on the card" hint="What clients see. The address used to sign in stays the same."><input required type="email" autoComplete="off" {...text('email')} /></Field>}
          <Field label="Name in Arabic" hint="Shown on the card under the name."><input dir="rtl" lang="ar" maxLength={90} autoComplete="off" {...text('nameAr')} /></Field>
          <Field label="LinkedIn page" hint="For example linkedin.com/in/name. Empty if there is none."><input inputMode="url" maxLength={200} autoComplete="off" {...text('linkedin')} /></Field>
          <p className={`text-xs sm:col-span-2 ${MUTED}`}>Printed cards keep working: the code on them opens the same page with the new details.</p>
        </div>
      </form>
    </ModalDialog>
  );
}
