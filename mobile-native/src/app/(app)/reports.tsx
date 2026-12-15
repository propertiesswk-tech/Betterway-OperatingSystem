import { useState } from 'react';
import { Alert, SectionList, View } from 'react-native';

import { Card, Divider, IconBubble, ListRow, Txt } from '@/components/ui';
import { downloadAndShare } from '@/lib/files';
import { EXCEL_SPECS } from '@/lib/shared/excel-specs';
import { Brand, space, useTheme } from '@/lib/theme';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

type Item = { key: string; title: string; subtitle: string; path: string; filename: string };

const HEADLINE: Item[] = [
  { key: 'backup', title: 'Master backup workbook', subtitle: 'Every sheet in one Excel file', path: '/utilities/master-backup-excel', filename: 'Betterway_Master_Backup.xlsx' },
];

/** Excel downloads straight to the share sheet. The server applies the same role gates as the web Data Hub. */
export default function Reports() {
  const t = useTheme();
  const [busy, setBusy] = useState<string | null>(null);

  const sections = [
    { title: 'Workbooks', data: HEADLINE },
    {
      title: `Data exports · ${EXCEL_SPECS.length}`,
      data: EXCEL_SPECS.map((s) => ({
        key: s.num,
        title: `${s.num} · ${s.filename.replace(/\.xlsx$/, '').replace(/_/g, ' ')}`,
        subtitle: `${s.fileType} · ${s.owner}`,
        path: `/utilities/excel-export?num=${s.num}`,
        filename: s.filename,
      })),
    },
  ];

  const get = async (it: Item) => {
    if (busy) return;
    setBusy(it.key);
    try {
      await downloadAndShare(it.path, it.filename, XLSX);
    } catch (e) {
      Alert.alert('Download failed', `${(e as Error).message}\nSome exports are limited to owners, admin or HR.`);
    } finally {
      setBusy(null);
    }
  };

  return (
    <SectionList
      style={{ flex: 1, backgroundColor: t.bg }}
      sections={sections}
      keyExtractor={(it) => it.key}
      stickySectionHeadersEnabled={false}
      contentContainerStyle={{ padding: space.xl, paddingBottom: 60 }}
      renderSectionHeader={({ section }) => (
        <Txt variant="label" tone="muted" style={{ marginTop: space.lg, marginBottom: space.sm }}>
          {section.title}
        </Txt>
      )}
      renderItem={({ item, index, section }) => (
        <Card
          padded={false}
          style={{
            borderTopLeftRadius: index === 0 ? t.cardRadius : 0,
            borderTopRightRadius: index === 0 ? t.cardRadius : 0,
            borderBottomLeftRadius: index === section.data.length - 1 ? t.cardRadius : 0,
            borderBottomRightRadius: index === section.data.length - 1 ? t.cardRadius : 0,
            borderTopWidth: index ? 0 : undefined,
          }}>
          {index ? <Divider inset={64} /> : null}
          <ListRow
            left={<IconBubble name="money" color={Brand.gold} />}
            title={item.title}
            subtitle={busy === item.key ? 'Preparing…' : item.subtitle}
            onPress={busy ? undefined : () => void get(item)}
          />
        </Card>
      )}
      ListFooterComponent={
        <View style={{ marginTop: space.lg }}>
          <Txt variant="caption" tone="faint">
            Files open in Excel, Numbers or Google Sheets, or share them to WhatsApp and email.
          </Txt>
        </View>
      }
    />
  );
}
