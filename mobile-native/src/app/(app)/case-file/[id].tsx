import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/icon';
import { chooseAndPick, FileThumb, openRecordFile, RecordFiles } from '@/components/record-files';
import { Badge, Button, Card, Divider, ErrorBanner, Row, SectionHeader, Skeleton, Txt, success, warn } from '@/components/ui';
import { uploadCaseFileDocument } from '@/lib/api';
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

const DOC_TONE: Record<string, 'success' | 'info' | 'warning' | 'danger' | 'neutral'> = {
  verified: 'success',
  uploaded: 'info',
  pending: 'warning',
  rejected: 'danger',
};

/** The case file's document checklist: an uploaded document opens in its own format; a missing one can be added. */
function ChecklistDocs({ caseId, docs, onChanged }: { caseId: string; docs: CaseFile['documents']; onChanged: () => void }) {
  const t = useTheme();
  const [busy, setBusy] = useState<string | null>(null);
  if (!docs.length) return null;
  const fileUrl = (docId: string) => `/api/v1/case-logins/${encodeURIComponent(caseId)}/documents/${encodeURIComponent(docId)}/file`;

  const add = async (d: CaseFile['documents'][number]) => {
    const [file] = await chooseAndPick(d.name);
    if (!file) return;
    setBusy(d.id);
    try {
      await uploadCaseFileDocument(caseId, d.id, file);
      success();
      onChanged();
    } catch (e) {
      warn();
      Alert.alert('Upload failed', (e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const open = async (d: CaseFile['documents'][number]) => {
    setBusy(d.id);
    try {
      await openRecordFile({ url: fileUrl(d.id), name: d.fileName || d.name, mimeType: d.mimeType || 'application/octet-stream' });
    } catch (e) {
      Alert.alert('Could not open the document', (e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card padded={false}>
      {docs.map((d, i) => (
        <View key={d.id}>
          {i ? <Divider inset={72} /> : null}
          <Pressable
            onPress={() => void (d.hasFile ? open(d) : add(d))}
            onLongPress={d.hasFile ? () => void add(d) : undefined}
            accessibilityRole="button"
            accessibilityLabel={d.hasFile ? `Open ${d.name}` : `Add ${d.name}`}
            accessibilityHint={d.hasFile ? 'Long press to replace it' : undefined}
            style={({ pressed }) => [{ paddingHorizontal: space.lg, paddingVertical: space.md }, pressed && { backgroundColor: t.surfaceAlt }]}>
            <Row style={{ gap: space.md }}>
              {d.hasFile ? (
                <FileThumb name={d.fileName || d.name} mimeType={d.mimeType || ''} url={fileUrl(d.id)} />
              ) : (
                <View style={{ width: 44, height: 44, borderRadius: 8, borderWidth: 1.5, borderStyle: 'dashed', borderColor: t.border, alignItems: 'center', justifyContent: 'center' }}>
                  <Icon name="plus" size={18} color={t.textFaint} />
                </View>
              )}
              <View style={{ flex: 1, minWidth: 0 }}>
                <Txt variant="bodyStrong" numberOfLines={2}>
                  {d.name}
                  {d.mandatory ? '' : ' (optional)'}
                </Txt>
                <Txt variant="caption" tone="muted" numberOfLines={1}>
                  {d.hasFile ? [d.fileName, d.uploadedAt ? timeAgo(d.uploadedAt) : ''].filter(Boolean).join(' · ') : 'Tap to add'}
                </Txt>
              </View>
              {busy === d.id ? <ActivityIndicator color={t.brand} /> : <Badge label={d.status.charAt(0).toUpperCase() + d.status.slice(1)} tone={DOC_TONE[d.status] ?? 'neutral'} />}
            </Row>
          </Pressable>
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
  const res = useApi<{ caseLogin: CaseFile }>(id ? `/case-logins/${encodeURIComponent(id)}` : null, { areas: ['cases'] });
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

          <Button kind="secondary" icon="team" title="Group for this case" onPress={() => router.push({ pathname: '/case-groups', params: { ref: c.permanentRef || c.refId } })} />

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
          <ChecklistDocs caseId={c.id} docs={docs} onChanged={res.reload} />
          {missing.length ? (
            <Txt variant="caption" tone="warning" style={{ fontWeight: '700' }}>
              {missing.length} required document{missing.length === 1 ? '' : 's'} still missing. Tap one to add it.
            </Txt>
          ) : docs.length ? (
            <Txt variant="caption" tone="success">
              All required documents are in.
            </Txt>
          ) : null}

          <RecordFiles type="case_file" id={c.id} title="Other files" excludeChecklist />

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
