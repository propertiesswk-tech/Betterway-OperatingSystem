import * as DocumentPicker from 'expo-document-picker';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Section } from '@/components/staff-day-home';
import { Button, Card, Divider, Row, Txt, success, warn } from '@/components/ui';
import { askPermission } from '@/lib/ask-permission';
import { api, uploadRecordFile, type PickedMobileFile, type RecordFile, type RecordType } from '@/lib/api';
import { authedImageSource, fileKind, isImageFile, openFileInViewer, shareFile, sizeLabel } from '@/lib/file-open';
import { timeAgo } from '@/lib/format';
import { radius, space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

/** Opens a record file in its own format: photos in the app, everything else in the phone's viewer. */
export async function openRecordFile(f: Pick<RecordFile, 'url' | 'name' | 'mimeType'>): Promise<void> {
  if (isImageFile(f.mimeType, f.name)) {
    router.push({ pathname: '/file-view', params: { url: f.url, name: f.name, mime: f.mimeType } });
    return;
  }
  await openFileInViewer(f.url, f.name, f.mimeType);
}

/** Lets the person pick files: the camera, the photo library or any document. Empty when they cancel. */
export async function pickFiles(source: 'camera' | 'photos' | 'document'): Promise<PickedMobileFile[]> {
  if (source === 'document') {
    const res = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true, type: '*/*' });
    if (res.canceled) return [];
    return res.assets.map((a) => ({ uri: a.uri, name: a.name || 'file', mimeType: a.mimeType, size: a.size, file: a.file }));
  }
  if (source === 'camera') {
    const perm = await askPermission(() => ImagePicker.requestCameraPermissionsAsync());
    if (!perm.granted) {
      Alert.alert('Camera is off', 'Allow the camera for Betterway OS in your phone settings to photograph documents.');
      return [];
    }
    const res = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.8 });
    if (res.canceled) return [];
    return res.assets.map((a, i) => ({
      uri: a.uri,
      name: a.fileName || `Photo ${new Date().toISOString().slice(0, 16).replace('T', ' ')}${i ? ` ${i + 1}` : ''}.jpg`,
      mimeType: a.mimeType || 'image/jpeg',
      size: a.fileSize,
      file: a.file,
    }));
  }
  const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images', 'videos'], allowsMultipleSelection: true, selectionLimit: 10, quality: 0.85 });
  if (res.canceled) return [];
  return res.assets.map((a, i) => ({
    uri: a.uri,
    name: a.fileName || `Photo ${i + 1}.${a.type === 'video' ? 'mp4' : 'jpg'}`,
    mimeType: a.mimeType || (a.type === 'video' ? 'video/mp4' : 'image/jpeg'),
    size: a.fileSize,
    file: a.file,
  }));
}

/** Asks where the file comes from (camera, photos or a document), then returns what was picked. */
export function chooseAndPick(title: string): Promise<PickedMobileFile[]> {
  return new Promise((resolve) => {
    const go = (src: 'camera' | 'photos' | 'document') => () =>
      void pickFiles(src)
        .then(resolve)
        .catch((e: Error) => {
          Alert.alert('Could not pick a file', e.message);
          resolve([]);
        });
    if (Platform.OS === 'web') return go('document')();
    Alert.alert(title, 'Add it from', [
      { text: 'Camera', onPress: go('camera') },
      { text: 'Photos', onPress: go('photos') },
      { text: 'Document', onPress: go('document') },
    ], { cancelable: true, onDismiss: () => resolve([]) });
  });
}

/** Small square preview: the photo itself, or a coloured badge with the file type. */
export function FileThumb({ name, mimeType, url, size = 44 }: { name: string; mimeType: string; url: string; size?: number }) {
  const kind = fileKind(mimeType, name);
  // Web builds cannot send the session with an <img>; they show the type badge instead.
  if (isImageFile(mimeType, name) && Platform.OS !== 'web') {
    return (
      <Image
        source={authedImageSource(url)}
        style={{ width: size, height: size, borderRadius: radius.sm, backgroundColor: '#ECE9E1' }}
        contentFit="cover"
        recyclingKey={url}
        accessibilityIgnoresInvertColors
      />
    );
  }
  return (
    <View style={{ width: size, height: size, borderRadius: radius.sm, backgroundColor: `${kind.color}14`, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={kind.icon} size={size * 0.38} color={kind.color} />
      <Txt style={{ fontSize: 9, fontWeight: '800', color: kind.color, marginTop: 1 }} numberOfLines={1}>
        {kind.label}
      </Txt>
    </View>
  );
}

/**
 * Every file on a record, opening in its own format, with camera / photos / document upload.
 * Used on the task, enquiry, case, case file and Owner decision screens. Updates live when anyone adds a file.
 */
export function RecordFiles({
  type,
  id,
  title = 'Files',
  category,
  excludeChecklist,
}: {
  type: RecordType;
  id: string | null | undefined;
  title?: string;
  category?: string;
  /** A case file shows its checklist documents in their own list; this one keeps only the other files. */
  excludeChecklist?: boolean;
}) {
  const t = useTheme();
  const path = id ? `/files?type=${type}&id=${encodeURIComponent(id)}` : null;
  const list = useApi<{ files: RecordFile[] }>(path, { pollMs: 120_000, areas: ['files', 'cases'] });
  const files = (list.data?.files ?? []).filter((f) => !(excludeChecklist && f.checklist));
  const [uploading, setUploading] = useState<{ done: number; total: number } | null>(null);
  const [opening, setOpening] = useState<string | null>(null);

  const add = async (source: 'camera' | 'photos' | 'document') => {
    if (!id || uploading) return;
    let picked: PickedMobileFile[] = [];
    try {
      picked = await pickFiles(source);
    } catch (e) {
      Alert.alert('Could not pick a file', (e as Error).message);
      return;
    }
    if (!picked.length) return;
    const failed: string[] = [];
    setUploading({ done: 0, total: picked.length });
    for (let i = 0; i < picked.length; i += 1) {
      try {
        await uploadRecordFile(type, id, picked[i]!, category);
      } catch (e) {
        failed.push(`${picked[i]!.name}: ${(e as Error).message}`);
      }
      setUploading({ done: i + 1, total: picked.length });
    }
    setUploading(null);
    list.reload();
    if (failed.length) {
      warn();
      Alert.alert(failed.length === picked.length ? 'Upload failed' : 'Some files did not upload', failed.join('\n'));
    } else {
      success();
    }
  };

  const open = async (f: RecordFile) => {
    setOpening(f.id);
    try {
      await openRecordFile(f);
    } catch (e) {
      Alert.alert('Could not open the file', (e as Error).message);
    } finally {
      setOpening(null);
    }
  };

  const more = (f: RecordFile) => {
    const remove = async () => {
      try {
        await api(`/files/${encodeURIComponent(f.id)}`, { method: 'DELETE' });
        list.mutate((prev) => (prev ? { files: prev.files.filter((x) => x.id !== f.id) } : prev));
      } catch (e) {
        Alert.alert('Could not remove the file', (e as Error).message);
      }
    };
    const buttons: { text: string; style?: 'cancel' | 'destructive'; onPress?: () => void }[] = [
      { text: 'Share', onPress: () => void shareFile(f.url, f.name, f.mimeType).catch((e: Error) => Alert.alert('Could not share', e.message)) },
    ];
    if (f.canDelete) {
      buttons.push({
        text: 'Remove',
        style: 'destructive',
        onPress: () =>
          Alert.alert('Remove this file?', f.name, [
            { text: 'Keep', style: 'cancel' },
            { text: 'Remove', style: 'destructive', onPress: () => void remove() },
          ]),
      });
    }
    buttons.push({ text: 'Close', style: 'cancel' });
    Alert.alert(f.name, [fileKind(f.mimeType, f.name).label, sizeLabel(f.sizeBytes), f.uploadedBy].filter(Boolean).join(' · '), buttons);
  };

  return (
    <Section title={files.length ? `${title} · ${files.length}` : title}>
      <Card padded={false}>
        {list.loading && !list.data ? (
          <View style={{ padding: space.lg }}>
            <ActivityIndicator color={t.brand} />
          </View>
        ) : files.length ? (
          files.map((f, i) => (
            <View key={f.id}>
              {i ? <Divider inset={72} /> : null}
              <Pressable
                onPress={() => void open(f)}
                onLongPress={() => more(f)}
                accessibilityRole="button"
                accessibilityLabel={`Open ${f.name}`}
                accessibilityHint="Long press to share or remove"
                style={({ pressed }) => [{ paddingHorizontal: space.lg, paddingVertical: space.md }, pressed && { backgroundColor: t.surfaceAlt }]}>
                <Row style={{ gap: space.md }}>
                  <FileThumb name={f.name} mimeType={f.mimeType} url={f.url} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Txt variant="bodyStrong" numberOfLines={1}>
                      {f.name}
                    </Txt>
                    <Txt variant="caption" tone="muted" numberOfLines={1}>
                      {[f.checklist ? f.category : fileKind(f.mimeType, f.name).label, sizeLabel(f.sizeBytes), f.uploadedBy, f.uploadedAt ? timeAgo(f.uploadedAt) : '']
                        .filter(Boolean)
                        .join(' · ')}
                    </Txt>
                  </View>
                  {opening === f.id ? (
                    <ActivityIndicator color={t.brand} />
                  ) : (
                    <Pressable hitSlop={10} onPress={() => more(f)} accessibilityRole="button" accessibilityLabel={`More for ${f.name}`}>
                      <Txt tone="faint" style={{ fontSize: 20, lineHeight: 20, paddingHorizontal: 4 }}>
                        ⋯
                      </Txt>
                    </Pressable>
                  )}
                </Row>
              </Pressable>
            </View>
          ))
        ) : (
          <Row style={{ gap: space.sm, padding: space.lg }}>
            <Icon name="paperclip" size={16} color={t.textFaint} />
            <Txt variant="body" tone="muted">
              No files yet
            </Txt>
          </Row>
        )}
        <Divider />
        {uploading ? (
          <Row style={{ gap: space.sm, padding: space.lg }}>
            <ActivityIndicator color={t.brand} />
            <Txt variant="body" tone="muted">
              Uploading {Math.min(uploading.done + 1, uploading.total)} of {uploading.total}…
            </Txt>
          </Row>
        ) : (
          <Row style={{ gap: space.sm, padding: space.md }}>
            {Platform.OS !== 'web' ? <Button small kind="secondary" icon="camera" title="Camera" onPress={() => void add('camera')} style={{ flex: 1 }} /> : null}
            <Button small kind="secondary" icon="photo" title="Photos" onPress={() => void add('photos')} style={{ flex: 1 }} />
            <Button small kind="secondary" icon="doc" title="Document" onPress={() => void add('document')} style={{ flex: 1 }} />
          </Row>
        )}
      </Card>
    </Section>
  );
}
