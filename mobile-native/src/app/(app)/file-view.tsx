import { Image } from 'expo-image';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Txt } from '@/components/ui';
import { authedImageSource, isRecordFilePath, openFileInViewer, shareFile, webObjectUrl } from '@/lib/file-open';
import { space } from '@/lib/theme';

const ZOOM = 2.5;

/** A photo attached to a record, full screen. Tap to zoom in and scroll around; tap again to fit. */
export default function FileView() {
  const { url = '', name = 'Photo', mime = 'image/jpeg' } = useLocalSearchParams<{ url: string; name: string; mime: string }>();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [zoom, setZoom] = useState(false);
  const [webUri, setWebUri] = useState<string | null>(null);
  const [busy, setBusy] = useState<'open' | 'share' | null>(null);
  const valid = isRecordFilePath(url);

  useEffect(() => {
    if (Platform.OS !== 'web' || !valid) return;
    let href: string | null = null;
    webObjectUrl(url)
      .then((h) => {
        href = h;
        setWebUri(h);
      })
      .catch(() => setWebUri(''));
    return () => {
      if (href) URL.revokeObjectURL(href);
    };
  }, [url, valid]);

  const source = !valid ? null : Platform.OS === 'web' ? (webUri ? { uri: webUri } : null) : authedImageSource(url);
  const boxH = height - insets.top - insets.bottom - 160;

  const run = async (kind: 'open' | 'share') => {
    setBusy(kind);
    try {
      if (kind === 'open') await openFileInViewer(url, name, mime);
      else await shareFile(url, name, mime);
    } catch (e) {
      Alert.alert('Could not open the file', (e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const image = (w: number, h: number) =>
    source ? (
      <Image source={source} style={{ width: w, height: h }} contentFit="contain" transition={150} accessibilityLabel={name} />
    ) : (
      <View style={{ width: w, height: h, alignItems: 'center', justifyContent: 'center' }}>
        {valid && webUri !== '' ? <ActivityIndicator color="#fff" /> : <Txt style={{ color: '#fff' }}>This photo could not be loaded.</Txt>}
      </View>
    );

  return (
    <View style={{ flex: 1, backgroundColor: '#070E1A' }}>
      <Stack.Screen options={{ title: name, headerStyle: { backgroundColor: '#070E1A' }, headerTintColor: '#FFFFFF', headerShadowVisible: false }} />
      <View style={{ flex: 1, justifyContent: 'center' }}>
        {zoom ? (
          <ScrollView contentContainerStyle={{ minHeight: boxH }} maximumZoomScale={1}>
            <ScrollView horizontal contentContainerStyle={{ minWidth: width }}>
              <Pressable onPress={() => setZoom(false)} accessibilityRole="button" accessibilityLabel="Fit the photo to the screen">
                {image(width * ZOOM, boxH * ZOOM)}
              </Pressable>
            </ScrollView>
          </ScrollView>
        ) : (
          <Pressable onPress={() => setZoom(true)} accessibilityRole="button" accessibilityLabel="Zoom in">
            {image(width, boxH)}
          </Pressable>
        )}
      </View>
      <View style={{ paddingHorizontal: space.xl, paddingTop: space.md, paddingBottom: insets.bottom + space.md, gap: space.sm }}>
        <Txt variant="caption" style={{ color: '#C9D1CE', textAlign: 'center' }}>
          {zoom ? 'Tap the photo to fit it to the screen' : 'Tap the photo to zoom in'}
        </Txt>
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <Button
            kind="secondary"
            icon="photo"
            title={Platform.OS === 'web' ? 'New tab' : 'Open with'}
            loading={busy === 'open'}
            disabled={!valid || !!busy}
            onPress={() => void run('open')}
            style={{ flex: 1 }}
          />
          <Button icon="send" title="Share" loading={busy === 'share'} disabled={!valid || !!busy} onPress={() => void run('share')} style={{ flex: 1 }} />
        </View>
      </View>
    </View>
  );
}
