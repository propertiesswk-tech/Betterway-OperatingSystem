// Web is a development preview target only (no keychain): plain localStorage, never ships to stores.
export const secure = {
  get: async (key: string, _biometric?: boolean) => globalThis.localStorage?.getItem(key) ?? null,
  set: async (key: string, value: string, _biometric?: boolean) => globalThis.localStorage?.setItem(key, value),
  del: async (key: string) => globalThis.localStorage?.removeItem(key),
};
