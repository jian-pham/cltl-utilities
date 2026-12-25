// 2FA keys from other apps: otpauth links, Google Authenticator's export, and the files of Aegis and 2FAS.
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function toBase32(bytes) {
  let text = '';
  let buffer = 0;
  let bits = 0;
  for (const byte of bytes) {
    buffer = ((buffer << 8) | byte) & 0xffff;
    for (bits += 8; bits >= 5; bits -= 5) text += ALPHABET[(buffer >> (bits - 5)) & 31];
  }
  return bits ? text + ALPHABET[(buffer << (5 - bits)) & 31] : text;
}

/** One protobuf message as [field number, number or bytes] pairs. */
function* readMessage(bytes) {
  let at = 0;
  const number = () => {
    let value = 0;
    for (let scale = 1; at < bytes.length; scale *= 128) {
      const byte = bytes[at++];
      value += (byte & 127) * scale;
      if (byte < 128) return value;
    }
    throw new Error('cut off');
  };
  while (at < bytes.length) {
    const tag = number();
    if (tag % 8 === 0) yield [tag >> 3, number()];
    else if (tag % 8 === 2) {
      const length = number();
      if (at + length > bytes.length) throw new Error('cut off');
      yield [tag >> 3, bytes.subarray(at, at += length)];
    } else throw new Error('unknown type');
  }
}

/** Google Authenticator puts up to ten accounts in one QR code. */
function readMigration(link) {
  const data = decodeURIComponent(link.match(/[?&]data=([^&]+)/)[1]).replace(/-/g, '+').replace(/_/g, '/').replace(/ /g, '+');
  const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
  const text = (value) => decodeURIComponent(Array.from(value ?? [], (byte) => `%${byte.toString(16).padStart(2, '0')}`).join(''));
  return [...readMessage(bytes)].filter(([field]) => field === 1).map(([, value]) => {
    const item = Object.fromEntries(readMessage(value));
    // Kinds: 1 is SHA-1, 1 is six digits, 2 is time based. 0 or absent is the default.
    return { secret: toBase32(item[1]), name: text(item[2]), issuer: text(item[3]), isUsable: (item[4] || 1) === 1 && (item[5] || 1) === 1 && (item[6] || 2) === 2 };
  });
}

const isStandard = (algorithm, digits, period) => /^(sha-?1)?$/i.test(algorithm ?? '') && Number(digits ?? 6) === 6 && Number(period ?? 30) === 30;

function readLink(link) {
  const [path, query = ''] = link.split('?');
  const values = Object.fromEntries(query.split('&').map((part) => part.split('=')).map(([key, value = '']) => [key.toLowerCase(), decodeURIComponent(value.replace(/\+/g, ' '))]));
  return {
    secret: values.secret ?? '', name: decodeURIComponent(path.split('/').slice(3).join('/')), issuer: values.issuer ?? '',
    isUsable: /^otpauth:\/\/totp\//i.test(link) && isStandard(values.algorithm, values.digits, values.period),
  };
}

function readJson(text) {
  let json;
  try { json = JSON.parse(text); } catch { return []; }
  if (typeof json?.db === 'string' || (json?.servicesEncrypted && !json.services?.length)) throw new Error('locked');
  const aegis = json?.db?.entries?.map(({ type, name, issuer, info = {} }) => ({
    secret: info.secret, name, issuer, isUsable: type === 'totp' && isStandard(info.algo, info.digits, info.period),
  }));
  const twoFas = Array.isArray(json?.services) ? json.services.map(({ name, secret, otp = {} }) => ({
    secret, name: otp.account, issuer: otp.issuer || name, isUsable: /^totp$/i.test(otp.tokenType ?? 'totp') && isStandard(otp.algorithm, otp.digits, otp.period),
  })) : [];
  return aegis ?? twoFas;
}

/** Every usable key in a text, as { secret, title }. Throws 'locked' for an export with a password. */
export function readOtps(text) {
  // JSON may escape the slashes and the ampersands of a link.
  const links = text.replace(/\\\//g, '/').replace(/\\u0026/gi, '&').match(/otpauth(?:-migration)?:\/\/[^\s"'<>]+/gi) ?? [];
  const found = links.flatMap((link) => {
    try {
      return /^otpauth-migration/i.test(link) ? readMigration(link) : [readLink(link)];
    } catch { return []; }
  });
  const items = (found.length ? found : readJson(text)).filter(({ secret, isUsable }) => isUsable && secret);
  return mergeOtps(items.map(({ secret, name, issuer }) => {
    // Links repeat the issuer in the name: "Issuer:account".
    const account = (name ?? '').replace(/^[^:]*:\s*/, '');
    return { secret: secret.toUpperCase().replace(/[\s=-]/g, ''), title: [issuer || (name?.includes(':') ? name.split(':')[0] : ''), account].filter(Boolean).join(' – ') || 'Không tên' };
  }));
}

export const mergeOtps = (...lists) => [...new Map(lists.flat().map((item) => [item.secret, item])).values()];

/** The key in a pasted link. Anything else stays as it is. */
export function secretOf(text) {
  if (!/^\s*otpauth/i.test(text)) return text;
  const items = readOtps(text);
  return items.length === 1 ? items[0].secret : text;
}

const HINTS = { VPN_TOTP_SECRET: /vpn/i, BLUEPRINT_TOTP_SECRET: /blueprint|keycloak|cyberlogitec/i };
/** Which key belongs where, told by its name, and only when there is no doubt: { setting: secret }. */
export function guessOtps(items) {
  const isVpn = ({ title }) => HINTS.VPN_TOTP_SECRET.test(title);
  const matches = { VPN_TOTP_SECRET: items.filter(isVpn), BLUEPRINT_TOTP_SECRET: items.filter((item) => !isVpn(item) && HINTS.BLUEPRINT_TOTP_SECRET.test(item.title)) };
  return Object.fromEntries(Object.entries(matches).filter(([, list]) => list.length === 1).map(([key, [item]]) => [key, item.secret]));
}
/** Those that look like the company's first. */
export const sortOtps = (items) => {
  const rank = ({ title }) => (Object.values(HINTS).some((hint) => hint.test(title)) ? 0 : 1);
  return [...items].sort((a, b) => rank(a) - rank(b));
};
/**
 * Puts new 2FA keys where they belong. The newest always wins. With `wanted` only that setting changes.
 * `lists` holds, for each setting, the keys to choose from; it is empty where there is nothing to choose.
 */
export function placeOtps({ values, lists = {}, items, wanted }) {
  const next = { values: { ...values }, lists: { ...lists } };
  if (!items.length) return next;
  const guesses = guessOtps(items);
  for (const key of wanted ? [wanted] : Object.keys(HINTS)) {
    const secret = wanted && items.length === 1 ? items[0].secret : guesses[key];
    if (secret) next.values[key] = secret;
    next.lists[key] = secret && items.length === 1 ? [] : sortOtps(items);
  }
  return next;
}
