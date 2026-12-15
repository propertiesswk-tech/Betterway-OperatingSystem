import { router, type Href } from 'expo-router';
import { Linking, ScrollView, View } from 'react-native';

import type { IconName } from '@/components/icon';
import { Card, Divider, IconBubble, ListRow, SectionHeader, Txt } from '@/components/ui';
import { isSupervisor, useAuth } from '@/lib/auth';
import { CALCULATORS } from '@/lib/calculators';
import { getActiveApiBaseUrl } from '@/lib/config';
import { Brand, space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

type Item = { icon: IconName; title: string; subtitle: string; href: Href; color?: string };

/** Opens standalone Betterway Inside if installed, otherwise its official download page on Betterway OS. */
async function openInside() {
  const deep = 'betterwayinside://';
  try {
    if (await Linking.canOpenURL(deep)) return void (await Linking.openURL(deep));
  } catch {
    /* fall through to download page */
  }
  await Linking.openURL(`${getActiveApiBaseUrl()}/get-inside`);
}

export default function Utilities() {
  const t = useTheme();
  const { user } = useAuth();
  const desk = useApi<{ ok?: boolean }>('/api/advisor-desk/meta');

  const advisory: Item[] = [
    ...(desk.data ? [{ icon: 'pipeline' as IconName, title: 'Advisor Desk', subtitle: 'Cases, bank logins, valuations, NOCs & contacts', href: '/advisor-desk' as Href, color: t.success }] : []),
    { icon: 'doc', title: 'Betterway Mortgage Academy', subtitle: 'CBUAE courses, formulas, jargon & encyclopedia', href: '/academy' as Href, color: Brand.gold },
    { icon: 'team', title: 'My leads', subtitle: 'Leads assigned to you in the Lead Vault', href: '/leads', color: t.info },
  ];
  const field: Item[] = [
    { icon: 'qr', title: 'Office check-in', subtitle: 'Geofenced reception QR & office Wi-Fi', href: '/check-in' },
    { icon: 'pin', title: 'Field duty & SOS', subtitle: 'GPS bank, valuation & trustee visits', href: '/field-duty', color: t.info },
    { icon: 'doc', title: 'Field meeting report', subtitle: 'GPS-pinned report with photos', href: '/field-report', color: t.accent },
    { icon: 'note', title: 'Daily close', subtitle: 'End-of-day report & check-out', href: '/day-close', color: t.warning },
  ];
  const docs: Item[] = [
    { icon: 'doc', title: 'Letter studio', subtitle: 'Quotes & letters → branded PDF', href: '/letters' },
    { icon: 'qr', title: 'Scan to PDF & OCR', subtitle: 'Camera multi-page scan, ID/salary extraction', href: '/scan', color: t.info },
    { icon: 'globe', title: 'Mortgage glossary', subtitle: 'Approved terms in 8 languages', href: '/translator', color: t.accent },
    { icon: 'qr', title: 'QR generator', subtitle: 'Branded QR for links, WhatsApp, portals', href: '/qr', color: Brand.gold },
    { icon: 'pipeline', title: 'Unified search', subtitle: 'Cases, enquiries, banks, communities', href: '/search', color: t.success },
  ];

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

      <Card onPress={() => void openInside()} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.lg }}>
        <IconBubble name="chat" color={t.brand} />
        <View style={{ flex: 1 }}>
          <Txt variant="bodyStrong">Betterway Inside</Txt>
          <Txt variant="caption" tone="muted">
            Team chat, WhatsApp lines, PBX calling and voice notes live in the standalone Betterway Inside app
          </Txt>
        </View>
      </Card>

      <SectionHeader title="Advisory & learning" />
      {list(advisory)}

      <SectionHeader title="Field day" />
      {list(field)}

      <SectionHeader title={`CBUAE calculators & converters · ${CALCULATORS.length + 1}`} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        <Card onPress={() => router.push('/calculator')} style={{ width: '48.5%' }}>
          <IconBubble name="calculator" color={t.primary} size={32} />
          <Txt variant="bodyStrong" style={{ marginTop: space.sm }}>
            Quick quote
          </Txt>
          <Txt variant="caption" tone="faint">
            Live EIBOR · WhatsApp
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

      <SectionHeader title="Documents & language" />
      {list(docs)}

      {isSupervisor(user) || user?.role === 'HR_MANAGER' ? (
        <>
          <SectionHeader title="Reports" />
          {list([{ icon: 'money', title: 'Excel reports & backups', subtitle: '2026 bank matrix, master backup, 50 data exports', href: '/reports', color: Brand.gold }])}
        </>
      ) : null}
    </ScrollView>
  );
}
