import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Linking, View } from 'react-native';

import { PeopleList } from '@/components/give-to';
import { Choice, Page, useJob } from '@/components/page';
import { Badge, Button, Card, Field, Row, SectionHeader, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { openWhatsApp, waDigits } from '@/lib/contact';
import { type EnquiryConversation, type EnquiryDesk, waitTone } from '@/lib/enquiries';
import { timeAgo } from '@/lib/format';
import { ENQUIRY_ANSWER_WAYS, type EnquiryAnswerWay, waitingLabel } from '@/lib/shared/enquiries';
import { radius, space, useTheme } from '@/lib/theme';
import { statusWord } from '@/lib/shared/status-words';
import { useApi } from '@/lib/use-api';

type Mode = 'reply' | 'outside' | 'note';

/** One enquiry: what was written, who handles it, and the answer. */
export default function EnquiryScreen() {
  const { id = '' } = useLocalSearchParams<{ id: string }>();
  const res = useApi<EnquiryConversation>(id ? `/enquiry-desk/${encodeURIComponent(id)}` : null, { pollMs: 30_000, areas: ['enquiries'] });
  const t = res.data?.thread;
  return (
    <Page title={t ? t.name || 'Website visitor' : 'Enquiry'} subtitle={t ? `${t.sourceLabel}${t.page ? ` · from ${t.page}` : ''} · ${timeAgo(t.createdAt)}` : undefined} feed={res}>
      {res.data ? <Conversation d={res.data} reload={res.reload} /> : null}
    </Page>
  );
}

function Conversation({ d, reload }: { d: EnquiryConversation; reload: () => Promise<void> }) {
  const c = useTheme();
  const t = d.thread;
  const desk = useApi<EnquiryDesk>('/enquiry-desk?show=waiting', { areas: ['enquiries'] }).data;
  const [busy, run] = useJob();
  const [chosen, setMode] = useState<Mode>('reply');
  const mode: Mode = chosen === 'reply' && !t.replyOnline ? 'outside' : chosen;
  const [way, setWay] = useState<EnquiryAnswerWay | ''>('');
  const [text, setText] = useState('');
  const [giving, setGiving] = useState(false);
  const [lead, setLead] = useState<{ name: string; phone: string; email: string } | null>(null);
  const people = desk?.people ?? [];
  const base = `/enquiry-desk/${t.id}`;
  const post = (path: string, body: unknown) =>
    run(async () => {
      await api(`${base}/${path}`, { body });
      await reload();
    });

  const send = async () => {
    const ok = await (mode === 'note' ? post('note', { message: text }) : post('reply', { message: text, ...(mode === 'outside' ? { way } : {}) }));
    if (ok) setText('');
  };
  const ready = mode === 'outside' ? !!way : !!text.trim();

  return (
    <>
      <Row style={{ flexWrap: 'wrap', gap: space.sm }}>
        {t.waitingSince ? <Badge label={waitingLabel(t.waitingSince)} tone={waitTone(t.waitingSince)} /> : <Badge label={t.status === 'Closed' ? 'Closed' : 'Answered'} tone={t.status === 'Closed' ? 'neutral' : 'success'} />}
        <Badge label={t.assignedName ? `With ${t.assignedName}` : 'Nobody has taken it yet'} tone={t.assignedName ? 'info' : 'neutral'} />
      </Row>
      {t.phone || t.email ? (
        <Row style={{ flexWrap: 'wrap', gap: space.sm }}>
          {t.phone ? <Button small title="Call" icon="call" onPress={() => void Linking.openURL(`tel:${t.phone.replace(/[^\d+]/g, '')}`)} /> : null}
          {waDigits(t.phone).length >= 9 ? <Button small title="WhatsApp" icon="chat" kind="secondary" onPress={() => void openWhatsApp(t.phone, '')} /> : null}
          {t.email ? <Button small title="E-mail" icon="mail" kind="secondary" onPress={() => void Linking.openURL(`mailto:${t.email}`)} /> : null}
        </Row>
      ) : null}
      {t.phone || t.email ? (
        <Txt variant="caption" tone="muted" selectable>
          {[t.phone, t.email].filter(Boolean).join(' · ')}
        </Txt>
      ) : null}

      <View style={{ gap: space.sm }}>
        {d.messages.map((m) => {
          const out = m.direction === 'out';
          return (
            <View
              key={m.id}
              style={{
                alignSelf: m.direction === 'in' ? 'flex-start' : 'flex-end',
                maxWidth: '88%',
                gap: 2,
                paddingHorizontal: space.lg,
                paddingVertical: space.md,
                borderRadius: radius.lg,
                borderWidth: m.direction === 'note' ? 1 : 0,
                borderStyle: 'dashed',
                borderColor: c.gold,
                backgroundColor: out ? c.primary : m.direction === 'note' ? c.surface : c.surfaceAlt,
              }}>
              <Txt variant="caption" style={{ color: out ? c.primaryText : c.textMuted }}>
                {`${m.direction === 'note' ? `Private note · ${m.author}` : m.author || t.name || 'Visitor'} · ${timeAgo(m.at)}`}
              </Txt>
              <Txt style={{ color: out ? c.primaryText : c.text }} selectable>
                {m.body}
              </Txt>
            </View>
          );
        })}
      </View>

      <Card style={{ gap: space.md }}>
        <Choice<Mode>
          options={[...(t.replyOnline ? [{ value: 'reply' as const, label: 'Reply online' }] : []), { value: 'outside', label: 'I already answered' }, { value: 'note', label: 'Private note' }]}
          value={mode}
          onChange={setMode}
        />
        {mode === 'outside' ? <Choice label="How did you answer?" options={ENQUIRY_ANSWER_WAYS.map((w) => ({ value: w, label: w }))} value={way as EnquiryAnswerWay} onChange={setWay} /> : null}
        <Field
          label={mode === 'reply' ? 'Your answer' : mode === 'outside' ? 'What was said? (optional)' : 'Only the team sees this'}
          value={text}
          onChangeText={setText}
          multiline
          maxLength={4000}
        />
        <Txt variant="caption" tone="faint">
          {mode === 'reply' ? 'They see it at once where they wrote to us.' : mode === 'outside' ? 'This stops the reminders and counts as today’s work.' : 'Never sent to the client or partner.'}
        </Txt>
        <Button title={mode === 'reply' ? 'Send reply' : mode === 'outside' ? 'Record answer' : 'Save note'} icon="send" loading={busy} disabled={!ready} onPress={() => void send()} />
      </Card>

      <SectionHeader title="This enquiry" />
      {d.lead ? <Button title={`Lead ${d.lead.ref} · ${statusWord(d.lead.status)}`} icon="team" kind="secondary" disabled={!d.lead.open} onPress={() => router.push({ pathname: '/enquiry/[id]', params: { id: String(d.lead?.id) } })} /> : null}
      {d.case ? <Button title={`Case ${d.case.ref}`} icon="folder" kind="secondary" disabled={!d.case.open} onPress={() => router.push({ pathname: '/case-file/[id]', params: { id: String(d.case?.id) } })} /> : null}
      {d.partner ? <Txt variant="caption" tone="muted">{`Partner ${d.partner.name} · ${d.partner.code} · ${d.partner.status}`}</Txt> : null}
      {!d.lead && !d.case && !d.partner && !lead ? <Button title="Add to leads" icon="personAdd" kind="gold" onPress={() => setLead({ name: /visitor/i.test(t.name) ? '' : t.name, phone: t.phone, email: t.email })} /> : null}
      {lead ? (
        <Card style={{ gap: space.md }}>
          <Field label="Client’s name" value={lead.name} onChangeText={(v) => setLead({ ...lead, name: v })} />
          <Field label="Phone" value={lead.phone} onChangeText={(v) => setLead({ ...lead, phone: v })} keyboardType="phone-pad" />
          <Field label="E-mail (optional)" value={lead.email} onChangeText={(v) => setLead({ ...lead, email: v })} keyboardType="email-address" autoCapitalize="none" />
          <Txt variant="caption" tone="faint">
            {`The lead goes to ${t.assignedName || 'you'}. A phone number we already have opens the lead we know. It is not added twice.`}
          </Txt>
          <Row>
            <Button title="Cancel" kind="secondary" onPress={() => setLead(null)} style={{ flex: 1 }} />
            <Button title="Add to leads" loading={busy} disabled={lead.name.trim().length < 2 || lead.phone.trim().length < 7} onPress={() => void post('lead', lead).then((ok) => ok && setLead(null))} style={{ flex: 1 }} />
          </Row>
        </Card>
      ) : null}
      {giving ? (
        <PeopleList people={people} me={desk?.me ?? 0} chosen={t.assignedTo ? [t.assignedTo] : []} onTap={(p) => void post('assign', { userId: p.id }).then(() => setGiving(false))} />
      ) : null}
      <Row>
        {people.length > 1 ? <Button title={t.assignedTo ? 'Give to someone else' : 'Choose who takes it'} kind="secondary" onPress={() => setGiving((x) => !x)} style={{ flex: 1 }} /> : null}
        {t.status === 'Closed' ? (
          <Button title="Open again" kind="secondary" loading={busy} onPress={() => void post('close', { reopen: true })} style={{ flex: 1 }} />
        ) : (
          <Button
            title="Close"
            kind="secondary"
            loading={busy}
            style={{ flex: 1 }}
            onPress={() =>
              t.waitingSince
                ? Alert.alert('Close without an answer?', `${t.name || 'This person'} is still waiting. Nobody will be reminded any more.`, [
                    { text: 'Keep open', style: 'cancel' },
                    { text: 'Close', style: 'destructive', onPress: () => void post('close', {}) },
                  ])
                : void post('close', {})
            }
          />
        )}
      </Row>
    </>
  );
}
