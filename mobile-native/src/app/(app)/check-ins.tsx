import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Linking, View } from 'react-native';

import { Choice, Page, useJob } from '@/components/page';
import { Badge, Button, Card, Chip, EmptyState, Field, Row, Txt } from '@/components/ui';
import { ProofPhoto, Reasons, VisitCard, VisitDetails } from '@/components/visit-parts';
import { api } from '@/lib/api';
import { livePlace } from '@/lib/check-in';
import { type CheckInRow, kmText, type LeftRow, mapLink, type VisitRow } from '@/lib/shared/check-in';
import { space } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

interface Board {
  checkIns: { waiting: CheckInRow[]; day: CheckInRow[]; left: LeftRow[] };
  visits: { waiting: VisitRow[]; day: VisitRow[] };
  network: { known: string[]; here: string | null; here_is_office: boolean; likely: { address: string; people: number }[] } | null;
}
type Tab = 'waiting' | 'visits' | 'day' | 'network';

function CheckInCard({ c, onDone }: { c: CheckInRow; onDone: () => void }) {
  const [refusing, setRefusing] = useState(false);
  const [note, setNote] = useState('');
  const [timeAgreed, setTimeAgreed] = useState(false);
  const [acceptPhone, setAcceptPhone] = useState(false);
  const [busy, run] = useJob();
  const waiting = c.status === 'Waiting for approval';
  const answer = (approve: boolean) =>
    void run(() => api(`/attendance/approvals/${c.id}`, { body: { approve, note, timeAgreed, acceptPhone } })).then((ok) => {
      if (!ok) return;
      setRefusing(false);
      onDone();
    });
  return (
    <Card style={{ gap: space.md }}>
      <Row style={{ gap: space.md, alignItems: 'flex-start' }}>
        <ProofPhoto url={c.photoUrl} sign={c.sign} name={c.name} />
        <View style={{ flex: 1, gap: 3 }}>
          <Txt variant="bodyStrong">{c.name}</Txt>
          <Txt>
            {c.date}, {c.time}
          </Txt>
          <Row style={{ gap: 6, flexWrap: 'wrap' }}>
            {c.lateMinutes > 0 ? <Badge label={`${c.lateMinutes} min late`} tone="warning" /> : null}
            {waiting ? null : <Badge label={c.status} tone={c.status === 'Not accepted' ? 'danger' : 'success'} />}
          </Row>
          {c.sign ? (
            <Txt variant="caption" tone="muted">
              The photo must show {c.sign}.
            </Txt>
          ) : null}
        </View>
      </Row>
      {c.notes ? <Txt>{c.notes}</Txt> : null}
      <Reasons reasons={c.reasons} />
      <Txt variant="caption" tone="muted">
        {[c.proof, c.distanceM !== null && `${kmText(c.distanceM)} from the office`, c.accuracyM !== null && `exact to ${kmText(c.accuracyM)}`, c.phone].filter(Boolean).join(' · ')}
      </Txt>
      {c.decidedBy ? (
        <Txt variant="caption" tone="muted">
          {c.decidedBy}
          {c.answer ? `: ${c.answer}` : ''}
        </Txt>
      ) : null}
      {c.lat !== null && c.lng !== null ? <Button small kind="secondary" icon="pin" title="Open the map" onPress={() => void Linking.openURL(mapLink(c.lat!, c.lng!))} /> : null}
      {waiting && c.canDecide && (c.lateMinutes > 0 || c.newPhone) ? (
        <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
          {c.lateMinutes > 0 ? <Chip label="The time was agreed: not late" selected={timeAgreed} onPress={() => setTimeAgreed(!timeAgreed)} /> : null}
          {c.newPhone ? <Chip label="This is their own new phone" selected={acceptPhone} onPress={() => setAcceptPhone(!acceptPhone)} /> : null}
        </Row>
      ) : null}
      {refusing ? (
        <View style={{ gap: space.sm }}>
          <Field label="Reason" value={note} onChangeText={setNote} multiline maxLength={500} placeholder="The person reads it and can check in again" />
          <Button title="Send the answer" kind="danger" loading={busy} disabled={note.trim().length < 3} onPress={() => answer(false)} />
          <Button title="Back" kind="secondary" disabled={busy} onPress={() => setRefusing(false)} />
        </View>
      ) : c.canDecide ? (
        <Row style={{ gap: space.sm }}>
          {c.status !== 'Counted' && c.status !== 'Approved' ? <Button title="Approve" icon="check" style={{ flex: 1 }} loading={busy} onPress={() => answer(true)} /> : null}
          {c.status !== 'Not accepted' ? <Button title="Do not accept" kind="secondary" style={{ flex: 1 }} disabled={busy} onPress={() => setRefusing(true)} /> : null}
        </Row>
      ) : null}
    </Card>
  );
}

function OfficeInternet({ net, onDone }: { net: NonNullable<Board['network']>; onDone: () => void }) {
  const [busy, run] = useJob();
  const change = (body: () => Promise<object>) => void run(async () => api('/attendance/office-network', { body: await body() })).then((ok) => ok && onDone());
  return (
    <Card style={{ gap: space.md }}>
      <Txt variant="h2">Office internet</Txt>
      <Txt tone="muted">A check-in from the office internet counts at once. The server sees the address itself, so a phone at home cannot pretend.</Txt>
      {net.known.map((a) => (
        <Row key={a} style={{ justifyContent: 'space-between', gap: space.sm }}>
          <Txt style={{ flex: 1 }}>{a}</Txt>
          <Button small kind="secondary" icon="trash" title="Remove address" disabled={busy} onPress={() => change(async () => ({ remove: a }))} />
        </Row>
      ))}
      {net.known.length ? null : <Txt>No office internet is saved yet. Until then staff scan the reception code, or their check-in waits for approval.</Txt>}
      {net.here_is_office ? null : (
        <>
          <Button title="This is the office internet" icon="building" loading={busy} onPress={() => change(livePlace as () => Promise<object>)} />
          <Txt variant="caption" tone="muted">
            Press it when you are in the office and on its Wi-Fi. Your connection now: {net.here ?? 'not known'}. Your location is checked.
          </Txt>
        </>
      )}
      {net.likely.map((l) => (
        <View key={l.address} style={{ gap: space.sm }}>
          <Txt>
            {l.people} people scanned the reception code from {l.address}. This is most likely the office.
          </Txt>
          <Button small kind="secondary" title="Add this address" disabled={busy} onPress={() => change(async () => ({ address: l.address }))} />
        </View>
      ))}
    </Card>
  );
}

/** For leaders, HR and Owners: check-ins and visits that wait, each with its photo and place. */
export default function CheckIns() {
  const { tab: asked } = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<Tab>((['visits', 'day', 'network'] as const).find((x) => x === asked) ?? 'waiting');
  const [visit, setVisit] = useState<number | null>(null);
  const feed = useApi<Board>('/attendance/approvals', { pollMs: 60_000, areas: ['attendance', 'field'] });
  const d = feed.data;
  const done = () => void feed.reload();
  const cards = tab === 'waiting' ? d?.checkIns.waiting : tab === 'day' ? d?.checkIns.day : undefined;
  return (
    <Page title="Check-ins to approve" subtitle="Compare the face, the hand sign and the place. A check-in that waits does not count yet." feed={feed}>
      {d ? (
        <>
          <Choice<Tab>
            scroll
            value={tab}
            onChange={setTab}
            options={[
              { value: 'waiting', label: 'Waiting', count: d.checkIns.waiting.length },
              { value: 'visits', label: 'Visits', count: d.visits.waiting.length },
              { value: 'day', label: 'Today' },
              ...(d.network ? [{ value: 'network' as const, label: 'Office internet' }] : []),
            ]}
          />
          {cards?.map((c) => (
            <CheckInCard key={c.id} c={c} onDone={done} />
          ))}
          {cards && !cards.length ? <EmptyState icon="shield" title={tab === 'waiting' ? 'Nothing waits for you' : 'No check-ins yet today'} body="Check-ins from outside the office, from a new phone or with something odd wait here." /> : null}
          {tab === 'day' && d.checkIns.left.length ? (
            <Card style={{ gap: space.sm }}>
              <Txt variant="h2">Checked out</Txt>
              {d.checkIns.left.map((l) => (
                <View key={l.id}>
                  <Txt>
                    {l.name}, {l.time}
                  </Txt>
                  <Reasons reasons={l.reasons} />
                </View>
              ))}
            </Card>
          ) : null}
          {tab === 'visits' ? [...d.visits.waiting, ...d.visits.day].map((v) => <VisitCard key={v.id} v={v} onPress={() => setVisit(Number(v.id))} />) : null}
          {tab === 'visits' && !d.visits.waiting.length && !d.visits.day.length ? <EmptyState icon="pin" title="No visits to check" body="Visits of your people appear here." /> : null}
          {tab === 'network' && d.network ? <OfficeInternet net={d.network} onDone={done} /> : null}
        </>
      ) : null}
      {visit !== null ? <VisitDetails id={visit} onClose={() => setVisit(null)} onDone={done} /> : null}
    </Page>
  );
}
