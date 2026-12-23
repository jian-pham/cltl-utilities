---
name: blueprint-login
description: Log in to Blueprint (blueprint.cyberlogitec.com.vn) with password and 2FA, and save the session. Use when the user asks to log in to Blueprint, or when another skill reports that the Blueprint session is missing or expired. Does not open the VPN and does not punch.
---

# Blueprint login

```bash
node "${CLAUDE_SKILL_DIR}/scripts/login.mjs"
```

- Reuses the saved session when it is still valid. Add `--force` to log in again from scratch.
- The session is stored in `.state/blueprint-session.json`. Treat it like a password.
- On a connection error, the network or VPN may be down: tell the user, and offer `vpn-connect`.
- If the password or OTP is rejected, report it and stop. Do not retry: the account can be locked.
  A rejected OTP usually means the computer clock is wrong.
- Never print values from `.env` or the session file.
