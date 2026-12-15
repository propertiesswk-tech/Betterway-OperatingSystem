import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Linking, ScrollView, View } from 'react-native';

import { Badge, Button, Card, Divider, EmptyState, ErrorBanner, ListRow, Row, SectionHeader, Txt } from '@/components/ui';
import { Icon } from '@/components/icon';
import { aed, humanize, timeAgo } from '@/lib/format';
import { nextStageOf, STAGES, stageOf } from '@/lib/stages';
import { space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';
import type { MortgageCase } from '@/lib/types';

export default function CaseDetail() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error, reload } = useApi<{ cases: MortgageCase[] }>('/pipeline/cases');
  const c = data?.cases.find((x) => x.id === id);
  if (!c) {
    return (
      <View style={{ flex: 1, backgroundColor: t.bg, padding: space.xl, justifyContent: 'center' }}>
        {error ? <ErrorBanner message={error.message} onRetry={reload} /> : null}
        <EmptyState icon="pipeline" title={data ? 'Case not found' : error ? 'Could not load case' : 'Loading case…'} />
      </View>
    );
  }

  const st = stageOf(c.stage_code);
  const next = nextStageOf(c.stage_code);
  const docs = c.case_documents ?? [];
  const mandatory = docs.filter((d) => d.mandatory);
  const received = mandatory.filter((d) => /received|verified|approved|uploaded/i.test(d.status)).length;
  const phoneUsable = c.borrower_phone && !/[•*]/.test(c.borrower_phone);
  const digits = c.borrower_phone?.replace(/[^\d]/g, '');

  return (
    <ScrollView style={{ flex: 1, backgroundColor: t.bg }} contentContainerStyle={{ padding: space.xl, paddingBottom: 80 }}>
      <Stack.Screen options={{ title: c.case_code }} />
      <Txt variant="title">{c.borrower_name}</Txt>
      <Txt tone="muted" style={{ marginTop: 2 }}>
        {c.mortgage_type} · {[c.community, c.emirate].filter(Boolean).join(', ')}
      </Txt>

      <Card style={{ marginTop: space.lg }}>
        <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
          <View style={{ flex: 1, minWidth: 160 }}>
            <Txt variant="label" tone="faint">
              Stage {st.order} of 12
            </Txt>
            <Txt variant="h2" style={{ marginTop: 2 }}>
              {st.label}
            </Txt>
          </View>
          <Badge label={st.ownerDesk} tone="info" />
        </Row>
        <Row style={{ gap: 3, marginTop: space.md }}>
          {STAGES.map((s) => (
            <View key={s.code} style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: s.order <= st.order ? st.accentHex : t.surfaceAlt }} />
          ))}
        </Row>
        <Txt variant="caption" tone="muted" style={{ marginTop: space.md }}>
          Next action: {c.next_action || st.requiredEvidence}
        </Txt>
        {next ? (
          <Button
            title={`Move to ${next.label}`}
            icon="arrow"
            style={{ marginTop: space.lg }}
            onPress={() => router.push({ pathname: '/advance', params: { id: c.id } })}
          />
        ) : null}
      </Card>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, marginTop: space.md }}>
        {[
          ['Loan', aed(c.requested_loan_aed)],
          ['Property', aed(c.property_price_aed)],
          ['LTV', `${Number(c.ltv_pct).toFixed(0)}%`],
          ['DBR', `${Number(c.dbr_pct).toFixed(1)}%`],
        ].map(([k, v]) => (
          <Card key={k} style={{ flex: 1, minWidth: '45%' }}>
            <Txt variant="caption" tone="muted">
              {k}
            </Txt>
            <Txt variant="numeral" tone={k === 'DBR' && Number(c.dbr_pct) > 50 ? 'danger' : 'text'} numberOfLines={1} adjustsFontSizeToFit>
              {v}
            </Txt>
          </Card>
        ))}
      </View>

      <Row style={{ gap: space.sm, marginTop: space.md, flexWrap: 'wrap' }}>
        <Button small kind="secondary" icon="plus" title="Task" style={{ flexGrow: 1, minWidth: 96 }} onPress={() => router.push({ pathname: '/new-task', params: { caseId: c.id, caseLabel: `${c.case_code} · ${c.borrower_name}` } })} />
        {phoneUsable ? (
          <>
            <Button small kind="secondary" icon="call" title="Call" style={{ flexGrow: 1, minWidth: 96 }} onPress={() => Linking.openURL(`tel:${c.borrower_phone}`)} />
            <Button small kind="secondary" icon="chat" title="WhatsApp" style={{ flexGrow: 1, minWidth: 112 }} onPress={() => Linking.openURL(`https://wa.me/${digits}`)} />
          </>
        ) : null}
      </Row>

      <SectionHeader title="Client" />
      <Card padded={false}>
        {[
          ['Phone', c.borrower_phone],
          ['Email', c.borrower_email || '—'],
          ['Residency', humanize(c.residency_status)],
          ['Profile', humanize(c.borrower_profile)],
          ['Monthly income', aed(c.monthly_income_aed, false)],
          ['Developer / project', [c.developer, c.project_name].filter(Boolean).join(' · ') || '—'],
        ].map(([k, v], i) => (
          <View key={k}>
            {i ? <Divider inset={16} /> : null}
            <Row style={{ paddingHorizontal: space.lg, paddingVertical: space.md, justifyContent: 'space-between' }}>
              <Txt tone="muted">{k}</Txt>
              <Txt variant="bodyStrong" style={{ flexShrink: 1, textAlign: 'right' }} numberOfLines={1}>
                {v}
              </Txt>
            </Row>
          </View>
        ))}
      </Card>

      {docs.length ? (
        <>
          <SectionHeader title={`Documents · ${received}/${mandatory.length} required`} />
          <Card padded={false}>
            {docs.slice(0, 12).map((d, i) => {
              const ok = /received|verified|approved|uploaded/i.test(d.status);
              return (
                <View key={d.id}>
                  {i ? <Divider inset={48} /> : null}
                  <ListRow
                    left={<Icon name={ok ? 'checkCircle' : 'circle'} size={20} color={ok ? t.success : d.mandatory ? t.warning : t.textFaint} />}
                    title={d.doc_name}
                    right={<Txt variant="caption" tone="muted">{humanize(d.status)}</Txt>}
                    chevron={false}
                  />
                </View>
              );
            })}
          </Card>
        </>
      ) : null}

      {c.bank_submissions?.length ? (
        <>
          <SectionHeader title="Bank submissions" />
          <Card padded={false}>
            {c.bank_submissions.map((b, i) => (
              <View key={b.id}>
                {i ? <Divider inset={16} /> : null}
                <ListRow title={b.bank_name ?? 'Bank'} right={<Badge label={humanize(b.status ?? 'submitted')} tone="info" />} chevron={false} />
              </View>
            ))}
          </Card>
        </>
      ) : null}

      {c.stage_evidence_log?.length ? (
        <>
          <SectionHeader title="History" />
          <Card>
            {[...c.stage_evidence_log].reverse().slice(0, 10).map((e, i) => (
              <View key={`${e.at}-${i}`} style={{ flexDirection: 'row', gap: space.md, paddingBottom: space.md }}>
                <View style={{ width: 8, height: 8, borderRadius: 4, marginTop: 6, backgroundColor: stageOf(e.to).accentHex }} />
                <View style={{ flex: 1 }}>
                  <Txt variant="bodyStrong">{stageOf(e.to).label}</Txt>
                  <Txt variant="caption" tone="muted">
                    {e.evidence}
                  </Txt>
                  <Txt variant="caption" tone="faint">
                    {e.actorName} · {timeAgo(e.at)}
                  </Txt>
                </View>
              </View>
            ))}
          </Card>
        </>
      ) : null}
    </ScrollView>
  );
}
