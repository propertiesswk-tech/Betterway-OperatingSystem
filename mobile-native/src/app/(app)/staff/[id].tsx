import { router, useLocalSearchParams } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { EditableAvatar } from '@/components/editable-avatar';
import {
  SirenActionCapsule,
  SirenAttributeStrip,
  SirenBentoPair,
  SirenDetailHeader,
  SirenMedallionSheet,
} from '@/components/siren-ui';
import { TaskRow } from '@/components/task-row';
import { Button, Card, Divider, EmptyState, SectionHeader } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { dmChannel } from '@/lib/channels';
import { space, useTheme } from '@/lib/theme';
import type { Task } from '@/lib/types';
import { useDashboardOverview } from '@/lib/use-dashboard';

export default function StaffDetail() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuth();
  const { data, updateTaskLocal } = useDashboardOverview();
  const m = data?.teamTaskSummary.find((x) => x.userId === id);

  if (!m || !data) {
    return (
      <View style={{ flex: 1, backgroundColor: t.bg }}>
        <SirenDetailHeader title="Team Member" verified={false} />
        <EmptyState icon="team" title="Loading…" />
      </View>
    );
  }

  const tasks = data.teamTasks.filter((x) => x.assigned_to === id);
  const open = tasks.filter((x) => x.status !== 'Done');
  const totalCount = m.openCount + m.doneCount;
  const completionPct = totalCount > 0 ? Math.round((m.doneCount / totalCount) * 100) : 100;
  const onChange = (next: Task) => updateTaskLocal(next);

  const openChat = () => {
    if (user && id !== user.id) {
      router.push({ pathname: '/thread/[channel]', params: { channel: dmChannel(user.id, id), title: m.name } });
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 16) + 96 }}>
        <SirenDetailHeader
          title={m.designation || 'Betterway Team'}
          verified={m.checkedInToday}
          rightIcon={id !== user?.id ? 'chat' : 'plus'}
          rightAccessibilityLabel={id !== user?.id ? 'Message colleague' : 'Assign task'}
          onPressRight={() => {
            if (id !== user?.id) openChat();
            else router.push({ pathname: '/new-task', params: { assignee: id } });
          }}
        />

        <View style={{ paddingHorizontal: space.md }}>
          <SirenMedallionSheet
            medallion={<EditableAvatar userId={m.userId} name={m.name} initials={m.initials} url={m.avatarUrl} size={66} online={m.checkedInToday} />}
            title={m.name}
            subtitle={m.designation}
            tags={[
              m.checkedInToday ? 'In Office · HQ' : 'Away / Field',
              `${m.openCount} Open`,
              `${m.doneCount} Completed`,
            ]}>
            <SirenAttributeStrip
              items={[
                {
                  icon: 'tasks',
                  iconColor: '#0E6954',
                  value: String(m.openCount),
                  label: 'Open Tasks',
                },
                {
                  icon: 'warning',
                  iconColor: m.criticalCount > 0 ? '#B91C1C' : '#94A3B8',
                  value: String(m.criticalCount),
                  label: 'Critical',
                  valueTone: m.criticalCount > 0 ? 'danger' : 'default',
                },
                {
                  icon: 'checkCircle',
                  iconColor: '#179373',
                  value: String(m.doneCount),
                  label: 'Done',
                  valueTone: 'success',
                },
              ]}
            />

            <SirenBentoPair
              left={{
                icon: 'pin',
                iconColor: '#0E6954',
                label: 'Office Presence',
                value: m.checkedInToday ? 'Checked In' : 'Not Checked In',
                hint: 'Today',
              }}
              right={{
                icon: 'trend',
                iconColor: '#D7B158',
                label: 'Task Completion',
                value: `${completionPct}%`,
                hint: `${totalCount} total assigned`,
              }}
            />

            {id !== user?.id ? (
              <Button title={`Message ${m.name.split(' ')[0]}`} icon="chat" kind="secondary" onPress={openChat} />
            ) : null}

            <View>
              <SectionHeader title="Open tasks" />
              <Card padded={false}>
                {open.length ? (
                  open.map((task, i) => (
                    <View key={task.id}>
                      {i ? <Divider inset={52} /> : null}
                      <TaskRow task={task} onChange={onChange} />
                    </View>
                  ))
                ) : (
                  <EmptyState icon="checkCircle" title="No open tasks" />
                )}
              </Card>
            </View>
          </SirenMedallionSheet>
        </View>
      </ScrollView>

      <View style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom, 14) }]}>
        <SirenActionCapsule
          label={`Assign Task to ${m.name.split(' ')[0]}`}
          icon="plus"
          onPress={() => router.push({ pathname: '/new-task', params: { assignee: id } })}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bottomBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: space.xl,
    paddingTop: 10,
    backgroundColor: 'rgba(241, 239, 233, 0.94)',
  },
});
