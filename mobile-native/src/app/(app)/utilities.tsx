import { router, type Href } from 'expo-router';
import { ScrollView, View } from 'react-native';

import type { IconName } from '@/components/icon';
import { Card, Divider, IconBubble, ListRow, SectionHeader, Txt } from '@/components/ui';
import { isSupervisor, useAuth } from '@/lib/auth';
import { CALCULATORS } from '@/lib/calculators';
import { openInside } from '@/lib/inside';
import { Brand, space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

type Item = { icon: IconName; title: string; subtitle: string; href: Href; color?: string };

export default function Utilities() {
  const t = useTheme();
  const { user, hasPerm } = useAuth();
  const canAdvisorDesk = hasPerm(['mortgage.eligibility_run', 'crm.cold_calling_desk']);
  const desk = useApi<{ ok?: boolean }>(canAdvisorDesk ? '/api/advisor-desk/meta' : null);

  const advisory: Item[] = [
    { icon: 'desk', title: 'All pages', subtitle: 'Everything you can open in the OS', href: '/desks' },
    ...(canAdvisorDesk && desk.data ? [{ icon: 'pipeline' as IconName, title: 'Advisor Desk', subtitle: 'Cases, bank submissions, valuations, NOCs and contacts', href: '/advisor-desk' as Href, color: t.success }] : []),
    ...(hasPerm('tools.academy_access') ? [{ icon: 'doc' as IconName, title: 'Mortgage Academy', subtitle: 'Courses, formulas and words explained', href: '/academy' as Href, color: Brand.gold }] : []),
    ...(hasPerm(['crm.leads_create_edit', 'crm.leads_view_all', 'cases.crm_vault_assign']) ? [{ icon: 'team' as IconName, title: 'My leads', subtitle: 'Leads your manager gave you', href: '/leads' as Href, color: t.info }] : []),
  ];
  const field: Item[] = [
    { icon: 'qr', title: 'Check in', subtitle: 'At the office or outside, with a live photo', href: '/check-in' },
    ...(hasPerm(['governance.field_gps_monitor', 'pipeline.stage_advance', 'crm.cold_calling_desk'])
      ? [
          { icon: 'pin' as IconName, title: 'Bank & client visits, SOS', subtitle: 'Visits to a bank, valuation or trustee office', href: '/field-duty' as Href, color: t.info },
          { icon: 'doc' as IconName, title: 'Visit report', subtitle: 'What was said, with photos and place', href: '/field-report' as Href, color: t.accent },
        ]
      : []),
    { icon: 'team', title: 'Case groups', subtitle: 'Updates and follow-ups of one case', href: '/case-groups', color: t.info },
    { icon: 'calendar', title: 'Attendance sheet', subtitle: 'Your month, day by day', href: '/attendance-sheet' },
    ...(hasPerm('governance.wps_payroll_eosb') ? [{ icon: 'money' as IconName, title: 'Pay salaries', subtitle: 'Check, approve and pay the month', href: '/pay-salaries' as Href, color: t.success }] : []),
    { icon: 'note', title: 'Close the day', subtitle: 'Daily report and check-out', href: '/day-close', color: t.warning },
  ];
  const docs: Item[] = [
    ...(hasPerm('tools.document_word_pdf_studio')
      ? [
          { icon: 'doc' as IconName, title: 'Write a letter', subtitle: 'Quotes and letters on our letterhead', href: '/letters' as Href },
          { icon: 'qr' as IconName, title: 'Scan a document', subtitle: 'Photos to one PDF, or read an Emirates ID or salary letter', href: '/scan' as Href, color: t.info },
          { icon: 'globe' as IconName, title: 'Mortgage glossary', subtitle: 'Approved terms in 8 languages', href: '/translator' as Href, color: t.accent },
          { icon: 'qr' as IconName, title: 'Make a QR code', subtitle: 'For a link or a WhatsApp chat', href: '/qr' as Href, color: Brand.gold },
        ]
      : []),
    { icon: 'pipeline', title: 'Search', subtitle: 'Cases, leads, banks, communities', href: '/search', color: t.success },
  ];

  const canCalc = hasPerm('mortgage.calculators_access');
  const canPropose = hasPerm('mortgage.proposal_generate');
  const canReports = (isSupervisor(user) || user?.role === 'HR_MANAGER') && hasPerm(['tools.master_backup_export', 'finance.statements_view', 'cases.login_view_all']);

  const list = (items: Item[]) => (
    <Card padded={false}>
      {items.map((it, i) => (
        <View key={it.title}>
          {i ? <Divider inset={64} /> : null}
          <ListRow left={<IconBubble name={it.icon} color={it.color ?? t.primary} />} title={it.title} subtitle={it.subtitle} onPress={() => router.push(it.href)} />
        </View>
      ))}
    </Card>
  );

  return (
    <ScrollView style={{ flex: 1, backgroundColor: t.bg }} contentContainerStyle={{ padding: space.xl, paddingBottom: 80 }}>
      <Txt tone="muted">Every Betterway mortgage tool, on your phone.</Txt>

      {hasPerm('tools.meetings_pbx_inside') ? (
        <Card onPress={() => void openInside()} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.lg }}>
          <IconBubble name="chat" color={t.brand} />
          <View style={{ flex: 1 }}>
            <Txt variant="bodyStrong">Betterway Inside</Txt>
            <Txt variant="caption" tone="muted">
              Team chat, WhatsApp, calls and voice notes live in the standalone Betterway Inside app
            </Txt>
          </View>
        </Card>
      ) : null}

      {advisory.length > 0 ? (
        <>
          <SectionHeader title="Advisory & learning" />
          {list(advisory)}
        </>
      ) : null}

      <SectionHeader title="Field day" />
      {list(field)}

      {canCalc ? (
        <>
          <SectionHeader title={`CBUAE calculators & converters · ${CALCULATORS.length + 2 + (canPropose ? 1 : 0)}`} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            <Card onPress={() => router.push('/calculator')} style={{ width: '48.5%' }}>
              <IconBubble name="approvals" color={t.success} size={32} />
              <Txt variant="bodyStrong" style={{ marginTop: space.sm }}>
                Eligibility
              </Txt>
              <Txt variant="caption" tone="faint" numberOfLines={1}>
                Bank by bank · checks
              </Txt>
            </Card>
            {canPropose ? (
              <Card onPress={() => router.push({ pathname: '/calculator', params: { tab: 'proposal' } })} style={{ width: '48.5%' }}>
                <IconBubble name="doc" color={t.accent} size={32} />
                <Txt variant="bodyStrong" style={{ marginTop: space.sm }}>
                  Proposal studio
                </Txt>
                <Txt variant="caption" tone="faint" numberOfLines={1}>
                  1 to 3 banks · PDF, Excel
                </Txt>
              </Card>
            ) : null}
            <Card onPress={() => router.push('/mortgage-calculator')} style={{ width: '48.5%' }}>
              <IconBubble name="calculator" color={t.primary} size={32} />
              <Txt variant="bodyStrong" style={{ marginTop: space.sm }}>
                Mortgage calculator
              </Txt>
              <Txt variant="caption" tone="faint" numberOfLines={1}>
                Instalment · year by year
              </Txt>
            </Card>
            {CALCULATORS.map((c) => (
              <Card key={c.id} onPress={() => router.push({ pathname: '/tool/[id]', params: { id: c.id } })} style={{ width: '48.5%' }}>
                <IconBubble name={c.icon} color={t.primary} size={32} />
                <Txt variant="bodyStrong" style={{ marginTop: space.sm }} numberOfLines={1}>
                  {c.title}
                </Txt>
                <Txt variant="caption" tone="faint" numberOfLines={1}>
                  {c.tag}
                </Txt>
              </Card>
            ))}
          </View>
        </>
      ) : null}

      {docs.length > 0 ? (
        <>
          <SectionHeader title="Documents & language" />
          {list(docs)}
        </>
      ) : null}

      {canReports ? (
        <>
          <SectionHeader title="Reports" />
          {list([{ icon: 'money', title: 'Excel reports & backups', subtitle: '2026 bank matrix, master backup, 50 data exports', href: '/reports', color: Brand.gold }])}
        </>
      ) : null}
    </ScrollView>
  );
}
