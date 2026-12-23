const { withGradleProperties } = require('expo/config-plugins');

const PROPERTIES = {
  // The default CMake 3.22.1 ships a Ninja that fails on paths longer than 260 characters on Windows.
  'android.cmakeVersion': '3.31.6',
  // Every phone of the last years is 64-bit ARM: one architecture keeps the build and the APK small.
  reactNativeArchitectures: 'arm64-v8a',
};

module.exports = (config) => withGradleProperties(config, (result) => {
  result.modResults = result.modResults.filter(({ key }) => !(key in PROPERTIES))
    .concat(Object.entries(PROPERTIES).map(([key, value]) => ({ type: 'property', key, value })));
  return result;
});
