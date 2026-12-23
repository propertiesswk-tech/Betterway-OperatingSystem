import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable } from 'react-native';

import { Choice, Page } from '@/components/page';
import { Badge, Card, EmptyState, Field, Row, tap, Txt } from '@/components/ui';
import { type EnquiryDesk, waitTone } from '@/lib/enquiries';
import { timeAgo } from '@/lib/format';
import { waitingLabel } from '@/lib/shared/enquiries';
import { space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

type Show = 'waiting' | 'open' | 'mine' | 'closed';

/** Everything people outside the office send us: website, live chat, the Hub, partners and the client portal. */
export default function EnquiriesScreen() {
  const t = useTheme();
  const params = useLocalSearchParams<{ show?: string }>();
  const [show, setShow] = useState<Show>(params.show === 'waiting' ? 'waiting' : 'open');
  const [source, setSource] = useState('');
  const [find, setFind] = useState('');
  const [q, setQ] = useState('');
  // The waiting times move on by themselves.
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    const id = setTimeout(() => setQ(find.trim()), 350);
    return () => clearTimeout(id);
  }, [find]);
  const res = useApi<EnquiryDesk>(`/enquiry-desk?show=${show}&source=${source}&q=${encodeURIComponent(q)}`, { pollMs: 60_000, areas: ['enquiries'] });
  const d = res.data;
  return (
    <Page title="Enquiries" subtitle={d && !d.all ? 'The enquiries given to you. Answer them, call the client and take them forward.' : 'From the website, live chat, the Partner Hub and the client portal. Whoever waits an hour without an answer is brought up again.'} feed={res}>
      <Choice<Show>
        scroll
        value={show}
        onChange={setShow}
        options={[
          { value: 'waiting', label: 'Waiting for an answer', count: d?.counts.waiting },
          { value: 'open', label: 'All open', count: d?.counts.open },
          ...(d?.all ? [{ value: 'mine' as const, label: 'Mine', count: d.counts.mine }] : []),
          { value: 'closed', label: 'Closed', count: d?.counts.closed },
        ]}
      />
      <Choice scroll options={[{ value: '', label: 'From everywhere' }, ...(d?.sources ?? [])]} value={source} onChange={setSource} />
      <Field label="Name, phone or words" value={find} onChangeText={setFind} autoCorrect={false} returnKeyType="search" />
      {d?.threads.length ? (
        <Card padded={false}>
          {d.threads.map((x, i) => (
            <Pressable
              key={x.id}
              accessibilityRole="button"
              onPress={() => {
                tap();
                router.push({ pathname: '/enquiries/[id]', params: { id: String(x.id) } });
              }}
              style={({ pressed }) => [{ padding: space.lg, gap: 3, borderTopWidth: i ? 1 : 0, borderColor: t.border }, pressed && { backgroundColor: t.surfaceAlt }]}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Txt variant="bodyStrong" style={{ flex: 1 }} numberOfLines={1}>
                  {x.name || 'Website visitor'}
                </Txt>
                <Txt variant="caption" tone="faint">
                  {timeAgo(x.lastMessageAt)}
                </Txt>
              </Row>
              <Txt variant="caption" tone="muted">{`${x.sourceLabel}${x.assignedName ? ` · ${x.assignedName}` : ''}`}</Txt>
              <Txt variant="caption" numberOfLines={2} tone={x.waitingSince ? 'text' : 'muted'}>{`${x.lastFrom === 'out' ? 'We answered: ' : ''}${x.lastMessage}`}</Txt>
              {x.waitingSince ? (
                <Row>
                  <Badge label={waitingLabel(x.waitingSince)} tone={waitTone(x.waitingSince)} />
                </Row>
              ) : null}
            </Pressable>
          ))}
        </Card>
      ) : d ? (
        <EmptyState icon="inbox" title={show === 'waiting' ? 'Nobody is waiting' : 'No enquiries here'} body={show === 'waiting' ? 'Everyone who wrote to us has an answer.' : 'New ones appear here on their own, with a notification.'} />
      ) : null}
    </Page>
  );
}
