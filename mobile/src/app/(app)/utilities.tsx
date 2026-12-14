import { router, type Href } from 'expo-router';
import { ScrollView, View } from 'react-native';

import type { IconName } from '@/components/icon';
import { Card, Divider, IconBubble, ListRow, SectionHeader, Txt } from '@/components/ui';
import { isSupervisor, useAuth } from '@/lib/auth';
import { CALCULATORS } from '@/lib/calculators';
import { Brand, space, useTheme } from '@/lib/theme';

type Item = { icon: IconName; title: string; subtitle: string; href: Href; color?: string };

export default function Utilities() {
  const t = useTheme();
  const { user } = useAuth();

  const clients: Item[] = [
    { icon: 'chat', title: 'Client WhatsApp', subtitle: 'WhatsApp and SMS chats with clients', href: '/whatsapp', color: t.success },
    { icon: 'call', title: 'Office phone line', subtitle: 'Dial clients and see call history', href: '/phone' },
    { icon: 'team', title: 'My leads', subtitle: 'Leads assigned to you in the Lead Vault', href: '/leads', color: Brand.gold },
  ];
  const field: Item[] = [
    { icon: 'qr', title: 'Office check-in', subtitle: 'Geofenced reception QR', href: '/check-in' },
    { icon: 'pin', title: 'Field duty & SOS', subtitle: 'GPS bank, valuation & trustee visits', href: '/field-duty', color: t.info },
    { icon: 'doc', title: 'Field meeting report', subtitle: 'GPS-pinned report with photos', href: '/field-report', color: t.accent },
    { icon: 'note', title: 'Daily close', subtitle: 'End-of-day report & check-out', href: '/day-close', color: t.warning },
  ];
  const docs: Item[] = [
    { icon: 'doc', title: 'Letter studio', subtitle: 'Quotes & letters → branded PDF', href: '/letters' },
    { icon: 'qr', title: 'Scan to PDF & OCR', subtitle: 'Camera multi-page scan, ID/salary extraction', href: '/scan', color: t.info },
    { icon: 'globe', title: 'Mortgage glossary', subtitle: 'Approved terms in 8 languages', href: '/translator', color: t.accent },
    { icon: 'qr', title: 'QR generator', subtitle: 'Branded QR for links, WhatsApp, listings', href: '/qr', color: Brand.gold },
    { icon: 'pipeline', title: 'Unified search', subtitle: 'Cases, enquiries, banks, developers', href: '/search', color: t.success },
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
      <Txt tone="muted">Every Betterway tool, on your phone.</Txt>
      <SectionHeader title="Clients" />
      {list(clients)}

      <SectionHeader title="Field day" />
      {list(field)}

      <SectionHeader title={`Calculators & converters · ${CALCULATORS.length + 1}`} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        <Card onPress={() => router.push('/calculator')} style={{ width: '48.5%' }}>
          <IconBubble name="calculator" color={t.primary} size={32} />
          <Txt variant="bodyStrong" style={{ marginTop: space.sm }}>
            Quick quote
          </Txt>
          <Txt variant="caption" tone="faint">
            Share on WhatsApp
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
