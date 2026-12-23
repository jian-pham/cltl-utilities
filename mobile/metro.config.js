const { getDefaultConfig } = require('expo/metro-config');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const config = getDefaultConfig(__dirname);
// The punch, holiday and calendar rules, and holidays.json, are shared with the desktop tool.
config.watchFolders = [root];
// Private or busy folders of the desktop tool are never read.
const ignored = new RegExp(`^${root.replace(/[\\/.]/g, '[\\\\/.]')}[\\\\/](\\.state|\\.git|\\.claude|report|logs|vpn)[\\\\/]`);
config.resolver.blockList = [config.resolver.blockList ?? []].flat().concat(ignored);
module.exports = config;
