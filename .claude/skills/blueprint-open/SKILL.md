---
name: blueprint-open
description: Open the Blueprint attendance page (UI_TAT_028) in a browser window that is already logged in. Use when the user asks to open or go to Blueprint ("mở blueprint", "vào blueprint"). Needs a Blueprint session from blueprint-login. Does not punch.
---

# Blueprint open

```bash
node "${CLAUDE_SKILL_DIR}/scripts/open.mjs"
```

- Needs a session: run `blueprint-login` first. If the VPN is needed and down, run `vpn-connect` before that.
- Opens the default browser (Edge, Chrome, Brave or Vivaldi; otherwise Chrome or Edge) with its own profile in `.state/`, so the user's own profile is not touched.
- Exit code 2 means the session is missing or no longer valid: run `blueprint-login` with `--force`, then repeat once.
- Uses a new tab in the same window as the `clv` report.
- Only opens the page. Never click the punch button for the user; use `blueprint-punch` when they ask.
