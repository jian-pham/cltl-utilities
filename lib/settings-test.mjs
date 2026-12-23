// Tries the settings from the form, saved or not, with the same scripts as a normal run. Never punches.
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { ROOT } from './env.mjs';
import { explain } from './problem.mjs';
import { TEST_PROFILE } from './settings.mjs';

const PASSED = [
  [/VPN already connected/, 'skipped', 'VPN đang bật sẵn nên chưa thử được thông tin VPN. Tắt VPN rồi bấm Test lại.'],
  [/VPN connected/, 'ok', 'Kết nối được.'],
  [/Login works/, 'ok', 'Đăng nhập được, gồm cả 2FA.'],
];

function run(script, args, env) {
  return new Promise((done) => {
    let output = '';
    const child = spawn(process.execPath, [resolve(ROOT, '.claude/skills', script), ...args],
      { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', (text) => { output += text; });
    child.on('error', (error) => done(error.message));
    child.on('close', () => done(output.trim()));
  });
}

function judge(name, output) {
  const [, state, text] = PASSED.find(([pattern]) => pattern.test(output)) ?? [null, 'failed', explain(output).text];
  return { name, state, text };
}

/** `report(results)` is called after each part. Blueprint is tried even when the VPN fails, since it may still be reachable. */
export async function testSettings(values, file, report) {
  const env = { ...values };
  const results = [];
  try {
    if (file) {
      mkdirSync(dirname(TEST_PROFILE), { recursive: true });
      writeFileSync(TEST_PROFILE, file.text, { mode: 0o600 });
      env.VPN_PROFILE = TEST_PROFILE;
    }
    report([{ name: 'VPN', state: 'running', text: 'Đang thử kết nối' }]);
    results.push(judge('VPN', await run('vpn-connect/scripts/vpn.mjs', ['connect'], env)));
    report([...results, { name: 'Blueprint', state: 'running', text: 'Đang thử đăng nhập' }]);
    results.push(judge('Blueprint', await run('blueprint-login/scripts/login.mjs', ['--test'], env)));
    return results;
  } finally {
    rmSync(TEST_PROFILE, { force: true });
  }
}
