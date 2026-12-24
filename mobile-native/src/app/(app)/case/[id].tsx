import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/icon';
import { RecordFiles } from '@/components/record-files';
import {
  SirenActionCapsule,
  SirenAttributeStrip,
  SirenBentoPair,
  SirenDetailHeader,
  SirenMedallionSheet,
} from '@/components/siren-ui';
import { Badge, Button, Card, Divider, EmptyState, ErrorBanner, ListRow, Row, SectionHeader, Txt, tap } from '@/components/ui';
import { callNumber } from '@/lib/contact';
import { useAuth } from '@/lib/auth';
import { aed, humanize, timeAgo } from '@/lib/format';
import { nextStageOf, STAGES, stageOf } from '@/lib/stages';
import { fontFor, space, useTheme } from '@/lib/theme';
import type { MortgageCase } from '@/lib/types';
import { useApi } from '@/lib/use-api';

type CaseTab = 'overview' | 'docs';

export default function CaseDetail() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [tab, setTab] = useState<CaseTab>('overview');
  const [detailsExpanded, setDetailsExpanded] = useState(false);
  const { hasPerm } = useAuth();

  const { data, error, reload } = useApi<{ cases: MortgageCase[] }>('/pipeline/cases', { areas: ['cases'] });
  const c = data?.cases.find((x) => x.id === id);

  if (!c) {
    return (
      <View style={{ flex: 1, backgroundColor: t.bg }}>
        <SirenDetailHeader title="Mortgage Case" verified={false} />
        <View style={{ flex: 1, padding: space.xl, justifyContent: 'center' }}>
          {error ? <ErrorBanner message={error.message} onRetry={reload} /> : null}
          <EmptyState icon="pipeline" title={data ? 'Case not found' : error ? 'Could not load case' : 'Loading case…'} />
        </View>
      </View>
    );
  }

  const st = stageOf(c.stage_code);
  const next = nextStageOf(c.stage_code);
  const docs = c.case_documents ?? [];
  const mandatory = docs.filter((d) => d.mandatory);
  const received = mandatory.filter((d) => /received|verified|approved|uploaded/i.test(d.status)).length;
  const phoneUsable = Boolean(c.borrower_phone && !/[•*]/.test(c.borrower_phone));
  const digits = c.borrower_phone?.replace(/[^\d]/g, '');
  const locationLabel = [c.community, c.emirate].filter(Boolean).join(', ') || 'Dubai';

  // Eligibility and the mortgage calculator open with this client's figures.
  const clientFigures = {
    price: String(c.property_price_aed || ''),
    income: String(c.monthly_income_aed || ''),
    loan: String(c.requested_loan_aed || ''),
    rate: c.rate_pct ? String(c.rate_pct) : '',
    years: c.tenor_years ? String(c.tenor_years) : '',
    residency: c.residency_status,
    employment: c.employment_profile || c.borrower_profile,
    client: c.borrower_name,
    caseCode: c.case_code,
    caseId: c.id,
  };

  const openNewTask = () =>
    router.push({
      pathname: '/new-task',
      params: { caseId: c.id, caseLabel: `${c.case_code} · ${c.borrower_name}` },
    });

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 16) + 96 }}>
        <SirenDetailHeader
          title={c.case_code}
          verified
          rightIcon={phoneUsable ? 'call' : 'plus'}
          rightAccessibilityLabel={phoneUsable ? 'Call borrower' : 'Add task'}
          onPressRight={() => {
            if (phoneUsable) void callNumber(c.borrower_phone, c.borrower_name);
            else openNewTask();
          }}
        />

        <View style={{ paddingHorizontal: space.md }}>
          <SirenMedallionSheet
            icon="bank"
            iconColor={st.accentHex || '#0E6954'}
            title={c.borrower_name}
            subtitle={`${aed(c.requested_loan_aed)} · Property ${aed(c.property_price_aed)}`}
            tags={[st.shortLabel, c.mortgage_type, humanize(c.borrower_profile)]}
            tabs={[
              { key: 'overview', label: 'Overview', icon: 'desk' },
              { key: 'docs', label: 'Docs & Banks', icon: 'doc' },
            ]}
            activeTab={tab}
            onChangeTab={(k) => setTab(k as CaseTab)}>
            <SirenAttributeStrip
              items={[
                {
                  icon: 'me',
                  iconColor: '#0E6954',
                  value: humanize(c.borrower_profile),
                  label: 'Profile',
                },
                {
                  icon: 'building',
                  iconColor: '#179373',
                  value: `${Number(c.ltv_pct).toFixed(0)}%`,
                  label: 'LTV Ratio',
                },
                {
                  icon: 'calculator',
                  iconColor: Number(c.dbr_pct) > 50 ? '#B91C1C' : '#D7B158',
                  value: `${Number(c.dbr_pct).toFixed(1)}%`,
                  label: 'CBUAE DBR',
                  valueTone: Number(c.dbr_pct) > 50 ? 'danger' : 'default',
                },
              ]}
            />

            {tab === 'overview' ? (
              <View style={{ gap: 14 }}>
                {/* 12-Stage Pipeline Progress */}
                <View style={styles.stageBox}>
                  <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                    <View style={{ flex: 1, minWidth: 150 }}>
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
                      <View
                        key={s.code}
                        style={{
                          flex: 1,
                          height: 6,
                          borderRadius: 3,
                          backgroundColor: s.order <= st.order ? st.accentHex : '#E3ECE8',
                        }}
                      />
                    ))}
                  </Row>
                  <Txt variant="caption" tone="muted" style={{ marginTop: space.md }}>
                    Next action: {c.next_action || st.requiredEvidence}
                  </Txt>
                </View>

                {/* 2-Column Bento Metric Tiles */}
                <SirenBentoPair
                  left={{
                    icon: 'money',
                    iconColor: '#0E6954',
                    label: 'Monthly Income',
                    value: aed(c.monthly_income_aed, false),
                    hint: humanize(c.residency_status),
                  }}
                  right={{
                    icon: 'pin',
                    iconColor: '#D7B158',
                    label: 'Location',
                    value: locationLabel,
                    hint: [c.developer, c.project_name].filter(Boolean).join(' · ') || 'UAE Asset',
                  }}
                />

                {/* Expandable Client & Property Dossier */}
                <View style={styles.dossierBox}>
                  <Txt variant="bodyStrong">Case details</Txt>
                  <Txt variant="caption" tone="muted" style={{ marginTop: 4 }}>
                    {humanize(c.residency_status)} borrower applying for {c.mortgage_type} financing in {locationLabel}.
                  </Txt>

                  {detailsExpanded ? (
                    <View style={{ marginTop: 12, gap: 10 }}>
                      {[
                        ['Phone', c.borrower_phone || '—'],
                        ['Email', c.borrower_email || '—'],
                        ['Nationality', c.nationality || '—'],
                        ['Developer / Project', [c.developer, c.project_name].filter(Boolean).join(' · ') || '—'],
                        ['Last Updated', timeAgo(c.updated_at)],
                      ].map(([k, v]) => (
                        <Row key={k} style={{ justifyContent: 'space-between' }}>
                          <Txt variant="caption" tone="muted">
                            {k}
                          </Txt>
                          <Txt variant="caption" style={{ fontWeight: '700', flexShrink: 1, textAlign: 'right' }} numberOfLines={1}>
                            {v}
                          </Txt>
                        </Row>
                      ))}
                    </View>
                  ) : null}

                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      tap();
                      setDetailsExpanded((v) => !v);
                    }}
                    style={{ marginTop: 10, alignSelf: 'flex-start' }}>
                    <Txt style={styles.readMoreLink}>{detailsExpanded ? 'Show Less ▴' : 'Read More ▾'}</Txt>
                  </Pressable>
                </View>

                {/* Quick Outreach & Task Actions */}
                <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
                  <Button small kind="secondary" icon="plus" title="Task" style={{ flexGrow: 1, minWidth: 96 }} onPress={openNewTask} />
                  <Button small kind="secondary" icon="team" title="Group" style={{ flexGrow: 1, minWidth: 96 }} onPress={() => router.push({ pathname: '/case-groups', params: { ref: c.case_code } })} />
                  {phoneUsable ? (
                    <>
                      <Button
                        small
                        kind="secondary"
                        icon="call"
                        title="Call"
                        style={{ flexGrow: 1, minWidth: 96 }}
                        onPress={() => void callNumber(c.borrower_phone, c.borrower_name)}
                      />
                      <Button
                        small
                        kind="secondary"
                        icon="chat"
                        title="WhatsApp"
                        style={{ flexGrow: 1, minWidth: 112 }}
                        onPress={() => void Linking.openURL(`https://wa.me/${digits}`)}
                      />
                    </>
                  ) : null}
                </Row>
                {hasPerm('mortgage.calculators_access') ? (
                  <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
                    <Button
                      small
                      kind="secondary"
                      icon="approvals"
                      title="Eligibility"
                      style={{ flexGrow: 1, minWidth: 130 }}
                      onPress={() => router.push({ pathname: '/calculator', params: clientFigures })}
                    />
                    {hasPerm('mortgage.proposal_generate') ? (
                      <Button
                        small
                        kind="secondary"
                        icon="doc"
                        title="Proposal"
                        style={{ flexGrow: 1, minWidth: 130 }}
                        onPress={() => router.push({ pathname: '/calculator', params: { ...clientFigures, tab: 'proposal' } })}
                      />
                    ) : null}
                    <Button
                      small
                      kind="secondary"
                      icon="calculator"
                      title="Mortgage calc"
                      style={{ flexGrow: 1, minWidth: 130 }}
                      onPress={() => router.push({ pathname: '/mortgage-calculator', params: clientFigures })}
                    />
                  </Row>
                ) : null}
              </View>
            ) : (
              <View style={{ gap: 12 }}>
                <SectionHeader title={`Documents · ${received}/${mandatory.length} required`} />
                {docs.length ? (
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
                ) : (
                  <EmptyState icon="doc" title="No document checklist items" body="Add borrower KYC and income files below." />
                )}

                <RecordFiles type="case" id={c.id} />

                {c.bank_submissions?.length ? (
                  <>
                    <SectionHeader title="Bank submissions" />
                    <Card padded={false}>
                      {c.bank_submissions.map((b, i) => (
                        <View key={b.id}>
                          {i ? <Divider inset={16} /> : null}
                          <ListRow
                            title={b.bank_name ?? 'Bank'}
                            right={<Badge label={humanize(b.status ?? 'submitted')} tone="info" />}
                            chevron={false}
                          />
                        </View>
                      ))}
                    </Card>
                  </>
                ) : null}

                {c.stage_evidence_log?.length ? (
                  <>
                    <SectionHeader title="Stage History" />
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
              </View>
            )}
          </SirenMedallionSheet>
        </View>
      </ScrollView>

      <View style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom, 14) }]}>
        <SirenActionCapsule
          label={next ? `Move to ${next.label}` : 'Change the step'}
          icon="arrow"
          onPress={() => router.push({ pathname: '/advance', params: { id: c.id } })}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  stageBox: {
    backgroundColor: '#F7FAF8',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#E6ECE9',
    padding: 16,
  },
  dossierBox: {
    backgroundColor: '#F9FBFA',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#E6ECE9',
    padding: 16,
  },
  readMoreLink: {
    fontFamily: fontFor(700),
    fontSize: 13,
    color: '#0E6954',
  },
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
