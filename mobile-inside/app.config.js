const fs = require('fs');

// Firebase (Android push backup). On EAS/CI, provide google-services.json via GOOGLE_SERVICES_JSON
// or drop google-services.json next to app.json. Betterway Inside also runs its own foreground SSE service.
module.exports = ({ config }) => {
  const googleServicesFile =
    process.env.GOOGLE_SERVICES_JSON ||
    (fs.existsSync('./google-services.json') ? './google-services.json' : undefined);
  return {
    ...config,
    android: {
      ...config.android,
      ...(googleServicesFile ? { googleServicesFile } : {}),
    },
  };
};
