import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { Alert, Platform, View } from 'react-native';

import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { getActiveApiBaseUrl } from '@/lib/config';
import { space } from '@/lib/theme';
import { useApi } from '@/lib/use-api';
import { Avatar, Button, ErrorNote, Loading, Sheet, Txt } from './ui';

const PHOTO_PATH = '/api/v1/staff-photo/me';
type Photo = { name: string; photo: string; ownPhoto: boolean; photoWithout: string; canChange: boolean };
const absolute = (url: string) => (url.startsWith('/') ? `${getActiveApiBaseUrl()}${url}` : url);

async function pick(source: 'camera' | 'photos'): Promise<ImagePicker.ImagePickerAsset | null> {
  if (source === 'camera' && !(await ImagePicker.requestCameraPermissionsAsync()).granted) {
    Alert.alert('Camera is off', 'Allow the camera for Betterway Inside in your phone settings to take a photo.');
    return null;
  }
  const square: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.9 };
  const res = source === 'camera' ? await ImagePicker.launchCameraAsync({ ...square, cameraType: ImagePicker.CameraType.front }) : await ImagePicker.launchImageLibraryAsync(square);
  return res.canceled ? null : (res.assets[0] ?? null);
}

/** Changes your own photo. It is new at once in both apps, on the web, on the badge and on the cards. */
export function PhotoSheet({ onClose }: { onClose: () => void }) {
  const { refreshBoot } = useAuth();
  const feed = useApi<Photo>(PHOTO_PATH);
  const [chosen, setChosen] = useState<ImagePicker.ImagePickerAsset | 'removed' | null>(null);
  const [busy, setBusy] = useState(false);
  const d = feed.data;
  const choose = (source: 'camera' | 'photos') =>
    void pick(source)
      .then((p) => p && setChosen(p))
      .catch((e) => Alert.alert('Could not open the photo', errorText(e)));
  const save = async () => {
    if (!chosen) return;
    setBusy(true);
    try {
      if (chosen === 'removed') await api(PHOTO_PATH, { method: 'DELETE' });
      else {
        const form = new FormData();
        const type = chosen.mimeType || 'image/jpeg';
        if (Platform.OS === 'web' && chosen.file) form.append('file', chosen.file, 'photo.jpg');
        else form.append('file', { uri: chosen.uri, name: 'photo.jpg', type } as unknown as Blob);
        await api(`${PHOTO_PATH}?square=1`, { method: 'POST', body: form });
      }
      await Promise.all([refreshBoot().catch(() => {}), feed.reload()]);
      onClose();
    } catch (e) {
      Alert.alert('Not saved', errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet visible onClose={onClose} title="Profile photo">
      {feed.error && !d ? <ErrorNote text={feed.error} onRetry={() => void feed.reload()} /> : !d ? <Loading /> : (
        <View style={{ gap: space.md }}>
          <View style={{ alignItems: 'center' }}>
            <Avatar name={d.name} size={168} photo={chosen === 'removed' ? absolute(d.photoWithout) : chosen ? chosen.uri : absolute(d.photo)} />
          </View>
          {d.canChange ? (
            <>
              {Platform.OS !== 'web' ? <Button label="Take a photo" icon="camera" tone="secondary" onPress={() => choose('camera')} /> : null}
              <Button label="Choose a photo" icon="download" tone="secondary" onPress={() => choose('photos')} />
              {chosen ? (
                <Button label="Keep the old photo" icon="close" tone="secondary" onPress={() => setChosen(null)} />
              ) : d.ownPhoto ? (
                <Button label="Remove the photo" icon="trash" tone="secondary" onPress={() => setChosen('removed')} />
              ) : null}
              <Txt variant="small" style={{ textAlign: 'center' }}>
                {chosen === 'removed' ? 'The photo goes away when you save.' : 'New everywhere at once: both apps, the web, your badge and your cards.'}
              </Txt>
              <Button label="Save" loading={busy} disabled={!chosen} onPress={() => void save()} />
            </>
          ) : (
            <Txt variant="muted" style={{ textAlign: 'center' }}>Your account has no photo that can be changed here.</Txt>
          )}
        </View>
      )}
    </Sheet>
  );
}
