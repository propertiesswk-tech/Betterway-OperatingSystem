import * as ImagePicker from 'expo-image-picker';
import { Alert } from 'react-native';

import type { PickedMobileFile } from './api';
import { askPermission } from './ask-permission';

/** One picture from the camera or the gallery. `square` opens the cutter of the phone, for a face. */
export async function pickPhoto(source: 'camera' | 'photos', square: boolean): Promise<PickedMobileFile | null> {
  if (source === 'camera') {
    const perm = await askPermission(() => ImagePicker.requestCameraPermissionsAsync());
    if (!perm.granted) {
      Alert.alert('Camera is off', 'Allow the camera for Betterway OS in your phone settings to take a photo.');
      return null;
    }
  }
  const how: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.9, ...(square && { allowsEditing: true, aspect: [1, 1] }) };
  const res = source === 'camera' ? await ImagePicker.launchCameraAsync({ ...how, cameraType: square ? ImagePicker.CameraType.front : ImagePicker.CameraType.back }) : await ImagePicker.launchImageLibraryAsync(how);
  const a = res.canceled ? undefined : res.assets[0];
  return a ? { uri: a.uri, name: 'photo.jpg', mimeType: a.mimeType || 'image/jpeg', size: a.fileSize, file: a.file } : null;
}
