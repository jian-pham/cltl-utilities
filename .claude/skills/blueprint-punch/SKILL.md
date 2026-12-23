---
name: blueprint-punch
description: Punch in or out on Blueprint, or show today's attendance times. Use when the user asks to check in, check out, punch, or see today's punch times ("chấm công", "check in", "check out"). Needs a Blueprint session from blueprint-login.
---

# Blueprint punch

```bash
node "${CLAUDE_SKILL_DIR}/scripts/punch.mjs" status
node "${CLAUDE_SKILL_DIR}/scripts/punch.mjs" in
node "${CLAUDE_SKILL_DIR}/scripts/punch.mjs" out
```

A punch is a real attendance record and cannot be undone here.

- Run `in` or `out` only when the user asks for that punch now. To check that things work, use `status`.
- If the user says only "punch" or "chấm công", run `status` first. With no in time, use `in`.
  With an in time, ask whether they want to punch out.
- Exit code 2 means there is no valid session: run the `blueprint-login` skill, then repeat the command once.
- Exit code 3 means a safety check stopped it and nothing was sent. Tell the user why.
- If the result is unknown, run `status` before anything else. Never send the punch twice.
- If the server rejects the punch, report its message as is. Do not look for a way around it.
- For an HTML page and a daily log as well, run `node clv.mjs status` from the project root.
- Finish by telling the user the in and out times the script printed.
