const fs = require('fs');

// Firebase (Android push + native call ring). On EAS, upload google-services.json as a file
// environment variable named GOOGLE_SERVICES_JSON; locally, drop the file next to app.json.
module.exports = ({ config }) => {
  const googleServicesFile = process.env.GOOGLE_SERVICES_JSON || (fs.existsSync('./google-services.json') ? './google-services.json' : undefined);
  return { ...config, android: { ...config.android, ...(googleServicesFile ? { googleServicesFile } : {}) } };
};
