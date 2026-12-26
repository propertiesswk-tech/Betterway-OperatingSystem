import { type BarcodeScanningResult, CameraView, useCameraPermissions } from 'expo-camera';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { Image } from 'expo-image';
import { memo, type ReactNode, useCallback, useRef, useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';

import { Button, Row, Txt } from '@/components/ui';
import { askPermission } from '@/lib/ask-permission';
import { type LivePhoto, newPhotoTask } from '@/lib/check-in';
import type { PhotoTask } from '@/lib/shared/check-in';
import { radius, space, useTheme } from '@/lib/theme';

/** Shows the camera, or the way to allow it. */
function WithCamera({ children }: { children: ReactNode }) {
  const [permission, request] = useCameraPermissions();
  if (!permission) return null;
  if (permission.granted) return children;
  return (
    <View style={{ gap: space.sm }}>
      <Txt tone="muted">The camera is switched off for this app.</Txt>
      <Button
        title={permission.canAskAgain ? 'Allow the camera' : 'Open the phone settings'}
        icon="camera"
        onPress={() => void (permission.canAskAgain ? askPermission(request) : Linking.openSettings())}
      />
    </View>
  );
}

/** One live photo with the hand sign the server asks for. The gallery is never opened, and the sign is new every time. */
export function LivePhotoStep({ value, onChange, onError }: { value: LivePhoto | null; onChange: (p: LivePhoto | null) => void; onError: (message: string) => void }) {
  const t = useTheme();
  const cam = useRef<CameraView>(null);
  const [task, setTask] = useState<PhotoTask | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);

  const start = async () => {
    setBusy(true);
    setReady(false);
    onChange(null);
    try {
      setTask(await newPhotoTask());
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const take = async () => {
    if (!task) return;
    setBusy(true);
    try {
      const shot = await cam.current?.takePictureAsync({ quality: 0.9 });
      if (!shot) throw new Error('The camera is not ready yet. Try again in a moment.');
      const side = shot.width >= shot.height ? { width: 960 } : { height: 960 };
      const small = await (await ImageManipulator.manipulate(shot.uri).resize(side).renderAsync()).saveAsync({ compress: 0.8, format: SaveFormat.JPEG, base64: true });
      if (!small.base64) throw new Error('The photo could not be saved. Take a new one.');
      onChange({ photo: `data:image/jpeg;base64,${small.base64}`, photoToken: task.token });
      setTask(null);
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (value) {
    return (
      <Row style={{ gap: space.md, alignItems: 'center' }}>
        <Image source={{ uri: value.photo }} style={styles.thumb} contentFit="cover" accessibilityLabel="Your photo" />
        <Button small kind="secondary" icon="camera" title="Take another photo" loading={busy} onPress={() => void start()} />
      </Row>
    );
  }
  if (!task) {
    return (
      <View style={{ gap: space.sm }}>
        <Button title="Open the camera" icon="camera" loading={busy} onPress={() => void start()} />
        <Txt variant="caption" tone="muted">
          You are asked for a hand sign, a different one each time. Only you and the people who approve your check-in see the photo.
        </Txt>
      </View>
    );
  }
  return (
    <WithCamera>
      <View style={{ gap: space.md }}>
        <Txt variant="h2" style={{ textAlign: 'center', color: t.primary }} accessibilityLiveRegion="polite">
          {task.text}
        </Txt>
        <View style={styles.camera}>
          <CameraView ref={cam} style={StyleSheet.absoluteFill} facing="front" onCameraReady={() => setReady(true)} />
        </View>
        <Row style={{ gap: space.sm }}>
          <Button title="Take the photo" icon="camera" style={{ flex: 1 }} loading={busy} disabled={!ready} onPress={() => void take()} />
          <Button title="Cancel" kind="secondary" onPress={() => setTask(null)} />
        </Row>
      </View>
    </WithCamera>
  );
}

const QR_ONLY = { barcodeTypes: ['qr' as const] };

/** The camera is drawn once: what changes beside it does not restart it. */
const CodeCamera = memo(function CodeCamera({ onCode }: { onCode: (code: string) => void }) {
  return <CameraView style={StyleSheet.absoluteFill} facing="back" barcodeScannerSettings={QR_ONLY} onBarcodeScanned={({ data }: BarcodeScanningResult) => data && onCode(data)} />;
});

/** Reads one code and stops. */
export function CodeScanner({ hint, onCode, onClose }: { hint: string; onCode: (code: string) => void; onClose: () => void }) {
  const done = useRef(false);
  const latest = useRef(onCode);
  const [reading, setReading] = useState(true);
  const once = useCallback((code: string) => {
    if (done.current) return;
    done.current = true;
    setReading(false);
    latest.current(code);
  }, []);
  return (
    <WithCamera>
      <View style={{ gap: space.md }}>
        <View style={styles.camera}>{reading ? <CodeCamera onCode={once} /> : null}</View>
        <Txt variant="caption" tone="muted" style={{ textAlign: 'center' }}>
          {hint}
        </Txt>
        <Button title="Close the camera" kind="secondary" icon="close" onPress={onClose} />
      </View>
    </WithCamera>
  );
}

const styles = StyleSheet.create({
  thumb: { width: 92, height: 92, borderRadius: radius.md },
  // A fixed frame keeps the camera picture inside the card on Android.
  camera: { width: '100%', aspectRatio: 3 / 4, maxHeight: 420, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: '#070E1A' },
});
