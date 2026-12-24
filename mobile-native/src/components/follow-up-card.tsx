import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Linking, Pressable, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Badge, Button, Card, Chip, Field, Row, success, Txt, warn } from '@/components/ui';
import { api } from '@/lib/api';
import { callNumber } from '@/lib/contact';
import { aed, dayLabel, dueLabel, shiftDate, timeAgo, todayDubai } from '@/lib/format';
import { statusWord } from '@/lib/shared/status-words';
import { space, useTheme } from '@/lib/theme';

export type FollowUp = {
  id: string;
  ref: string;
  name: string;
  phone: string;
  whatsapp: string;
  email: string;
  source: string;
  status: string;
  interest: string;
  propertyValueAed: number | null;
  loanAed: number | null;
  incomeAed: number | null;
  nextFollowUp: string | null;
  nextFollowUpNote: string;
  remarks: string;
  ownerId: string | null;
  ownerName: string;
  createdAt: string;
  history: { id: string; at: string; type: string; outcome: string; notes: string; by: string; nextDate: string | null }[];
};
export type FollowUpLists = { types: string[]; outcomes: string[]; statuses: string[] };

export function FollowUpCard({
  item,
  lists,
  showOwner,
  onSaved,
}: {
  item: FollowUp;
  lists: FollowUpLists;
  showOwner?: boolean;
  onSaved: () => void;
}) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  const [history, setHistory] = useState(false);
  const due = dueLabel(item.nextFollowUp);
  const last = item.history[0];
  const facts = [item.interest, item.loanAed ? `Loan ${aed(item.loanAed)}` : item.propertyValueAed ? `Property ${aed(item.propertyValueAed)}` : '', item.incomeAed ? `Income ${aed(item.incomeAed)}` : '', item.source].filter(Boolean);
  const phone = item.phone.replace(/[^\d+]/g, '');
  const wa = (item.whatsapp || item.phone).replace(/\D/g, '');

  return (
    <Card>
      <Pressable onPress={() => router.push({ pathname: '/enquiry/[id]', params: { id: item.id } })} accessibilityRole="button">
        <Row style={{ justifyContent: 'space-between', gap: space.sm }}>
          <View style={{ flex: 1 }}>
            <Txt variant="bodyStrong" numberOfLines={1}>
              {item.name}
            </Txt>
            <Txt variant="caption" tone="faint">
              {item.ref}
              {showOwner && item.ownerName ? ` · ${item.ownerName}` : ''}
            </Txt>
          </View>
          <Badge label={statusWord(item.status)} tone="info" />
        </Row>
      </Pressable>
      <Txt variant="caption" tone={due.overdue ? 'danger' : due.today ? 'warning' : 'muted'} style={{ marginTop: 6, fontWeight: '700' }}>
        {item.nextFollowUp ? `Next: ${due.text}` : 'No follow-up date set'}
        {item.nextFollowUpNote ? ` · ${item.nextFollowUpNote}` : ''}
      </Txt>
      {facts.length ? (
        <Txt variant="caption" tone="muted" numberOfLines={2}>
          {facts.join(' · ')}
        </Txt>
      ) : null}
      {last ? (
        <Txt variant="caption" tone="faint" numberOfLines={2} style={{ marginTop: 4 }}>
          Last: {last.type} · {last.outcome || 'logged'} · {timeAgo(last.at)}
          {last.notes ? ` — ${last.notes}` : ''}
        </Txt>
      ) : null}

      <Row style={{ gap: space.sm, marginTop: space.sm, flexWrap: 'wrap' }}>
        {phone && !phone.includes('•') ? <Button small kind="secondary" icon="call" title="Call" onPress={() => void callNumber(phone, item.name)} /> : null}
        {wa.length >= 7 ? <Button small kind="secondary" icon="chat" title="WhatsApp" onPress={() => void Linking.openURL(`https://wa.me/${wa}`)} /> : null}
        <Button small title={open ? 'Close' : 'Log follow-up'} icon={open ? 'close' : 'plus'} onPress={() => setOpen((v) => !v)} />
        {item.history.length ? (
          <Pressable onPress={() => setHistory((v) => !v)} hitSlop={8} style={{ justifyContent: 'center' }}>
            <Txt variant="caption" tone="primary" style={{ fontWeight: '700' }}>
              {history ? 'Hide history' : `History (${item.history.length})`}
            </Txt>
          </Pressable>
        ) : null}
      </Row>

      {history ? (
        <View style={{ marginTop: space.sm, gap: space.sm }}>
          {item.history.map((h) => (
            <View key={h.id} style={{ paddingLeft: space.sm, borderLeftWidth: 2, borderColor: t.border }}>
              <Txt variant="caption" style={{ fontWeight: '700' }}>
                {h.type} · {h.outcome || 'Logged'}
              </Txt>
              <Txt variant="caption" tone="faint">
                {timeAgo(h.at)}
                {h.by ? ` · ${h.by}` : ''}
                {h.nextDate ? ` · next ${dayLabel(h.nextDate)}` : ''}
              </Txt>
              {h.notes ? (
                <Txt variant="caption" tone="muted">
                  {h.notes}
                </Txt>
              ) : null}
            </View>
          ))}
        </View>
      ) : null}

      {open ? (
        <LogForm
          item={item}
          lists={lists}
          onSaved={() => {
            setOpen(false);
            onSaved();
          }}
        />
      ) : null}
    </Card>
  );
}

function LogForm({ item, lists, onSaved }: { item: FollowUp; lists: FollowUpLists; onSaved: () => void }) {
  const t = useTheme();
  const today = todayDubai();
  const [type, setType] = useState(lists.types[0] ?? 'Call');
  const [outcome, setOutcome] = useState('');
  const [notes, setNotes] = useState('');
  const [next, setNext] = useState(shiftDate(today, 2));
  const [nextNote, setNextNote] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const nextOptions: [string, string][] = [
    ['Tomorrow', shiftDate(today, 1)],
    ['In 2 days', shiftDate(today, 2)],
    ['In 3 days', shiftDate(today, 3)],
    ['Next week', shiftDate(today, 7)],
    ['In 2 weeks', shiftDate(today, 14)],
    ['No next date', ''],
  ];

  const save = async () => {
    if (!outcome) {
      warn();
      return Alert.alert('Pick the result', 'Choose what happened on this follow-up.');
    }
    setBusy(true);
    try {
      await api(`/follow-ups/${item.id}`, {
        body: { type, outcome, notes: notes.trim(), nextDate: next || undefined, nextNote: nextNote.trim(), status: status || undefined },
      });
      success();
      onSaved();
    } catch (err) {
      warn();
      Alert.alert('Could not save', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const chips = (options: string[], value: string, set: (v: string) => void, allowClear = false) => (
    <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
      {options.map((o) => (
        <Chip key={o} label={statusWord(o)} selected={value === o} onPress={() => set(allowClear && value === o ? '' : o)} />
      ))}
    </Row>
  );

  return (
    <View style={{ marginTop: space.md, paddingTop: space.md, borderTopWidth: 1, borderColor: t.border, gap: space.md }}>
      <Txt variant="field">How</Txt>
      {chips(lists.types, type, setType)}
      <Txt variant="field">Result *</Txt>
      {chips(lists.outcomes, outcome, setOutcome)}
      <Field label="What was discussed" value={notes} onChangeText={setNotes} multiline maxLength={2000} />
      <Txt variant="field">Next follow-up{next ? ` · ${dayLabel(next)}` : ''}</Txt>
      <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
        {nextOptions.map(([label, value]) => (
          <Chip key={label} label={label} selected={next === value} onPress={() => setNext(value)} />
        ))}
      </Row>
      {next ? <Field label="Next follow-up purpose" value={nextNote} onChangeText={setNextNote} maxLength={200} /> : null}
      <Txt variant="field">Change the lead’s status (optional · now {statusWord(item.status)})</Txt>
      {chips(lists.statuses, status, setStatus, true)}
      <Button title="Save follow-up" icon="check" loading={busy} onPress={save} />
      <Row style={{ gap: 6 }}>
        <Icon name="tasks" size={12} color={t.textFaint} />
        <Txt variant="caption" tone="faint" style={{ flex: 1 }}>
          Saved on the enquiry’s history and counted in today’s daily work under Follow-ups.
        </Txt>
      </Row>
    </View>
  );
}
