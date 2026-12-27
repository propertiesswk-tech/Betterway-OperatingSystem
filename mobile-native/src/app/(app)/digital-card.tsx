import { setStringAsync, StringFormat } from 'expo-clipboard';
import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Share, useWindowDimensions, View } from 'react-native';

import { DesignEditor } from '@/components/design-editor';
import { type CardPerson as Person, EditCard } from '@/components/edit-card';
import { Choice, Page, useJob } from '@/components/page';
import { Avatar, Button, Card, EmptyState, Field, Row, SectionHeader, Segmented, success, Txt } from '@/components/ui';
import { api, getAuthToken, nativeClientHeaders } from '@/lib/api';
import { getActiveApiBaseUrl } from '@/lib/config';
import { downloadAndShare } from '@/lib/files';
import { type DesignEdits, type EditableDesign, editQuery, isEdited } from '@/lib/shared/card-edits';
import { radius, space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

type Design = EditableDesign & { use: string; w: number; h: number; group: 'card' | 'profile' | 'post'; print: boolean };
type Kit = { mine: string | null; people: Person[]; designs: Design[]; signature: EditableDesign };
type Look = 'light' | 'dark';

const GROUPS = [
  { value: 'card', label: 'Cards' },
  { value: 'post', label: 'Posts' },
  { value: 'profile', label: 'Banners' },
] as const;

/** Business cards, badge, banners and posts of every member of staff: drawn by the server, so the OS and the app show the same. */
export default function BusinessCards() {
  const t = useTheme();
  const kit = useApi<Kit>('/brand-kit', { areas: ['digital_cards', 'users'] });
  const [slug, setSlug] = useState('');
  const [others, setOthers] = useState(false);
  const [find, setFind] = useState('');
  const [look, setLook] = useState<Look>('light');
  const [group, setGroup] = useState<Design['group']>('card');
  const [copied, setCopied] = useState('');
  const [editing, setEditing] = useState('');
  const [signing, setSigning] = useState(false);
  const [busy, run] = useJob();
  const d = kit.data;
  const person = d?.people.find((p) => p.slug === (slug || d.mine)) ?? d?.people[0];
  const wanted = find.trim().toLowerCase();

  const copy = async (what: string, text: string) => {
    await setStringAsync(text);
    success();
    setCopied(what);
    setTimeout(() => setCopied(''), 2000);
  };
  const copySignature = () =>
    run(async () => {
      const r = await api<{ html: string }>(`/brand-kit/${encodeURIComponent(person?.slug ?? '')}/signature`);
      await setStringAsync(r.html, { inputFormat: StringFormat.HTML });
      setCopied('signature');
      setTimeout(() => setCopied(''), 2000);
    }, 'Not copied');

  return (
    <Page title="Cards and pictures" subtitle="Your business card, badge, banners and posts, ready to send. A new phone number or job title shows at once." feed={kit}>
      {d && !person ? <EmptyState icon="card" title="No card yet" body="HR or the office admin switches your card on." /> : null}
      {d && person ? (
        <>
          {editing === person.slug ? <EditCard key={person.slug} person={person} onClose={() => setEditing('')} onSaved={kit.reload} /> : null}
          {editing !== person.slug ? (
          <Card style={{ gap: 4 }}>
            <Row style={{ gap: space.md }}>
              <Avatar name={person.name} url={person.photo} size={56} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Txt variant="h2">{person.name}</Txt>
                <Txt tone="muted">{person.title}</Txt>
              </View>
            </Row>
            <Txt variant="caption" tone="muted" selectable>
              {[person.phone, person.email].filter(Boolean).join(' · ')}
            </Txt>
            <Row style={{ flexWrap: 'wrap', gap: space.sm, marginTop: space.md }}>
              <Button small title="Send my card" icon="send" loading={busy} onPress={() => void run(() => downloadAndShare(`/brand-kit/${encodeURIComponent(person.slug)}/share.png?look=${look}`, `${person.name}.png`, 'image/png'), 'Not sent')} />
              <Button small title="Send the link" icon="globe" kind="secondary" onPress={() => void Share.share({ message: `${person.name}, ${person.title}\n${person.link}` }).catch(() => {})} />
              <Button small title={copied === 'link' ? 'Copied' : 'Copy the link'} icon="copy" kind="secondary" onPress={() => void copy('link', person.link)} />
              {person.right ? <Button small title="Edit details and photo" icon="note" kind="secondary" onPress={() => setEditing(person.slug)} /> : null}
            </Row>
          </Card>
          ) : null}
          {d.people.length > 1 ? (
            <Button small title={others ? 'Hide colleagues' : 'Show a colleague’s card'} icon="team" kind="ghost" onPress={() => setOthers((x) => !x)} style={{ alignSelf: 'flex-start' }} />
          ) : null}
          {others ? (
            <View style={{ gap: space.md }}>
              <Field label="Find a name" value={find} onChangeText={setFind} autoCorrect={false} />
              <Choice
                options={d.people.filter((p) => `${p.name} ${p.title}`.toLowerCase().includes(wanted)).map((p) => ({ value: p.slug, label: p.mine ? `${p.name} (me)` : p.name }))}
                value={person.slug}
                onChange={(v) => {
                  setSlug(v);
                  setOthers(false);
                }}
              />
            </View>
          ) : null}

          <Segmented value={look} onChange={setLook} options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} />
          <Choice options={GROUPS.map((g) => ({ ...g, count: d.designs.filter((x) => x.group === g.value).length }))} value={group} onChange={setGroup} />
          {d.designs
            .filter((x) => x.group === group)
            .map((x) => (
              <DesignCard key={`${person.slug}-${x.id}`} d={x} person={person} look={look} onSaved={kit.reload} />
            ))}

          <SectionHeader title="Everything else" />
          <Button title={copied === 'signature' ? 'Copied. Paste it in your e-mail settings' : 'Copy the e-mail signature'} icon="mail" kind="secondary" onPress={() => void copySignature()} />
          {person.right && signing ? (
            <DesignEditor
              key={person.slug}
              d={d.signature}
              edits={person.edits?.[d.signature.id]}
              address={designAt(person, d.signature.id)}
              missing={missingOf(person)}
              onSave={(e) => saveDesign(person, d.signature.id, e, kit.reload)}
              onClose={() => setSigning(false)}
            />
          ) : person.right ? (
            <Button title="Edit the e-mail signature" icon="note" kind="ghost" onPress={() => setSigning(true)} />
          ) : null}
          <Button
            title="All designs in one file (ZIP)"
            icon="download"
            kind="secondary"
            loading={busy}
            onPress={() => void run(() => downloadAndShare(`/brand-kit/${encodeURIComponent(person.slug)}/all.zip`, `Betterway ${person.name}.zip`, 'application/zip'), 'Could not make the file')}
          />
          <Txt variant="caption" tone="faint" style={{ color: t.textFaint }}>
            Scanning the code on a card opens your page, where a client saves your number with one tap.
          </Txt>
        </>
      ) : null}
    </Page>
  );
}

const designAt = (person: Person, id: string) => `/brand-kit/${encodeURIComponent(person.slug)}/designs/${id}`;
const missingOf = (person: Person) => (['photo', 'nameAr', 'linkedin'] as const).filter((k) => !person[k]);
async function saveDesign(person: Person, id: string, e: DesignEdits | null, reload: () => Promise<void>) {
  await (e && isEdited(e) ? api(designAt(person, id), { method: 'PUT', body: { edits: e } }) : api(designAt(person, id), { method: 'DELETE' }));
  await reload();
}

function DesignCard({ d, person, look, onSaved }: { d: Design; person: Person; look: Look; onSaved: () => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [busy, run] = useJob();
  const base = `/brand-kit/${encodeURIComponent(person.slug)}`;
  const print = d.id === 'card-front' || d.id === 'card-back' ? 'card' : d.id;
  const file = `${person.name} ${d.name}`;
  const edits = person.edits?.[d.id];
  const picture = (typed: DesignEdits | null) => <Picture path={`${base}/${d.id}.png?look=${look}&small=1&v=${person.version}${editQuery(typed)}`} w={d.w} h={d.h} label={`${d.name} of ${person.name}`} />;
  if (editing) return <DesignEditor d={d} edits={edits} address={designAt(person, d.id)} missing={missingOf(person)} preview={picture} onSave={(e) => saveDesign(person, d.id, e, onSaved)} onClose={() => setEditing(false)} />;
  return (
    <Card style={{ gap: space.md }}>
      <View>
        <Txt variant="bodyStrong">{d.name}</Txt>
        <Txt variant="caption" tone="muted">
          {d.use}
          {isEdited(edits) ? ' · edited' : ''}
        </Txt>
      </View>
      {picture(null)}
      <Row style={{ flexWrap: 'wrap', gap: space.sm }}>
        <Button small title="Send or save" icon="send" loading={busy} onPress={() => void run(() => downloadAndShare(`${base}/${d.id}.png?look=${look}`, `${file}.png`, 'image/png'), 'Not sent')} />
        {d.print ? <Button small title="PDF for printing" icon="doc" kind="secondary" loading={busy} onPress={() => void run(() => downloadAndShare(`${base}/print/${print}.pdf?look=${look}`, `${file}.pdf`, 'application/pdf'), 'Not sent')} /> : null}
        {person.right ? <Button small title="Edit" icon="note" kind="ghost" onPress={() => setEditing(true)} /> : null}
      </Row>
    </Card>
  );
}

const authHeaders = (): Record<string, string> => {
  const token = getAuthToken();
  return { ...nativeClientHeaders(), ...(token ? { Authorization: `Bearer ${token}` } : {}) };
};

/** A picture from our own server, loaded with the session, in its own proportions. */
function Picture({ path, w, h, label }: { path: string; w: number; h: number; label: string }) {
  const t = useTheme();
  const { height } = useWindowDimensions();
  const uri = `${getActiveApiBaseUrl()}/api/v1${path}`;
  const [state, setState] = useState<{ uri: string; web?: string; done?: boolean; failed?: boolean }>({ uri });
  const now = state.uri === uri ? state : { uri };
  // A browser cannot send the session with a picture, so the web build fetches it first.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    let href = '';
    let gone = false;
    fetch(uri, { headers: authHeaders() })
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))))
      .then((b) => {
        href = URL.createObjectURL(b);
        if (gone) URL.revokeObjectURL(href);
        else setState({ uri, web: href });
      })
      .catch(() => !gone && setState({ uri, failed: true }));
    return () => {
      gone = true;
      if (href) URL.revokeObjectURL(href);
    };
  }, [uri]);
  const source = Platform.OS === 'web' ? (now.web ? { uri: now.web } : null) : { uri, headers: authHeaders() };
  return (
    <View style={{ width: '100%', maxHeight: height * 0.62, aspectRatio: w / h, alignSelf: 'center', borderRadius: radius.sm, overflow: 'hidden', borderWidth: 1, borderColor: t.border, backgroundColor: t.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
      {source && !now.failed ? (
        <Image
          source={source}
          style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
          contentFit="contain"
          transition={120}
          accessibilityLabel={label}
          onLoad={() => setState((s) => ({ ...(s.uri === uri ? s : { uri }), done: true }))}
          onError={() => setState({ uri, failed: true })}
        />
      ) : null}
      {now.failed ? (
        <Txt variant="caption" tone="muted">
          This picture could not be loaded. Pull down to try again.
        </Txt>
      ) : !now.done ? (
        <ActivityIndicator color={t.brand} />
      ) : null}
    </View>
  );
}
