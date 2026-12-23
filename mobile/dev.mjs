// Edit and see it on the phone at once: `pnpm dev`, with the phone on USB. The app "clt dev" loads its code from this computer.
// Changes in Kotlin, app.json, plugins or dependencies need `pnpm dev --build` once.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const PACKAGE = 'com.cltl.daily.dev';
const folder = import.meta.dirname;
const sdk = process.env.ANDROID_HOME ?? join(process.env.LOCALAPPDATA, 'Android/Sdk');
const adb = (...args) => execFileSync(join(sdk, 'platform-tools/adb.exe'), args, { encoding: 'utf8' });

/** Run a command and stop when it fails. */
function run(command, cwd = folder) {
  const { status } = spawnSync(command, { cwd, shell: true, stdio: 'inherit', env: { ...process.env, ANDROID_HOME: sdk } });
  if (status) process.exit(status);
}

if (!/\tdevice\r?\n/.test(adb('devices'))) {
  console.error('No phone found. Connect it by USB and allow USB debugging.');
  process.exit(1);
}
const isInstalled = adb('shell', 'pm', 'list', 'packages', PACKAGE).includes(PACKAGE);
if (process.argv.includes('--build') || !isInstalled) {
  if (!existsSync(join(folder, 'android')) || process.argv.includes('--build')) run('pnpm exec expo prebuild --platform android --no-install');
  run('gradlew.bat assembleDebug --build-cache', join(folder, 'android'));
  adb('install', '-r', join(folder, 'android/app/build/outputs/apk/debug/app-debug.apk'));
}
// The phone reaches this computer through the cable, so Wi-Fi and the VPN do not matter.
adb('reverse', 'tcp:8081', 'tcp:8081');
setTimeout(() => adb('shell', 'am', 'start', '-n', `${PACKAGE}/com.cltl.daily.MainActivity`), 6_000);
spawn('pnpm exec expo start --localhost --port 8081', { cwd: folder, shell: true, stdio: 'inherit' }).on('exit', (code) => process.exit(code ?? 0));
