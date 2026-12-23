// The settings popup on the page. What is typed goes to lib/live.mjs through DevTools: never into a link, a file or a log.
import { basename, dirname, resolve } from 'node:path';
import { escape } from './attendance-view.mjs';
import { ROOT } from './env.mjs';
import { FIELDS, missingFields, readSettings } from './settings.mjs';

const FILE_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H6v18h12V7zM14 3v4h4"/></svg>';

function renderField(field, values, missing) {
  const { key, label, secret, file, options, readOnly, hint } = field;
  const isSet = !missing.includes(field);
  const attributes = `id="${key}" name="${key}"${isSet ? '' : ' required'} aria-describedby="${key}-hint"`;
  let input;
  let note = hint ?? '';
  if (options) {
    input = `<select ${attributes}>${Object.entries(options).map(([value, text]) =>
      `<option value="${value}"${value === values[key] ? ' selected' : ''}>${text}</option>`).join('')}</select>`;
  } else if (file) {
    const name = isSet ? basename(values[key]) : '';
    // The browser's own file button cannot show the saved file, so it is hidden behind this box.
    input = `<input type="file" accept=".ovpn" class="file-input" ${attributes}>`
      + `<label for="${key}" class="file-box" data-current="${escape(name)}" data-folder="${escape(isSet ? dirname(resolve(ROOT, values[key])) : '')}">${FILE_ICON}<span class="file-name"></span><span class="file-action"></span></label>`;
    note = ' ';
  } else if (secret) {
    input = `<span class="secret"><input type="password" autocomplete="new-password" spellcheck="false" ${attributes}${isSet ? ' placeholder="Đã lưu" data-saved' : ''}>`
      + `<button type="button" data-reveal="${key}" aria-label="Hiện ${escape(label)}">Hiện</button></span>`;
    if (isSet) note = 'Để trống là giữ nguyên.';
  } else {
    input = `<input type="text" autocomplete="off" spellcheck="false" ${attributes} value="${escape(values[key])}"${readOnly ? ' readonly' : key === 'BLUEPRINT_USERNAME' ? ' autofocus' : ''}>`;
  }
  return `<div class="field"><label for="${key}">${label} <span class="required" title="Bắt buộc">*</span></label>${input}<small id="${key}-hint">${escape(note)}</small></div>`;
}

/** What an open popup needs to follow .env: { key: { value, isSet } }. Secrets have no value here. */
export function describeSettings() {
  const values = readSettings();
  const missing = missingFields(values);
  return Object.fromEntries(FIELDS.map((field) => [field.key, {
    isSet: !missing.includes(field),
    value: field.secret ? '' : field.file ? (missing.includes(field) ? '' : basename(values[field.key])) : values[field.key],
    folder: field.file && !missing.includes(field) ? dirname(resolve(ROOT, values[field.key])) : undefined,
  }]));
}

export function renderSettings() {
  const values = readSettings();
  const missing = missingFields(values);
  const groups = [...new Set(FIELDS.map(({ group }) => group))].map((group) => `<fieldset><legend>${group}</legend>
${FIELDS.filter((field) => field.group === group).map((field) => renderField(field, values, missing)).join('\n')}
</fieldset>`);
  return `<dialog id="settings" data-missing="${missing.length}" aria-labelledby="settings-title">
<form novalidate>
<h2 id="settings-title">Cài đặt</h2>
<p class="muted">${missing.length ? 'Nhập đủ thông tin để bắt đầu dùng.' : 'Chỉ nhập phần muốn đổi.'} Ô có <span class="required">*</span> là bắt buộc.</p>
<div class="groups">
${groups.join('\n')}
</div>
<div class="settings-result" role="status"></div>
<div class="settings-actions"><button type="button" class="button" data-settings="close">Đóng</button>
<button type="button" class="button" data-settings="test">Test</button>
<button type="submit" class="button primary">Lưu</button></div>
</form>
</dialog>`;
}

export const SETTINGS_CSS = `
.status .settings-open:not(.setup, .problem) { display: grid; place-items: center; flex: none; width: 34px; height: 34px; padding: 0; border: 0; border-radius: 50%; background: var(--action); color: var(--action-text); box-shadow: 0 2px 6px rgb(0 0 0 / .25); cursor: pointer; }
.status .settings-open .icon { color: inherit; }
.status .settings-open:not(.setup, .problem):hover { filter: brightness(1.12); }
.status .problem { flex-basis: 100%; margin: 0; padding: 10px 16px; border: 0; border-top: 1px solid var(--line); background: var(--bad-bg); color: var(--bad); font: inherit; font-size: 14px; text-align: left; overflow-wrap: anywhere; }
.status button.problem { cursor: pointer; }
.status .setup { width: 100%; padding: 14px 16px; border: 0; border-radius: 9px; background: var(--bad-bg); color: var(--bad); font: inherit; font-size: 14px; text-align: left; cursor: pointer; }
.status .setup strong { display: block; font-size: 16px; }
.status .setup:hover { filter: brightness(.97); }
.settings-open:focus-visible, dialog :is(button, input, select):focus-visible { outline: 3px solid var(--action); outline-offset: 1px; }
dialog { width: min(760px, calc(100vw - 24px)); max-height: calc(100vh - 24px); padding: 24px; border: 1px solid var(--line); border-radius: 12px; background: var(--card); color: var(--text); }
dialog::backdrop { background: rgb(0 0 0 / .5); }
dialog h2 { margin: 0; }
.groups { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; margin-top: 16px; }
@media (max-width: 620px) { .groups { grid-template-columns: 1fr; } }
fieldset { min-width: 0; margin: 0; padding: 0; border: 0; }
legend { padding: 0; font-weight: 600; }
.field { margin-top: 12px; }
.field label { display: block; margin-bottom: 4px; font-size: 14px; }
.field small { display: block; min-height: 18px; margin-top: 2px; color: var(--muted); font-size: 12px; overflow-wrap: anywhere; }
.field :is(input, select) { width: 100%; min-width: 0; height: 38px; padding: 6px 10px; border: 1px solid var(--line); border-radius: 6px; background: var(--bg); color: var(--text); font: inherit; font-size: 14px; }
.field input[readonly] { color: var(--muted); }
.field [aria-invalid="true"] { border-color: var(--bad); }
.field [aria-invalid="true"] ~ small, .field :has([aria-invalid="true"]) ~ small { color: var(--bad); }
.field .file-input { position: absolute; width: 1px; height: 1px; padding: 0; border: 0; opacity: 0; pointer-events: none; }
.field { position: relative; }
.field .file-box { display: flex; align-items: center; gap: 8px; height: 38px; margin: 0; padding: 0 12px 0 10px; border: 1px solid var(--line); border-radius: 6px; background: var(--bg); cursor: pointer; }
.file-box svg { flex: none; color: var(--ok); }
.file-name { flex: 1; min-width: 0; overflow: hidden; font-weight: 600; text-overflow: ellipsis; white-space: nowrap; }
.file-action { flex: none; color: var(--action); font-size: 13px; font-weight: 600; }
.file-box:hover { border-color: var(--action); }
.file-box.empty { border-style: dashed; border-color: var(--muted); }
.file-box.empty svg { color: var(--muted); }
.file-box.empty .file-name { color: var(--muted); font-weight: 400; }
.file-box.new { border-color: var(--action); background: var(--action-bg); }
.file-box.new svg { color: var(--action); }
.file-input:focus-visible + .file-box { outline: 3px solid var(--action); outline-offset: 1px; }
.file-input[aria-invalid="true"] + .file-box { border-color: var(--bad); }
.required { color: var(--bad); font-weight: 600; }
.secret { display: flex; gap: 6px; }
.secret button { flex: none; width: 60px; padding: 0; border: 1px solid var(--line); border-radius: 6px; background: var(--card); color: var(--text); font: inherit; font-size: 13px; cursor: pointer; }
.settings-result { margin-top: 12px; font-size: 14px; }
.settings-result p { display: flex; gap: 10px; align-items: baseline; margin: 6px 0; }
.settings-result .badge { flex: none; }
.settings-actions { display: flex; justify-content: flex-end; gap: 10px; margin-top: 8px; }
.settings-actions .button { font: inherit; font-weight: 600; cursor: pointer; }
.settings-actions .button:disabled { opacity: .55; cursor: progress; }`;

// Runs in the page, after its main script. `settingsRequest` is collected by lib/live.mjs.
export const SETTINGS_SCRIPT = `
const settings = document.getElementById('settings');
const settingsForm = settings.querySelector('form');
const settingsResult = settings.querySelector('.settings-result');
const settingsButtons = [...settings.querySelectorAll('[data-settings="test"], [type="submit"]')];
let settingsRequest = null;
let settingsTimer;
const fileInput = settings.querySelector('.file-input');
/** Show the file in use, the newly chosen one, or an empty box. */
function showFile() {
  const box = settings.querySelector('.file-box');
  const current = box.dataset.current;
  const chosen = fileInput.files[0]?.name;
  box.classList.toggle('new', Boolean(chosen));
  box.classList.toggle('empty', !chosen && !current);
  box.title = 'Bấm để ' + (chosen || current ? 'thay' : 'chọn') + ' file';
  box.querySelector('.file-name').textContent = chosen || current || 'Chưa có file';
  box.querySelector('.file-action').textContent = chosen || current ? 'Đổi file' : 'Chọn file';
  document.getElementById(fileInput.id + '-hint').textContent = chosen
    ? 'File mới, bấm Lưu để dùng.' + (current ? ' Đang dùng: ' + current : '')
    : current ? 'Lưu ở ' + box.dataset.folder : 'Bấm vào để chọn file .ovpn công ty cấp.';
}
fileInput.addEventListener('change', showFile);
showFile();
function showSettings() {
  if (settings.open) return;
  settingsResult.replaceChildren();
  settings.showModal();
}
function showResults(results) {
  settingsResult.replaceChildren(...results.map(({ name, state, text }) => {
    const line = document.createElement('p');
    const mark = document.createElement('span');
    mark.className = 'badge ' + state;
    mark.textContent = name + ': ' + { ok: 'Được', failed: 'Lỗi', skipped: 'Chưa thử', running: 'Đang thử' }[state];
    line.append(mark, text);
    return line;
  }));
}
function setReveal(input, isShown) {
  input.type = isShown ? 'text' : 'password';
  settings.querySelector('[data-reveal="' + input.id + '"]').textContent = isShown ? 'Ẩn' : 'Hiện';
  // A saved value is only borrowed for reading: hiding it empties the field again, unless it was edited.
  if (!isShown && input.borrowed && input.value === input.borrowed) input.value = '';
  if (!isShown) input.borrowed = '';
}
/** Saved secrets are not in this page: ask for one only when the user wants to see it. */
function toggleReveal(input) {
  if (input.type === 'text') { setReveal(input, false); return; }
  if (input.value || !('saved' in input.dataset)) { setReveal(input, true); return; }
  if (!isLive()) { settingsFailed('Trang chưa kết nối với chương trình. Mở lại bằng clt-daily rồi thử lại.'); return; }
  if (settingsRequest && settingsRequest.action !== 'reveal') return;
  settingsRequest = { action: 'reveal', keys: [...(settingsRequest?.keys ?? []), input.id] };
}
function lockSettings(isLocked) {
  clearTimeout(settingsTimer);
  settingsButtons.forEach((button) => { button.disabled = isLocked; });
}
const settingsFailed = (text) => { lockSettings(false); showResults([{ name: 'Cài đặt', state: 'failed', text }]); };
function takeSettingsRequest() {
  const request = settingsRequest;
  settingsRequest = null;
  return request;
}
// .env was edited elsewhere. Fields the user is changing here are left alone.
function updateSettings(fields) {
  for (const [key, { value, isSet, folder }] of Object.entries(fields)) {
    const input = document.getElementById(key);
    input.required = !isSet;
    if (input === fileInput) {
      settings.querySelector('.file-box').dataset.current = value;
      settings.querySelector('.file-box').dataset.folder = folder ?? '';
      showFile();
    } else if (input.type === 'select-one') {
      const before = [...input.options].find((option) => option.defaultSelected)?.value;
      const isUntouched = input.value === before;
      [...input.options].forEach((option) => { option.defaultSelected = option.value === value; });
      if (isUntouched) input.value = value;
    } else if (input.closest('.secret')) {
      input.placeholder = isSet ? 'Đã lưu' : '';
      input.toggleAttribute('data-saved', isSet);
      // Shown right now: hide it, so the next look reads the new value.
      if (input.borrowed && input.value === input.borrowed) setReveal(input, false);
    } else {
      const isUntouched = input.value === input.defaultValue;
      input.defaultValue = value;
      if (isUntouched) input.value = value;
    }
  }
}
// Called by lib/live.mjs with progress, and once with the outcome.
function onSettings({ results, error, isDone, isSaved, revealed }) {
  if (revealed) {
    for (const [key, value] of Object.entries(revealed)) {
      const input = document.getElementById(key);
      if (!settings.open || input.value) continue;
      input.value = value;
      input.borrowed = value;
      setReveal(input, true);
    }
    return;
  }
  if (error) { settingsFailed(error); return; }
  if (isSaved) {
    sessionStorage.setItem('settings-saved', 'yes');
    location.reload();
    return;
  }
  showResults(results);
  if (isDone) lockSettings(false);
}
async function sendSettings(action) {
  let firstInvalid;
  for (const input of settingsForm.querySelectorAll('input, select')) {
    const isInvalid = input.required && !input.value.trim();
    input.setAttribute('aria-invalid', String(isInvalid));
    if (isInvalid) firstInvalid ??= input;
  }
  if (firstInvalid) {
    firstInvalid.focus();
    settingsFailed('Nhập các ô còn trống có viền đỏ.');
    return;
  }
  if (!isLive()) {
    settingsFailed('Trang chưa kết nối với chương trình. Mở lại bằng clt-daily rồi thử lại.');
    return;
  }
  lockSettings(true);
  const values = {};
  let file = null;
  for (const [key, value] of new FormData(settingsForm)) {
    if (typeof value === 'string') values[key] = value;
    else if (value.size > 1000000) { settingsFailed('File VPN quá lớn, không đúng file.'); return; }
    else if (value.name) file = { name: value.name, text: await value.text() };
  }
  settingsRequest = { action, values, file };
  settingsTimer = setTimeout(() => settingsFailed('Chưa thấy kết quả. Mở lại bằng clt-daily rồi thử lại.'), 180000);
}
settingsForm.addEventListener('submit', (event) => { event.preventDefault(); sendSettings('save'); });
settingsForm.addEventListener('input', (event) => event.target.removeAttribute('aria-invalid'));
settings.addEventListener('click', (event) => {
  const { settings: action, reveal } = event.target.dataset;
  if (action === 'close') settings.close();
  if (action === 'test') sendSettings('test');
  if (reveal) toggleReveal(document.getElementById(reveal));
});
// Typed secrets do not stay behind in a closed popup.
settings.addEventListener('close', () => { 
  settingsForm.reset();
  showFile();
  settingsForm.querySelectorAll('.secret input').forEach((input) => setReveal(input, false));
  if (isReloadDue) reload();
});
// The header is replaced while live, so listen on the document. Without settings, every action opens the popup instead.
const needsSettings = settings.dataset.missing !== '0';
document.addEventListener('click', (event) => {
  if (event.target.closest('.settings-open')) showSettings();
  else if (needsSettings && event.target.closest('a.button')) {
    event.preventDefault();
    event.stopPropagation();
    showSettings();
  }
}, true);
if (needsSettings) showSettings();
if (sessionStorage.getItem('settings-saved')) {
  sessionStorage.removeItem('settings-saved');
  setProgress('Đã lưu cài đặt.');
}`;
