import { spawnSync } from 'node:child_process';

/** Run a PowerShell script. Pass values through `env`, never inside the script text. */
export function powershell(script, env = {}) {
  const text = `$ProgressPreference='SilentlyContinue'; $ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.Encoding]::UTF8
${script}
exit 0`;
  const { status, stdout, stderr } = spawnSync('powershell.exe',
    ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(text, 'utf16le').toString('base64')],
    { encoding: 'utf8', windowsHide: true, timeout: 30_000, env: { ...process.env, ...env } });
  if (status !== 0) throw new Error(`PowerShell failed: ${stderr?.trim().slice(0, 300)}`);
  return stdout.trim();
}
