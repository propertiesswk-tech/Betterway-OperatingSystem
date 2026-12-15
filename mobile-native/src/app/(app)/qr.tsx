import QRCode from 'qrcode';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { Image } from 'expo-image';

import { Card, Chip, Field, Row, Txt } from '@/components/ui';
import { COMPANY } from '@/lib/config';
import { Brand, space, useTheme } from '@/lib/theme';
import { KeyboardScroll } from '@/components/keyboard-scroll';

const PRESETS = [
  { label: 'WhatsApp office', value: `https://wa.me/${COMPANY.whatsapp}` },
  { label: 'Website', value: COMPANY.website },
  { label: 'Call office', value: COMPANY.phoneHref },
  { label: 'Email', value: `mailto:${COMPANY.email}` },
];

/** Branded QR rendered natively from the QR matrix (no image service); show it on screen for a client to scan. */
export default function QrGenerator() {
  const t = useTheme();
  const [text, setText] = useState<string>(PRESETS[0].value);
  const matrix = useMemo(() => {
    if (!text.trim()) return null;
    try {
      // High error correction leaves room for the centre logo.
      const qr = QRCode.create(text.trim(), { errorCorrectionLevel: 'H' });
      return { size: qr.modules.size, data: qr.modules.data };
    } catch {
      return null;
    }
  }, [text]);

  const box = 280;
  const cell = matrix ? box / matrix.size : 0;
  const logo = box * 0.22;

  return (
    <KeyboardScroll style={{ flex: 1, backgroundColor: t.bg }} contentContainerStyle={{ padding: space.xl, gap: space.lg }} keyboardShouldPersistTaps="handled">
      <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
        {PRESETS.map((p) => (
          <Chip key={p.label} label={p.label} selected={text === p.value} onPress={() => setText(p.value)} />
        ))}
      </Row>
      <Field label="Link or text" value={text} onChangeText={setText} autoCapitalize="none" autoCorrect={false} multiline maxLength={900} />
      <Card style={{ alignItems: 'center', backgroundColor: '#fff' }}>
        {matrix ? (
          <View style={{ width: box, height: box }} accessibilityLabel={`QR code for ${text}`}>
            {Array.from({ length: matrix.size }, (_, y) => (
              <View key={y} style={{ flexDirection: 'row' }}>
                {Array.from({ length: matrix.size }, (_, x) => (
                  <View key={x} style={{ width: cell, height: cell, backgroundColor: matrix.data[y * matrix.size + x] ? Brand.navy : '#fff' }} />
                ))}
              </View>
            ))}
            <View style={{ position: 'absolute', left: (box - logo) / 2, top: (box - logo) / 2, width: logo, height: logo, borderRadius: 12, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
              <Image source={require('@/../assets/brand/mark.png')} style={{ width: logo * 0.8, height: logo * 0.8 }} contentFit="contain" />
            </View>
          </View>
        ) : (
          <Txt tone="muted">Enter a link or text.</Txt>
        )}
        <Txt variant="caption" style={{ color: '#646d67', marginTop: space.md }}>
          Betterway Mortgages · scan with any phone camera
        </Txt>
      </Card>
    </KeyboardScroll>
  );
}
