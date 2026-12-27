import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Platform, View } from 'react-native';

import { Page, useJob } from '@/components/page';
import { Avatar, Button, Txt } from '@/components/ui';
import { api, type PickedMobileFile, uploadPhoto } from '@/lib/api';
import { pickPhoto } from '@/lib/pick-photo';
import { space } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

type Photo = { name: string; photo: string; ownPhoto: boolean; photoWithout: string; canChange: boolean };

/** Changes the photo of a person: `me`, or a colleague when HR, the Office Admin or an Owner opens it. */
export default function ProfilePhoto() {
  const user = String(useLocalSearchParams<{ user?: string }>().user || 'me');
  const feed = useApi<Photo>(`/staff-photo/${encodeURIComponent(user)}`);
  const [photo, setPhoto] = useState<PickedMobileFile | 'removed' | null>(null);
  const [busy, run] = useJob();
  const d = feed.data;
  const address = `/staff-photo/${encodeURIComponent(user)}`;
  const pick = (source: 'camera' | 'photos') =>
    void pickPhoto(source, true)
      .then((p) => p && setPhoto(p))
      .catch((e: Error) => Alert.alert('Could not open the photo', e.message));
  const save = async () => {
    const ok = await run(async () => {
      if (photo === 'removed') await api(address, { method: 'DELETE' });
      else if (photo) await uploadPhoto(`${address}?square=1`, photo);
      await feed.reload();
    });
    if (ok) router.back();
  };

  return (
    <Page title={user === 'me' || !d ? 'Profile photo' : `Photo of ${d.name}`} subtitle="Shown next to the name, on the badge, the cards, the page behind the code and in both apps." feed={feed}>
      {d ? (
        <View style={{ alignItems: 'center', gap: space.lg }}>
          <Avatar name={d.name} url={photo === 'removed' ? d.photoWithout : photo ? photo.uri : d.photo} size={208} />
          {d.canChange ? (
            <>
              <View style={{ alignSelf: 'stretch', gap: space.sm }}>
                {Platform.OS !== 'web' ? <Button title="Take a photo" icon="camera" kind="secondary" onPress={() => pick('camera')} /> : null}
                <Button title="Choose a photo" icon="download" kind="secondary" onPress={() => pick('photos')} />
                {photo ? (
                  <Button title="Keep the old photo" kind="ghost" onPress={() => setPhoto(null)} />
                ) : d.ownPhoto ? (
                  <Button title="Remove the photo" icon="trash" kind="ghost" onPress={() => setPhoto('removed')} />
                ) : null}
              </View>
              <Txt variant="caption" tone="muted" style={{ textAlign: 'center' }}>
                {photo === 'removed' ? 'The photo goes away when you save.' : 'A clear photo of the face. Put it in the middle of the square.'}
              </Txt>
              <Button title="Save" loading={busy} disabled={!photo} onPress={() => void save()} style={{ alignSelf: 'stretch' }} />
            </>
          ) : (
            <Txt tone="muted" style={{ textAlign: 'center' }}>
              Only this person, HR, the office admin or an Owner changes this photo. The photo of an Owner is changed by the Owners.
            </Txt>
          )}
        </View>
      ) : null}
    </Page>
  );
}
