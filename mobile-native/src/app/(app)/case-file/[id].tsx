import { router, Stack, useLocalSearchParams } from 'expo-router';
import { RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Badge, Button, Card, Divider, ErrorBanner, Row, SectionHeader, Skeleton, Txt } from '@/components/ui';
import { aed, dayLabel, timeAgo } from '@/lib/format';
import { bankStatusTone, type CaseFile } from '@/lib/staff-day';
import { stageOf } from '@/lib/stages';
import { space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

/** "monthlyIncomeAed" → "Monthly income (AED)". */
function labelOf(key: string): string {
  const unit = /Aed$/.test(key) ? ' (AED)' : /Pct$/.test(key) ? ' (%)' : '';
  const words = key
    .replace(/(Aed|Pct)$/, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .replace(/\bltv\b/, 'LTV')
    .replace(/\bdbr\b/, 'DBR');
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}${unit}`;
}

function valueOf(key: string, v: unknown): string {
  if (v === null || v === undefined || v === '') return '';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (typeof v === 'number') return /Aed$/.test(key) ? aed(v, false) : /Pct$/.test(key) ? `${v}%` : String(v);
  if (Array.isArray(v)) return v.filter((x) => typeof x !== 'object').join(', ');
  if (typeof v === 'object') return '';
  return String(v);
}

function Facts({ obj, skip = [] }: { obj: Record<string, unknown> | null | undefined; skip?: string[] }) {
  const t = useTheme();
  const rows = Object.entries(obj ?? {})
    .filter(([k]) => !skip.includes(k) && !/password|token|secret/i.test(k))
    .map(([k, v]) => [labelOf(k), valueOf(k, v)] as const)
    .filter(([, v]) => v);
  if (!rows.length) {
    return (
      <Txt variant="caption" tone="faint">
        Not filled in yet
      </Txt>
    );
  }
  return (
    <Card padded={false}>
      {rows.map(([k, v], i) => (
        <View key={k} style={{ borderTopWidth: i ? 1 : 0, borderColor: t.border }}>
          <Row style={{ justifyContent: 'space-between', gap: space.md, paddingHorizontal: space.md, paddingVertical: 10 }}>
            <Txt variant="caption" tone="muted" style={{ flex: 1 }}>
              {k}
            </Txt>
            <Txt variant="caption" style={{ flex: 1.3, textAlign: 'right', fontWeight: '600' }}>
              {v}
            </Txt>
          </Row>
        </View>
      ))}
    </Card>
  );
}

/** One case file in detail: client, co-borrower, property, bank logins, documents, notes and stage history. */
export default function CaseFileScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const res = useApi<{ caseLogin: CaseFile }>(id ? `/case-logins/${encodeURIComponent(id)}` : null);
  const c = res.data?.caseLogin;
  const stage = c ? stageOf(c.pipelineStage) : null;
  const docs = c?.documents ?? [];
  const docCount = (s: string) => docs.filter((d) => d.status === s).length;
  const missing = docs.filter((d) => d.mandatory && d.status !== 'verified' && d.status !== 'uploaded');

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: t.bg }}
      contentContainerStyle={{ padding: space.xl, paddingBottom: Math.max(insets.bottom, space.xl) + space.xxl, gap: space.lg }}
      refreshControl={<RefreshControl refreshing={res.refreshing} onRefresh={res.refresh} tintColor={t.primary} />}>
      <Stack.Screen options={{ title: c?.permanentRef || c?.refId || 'Case file' }} />
      {res.error ? <ErrorBanner message={res.error.message} onRetry={res.reload} /> : null}
      {!c ? (
        <View style={{ gap: space.md }}>
          <Skeleton height={120} />
          <Skeleton height={260} />
        </View>
      ) : (
        <>
          <View style={{ gap: 4 }}>
            <Txt variant="title">{c.mainApplicant?.fullName || 'Client'}</Txt>
            <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
              <Badge label={stage?.label ?? c.pipelineStage} tone="info" />
              <Txt variant="caption" tone="faint">
                Opened {dayLabel(c.createdDateDubai)} by {c.createdByName}
                {c.coordinatorName ? ` · coordinator ${c.coordinatorName}` : ''}
              </Txt>
            </Row>
          </View>

          <SectionHeader title="Property & loan" />
          <Facts obj={c.propertyDetails} />
          <SectionHeader title="Main applicant" />
          <Facts obj={c.mainApplicant} />
          {c.coBorrower ? (
            <>
              <SectionHeader title="Co-borrower" />
              <Facts obj={c.coBorrower} />
            </>
          ) : null}

          <SectionHeader title={`Bank logins · ${c.bankLogins.length}`} action="All logins »" onAction={() => router.push('/bank-logins')} />
          {c.bankLogins.length ? (
            <Card padded={false}>
              {c.bankLogins.map((b, i) => (
                <View key={b.bankName} style={{ borderTopWidth: i ? 1 : 0, borderColor: t.border }}>
                  <Row style={{ justifyContent: 'space-between', padding: space.md, gap: space.sm }}>
                    <Txt variant="bodyStrong" style={{ flex: 1 }}>
                      {b.bankName}
                    </Txt>
                    <Badge label={b.status} tone={bankStatusTone(b.status)} />
                  </Row>
                </View>
              ))}
            </Card>
          ) : (
            <Txt variant="caption" tone="faint">
              Not sent to a bank yet. Add one from Bank logins.
            </Txt>
          )}

          <SectionHeader title={`Documents · ${docs.length}`} />
          <Txt variant="caption" tone="muted">
            {docCount('verified')} verified · {docCount('uploaded')} uploaded · {docCount('pending')} pending
            {docCount('rejected') ? ` · ${docCount('rejected')} rejected` : ''}
          </Txt>
          {missing.length ? (
            <Card>
              <Txt variant="bodyStrong" tone="warning">
                {missing.length} required document{missing.length === 1 ? '' : 's'} still missing
              </Txt>
              {missing.slice(0, 12).map((d) => (
                <Txt key={d.id} variant="caption" tone="muted">
                  • {d.name}
                  {d.status === 'rejected' ? ' (rejected)' : ''}
                </Txt>
              ))}
            </Card>
          ) : (
            <Txt variant="caption" tone="success">
              All required documents are in.
            </Txt>
          )}

          {c.notes.length ? (
            <>
              <SectionHeader title="Notes" />
              <Card padded={false}>
                {c.notes.slice(-10).reverse().map((n, i) => (
                  <View key={n.id}>
                    {i ? <Divider /> : null}
                    <View style={{ padding: space.md, gap: 2 }}>
                      <Txt variant="caption" tone="faint">
                        {n.authorName} · {timeAgo(n.createdAt)}
                      </Txt>
                      <Txt variant="body">{n.message}</Txt>
                    </View>
                  </View>
                ))}
              </Card>
            </>
          ) : null}

          {c.stageHistory.length ? (
            <>
              <SectionHeader title="Stage history" />
              <Card padded={false}>
                {c.stageHistory.slice(-10).reverse().map((h, i) => (
                  <View key={`${h.stage}-${h.updatedAt}-${i}`}>
                    {i ? <Divider /> : null}
                    <View style={{ padding: space.md, gap: 2 }}>
                      <Txt variant="bodyStrong">{stageOf(h.stage)?.label ?? h.stage}</Txt>
                      <Txt variant="caption" tone="faint">
                        {[timeAgo(h.updatedAt), h.updatedBy].filter(Boolean).join(' · ')}
                      </Txt>
                      {h.note ? (
                        <Txt variant="caption" tone="muted">
                          {h.note}
                        </Txt>
                      ) : null}
                    </View>
                  </View>
                ))}
              </Card>
            </>
          ) : null}
          <Button kind="secondary" title="Bank logins in detail" icon="bank" onPress={() => router.push('/bank-logins')} />
        </>
      )}
    </ScrollView>
  );
}
