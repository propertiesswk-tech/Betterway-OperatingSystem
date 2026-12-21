// Signs Android release builds with the upload keystore supplied by CI env vars,
// enforces ARM-only ABI filtering (arm64-v8a + armeabi-v7a for 32-bit phones; strips x86/x86_64 emulator binaries),
// and ensures DEFLATE JNI compression (useLegacyPackaging).
const { withAppBuildGradle } = require('expo/config-plugins');

const RELEASE_CONFIG = `
        release {
            if (System.getenv('ANDROID_KEYSTORE_PATH')) {
                storeFile file(System.getenv('ANDROID_KEYSTORE_PATH'))
                storePassword System.getenv('ANDROID_KEYSTORE_PASSWORD')
                keyAlias System.getenv('ANDROID_KEY_ALIAS')
                keyPassword System.getenv('ANDROID_KEY_PASSWORD')
            }
        }`;

const NDK_ABI_BLOCK = `
        ndk {
            abiFilters "arm64-v8a", "armeabi-v7a"
        }`;

const LEGACY_JNI_BLOCK = `
    packagingOptions {
        jniLibs {
            useLegacyPackaging true
        }
    }`;

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (cfg) => {
    let src = cfg.modResults.contents;
    if (!src.includes('abiFilters')) {
      src = src.replace(/defaultConfig\s*\{/, (m) => `${m}${NDK_ABI_BLOCK}`);
    }
    if (!src.includes('useLegacyPackaging')) {
      src = src.replace(/android\s*\{/, (m) => `${m}${LEGACY_JNI_BLOCK}`);
    }
    if (!src.includes("System.getenv('ANDROID_KEYSTORE_PATH')")) {
      src = src.replace(/signingConfigs\s*\{/, (m) => `${m}${RELEASE_CONFIG}`);
      src = src.replace(
        /(release\s*\{[^}]*?)signingConfig signingConfigs\.debug/,
        "$1signingConfig System.getenv('ANDROID_KEYSTORE_PATH') ? signingConfigs.release : signingConfigs.debug",
      );
      if (!src.includes('signingConfigs.release :')) {
        throw new Error('with-release-signing: release buildType signingConfig not found in app/build.gradle');
      }
    }
    cfg.modResults.contents = src;
    return cfg;
  });
};
