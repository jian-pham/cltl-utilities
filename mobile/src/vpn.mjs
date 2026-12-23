// The VPN profile with the credentials inside, and what the status messages of "OpenVPN for Android" mean.

/** The profile with user and password in it. A rejected password is not sent again. */
export function withCredentials(profile, username, password) {
  const lines = [];
  let block = null;
  for (const line of profile.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const tag = line.trim().match(/^<(\/?)([\w-]+)>$/);
    if (!block && tag && !tag[1]) block = tag[2];
    const isReplaced = block ? block === 'auth-user-pass' : /^\s*(auth-user-pass|auth-retry)\b/.test(line);
    if (!isReplaced) lines.push(line);
    if (tag?.[1] && tag[2] === block) block = null;
  }
  return [...lines, 'auth-retry none', '<auth-user-pass>', username, password, '</auth-user-pass>', ''].join('\n');
}

/** Reads status levels one by one: 'connected', 'rejected', 'stopped', or null to keep waiting. */
export function vpnWatcher() {
  let isStarted = false;
  return (level) => {
    if (/^LEVEL_(START|CONNECTING)/.test(level)) isStarted = true;
    // The first message is the state left by the previous connection.
    if (!isStarted) return null;
    return { LEVEL_CONNECTED: 'connected', LEVEL_AUTH_FAILED: 'rejected', LEVEL_NOTCONNECTED: 'stopped' }[level] ?? null;
  };
}
