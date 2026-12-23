// Keeps the saved session and times tied to one Blueprint user, however .env was changed.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ROOT } from './env.mjs';
import { readSettings } from './settings.mjs';

const STATE_DIR = resolve(ROOT, '.state');
const ACCOUNT_FILE = resolve(STATE_DIR, 'account.json');

/** Forget everything of the previous user when BLUEPRINT_USERNAME changed: never punch for that account. */
export function syncAccount() {
  const user = readSettings().BLUEPRINT_USERNAME;
  if (!user) return;
  let saved;
  try {
    saved = JSON.parse(readFileSync(ACCOUNT_FILE, 'utf8')).user;
  } catch { /* first run: the saved state is of this user */ }
  if (saved === user) return;
  if (saved) for (const name of ['blueprint-session', 'attendance', 'auto', 'login', 'last-run']) rmSync(resolve(STATE_DIR, `${name}.json`), { force: true });
  mkdirSync(STATE_DIR, { recursive: true });
  writeFileSync(ACCOUNT_FILE, JSON.stringify({ user }));
}
