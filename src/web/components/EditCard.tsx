import React, { useState } from 'react';
import { apiPut } from '../lib/api';
import { useMeta } from '../lib/meta';
import { useToast } from '../lib/toast';
import { ActionButton, ModalDialog } from '../ui/kit';
import type { KitPerson } from './BrandKit';
import { type PhotoChange, PhotoField, savePhoto } from './PhotoEditor';
import { Field, INPUT, MUTED } from './staff/bits';

/** Changes name, title, number, e-mail and photo of a card. Every design, the public page and the app follow. */
export function EditCard({ person, onClose, onSaved }: { person: KitPerson; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const all = person.right === 'all';
  const [form, setForm] = useState({ name: person.name, nameAr: person.nameAr, title: person.title, phone: person.phone, email: person.email, linkedin: person.linkedin });
  const { refreshMeta } = useMeta();
  const [photo, setPhoto] = useState<PhotoChange>(null);
  const [busy, setBusy] = useState(false);
  const text = (k: keyof typeof form) => ({ value: form[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value }), className: `${INPUT} h-11` });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const address = `/api/v1/brand-kit/${encodeURIComponent(person.slug)}`;
    try {
      const { name, title, email, ...own } = form;
      await apiPut(address, all ? form : own);
      await savePhoto(`${address}/photo`, photo);
      void refreshMeta();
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
        <PhotoField person={person} change={photo} onChange={setPhoto} />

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
