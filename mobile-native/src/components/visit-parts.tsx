import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Modal, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { KeyboardScroll } from '@/components/keyboard-scroll';
import { useJob } from '@/components/page';
import { Badge, Button, Card, Field, Row, type Tone, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { authedImageSource } from '@/lib/file-open';
import { mapLink, type VisitPoint, type VisitRow } from '@/lib/shared/check-in';
import { radius, space, useTheme } from '@/lib/theme';

export const VISIT_TONE: Record<VisitRow['state'], Tone> = { 'on the way': 'warning', 'at the place': 'success', finished: 'neutral', 'closed by the system': 'danger', SOS: 'danger' };
export const REVIEW_LABEL: Record<string, { label: string; tone: Tone }> = {
  'Pending Human Review': { label: 'To check', tone: 'warning' },
  Verified: { label: 'Checked', tone: 'success' },
  Excused: { label: 'Accepted with a note', tone: 'gold' },
  'Not accepted': { label: 'Not accepted', tone: 'danger' },
};
const POINT: Record<VisitPoint['kind'], string> = { start: 'Started', way: 'On the way', arrived: 'Arrived, with photo', end: 'Finished' };

export const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dubai' });

/** What did not fit together, in the words of the server. */
export function Reasons({ reasons }: { reasons: string[] }) {
  const t = useTheme();
  return reasons.map((r) => (
    <Txt key={r} variant="caption" style={{ color: t.warning }}>
      • {r}
    </Txt>
  ));
}

/** The live photo and the sign that was asked for. A press makes it large. */
export function ProofPhoto({ url, sign, name }: { url: string | null; sign: string; name: string }) {
  const t = useTheme();
  const [big, setBig] = useState(false);
  const box = { width: 92, height: 92, borderRadius: radius.md };
  if (!url)
    return (
      <View style={{ ...box, alignItems: 'center', justifyContent: 'center', backgroundColor: t.surfaceAlt }}>
        <Txt variant="caption" tone="muted">
          No photo
        </Txt>
      </View>
    );
  const source = authedImageSource(url);
  return (
    <>
      <Pressable accessibilityRole="imagebutton" accessibilityLabel={`Photo of ${name}, larger`} onPress={() => setBig(true)}>
        <Image source={source} style={{ ...box, backgroundColor: t.surfaceAlt }} contentFit="cover" cachePolicy="memory" />
      </Pressable>
      <Modal visible={big} transparent animationType="fade" onRequestClose={() => setBig(false)}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close the photo" onPress={() => setBig(false)} style={{ flex: 1, backgroundColor: 'rgba(7,14,26,0.94)', justifyContent: 'center', gap: space.lg, padding: space.lg }}>
          <Image source={source} style={{ width: '100%', height: '75%' }} contentFit="contain" cachePolicy="memory" />
          <Txt style={{ color: '#fff', textAlign: 'center' }}>{sign ? `${name}. The photo must show ${sign}.` : name}</Txt>
        </Pressable>
      </Modal>
    </>
  );
}

export function VisitCard({ v, onPress }: { v: VisitRow; onPress: () => void }) {
  const r = REVIEW_LABEL[v.review];
  return (
    <Card onPress={onPress} style={{ gap: 4 }}>
      <Row style={{ alignItems: 'flex-start', gap: space.sm }}>
        <Txt variant="bodyStrong" style={{ flex: 1 }}>
          {v.mine ? v.place : `${v.name}: ${v.place}`}
        </Txt>
        <Badge label={r?.label ?? v.state} tone={r?.tone ?? VISIT_TONE[v.state]} />
      </Row>
      <Txt variant="caption" tone="muted">
        {[v.purpose || v.outcome, new Date(v.startedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Dubai' }), clock(v.startedAt), v.minutesAtPlace !== null && `${v.minutesAtPlace} min at the place`].filter(Boolean).join(' · ')}
      </Txt>
      <Reasons reasons={v.reasons} />
    </Card>
  );
}

/** One visit: its way, the photo on arrival, and the answer of whoever checks it. */
export function VisitDetails({ id, onClose, onDone }: { id: number; onClose: () => void; onDone: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [data, setData] = useState<{ visit: VisitRow; trail: VisitPoint[] } | null>(null);
  const [note, setNote] = useState('');
  const [busy, run] = useJob();
  useEffect(() => {
    api<{ visit: VisitRow; trail: VisitPoint[] }>(`/api/field-gps/${id}`).then(setData, (e: Error) => {
      Alert.alert('The visit could not be opened', e.message);
      onClose();
    });
    // Once per visit: looking at it is written down.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  const answer = (a: string) =>
    void run(() => api(`/api/field-gps/${id}/review`, { body: { answer: a, note } })).then((ok) => {
      if (!ok) return;
      onDone();
      onClose();
    });
  const v = data?.visit;
  const short = note.trim().length < 3;
  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <KeyboardScroll style={{ flex: 1, backgroundColor: t.bg }} contentContainerStyle={{ padding: space.xl, paddingTop: insets.top + space.lg, paddingBottom: insets.bottom + space.xxl, gap: space.lg }} keyboardShouldPersistTaps="handled">
        <Row style={{ gap: space.sm }}>
          <Txt variant="title" style={{ flex: 1 }}>
            {v ? v.place : 'Visit'}
          </Txt>
          <Button small kind="secondary" title="Close" onPress={onClose} />
        </Row>
        {!v || !data ? (
          <ActivityIndicator size="large" color={t.primary} />
        ) : (
          <>
            <Row style={{ gap: space.md, alignItems: 'flex-start' }}>
              <ProofPhoto url={v.photoUrl} sign={v.sign} name={v.name} />
              <View style={{ flex: 1, gap: 4 }}>
                <Txt variant="bodyStrong">{v.name}</Txt>
                {v.purpose || v.outcome ? <Txt>{v.purpose || v.outcome}</Txt> : null}
                <Row style={{ gap: 6, flexWrap: 'wrap' }}>
                  <Badge label={v.state} tone={VISIT_TONE[v.state]} />
                  {REVIEW_LABEL[v.review] ? <Badge label={REVIEW_LABEL[v.review]!.label} tone={REVIEW_LABEL[v.review]!.tone} /> : null}
                </Row>
                {v.minutesAtPlace !== null ? <Txt variant="caption">{v.minutesAtPlace} {v.minutesAtPlace === 1 ? 'minute' : 'minutes'} at the place</Txt> : null}
                {v.sign ? (
                  <Txt variant="caption" tone="muted">
                    The photo must show {v.sign}.
                  </Txt>
                ) : null}
              </View>
            </Row>
            <Reasons reasons={v.reasons} />
            <Card style={{ gap: space.md }}>
              <Txt variant="h2">The way</Txt>
              {data.trail.length ? (
                data.trail.map((p, i) => (
                  <Row key={i} style={{ justifyContent: 'space-between', gap: space.sm }}>
                    <Txt style={{ flex: 1 }}>
                      {clock(p.at)} {POINT[p.kind]}
                    </Txt>
                    <Button small kind="ghost" icon="pin" title="Map" onPress={() => void Linking.openURL(mapLink(p.lat, p.lng))} />
                  </Row>
                ))
              ) : (
                <Txt tone="muted">There is no location for this visit.</Txt>
              )}
            </Card>
            {v.answer ? (
              <Txt>
                {v.decidedBy}: {v.answer}
              </Txt>
            ) : null}
            {v.canDecide && v.endedAt ? (
              <View style={{ gap: space.md }}>
                <Field label="Note to the person" value={note} onChangeText={setNote} multiline maxLength={500} placeholder="Needed when you accept with a note or do not accept" />
                <Button title="The visit is right" icon="checkCircle" loading={busy} onPress={() => answer('Verified')} />
                <Button title="Accept with a note" kind="secondary" disabled={busy || short} onPress={() => answer('Excused')} />
                <Button title="Not accepted" kind="danger" disabled={busy || short} onPress={() => answer('Not accepted')} />
              </View>
            ) : null}
          </>
        )}
      </KeyboardScroll>
    </Modal>
  );
}
