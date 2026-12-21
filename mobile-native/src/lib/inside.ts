import { Linking } from 'react-native';

import { getActiveApiBaseUrl } from './config';

/** Opens the standalone Betterway Inside app if installed, otherwise its download page on Betterway OS. */
export async function openInside(): Promise<void> {
  try {
    // openURL fails when no app handles the scheme, which also covers phones where canOpenURL cannot see it.
    await Linking.openURL('betterwayinside://');
  } catch {
    await Linking.openURL(`${getActiveApiBaseUrl()}/get-inside`);
  }
}
