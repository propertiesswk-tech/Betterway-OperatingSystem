import { Stack, useLocalSearchParams } from 'expo-router';
import { RefreshControl, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { FollowUpCard, type FollowUp } from '@/components/follow-up-card';
import { GiveTo } from '@/components/give-to';
import { KeyboardScroll } from '@/components/keyboard-scroll';
import { RecordFiles } from '@/components/record-files';
import { Card, Divider, ErrorBanner, Row, SectionHeader, Skeleton, Txt } from '@/components/ui';
import { aed, dayLabel, humanize } from '@/lib/format';
import { space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

type Enquiry = {
  enquiry: FollowUp;
  sections: { title: string; fields: { name: string; label: string; type: string; value: unknown }[] }[];
  types: string[];
  outcomes: string[];
  statuses: string[];
};

const SNAKE = /^[a-z]+(_[a-z]+)*$/;

function show(type: string, value: unknown): string {
  if (value === null || value === undefined) return '';
  if (type === 'money') return aed(Number(value), false);
  if (type === 'date') return dayLabel(String(value)) || String(value);
  if (type === 'bool') return value ? 'Yes' : 'No';
  const s = String(value);
  return SNAKE.test(s) ? humanize(s) : s;
}

/** One enquiry's full file, section by section, with its follow-up history and the follow-up log. */
export default function EnquiryScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const res = useApi<Enquiry>(id ? `/enquiries/${encodeURIComponent(id)}` : null, { areas: ['leads'] });
  const d = res.data;

  return (
    <KeyboardScroll
      style={{ flex: 1, backgroundColor: t.bg }}
      contentContainerStyle={{ padding: space.xl, paddingBottom: Math.max(insets.bottom, space.xl) + space.xxl, gap: space.lg }}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={res.refreshing} onRefresh={res.refresh} tintColor={t.primary} />}>
      <Stack.Screen options={{ title: d?.enquiry.ref ?? 'Lead' }} />
      {res.error ? <ErrorBanner message={res.error.message} onRetry={res.reload} /> : null}
      {!d ? (
        <View style={{ gap: space.md }}>
          <Skeleton height={160} />
          <Skeleton height={260} />
        </View>
      ) : (
        <>
          <Txt variant="title">{d.enquiry.name}</Txt>
          <FollowUpCard item={d.enquiry} lists={d} onSaved={res.reload} />
          <Card>
            <GiveTo kind="leads" id={Number(d.enquiry.id)} client={d.enquiry.name} holder={Number(d.enquiry.ownerId) || null} holderName={d.enquiry.ownerName} onGiven={() => void res.reload()} />
          </Card>
          {d.sections.map((s) => (
            <View key={s.title} style={{ gap: space.sm }}>
              <SectionHeader title={s.title} />
              <Card padded={false}>
                {s.fields.map((f, i) => (
                  <View key={f.name}>
                    {i ? <Divider /> : null}
                    <Row style={{ justifyContent: 'space-between', gap: space.md, paddingHorizontal: space.md, paddingVertical: 10 }}>
                      <Txt variant="caption" tone="muted" style={{ flex: 1 }}>
                        {f.label}
                      </Txt>
                      <Txt variant="caption" style={{ flex: 1.3, textAlign: 'right', fontWeight: '600' }}>
                        {show(f.type, f.value)}
                      </Txt>
                    </Row>
                  </View>
                ))}
              </Card>
            </View>
          ))}
          <RecordFiles type="enquiry" id={d.enquiry.id} />
        </>
      )}
    </KeyboardScroll>
  );
}
