import * as SecureStore from 'expo-secure-store';

const BASE: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
const opts = (biometric?: boolean): SecureStore.SecureStoreOptions =>
  biometric ? { ...BASE, requireAuthentication: true, authenticationPrompt: 'Sign in to Betterway Inside' } : BASE;

/** Keychain / Keystore storage. `biometric` items require Face ID / fingerprint when enabled. */
export const secure = {
  get: (key: string, biometric?: boolean) => SecureStore.getItemAsync(key, opts(biometric)),
  set: (key: string, value: string, biometric?: boolean) => SecureStore.setItemAsync(key, value, opts(biometric)),
  del: (key: string) => SecureStore.deleteItemAsync(key, BASE).catch(() => {}),
};
