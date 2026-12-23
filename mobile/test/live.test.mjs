// Real login and reading, never a punch. Runs only when CLV_LIVE_ENV holds the path of a .env file.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createBlueprint } from '../src/blueprint.mjs';
import { DEFAULTS, parseEnv } from '../src/settings.mjs';
import { secondsToWait, totp } from '../src/totp.mjs';

const file = process.env.CLV_LIVE_ENV;

test('logs in and reads this month', { skip: !file && 'CLV_LIVE_ENV is not set' }, async () => {
  const env = { ...DEFAULTS, ...parseEnv(readFileSync(file, 'utf8')) };
  const jars = {};
  const send = async (url, options) => {
    const jar = (jars[new URL(url).host] ??= {});
    const response = await fetch(url, { ...options, redirect: 'manual', headers: { ...options.headers, Cookie: Object.entries(jar).map((pair) => pair.join('=')).join('; ') } });
    for (const line of response.headers.getSetCookie()) {
      const [, name, value] = line.match(/^([^=]+)=([^;]*)/);
      if (value) jar[name] = value; else delete jar[name];
    }
    return response;
  };
  const site = createBlueprint(env.BLUEPRINT_BASE_URL, send);
  await site.login({
    username: env.BLUEPRINT_USERNAME, password: env.BLUEPRINT_PASSWORD,
    nextOtp: async () => {
      await new Promise((done) => setTimeout(done, secondsToWait(Date.now()) * 1000));
      return totp(env.BLUEPRINT_TOTP_SECRET);
    },
  });
  const attendance = await site.readAttendance();
  assert.ok(attendance.days.length > 27);
  assert.equal(Object.keys(await site.readComingMonths()).length, 3);
});
