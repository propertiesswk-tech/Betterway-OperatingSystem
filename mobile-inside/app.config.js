const fs = require('fs');

/**
 * Self-update: small changes reach the phones by themselves, without a new app file. The build sets
 * BW_RUNTIME_VERSION to a fingerprint of everything in the app that is not JavaScript, and only an update made for
 * the same fingerprint is ever loaded. Without it (a developer's machine) the app does not look for updates.
 */
const selfUpdate = (config) => ({
  runtimeVersion: process.env.BW_RUNTIME_VERSION || 'development',
  updates: {
    url: `${config.extra.apiBaseUrl}/api/v1/public/app-updates/inside`,
    enabled: Boolean(process.env.BW_RUNTIME_VERSION),
    checkAutomatically: 'ON_LOAD',
    fallbackToCacheTimeout: 0,
  },
});

// Firebase (Android push backup). On EAS/CI, provide google-services.json via GOOGLE_SERVICES_JSON
// or drop google-services.json next to app.json. Betterway Inside also runs its own foreground SSE service.
module.exports = ({ config }) => {
  const googleServicesFile =
    process.env.GOOGLE_SERVICES_JSON ||
    (fs.existsSync('./google-services.json') ? './google-services.json' : undefined);
  return {
    ...config,
    ...selfUpdate(config),
    android: {
      ...config.android,
      ...(googleServicesFile ? { googleServicesFile } : {}),
    },
  };
};
