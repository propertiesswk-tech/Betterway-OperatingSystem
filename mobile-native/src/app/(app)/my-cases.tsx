import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { RefreshControl, ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Badge, Button, Card, EmptyState, ErrorBanner, Row, Segmented, Skeleton, Txt } from '@/components/ui';
import { isSupervisor, useAuth } from '@/lib/auth';
import { aed, dayLabel, dueLabel } from '@/lib/format';
import { bankStatusTone, type CaseFile } from '@/lib/staff-day';
import { stageOf } from '@/lib/stages';
import { radius, space, useTheme } from '@/lib/theme';
import type { Lead } from '@/lib/types';
import { statusWord } from '@/lib/shared/status-words';
import { useApi } from '@/lib/use-api';

type View_ = 'cases' | 'enquiries';
type EnquiryRow = Lead & { next_follow_up?: string | null; interest?: string; est_value?: number | null };

/** The case files (logins) and leads of this person's own clients; the server adds those of others for whoever may see them. */
export default function MyCases() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { user, hasPerm } = useAuth();
  const params = useLocalSearchParams<{ view?: string }>();
  const [view, setView] = useState<View_>(params.view === 'enquiries' ? 'enquiries' : 'cases');
  const [q, setQ] = useState('');
  const cases = useApi<{ caseLogins: CaseFile[] }>(view === 'cases' ? '/case-logins?limit=150' : null, { pollMs: 120_000, areas: ['cases'] });
  const leads = useApi<{ leads: EnquiryRow[] }>(view === 'enquiries' ? '/leads' : null, { pollMs: 120_000, areas: ['leads'] });
  const active = view === 'cases' ? cases : leads;
  const leader = isSupervisor(user);
  const allLeads = hasPerm('crm.leads_view_all');

  const needle = q.trim().toLowerCase();
  const caseList = useMemo(
    () =>
      (cases.data?.caseLogins ?? []).filter(
        (c) => !needle || `${c.mainApplicant?.fullName ?? ''} ${c.permanentRef} ${c.refId} ${c.propertyDetails?.community ?? ''}`.toLowerCase().includes(needle),
      ),
    [cases.data, needle],
  );
  const leadList = useMemo(
    () => (leads.data?.leads ?? []).filter((l) => !needle || `${l.contact_name} ${l.reference_code} ${l.source_channel} ${l.assigned_to_name ?? ''}`.toLowerCase().includes(needle)),
    [leads.data, needle],
  );

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: t.bg }}
      contentContainerStyle={{ padding: space.xl, paddingBottom: Math.max(insets.bottom, space.xl) + space.xxl, gap: space.lg }}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={active.refreshing} onRefresh={active.refresh} tintColor={t.primary} />}>
      <View>
        <Txt variant="title">My cases</Txt>
        <Txt variant="caption" tone="muted">
          {leader ? 'Mortgage cases and leads of your people' : allLeads ? 'Your own clients’ mortgage cases, and everyone’s leads' : 'Your own clients’ mortgage cases, and the leads you added or were given'}
        </Txt>
      </View>
      <Segmented<View_>
        value={view}
        onChange={setView}
        options={[
          { value: 'cases', label: `Case files${cases.data ? ` · ${cases.data.caseLogins.length}` : ''}` },
          { value: 'enquiries', label: `Leads${leads.data ? ` · ${leads.data.leads.length}` : ''}` },
        ]}
      />
      <Row style={{ gap: space.sm }}>
        <TextInput
          value={q}
          onChangeText={setQ}
          placeholder={view === 'cases' ? 'Search client, reference, community…' : 'Search name, reference, source…'}
          placeholderTextColor={t.textFaint}
          autoCorrect={false}
          style={{ flex: 1, backgroundColor: t.surfaceAlt, color: t.text, borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 10 }}
        />
        {view === 'enquiries' && hasPerm('crm.leads_create_edit') ? <Button small icon="plus" title="Lead" onPress={() => router.push('/new-lead')} /> : null}
        {view === 'cases' ? <Button small kind="secondary" icon="bank" title="Logins" onPress={() => router.push('/bank-logins')} /> : null}
      </Row>
      {active.error ? <ErrorBanner message={active.error.message} onRetry={active.reload} /> : null}

      {active.loading && !active.data ? (
        <View style={{ gap: space.md }}>
          <Skeleton height={110} />
          <Skeleton height={110} />
        </View>
      ) : view === 'cases' ? (
        caseList.length === 0 ? (
          <EmptyState icon="doc" title="No case files" body="Mortgage cases you open for your clients appear here." />
        ) : (
          caseList.map((c) => {
            const stage = stageOf(c.pipelineStage);
            const missing = c.documents.filter((x) => x.mandatory && x.status !== 'verified' && x.status !== 'uploaded').length;
            const loan = Number(c.propertyDetails?.requestedLoanAed || 0);
            return (
              <Card key={c.id} onPress={() => router.push({ pathname: '/case-file/[id]', params: { id: c.id } })}>
                <Row style={{ justifyContent: 'space-between', gap: space.sm }}>
                  <View style={{ flex: 1 }}>
                    <Txt variant="bodyStrong" numberOfLines={1}>
                      {c.mainApplicant?.fullName || 'Client'}
                    </Txt>
                    <Txt variant="caption" tone="faint">
                      {c.permanentRef || c.refId} · opened {dayLabel(c.createdDateDubai)}
                      {leader && c.createdByName ? ` · ${c.createdByName}` : ''}
                    </Txt>
                  </View>
                  <Badge label={stage?.shortLabel ?? c.pipelineStage} tone="info" />
                </Row>
                <Txt variant="caption" tone="muted" style={{ marginTop: 6 }}>
                  {[loan ? `Loan ${aed(loan)}` : '', c.propertyDetails?.community && c.propertyDetails.community !== 'To be confirmed' ? c.propertyDetails.community : '', c.propertyDetails?.emirate]
                    .filter(Boolean)
                    .join(' · ')}
                </Txt>
                <Row style={{ gap: space.sm, flexWrap: 'wrap', marginTop: 6 }}>
                  {c.bankLogins.length ? (
                    c.bankLogins.slice(0, 3).map((b) => <Badge key={b.bankName} label={`${b.bankName}: ${b.status}`} tone={bankStatusTone(b.status)} />)
                  ) : (
                    <Badge label="Not sent to a bank" tone="neutral" />
                  )}
                  {missing ? <Badge label={`${missing} document${missing === 1 ? '' : 's'} missing`} tone="warning" /> : null}
                </Row>
              </Card>
            );
          })
        )
      ) : leadList.length === 0 ? (
        <EmptyState icon="personAdd" title="No leads" body="Leads you add or are given appear here." />
      ) : (
        leadList.map((l) => {
          const due = l.next_follow_up ? dueLabel(l.next_follow_up) : null;
          return (
            <Card key={l.id} onPress={() => router.push({ pathname: '/enquiry/[id]', params: { id: l.id } })}>
              <Row style={{ justifyContent: 'space-between', gap: space.sm }}>
                <View style={{ flex: 1 }}>
                  <Txt variant="bodyStrong" numberOfLines={1}>
                    {l.contact_name}
                  </Txt>
                  <Txt variant="caption" tone="faint">
                    {l.reference_code} · {l.source_channel} · {dayLabel(l.received_date_dubai)}
                  </Txt>
                  {allLeads ? (
                    <Txt variant="caption" tone={l.assigned_to_name ? 'muted' : 'danger'}>
                      {l.assigned_to_name ? `With ${l.assigned_to_name}` : 'Nobody has it'}
                    </Txt>
                  ) : null}
                </View>
                <Badge label={statusWord(l.status)} tone="info" />
              </Row>
              <Txt variant="caption" tone={due?.overdue ? 'danger' : due?.today ? 'warning' : 'muted'} style={{ marginTop: 6 }}>
                {[l.interest, l.property_price_aed ? `Property ${aed(l.property_price_aed)}` : '', due ? `Follow-up ${due.text}` : 'No follow-up date'].filter(Boolean).join(' · ')}
              </Txt>
            </Card>
          );
        })
      )}
    </ScrollView>
  );
}
