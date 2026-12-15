import * as Clipboard from 'expo-clipboard';
import QRCode from 'qrcode';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, Share, StyleSheet, Text, View } from 'react-native';

import { Button, Row, success, Txt } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { COMPANY, getActiveApiBaseUrl } from '@/lib/config';
import { radius, space, useTheme } from '@/lib/theme';

export default function DigitalCardScreen() {
  const t = useTheme();
  const { user } = useAuth();
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const slug = (user?.name || 'betterway')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const cardUrl = `${getActiveApiBaseUrl()}/card/${encodeURIComponent(slug)}`;

  const qrMatrix = useMemo(() => {
    try {
      const qr = QRCode.create(cardUrl, { errorCorrectionLevel: 'M' });
      return { size: qr.modules.size, data: qr.modules.data };
    } catch {
      return null;
    }
  }, [cardUrl]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const qrBox = 176;
  const qrCell = qrMatrix ? qrBox / qrMatrix.size : 0;

  const onShare = async () => {
    await Share.share({
      title: `${user?.name ?? 'Betterway Mortgages'} — Digital Card`,
      message: `${user?.name ?? 'Betterway Advisor'} · ${user?.designation ?? 'Betterway Mortgages Dubai'}\n${cardUrl}`,
      url: cardUrl,
    }).catch(() => {});
  };

  const onCopy = async () => {
    await Clipboard.setStringAsync(cardUrl);
    success();
    setCopied(true);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopied(false), 2000);
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: t.bg }}
      contentContainerStyle={{ padding: space.xl, gap: space.lg, paddingBottom: 60 }}>
      {/* Quiet-Luxury Matte Obsidian Physical Card Preview */}
      <View style={styles.luxuryCard}>
        <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 8 }}>
          <View style={{ flex: 1, minWidth: 160 }}>
            <Text style={styles.wordmark}>BETTERWAY</Text>
            <Text style={styles.subWordmark}>MORTGAGE BROKER L.L.C · DUBAI</Text>
          </View>
          <View style={styles.badge}>
            <Text style={styles.badgeText}>NFC · DIGITAL</Text>
          </View>
        </Row>

        <View style={styles.goldRule} />

        <View style={{ gap: 4 }}>
          <Text style={styles.name}>{user?.name || 'Betterway Advisor'}</Text>
          <Text style={styles.role}>{(user?.designation || 'Mortgage Advisory').toUpperCase()}</Text>
        </View>

        <View style={styles.qrFrame}>
          {qrMatrix ? (
            <View style={{ width: qrBox, height: qrBox }} accessibilityLabel={`QR code for ${cardUrl}`}>
              {Array.from({ length: qrMatrix.size }, (_, y) => (
                <View key={y} style={{ flexDirection: 'row' }}>
                  {Array.from({ length: qrMatrix.size }, (_, x) => (
                    <View
                      key={x}
                      style={{
                        width: qrCell,
                        height: qrCell,
                        backgroundColor: qrMatrix.data[y * qrMatrix.size + x] ? '#101216' : '#F7F5F0',
                      }}
                    />
                  ))}
                </View>
              ))}
            </View>
          ) : (
            <Txt variant="caption" style={{ color: '#101216' }}>
              QR unavailable
            </Txt>
          )}
        </View>

        <View style={styles.footer}>
          <Text style={styles.contactLine}>{user?.phone || COMPANY.phone}</Text>
          <Text style={styles.contactMuted} numberOfLines={2}>
            {user?.email || COMPANY.email}
          </Text>
          <Text style={styles.licenceLine}>
            {COMPANY.licence} · Office 603, Umm Hurair 2, Dubai
          </Text>
        </View>
      </View>

      <View style={{ gap: space.sm }}>
        <Button title="Share Digital Card Link" icon="send" kind="primary" onPress={() => void onShare()} />
        <Button
          title={copied ? 'Card URL Copied ✓' : 'Copy NFC Card URL'}
          icon="globe"
          kind="secondary"
          onPress={() => void onCopy()}
        />
      </View>

      <Txt variant="caption" tone="muted" style={{ textAlign: 'center' }}>
        Clients can scan this QR or tap your Matte Obsidian NFC card to save your contact directly to iPhone or Android Contacts.
      </Txt>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  luxuryCard: {
    backgroundColor: '#101216',
    borderRadius: 24,
    padding: 24,
    borderWidth: 1,
    borderColor: 'rgba(199,169,107,0.34)',
    gap: 18,
  },
  wordmark: {
    color: '#F5F3EE',
    fontSize: 16,
    letterSpacing: 5,
    fontWeight: '400',
  },
  subWordmark: {
    color: '#C7A96B',
    fontSize: 9.5,
    letterSpacing: 3,
    fontWeight: '600',
    marginTop: 3,
  },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: 'rgba(199,169,107,0.4)',
  },
  badgeText: {
    color: '#C7A96B',
    fontSize: 9.5,
    fontWeight: '700',
    letterSpacing: 1.4,
  },
  goldRule: {
    width: 56,
    height: 2,
    backgroundColor: '#C7A96B',
  },
  name: {
    color: '#F5F3EE',
    fontSize: 24,
    fontWeight: '600',
    letterSpacing: -0.3,
  },
  role: {
    color: '#C7A96B',
    fontSize: 11,
    letterSpacing: 2,
    fontWeight: '600',
  },
  qrFrame: {
    alignSelf: 'center',
    backgroundColor: '#F7F5F0',
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(199,169,107,0.45)',
  },
  footer: {
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.1)',
    paddingTop: 14,
    gap: 3,
  },
  contactLine: {
    color: '#F5F3EE',
    fontSize: 13.5,
    fontWeight: '600',
  },
  contactMuted: {
    color: '#9CA3AF',
    fontSize: 12.5,
  },
  licenceLine: {
    color: '#C7A96B',
    fontSize: 10.5,
    marginTop: 4,
    letterSpacing: 0.6,
  },
});
