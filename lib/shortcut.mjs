import { resolve } from 'node:path';
import { ROOT } from './env.mjs';
import { powershell } from './powershell.mjs';

const PATH = "$path = Join-Path ([Environment]::GetFolderPath('Desktop')) 'clt-daily.lnk'";

/** Desktop shortcut that opens the report. It does not punch. */
export function installShortcut() {
  powershell(`${PATH}
$link = (New-Object -ComObject WScript.Shell).CreateShortcut($path)
$link.TargetPath = "$env:SystemRoot\\System32\\conhost.exe"; $link.Arguments = $env:CLV_ARGS
$link.WorkingDirectory = $env:CLV_ROOT; $link.IconLocation = "$env:CLV_ROOT\\assets\\clt-daily.ico,0"
$link.Description = 'Show the attendance report. Does not punch.'; $link.Save()`,
  { CLV_ROOT: ROOT, CLV_ARGS: `--headless "${process.execPath}" "${resolve(ROOT, 'clv.mjs')}" status` });
}

export function uninstallShortcut() {
  powershell(`${PATH}
if (Test-Path $path) { Remove-Item $path -Confirm:$false }`);
}
