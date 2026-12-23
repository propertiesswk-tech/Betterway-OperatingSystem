import { router } from 'expo-router';
import { View } from 'react-native';

import { Page } from '@/components/page';
import { Badge, Card, Divider, EmptyState, ListRow } from '@/components/ui';
import { dayLabel, timeAgo } from '@/lib/format';
import { REPORT_TONE, type StaffReports } from '@/lib/staff-reports';
import { space } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

/** What managers reported about a person, and what the Owners decided. A manager sees the reports they sent. */
export default function StaffReportsScreen() {
  const res = useApi<StaffReports>('/staff-reports', { pollMs: 120_000, areas: ['team'] });
  const d = res.data;
  return (
    <Page title="Reports to the Owners" subtitle={d?.owner ? 'What managers reported, and what you decided' : 'Reports you sent, and the answer of the Owners'} feed={res}>
      {d?.reports.length ? (
        <Card padded={false}>
          {d.reports.map((r, i) => (
            <View key={r.id}>
              {i ? <Divider inset={space.lg} /> : null}
              <ListRow
                title={`${r.name} · ${r.concern}`}
                subtitle={`${r.from === r.to ? dayLabel(r.from) : `${dayLabel(r.from)} to ${dayLabel(r.to)}`} · from ${r.reportedBy}, ${timeAgo(r.at)}${r.decision ? ` · ${r.decision}` : ''}`}
                right={<Badge label={d.owner && r.status === 'Sent to Owners' ? 'Waiting for you' : r.status} tone={REPORT_TONE[r.status] ?? 'neutral'} />}
                onPress={() => router.push({ pathname: '/staff-reports/[id]', params: { id: String(r.id) } })}
              />
            </View>
          ))}
        </Card>
      ) : d ? (
        <EmptyState icon="flag" title="No reports yet" body="Open a person in My Team and press “Report to the Owners”. The report and its answer then show here." />
      ) : null}
    </Page>
  );
}
