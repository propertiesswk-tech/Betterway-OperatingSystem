import React, { useEffect, useRef, useState } from 'react';
import { Camera, Trash2, Undo2 } from 'lucide-react';
import { apiDelete, apiGet, uploadFile } from '../lib/api';
import { useMeta } from '../lib/meta';
import { useToast } from '../lib/toast';
import { ActionButton, ErrorBox, ModalDialog, SkeletonRows } from '../ui/kit';
import { MUTED } from './staff/bits';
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

/** What somebody did with the photo and has not saved yet. */
export type PhotoChange = { img: HTMLImageElement; cut: Cut } | 'removed' | null;
export interface PhotoOf { name: string; photo: string; ownPhoto: boolean; photoWithout: string }

/** Sends the change to the address of the photo; nothing happens when there is none. */
export async function savePhoto(address: string, change: PhotoChange): Promise<void> {
  if (change === 'removed') await apiDelete(address);
  else if (change) await uploadFile(address, await cutOut(change.img, change.cut));
}

/** The photo with the buttons to choose another one, cut it or take it away. */
export function PhotoField({ person, change, onChange }: { person: PhotoOf; change: PhotoChange; onChange: (c: PhotoChange) => void }) {
  const toast = useToast();
  const picker = useRef<HTMLInputElement>(null);
  const img = change && change !== 'removed' ? change.img : null;
  useEffect(() => () => { if (img) URL.revokeObjectURL(img.src); }, [img]);

  function choose(file: File | undefined) {
    if (!file) return;
    const next = new Image();
    next.onload = () => {
      if (Math.min(next.naturalWidth, next.naturalHeight) < 200) {
        URL.revokeObjectURL(next.src);
        return toast.error('This photo is too small. Choose one of at least 200 by 200 dots.');
      }
      // On a tall photo the face is above the middle.
      onChange({ img: next, cut: { x: 0.5, y: next.naturalHeight > next.naturalWidth ? 0.4 : 0.5, zoom: 1 } });
    };
    next.onerror = () => { URL.revokeObjectURL(next.src); toast.error('This photo could not be opened. Choose a JPG, PNG or WebP photo.'); };
    next.src = URL.createObjectURL(file);
  }

  return (
    <div className="flex flex-col items-center gap-3">
      {change && change !== 'removed' ? (
        <PhotoCutter img={change.img} cut={change.cut} onChange={(cut) => onChange({ img: change.img, cut })} />
      ) : (
        <StaffPhoto name={person.name} photo={change === 'removed' ? person.photoWithout : person.photo} exact size={BOX} />
      )}
      <input ref={picker} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" tabIndex={-1} aria-label="Choose a photo" onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ''; }} />
      <div className="flex flex-wrap justify-center gap-2">
        <ActionButton size="sm" icon={<Camera className="h-3.5 w-3.5" />} onClick={() => picker.current?.click()}>{img || person.photo ? 'Change photo' : 'Add a photo'}</ActionButton>
        {change ? (
          <ActionButton size="sm" variant="ghost" icon={<Undo2 className="h-3.5 w-3.5" />} onClick={() => onChange(null)}>Undo</ActionButton>
        ) : person.ownPhoto ? (
          <ActionButton size="sm" variant="ghost" icon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => onChange('removed')}>Remove</ActionButton>
        ) : null}
      </div>
      <p className={`text-center text-xs ${MUTED}`}>{img ? 'Drag the photo until the face is in the middle.' : change ? 'The photo goes away when you save.' : 'A clear photo of the face, JPG, PNG or WebP.'}</p>
    </div>
  );
}

/** Changes the photo of a person from any screen: `me`, or the account number of a colleague. */
export function PhotoDialog({ user, onClose, onSaved }: { user: number | 'me'; onClose: () => void; onSaved?: () => void }) {
  const toast = useToast();
  const { refreshMeta } = useMeta();
  const [person, setPerson] = useState<(PhotoOf & { canChange: boolean }) | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [change, setChange] = useState<PhotoChange>(null);
  const [busy, setBusy] = useState(false);
  const address = `/api/v1/staff-photo/${user}`;
  const load = () => {
    setError(null);
    apiGet<PhotoOf & { canChange: boolean }>(address).then(setPerson).catch(setError);
  };
  useEffect(load, [address]);

  async function save() {
    setBusy(true);
    try {
      await savePhoto(address, change);
      await refreshMeta();
      toast.success('Photo saved. It is new everywhere now.');
      onSaved?.();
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
      title={user === 'me' || !person ? 'Profile photo' : `Photo of ${person.name}`}
      subtitle="Shown next to the name, on the badge, the cards, the page behind the code and in both phone apps."
      maxWidth="max-w-md"
      footer={
        <>
          <ActionButton onClick={onClose}>Cancel</ActionButton>
          <ActionButton variant="primary" loading={busy} disabled={!change || !person?.canChange} onClick={() => void save()}>Save</ActionButton>
        </>
      }
    >
      {!person ? (
        error ? <ErrorBox title="The photo did not load" message={error instanceof Error ? error.message : 'Please try again.'} onRetry={load} /> : <SkeletonRows rows={4} />
      ) : person.canChange ? (
        <PhotoField person={person} change={change} onChange={setChange} />
      ) : (
        <div className="flex flex-col items-center gap-3">
          <StaffPhoto name={person.name} photo={person.photo} exact size={BOX} />
          <p className={`text-center text-sm ${MUTED}`}>Only this person, HR, the office admin or an Owner changes this photo. The photo of an Owner is changed by the Owners.</p>
        </div>
      )}
    </ModalDialog>
  );
}

/** A photo with a small camera on it. Press it to change the photo. */
export function EditablePhoto({ user = 'me', name, email, photo, size = 56, onSaved }: { user?: number | 'me'; name?: string; email?: string; photo?: string | null; size?: number; onSaved?: () => void }) {
  const { user: me, hasPerm } = useMeta();
  const [open, setOpen] = useState(false);
  const mine = user === 'me' || String(user) === String(me?.id);
  // The server decides; this only leaves the camera away where it would never work.
  if (!mine && !hasPerm('governance.hr_360_dossiers')) return <StaffPhoto name={name} email={email} photo={photo} size={size} />;
  const badge = Math.max(16, Math.round(size * 0.36));
  return (
    <>
      <button
        type="button"
        aria-label={mine ? 'Change my photo' : 'Change the photo'}
        title={mine ? 'Change my photo' : `Change the photo of ${name ?? 'this person'}`}
        onClick={() => setOpen(true)}
        className="group relative shrink-0 cursor-pointer rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0E6954]"
      >
        <StaffPhoto name={name} email={email} photo={photo} size={size} />
        <span aria-hidden="true" className="absolute -bottom-0.5 -right-0.5 grid place-items-center rounded-full border-2 border-[var(--bwos-surface,#FFFFFF)] bg-[#0E6954] text-white transition-colors group-hover:bg-[#0b5645]" style={{ width: badge, height: badge }}>
          <Camera style={{ width: badge * 0.52, height: badge * 0.52 }} />
        </span>
      </button>
      {open && <PhotoDialog user={user} onClose={() => setOpen(false)} onSaved={onSaved} />}
    </>
  );
}
