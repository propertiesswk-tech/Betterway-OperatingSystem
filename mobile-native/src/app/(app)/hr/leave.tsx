import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Modal, RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LeaveDecision } from '@/components/hr/leave-decision';
import { KeyboardScroll } from '@/components/keyboard-scroll';
import { Badge, Button, Card, Divider, EmptyState, ErrorBanner, KpiTile, ListRow, Row, Segmented, Skeleton, success, Txt, type Tone } from '@/components/ui';
import { api } from '@/lib/api';
import { HR_AREAS, type LeaveBalance, type LeaveRequest, type MyHrDesk } from '@/lib/hr';
import { space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

const tone = (status: string): Tone => (status === 'Approved' ? 'success' : status === 'Rejected' ? 'danger' : status === 'Pending' ? 'warning' : 'neutral');
const shortDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const range = (l: { from: string; to: string }) => (l.from === l.to ? shortDate(l.from) : `${shortDate(l.from)} to ${shortDate(l.to)}`);
const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;

function LeaveRows({ rows, showName, empty, onOpen }: { rows: LeaveRequest[]; showName?: boolean; empty: string; onOpen: (id: number) => void }) {
  return (
    <Card padded={false}>
      {rows.length === 0 ? <EmptyState icon="clock" title={empty} /> : null}
      {rows.map((l, i) => (
        <View key={l.id}>
          {i ? <Divider inset={space.lg} /> : null}
          <ListRow
            title={showName ? l.employeeName : `${l.type} · ${days(l.days)}`}
            subtitle={showName ? `${l.type} · ${days(l.days)}\n${range(l)}` : range(l)}
            right={<Badge label={l.status} tone={tone(l.status)} />}
            onPress={() => onOpen(l.id)}
          />
        </View>
      ))}
    </Card>
  );
}

function LeaveSheet({ id, onClose, onChanged }: { id: number; onClose: () => void; onChanged: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { data, error, reload } = useApi<{ request: LeaveRequest; balance: LeaveBalance; alsoAway: { name: string; from: string; to: string }[] }>(`/api/hr-desk/leave/${id}`);
  const l = data?.request;
  const cancel = async () => {
    try {
      await api(`/api/hr-desk/leave/${id}/cancel`, { body: {} });
      success();
      onChanged();
      onClose();
    } catch (err) {
      Alert.alert('Not cancelled', (err as Error).message);
    }
  };
  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <KeyboardScroll style={{ flex: 1, backgroundColor: t.bg }} contentContainerStyle={{ padding: space.xl, paddingTop: insets.top + space.lg, paddingBottom: insets.bottom + space.xl, gap: space.lg }} keyboardShouldPersistTaps="handled">
        <Row>
          <Txt variant="h2" style={{ flex: 1 }}>
            {l ? `${l.employeeName}` : 'Leave request'}
          </Txt>
          <Button small kind="secondary" title="Close" onPress={onClose} />
        </Row>
        {error && !data ? <ErrorBanner message={error.message} onRetry={reload} /> : null}
        {!data && !error ? <Skeleton height={160} /> : null}
        {l && data ? (
          <>
            <Card style={{ gap: space.sm }}>
              <Row>
                <Txt variant="bodyStrong" style={{ flex: 1 }}>
                  {l.type} leave · {days(l.days)}
                </Txt>
                <Badge label={l.status} tone={tone(l.status)} />
              </Row>
              <Txt>{range(l)}</Txt>
              {l.reason ? <Txt tone="muted">{l.reason}</Txt> : null}
              {l.type === 'Annual' ? (
                <Txt variant="caption" tone="muted">
                  Annual leave in {data.balance.year}: {data.balance.taken} of {data.balance.entitled} days taken, {data.balance.left} left.
                </Txt>
              ) : null}
              {l.approverName ? (
                <Txt variant="caption" tone="muted">
                  {l.status} by {l.approverName}
                  {l.decisionNote ? `: ${l.decisionNote}` : ''}
                </Txt>
              ) : null}
            </Card>
            {data.alsoAway.length ? (
              <Card style={{ gap: 4 }}>
                <Txt variant="bodyStrong">Away on the same days</Txt>
                {data.alsoAway.map((a) => (
                  <Txt key={`${a.name}-${a.from}`} tone="muted">
                    {a.name}: {range(a)}
                  </Txt>
                ))}
              </Card>
            ) : null}
            {l.canDecide ? (
              <LeaveDecision
                leaveId={l.id}
                onDone={() => {
                  onChanged();
                  onClose();
                }}
              />
            ) : null}
            {l.canCancel ? <Button title="Cancel my request" kind="secondary" onPress={() => void cancel()} /> : null}
          </>
        ) : null}
      </KeyboardScroll>
    </Modal>
  );
}

/** My leave for everyone; HR, Office Admin and Owners also see and decide everyone's requests. */
export default function Leave() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const [tab, setTab] = useState<'mine' | 'team' | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const me = useApi<MyHrDesk>('/api/hr-desk/me', { areas: HR_AREAS });
  const d = me.data;
  const team = useApi<{ requests: LeaveRequest[]; awayToday: string[] }>(d?.canApproveLeave ? '/api/hr-desk/leave' : null, { areas: HR_AREAS });
  const current = tab ?? (d?.canApproveLeave ? 'team' : 'mine');
  const opened = picked ?? (Number(id) || null);
  const refresh = () => {
    void me.refresh();
    void team.refresh();
  };
  const waiting = team.data?.requests.filter((l) => l.status === 'Pending') ?? [];

  return (
    <>
      <ScrollView
        style={{ flex: 1, backgroundColor: t.bg }}
        contentContainerStyle={{ padding: space.xl, gap: space.lg, paddingBottom: 80 }}
        refreshControl={<RefreshControl refreshing={me.refreshing} onRefresh={refresh} tintColor={t.primary} />}>
        <Button title="Request leave" icon="plus" onPress={() => router.push('/hr/new-leave')} />
        {me.error && !d ? <ErrorBanner message={me.error.message} onRetry={me.reload} /> : null}
        {!d && !me.error ? <Skeleton height={200} /> : null}
        {d?.canApproveLeave ? (
          <Segmented
            value={current}
            onChange={setTab}
            options={[
              { value: 'team', label: `Requests (${d.waiting})` },
              { value: 'mine', label: 'My leave' },
            ]}
          />
        ) : null}
        {d && current === 'mine' ? (
          <>
            <Row style={{ gap: space.md }}>
              <KpiTile label={`Annual days left, ${d.balance.year}`} value={String(d.balance.left)} hint={`${d.balance.taken} of ${d.balance.entitled} taken`} icon="clock" tone={t.success} />
              <KpiTile label="Waiting" value={String(d.balance.pending)} hint="annual days" icon="approvals" tone={t.warning} />
            </Row>
            <LeaveRows rows={d.requests} empty="No leave requests yet" onOpen={setPicked} />
          </>
        ) : null}
        {d && current === 'team' ? (
          <>
            {team.error && !team.data ? <ErrorBanner message={team.error.message} onRetry={team.reload} /> : null}
            <Txt tone="muted">{team.data?.awayToday.length ? `Away today: ${team.data.awayToday.join(', ')}` : 'Nobody is on approved leave today.'}</Txt>
            <LeaveRows rows={waiting} showName empty="No leave requests waiting" onOpen={setPicked} />
            {team.data && team.data.requests.length > waiting.length ? (
              <>
                <Txt variant="bodyStrong">Decided and cancelled</Txt>
                <LeaveRows rows={team.data.requests.filter((l) => l.status !== 'Pending')} showName empty="" onOpen={setPicked} />
              </>
            ) : null}
          </>
        ) : null}
      </ScrollView>
      {opened ? (
        <LeaveSheet
          id={opened}
          onChanged={refresh}
          onClose={() => {
            setPicked(null);
            if (id) router.setParams({ id: '' });
          }}
        />
      ) : null}
    </>
  );
}
