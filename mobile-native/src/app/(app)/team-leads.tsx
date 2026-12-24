import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { Choice, Page } from '@/components/page';
import { Badge, Button, Card, EmptyState, Field, Row, Segmented, Txt } from '@/components/ui';
import { dayLabel, timeAgo } from '@/lib/format';
import { statusWord } from '@/lib/shared/status-words';
import { useApi } from '@/lib/use-api';

type Line = {
  id: number;
  ref: string;
  name: string;
  phone: string;
  person: string;
  status: string;
  source: string;
  detail: string;
  last: string;
  lastAt: string | null;
  next: string | null;
  late: boolean;
  givenAt: string;
};
type TeamLeads = {
  rows: Line[];
  people: { id: number; name: string }[];
  summary: { id: number; name: string; leads: number; leadsNew: number; overdue: number; numbers: number; numbersNew: number; callsShown?: boolean }[];
  total: number;
  page: number;
  pages: number;
};
type Kind = 'leads' | 'numbers';
type State = 'all' | 'new' | 'contacted' | 'overdue';

/** Every lead and calling number given to the people this person leads. */
export default function TeamLeadsScreen() {
  const [kind, setKind] = useState<Kind>('leads');
  const [state, setState] = useState<State>('all');
  const [person, setPerson] = useState('');
  const [find, setFind] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  useEffect(() => {
    const id = setTimeout(() => {
      setQ(find.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(id);
  }, [find]);
  const query = [`kind=${kind}`, `state=${state}`, person ? `person=${person}` : '', q ? `q=${encodeURIComponent(q)}` : '', `page=${page}`].filter(Boolean).join('&');
  const res = useApi<TeamLeads>(`/team-leads?${query}`, { pollMs: 120_000, areas: ['leads', 'calls', 'team'] });
  const d = res.data;
  const one = d?.summary.find((p) => String(p.id) === person);
  const choose = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setPage(1);
  };

  return (
    <Page title="Team leads" subtitle="Every lead and calling number given to your people: who has it, what happened last and what comes next." feed={res}>
      <Segmented value={kind} onChange={choose(setKind)} options={[{ value: 'leads', label: 'Leads' }, { value: 'numbers', label: 'Calling numbers' }]} />
      <Choice scroll options={[{ value: '', label: 'Whole team' }, ...(d?.people ?? []).map((p) => ({ value: String(p.id), label: p.name }))]} value={person} onChange={choose(setPerson)} />
      <Choice<State>
        scroll
        options={[
          { value: 'all', label: 'All' },
          { value: 'new', label: kind === 'leads' ? 'Not contacted' : 'Still to call' },
          { value: 'contacted', label: 'Contacted' },
          { value: 'overdue', label: 'Follow-up past the date' },
        ]}
        value={state}
        onChange={choose(setState)}
      />
      <Field label="Find a client or phone" value={find} onChangeText={setFind} autoCorrect={false} returnKeyType="search" />
      {one ? (
        <Txt variant="caption" tone={one.overdue ? 'danger' : 'muted'}>
          {`${one.name}: ${one.leads} leads, ${one.leadsNew} not contacted.${one.callsShown === false ? '' : ` ${one.numbers} numbers, ${one.numbersNew} still to call.`}${one.overdue ? ` ${one.overdue} follow-ups past the date.` : ''}`}
        </Txt>
      ) : null}
      {d ? <Txt variant="bodyStrong">{`${d.total} ${kind === 'leads' ? (d.total === 1 ? 'lead' : 'leads') : d.total === 1 ? 'number' : 'numbers'}`}</Txt> : null}
      {d?.rows.map((r) => (
        <Card key={r.id} style={{ gap: 4 }} onPress={kind === 'leads' ? () => router.push({ pathname: '/enquiry/[id]', params: { id: String(r.id) } }) : undefined}>
          <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <Txt variant="bodyStrong" style={{ flex: 1 }}>
              {r.name}
            </Txt>
            <Badge label={statusWord(r.status)} tone={/^new/i.test(r.status) ? 'gold' : 'info'} />
          </Row>
          <Txt variant="caption" tone="muted">
            {[r.phone, r.ref, r.source].filter(Boolean).join(' · ')}
          </Txt>
          {r.detail ? (
            <Txt variant="caption" tone="muted">
              {r.detail}
            </Txt>
          ) : null}
          <Txt variant="caption">{`With ${r.person}${r.givenAt ? `, given ${dayLabel(r.givenAt.slice(0, 10))}` : ''}`}</Txt>
          <Txt variant="caption" tone={r.last ? 'text' : 'faint'}>
            {r.last ? `Last: ${r.last}${r.lastAt ? ` (${timeAgo(r.lastAt)})` : ''}` : 'Nothing recorded yet'}
          </Txt>
          <Txt variant="caption" tone={r.late ? 'danger' : 'faint'}>
            {r.next ? `Next: ${dayLabel(r.next)}${r.late ? ', past the date' : ''}` : 'No next follow-up set'}
          </Txt>
        </Card>
      ))}
      {d && !d.rows.length ? <EmptyState icon="team" title="Nothing here" body="Try another filter, or ask HR or the office admin to give your team leads or numbers." /> : null}
      {d && d.pages > 1 ? (
        <Row style={{ justifyContent: 'space-between' }}>
          <Button small title="Previous" kind="secondary" disabled={page <= 1} onPress={() => setPage(page - 1)} />
          <View>
            <Txt variant="caption">{`Page ${d.page} of ${d.pages}`}</Txt>
          </View>
          <Button small title="Next" kind="secondary" disabled={page >= d.pages} onPress={() => setPage(page + 1)} />
        </Row>
      ) : null}
    </Page>
  );
}
