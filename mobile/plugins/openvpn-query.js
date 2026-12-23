const { withAndroidManifest } = require('expo/config-plugins');

/** Android hides other apps by default: name OpenVPN Connect so that it can be opened. */
module.exports = (config) => withAndroidManifest(config, (result) => {
  const { manifest } = result.modResults;
  manifest.queries = [...(manifest.queries ?? []), { package: [{ $: { 'android:name': 'net.openvpn.openvpn' } }] }];
  return result;
});
