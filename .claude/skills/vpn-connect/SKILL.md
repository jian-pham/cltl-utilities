---
name: vpn-connect
description: Connect, disconnect or check the company VPN (OpenVPN Connect). Use when the user asks to open, turn on, turn off or check the VPN ("mở vpn", "bật vpn", "tắt vpn"). Does not log in to Blueprint and does not punch.
---

# VPN connect

```bash
node "${CLAUDE_SKILL_DIR}/scripts/vpn.mjs" status
node "${CLAUDE_SKILL_DIR}/scripts/vpn.mjs" connect
node "${CLAUDE_SKILL_DIR}/scripts/vpn.mjs" disconnect
```

- `connect` does nothing when the VPN is already up. Otherwise it generates the OTP, imports a
  profile named `cltl-utilities-vpn` with it, and connects. It never touches other profiles.
- Run `disconnect` only when the user asks: all traffic goes through this VPN, so other work may drop.
- If the server rejects the login, report it and stop. Do not retry: the account can be locked.
  The usual cause is `VPN_PASSWORD_MODE` in `.env` (`password+otp`, `otp` or `password`).
- Never print values from `.env`.
