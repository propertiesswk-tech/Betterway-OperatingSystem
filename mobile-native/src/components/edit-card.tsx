import { useState } from 'react';
import { Alert, Platform, View } from 'react-native';

import { useJob } from '@/components/page';
import { Avatar, Button, Card, Field, Row, Txt } from '@/components/ui';
import { api, type PickedMobileFile, uploadPhoto } from '@/lib/api';
import { pickPhoto } from '@/lib/pick-photo';
import type { DesignEdits } from '@/lib/shared/card-edits';
import { space } from '@/lib/theme';

export type CardPerson = {
  slug: string; name: string; nameAr: string; title: string; phone: string; email: string; linkedin: string; staffNo: string; link: string; mine: boolean;
  photo: string;
  /** False when the photo came with the system, so there is nothing to remove. */
  ownPhoto: boolean;
  /** The photo that is shown after the person's own one is removed. Empty: the first letters of the name. */
  photoWithout: string;
  /** What you may change: everything, only the personal part of your own card, or nothing. */
  right: 'all' | 'own' | '';
  /** The person's own changes, by design. */
  edits?: Record<string, DesignEdits>;
  /** Changes with every detail, photo and edited design: part of each picture's address, so a new number shows at once. */
  version: string;
};

/** Changes name, title, number, e-mail and photo of a card. Every design, the page behind the code and the OS follow. */
export function EditCard({ person, onClose, onSaved }: { person: CardPerson; onClose: () => void; onSaved: () => Promise<void> }) {
  const all = person.right === 'all';
  const [form, setForm] = useState({ name: person.name, nameAr: person.nameAr, title: person.title, phone: person.phone, email: person.email, linkedin: person.linkedin });
  const [photo, setPhoto] = useState<PickedMobileFile | null>(null);
  const [removed, setRemoved] = useState(false);
  const [busy, run] = useJob();
  const text = (k: keyof typeof form) => ({ value: form[k], onChangeText: (v: string) => setForm((f) => ({ ...f, [k]: v })), autoCorrect: false });

  const pick = (source: 'camera' | 'photos') =>
    void pickPhoto(source, true)
      .then((p) => {
        if (!p) return;
        setPhoto(p);
        setRemoved(false);
      })
      .catch((e: Error) => Alert.alert('Could not open the photo', e.message));

  const save = async () => {
    const address = `/brand-kit/${encodeURIComponent(person.slug)}`;
    const { name, title, email, ...own } = form;
    const ok = await run(async () => {
      await api(address, { method: 'PUT', body: all ? form : own });
      if (photo) await uploadPhoto(`${address}/photo?square=1`, photo);
      else if (removed) await api(`${address}/photo`, { method: 'DELETE' });
      await onSaved();
    });
    if (ok) onClose();
  };

  return (
    <Card style={{ gap: space.lg }}>
      <Txt variant="h2">{person.mine ? 'Edit my details' : `Edit the details of ${person.name}`}</Txt>
      <Row style={{ gap: space.lg }}>
        <Avatar name={form.name} url={photo ? photo.uri : removed ? person.photoWithout : person.photo} size={92} />
        <View style={{ flex: 1, gap: space.sm, alignItems: 'flex-start' }}>
          <Button small title="Choose a photo" icon="camera" kind="secondary" onPress={() => pick('photos')} />
          {Platform.OS !== 'web' ? <Button small title="Take a photo" icon="camera" kind="ghost" onPress={() => pick('camera')} /> : null}
          {photo || removed ? (
            <Button small title="Keep the old photo" kind="ghost" onPress={() => { setPhoto(null); setRemoved(false); }} />
          ) : person.ownPhoto ? (
            <Button small title="Remove the photo" kind="ghost" onPress={() => setRemoved(true)} />
          ) : null}
        </View>
      </Row>
      {removed ? <Txt variant="caption" tone="muted">The photo goes away when you save.</Txt> : null}
      {all ? (
        <>
          <Field label="Full name" maxLength={90} {...text('name')} />
          <Field label="Job title" maxLength={90} {...text('title')} />
        </>
      ) : (
        <Txt variant="caption" tone="muted">HR or the office admin changes your name, job title and e-mail address.</Txt>
      )}
      <Field label="Mobile and WhatsApp number" keyboardType="phone-pad" placeholder="+971 50 123 4567" maxLength={40} {...text('phone')} />
      {all ? (
        <View style={{ gap: 4 }}>
          <Field label="E-mail address on the card" keyboardType="email-address" autoCapitalize="none" maxLength={120} {...text('email')} />
          <Txt variant="caption" tone="muted">What clients see. The address used to sign in stays the same.</Txt>
        </View>
      ) : null}
      <Field label="Name in Arabic" maxLength={90} {...text('nameAr')} />
      <Field label="LinkedIn page" keyboardType="url" autoCapitalize="none" placeholder="linkedin.com/in/name" maxLength={200} {...text('linkedin')} />
      <Txt variant="caption" tone="muted">Saved once, changed everywhere: cards, badge, posts, signature and the OS. Printed cards keep working.</Txt>
      <Row>
        <Button title="Cancel" kind="secondary" disabled={busy} onPress={onClose} style={{ flex: 1 }} />
        <Button title="Save" loading={busy} onPress={() => void save()} style={{ flex: 1 }} />
      </Row>
    </Card>
  );
}
