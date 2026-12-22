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
    { icon: 'desk', title: 'All desks', subtitle: 'Every OS desk for your department', href: '/desks' },
    ...(canAdvisorDesk && desk.data ? [{ icon: 'pipeline' as IconName, title: 'Advisor Desk', subtitle: 'Cases, bank logins, valuations, NOCs & contacts', href: '/advisor-desk' as Href, color: t.success }] : []),
    ...(hasPerm('tools.academy_access') ? [{ icon: 'doc' as IconName, title: 'Betterway Mortgage Academy', subtitle: 'CBUAE courses, formulas, jargon & encyclopedia', href: '/academy' as Href, color: Brand.gold }] : []),
    ...(hasPerm(['crm.leads_create_edit', 'crm.leads_view_all', 'cases.crm_vault_assign']) ? [{ icon: 'team' as IconName, title: 'My leads', subtitle: 'Leads assigned to you in the Lead Vault', href: '/leads' as Href, color: t.info }] : []),
  ];
  const field: Item[] = [
    { icon: 'qr', title: 'Office check-in', subtitle: 'Geofenced reception QR & office Wi-Fi', href: '/check-in' },
    ...(hasPerm(['governance.field_gps_monitor', 'pipeline.stage_advance', 'crm.cold_calling_desk'])
      ? [
          { icon: 'pin' as IconName, title: 'Field duty & SOS', subtitle: 'GPS bank, valuation & trustee visits', href: '/field-duty' as Href, color: t.info },
          { icon: 'doc' as IconName, title: 'Field meeting report', subtitle: 'GPS-pinned report with photos', href: '/field-report' as Href, color: t.accent },
        ]
      : []),
    { icon: 'note', title: 'Daily close', subtitle: 'End-of-day report & check-out', href: '/day-close', color: t.warning },
  ];
  const docs: Item[] = [
    ...(hasPerm('tools.document_word_pdf_studio')
      ? [
          { icon: 'doc' as IconName, title: 'Letter studio', subtitle: 'Quotes & letters → branded PDF', href: '/letters' as Href },
          { icon: 'qr' as IconName, title: 'Scan to PDF & OCR', subtitle: 'Camera multi-page scan, ID/salary extraction', href: '/scan' as Href, color: t.info },
          { icon: 'globe' as IconName, title: 'Mortgage glossary', subtitle: 'Approved terms in 8 languages', href: '/translator' as Href, color: t.accent },
          { icon: 'qr' as IconName, title: 'QR generator', subtitle: 'Branded QR for links, WhatsApp, portals', href: '/qr' as Href, color: Brand.gold },
        ]
      : []),
    { icon: 'pipeline', title: 'Unified search', subtitle: 'Cases, enquiries, banks, communities', href: '/search', color: t.success },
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
              Team chat, WhatsApp lines, PBX calling and voice notes live in the standalone Betterway Inside app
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
