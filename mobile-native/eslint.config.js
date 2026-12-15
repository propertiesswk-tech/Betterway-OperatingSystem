// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    // lib/shared is a byte-for-byte copy of the web OS engines (checked by tests/mobile-native-app.test.ts).
    ignores: ['dist/*', 'src/lib/shared/**'],
  },
]);
