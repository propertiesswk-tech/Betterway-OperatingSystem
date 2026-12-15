// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    // Betterway Inside: ignore build output and Expo config plugins.
    ignores: ['dist/*', 'plugins/*'],
  },
]);
