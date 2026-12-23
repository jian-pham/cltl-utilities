import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const envFile = resolve(ROOT, '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

export function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing ${name}. Set it in ${envFile} (see .env.example).`);
  return value;
}
