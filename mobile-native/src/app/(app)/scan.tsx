import { CameraView, useCameraPermissions } from 'expo-camera';
import { Image } from 'expo-image';
import { useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Button, Card, Divider, Field, Row, Segmented, success, tap, Txt } from '@/components/ui';
import { askPermission } from '@/lib/ask-permission';
import { api } from '@/lib/api';
import { sharePhotosAsPdf } from '@/lib/files';
import { radius, space, useTheme } from '@/lib/theme';
import { KeyboardScroll } from '@/components/keyboard-scroll';

type Mode = 'scan' | 'extract';

interface Extracted {
  emiratesIdDetected: boolean;
  maskedPreview: string;
  salaryAed: string;
  expiryDate: string;
}

export default function Scan() {
  const t = useTheme();
  const [mode, setMode] = useState<Mode>('scan');
  const [permission, requestPermission] = useCameraPermissions();
  const cam = useRef<CameraView>(null);
  const [pages, setPages] = useState<{ uri: string; base64: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [raw, setRaw] = useState('');
  const [extracted, setExtracted] = useState<Extracted | null>(null);

  const capture = async () => {
    tap();
    const pic = await cam.current?.takePictureAsync({ quality: 0.55, base64: true });
    if (pic?.base64) setPages((p) => [...p, { uri: pic.uri, base64: pic.base64! }]);
  };

  const makePdf = async () => {
    setBusy(true);
    try {
      await sharePhotosAsPdf(`Betterway scan ${new Date().toLocaleDateString('en-GB')}`, pages.map((p) => p.base64));
      success();
    } catch (e) {
      Alert.alert('Could not create PDF', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const extract = async () => {
    setBusy(true);
    try {
      const r = await api<{ extracted: Extracted }>('/utilities/word-studio', { body: { kind: 'ocr', rawOcrText: raw } });
      setExtracted(r.extracted);
      success();
    } catch (e) {
      Alert.alert('Extraction failed', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardScroll style={{ flex: 1, backgroundColor: t.bg }} contentContainerStyle={{ padding: space.xl, gap: space.lg, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
      <Segmented<Mode>
        value={mode}
        onChange={setMode}
        options={[
          { value: 'scan', label: 'Scan to PDF' },
          { value: 'extract', label: 'Extract ID & salary' },
        ]}
      />

      {mode === 'scan' ? (
        <>
          {!permission?.granted ? (
            <Card style={{ alignItems: 'center', gap: space.md }}>
              <Icon name="qr" size={32} color={t.primary} />
              <Txt style={{ textAlign: 'center' }}>Camera access is needed to scan salary certificates, IDs and statements.</Txt>
              <Button title="Allow camera" onPress={() => void askPermission(requestPermission)} />
            </Card>
          ) : (
            <View style={styles.camWrap}>
              <CameraView ref={cam} style={StyleSheet.absoluteFill} facing="back" />
              <Pressable onPress={capture} accessibilityLabel="Capture page" style={styles.shutter}>
                <View style={styles.shutterInner} />
              </Pressable>
            </View>
          )}
          {pages.length ? (
            <>
              <ScrollView horizontal contentContainerStyle={{ gap: space.sm }}>
                {pages.map((p, i) => (
                  <Pressable key={p.uri} onLongPress={() => setPages((all) => all.filter((_, j) => j !== i))} accessibilityLabel={`Page ${i + 1}, long-press to remove`}>
                    <Image source={p.uri} style={{ width: 72, height: 96, borderRadius: 8, backgroundColor: t.surfaceAlt }} />
                    <Txt variant="caption" tone="faint" style={{ textAlign: 'center' }}>
                      {i + 1}
                    </Txt>
                  </Pressable>
                ))}
              </ScrollView>
              <Button title={`Make PDF (${pages.length} page${pages.length > 1 ? 's' : ''}) & share`} icon="doc" loading={busy} onPress={makePdf} />
              <Txt variant="caption" tone="faint">
                Long-press a page to remove it. Share to WhatsApp, email or Files, or attach to the case on the web OS.
              </Txt>
            </>
          ) : (
            <Txt variant="caption" tone="faint">
              Tap the shutter once per page.
            </Txt>
          )}
        </>
      ) : (
        <>
          <Field
            label="Document text"
            value={raw}
            onChangeText={setRaw}
            multiline
            maxLength={40000}
            placeholder="Paste text copied with Live Text (iPhone) or Google Lens (Android) from an Emirates ID, salary certificate or statement."
          />
          <Button title="Extract details" icon="bolt" loading={busy} disabled={!raw.trim()} onPress={extract} />
          {extracted ? (
            <Card>
              {[
                ['Emirates ID', extracted.emiratesIdDetected ? 'Detected' : 'Not detected'],
                ['Monthly salary (AED)', extracted.salaryAed],
                ['Expiry date', extracted.expiryDate],
              ].map(([k, v], i) => (
                <View key={k}>
                  {i ? <Divider /> : null}
                  <Row style={{ justifyContent: 'space-between', paddingVertical: space.sm }}>
                    <Txt tone="muted">{k}</Txt>
                    <Txt variant="bodyStrong">{v}</Txt>
                  </Row>
                </View>
              ))}
              <Txt variant="caption" tone="faint" style={{ marginTop: space.sm }}>
                PII-masked preview: {extracted.maskedPreview}
              </Txt>
            </Card>
          ) : null}
        </>
      )}
    </KeyboardScroll>
  );
}

const styles = StyleSheet.create({
  camWrap: { height: 420, borderRadius: radius.xl, overflow: 'hidden', backgroundColor: '#000', justifyContent: 'flex-end', alignItems: 'center' },
  shutter: { marginBottom: space.xl, width: 72, height: 72, borderRadius: 36, borderWidth: 4, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  shutterInner: { width: 56, height: 56, borderRadius: 28, backgroundColor: '#fff' },
});
