const fs = require('fs');

/**
 * Self-update: small changes reach the phones by themselves, without a new app file. The build sets
 * BW_RUNTIME_VERSION to a fingerprint of everything in the app that is not JavaScript, and only an update made for
 * the same fingerprint is ever loaded. Without it (a developer's machine) the app does not look for updates.
 */
const selfUpdate = (config) => ({
  runtimeVersion: process.env.BW_RUNTIME_VERSION || 'development',
  updates: {
    url: `${config.extra.apiBaseUrl}/api/v1/public/app-updates/mobile`,
    enabled: Boolean(process.env.BW_RUNTIME_VERSION),
    checkAutomatically: 'ON_LOAD',
    fallbackToCacheTimeout: 0,
  },
});

// Firebase (Android push + native call ring). On EAS, upload google-services.json as a file
// environment variable named GOOGLE_SERVICES_JSON; locally, drop the file next to app.json.
module.exports = ({ config }) => {
  const googleServicesFile = process.env.GOOGLE_SERVICES_JSON || (fs.existsSync('./google-services.json') ? './google-services.json' : undefined);
  return { ...config, ...selfUpdate(config), android: { ...config.android, ...(googleServicesFile ? { googleServicesFile } : {}) } };
};
