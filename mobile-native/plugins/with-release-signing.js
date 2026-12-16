// Signs Android release builds with the upload keystore supplied by CI env vars,
// enforces arm64-v8a ABI filtering (stripping ~111 MB of dead x86/x86_64/32-bit binaries),
// and ensures DEFLATE JNI compression (useLegacyPackaging).
const { withAppBuildGradle } = require('expo/config-plugins');

const RELEASE_CONFIG = `
        release {
            def ksPath = System.getenv('ANDROID_KEYSTORE_PATH')
            def ksPass = System.getenv('ANDROID_KEYSTORE_PASSWORD')
            def keyAliasVal = System.getenv('ANDROID_KEY_ALIAS')
            def keyPass = System.getenv('ANDROID_KEY_PASSWORD')
            def requireRelease = System.getenv('BW_REQUIRE_RELEASE_SIGNING') == 'true'
            if (ksPath) {
                if (!ksPass || !keyAliasVal || !keyPass) {
                    throw new GradleException('ANDROID_KEYSTORE_PATH is set but ANDROID_KEYSTORE_PASSWORD, ANDROID_KEY_ALIAS, or ANDROID_KEY_PASSWORD is missing.')
                }
                storeFile file(ksPath)
                storePassword ksPass
                keyAlias keyAliasVal
                keyPassword keyPass
            } else if (requireRelease) {
                throw new GradleException('ANDROID_KEYSTORE_PATH is required when BW_REQUIRE_RELEASE_SIGNING=true (refusing debug signing fallback).')
            }
        }`;

const NDK_ABI_BLOCK = `
        ndk {
            abiFilters "arm64-v8a"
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
        "$1def useReleaseSigning = (System.getenv('ANDROID_KEYSTORE_PATH')?.trim() ? true : false) || System.getenv('BW_REQUIRE_RELEASE_SIGNING') == 'true'\n            signingConfig useReleaseSigning ? signingConfigs.release : signingConfigs.debug",
      );
      if (!src.includes('signingConfigs.release :')) {
        throw new Error('with-release-signing: release buildType signingConfig not found in app/build.gradle');
      }
    }
    cfg.modResults.contents = src;
    return cfg;
  });
};
