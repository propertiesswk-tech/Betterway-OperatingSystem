/**
 * What decides whether phones need a new app file: the native parts and the app settings. A new version number, a
 * script or a build profile alone does not.
 */
module.exports = {
  sourceSkips: ['ExpoConfigVersions', 'ExpoConfigRuntimeVersionIfString', 'PackageJsonScriptsAll', 'GitIgnore', 'EasJson'],
};
