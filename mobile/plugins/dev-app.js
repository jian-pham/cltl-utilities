const { withAppBuildGradle, withDangerousMod } = require('expo/config-plugins');
const fs = require('node:fs');
const path = require('node:path');

/** The debug build is an app of its own, "clt dev", so that it never replaces the one in daily use. See dev.mjs. */
module.exports = (config) => {
  const result = withAppBuildGradle(config, (gradle) => {
    const { contents } = gradle.modResults;
    const mark = /(buildTypes\s*\{\s*debug\s*\{)/;
    if (!mark.test(contents)) throw new Error('dev-app: no debug build type in app/build.gradle');
    if (!contents.includes('applicationIdSuffix')) gradle.modResults.contents = contents.replace(mark, "$1\n            applicationIdSuffix '.dev'");
    return gradle;
  });
  return withDangerousMod(result, ['android', (android) => {
    const folder = path.join(android.modRequest.platformProjectRoot, 'app/src/debug/res/values');
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, 'strings.xml'), '<resources>\n  <string name="app_name">clt dev</string>\n</resources>\n');
    return android;
  }]);
};
