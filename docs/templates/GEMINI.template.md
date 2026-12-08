# Home Assistant AI Operations Registry & Rules (Template)

Copy this file to your Home Assistant `/config` directory as `GEMINI.md` and customize it for your environment. AI coding agents load it automatically at session start so pinned decisions and safety rules are never forgotten.

## 1. Core Guardrails
- **Never call `ha_restart`** without explicit homeowner approval in the active conversation.
- **Never edit `.storage/*` files directly** — always use Home Assistant UI/APIs or `ha-mcp` tools.
- **HA 2026.12+ YAML Conventions:** Use plural keys (`triggers:`, `conditions:`, `actions:`), `action:` (never `service:`), explicit `target:`, and `continue_on_error: true` on non-critical notification steps.
- **Validate every change:** Run `ha_get_system_health(include="config_check,repairs")` and reload only affected domains (`automation`, `script`, `template`) after YAML edits.

## 2. Pinned Decisions & "Do Not Touch"
- **Protected Routines (WAF):**
  - Example: `script.morning_routine` — Do NOT adjust timing delays without explicit request.
- **Pinned Integrations / Versions:**
  - Example: Keep `custom_integration_x` pinned at `vX.Y.Z` until upstream login bug is resolved.
- **Hybrid Cloud vs. Local Splits:**
  - Document which devices intentionally stay on local integrations vs. cloud integrations (e.g., locks or valves requiring cloud API features).
- **AI Model & Fallback Stack:**
  - **Primary (Vision / Voice):** e.g., `ai_task.google_ai_task` (`gemini-2.5-flash`, `thinking_budget: 0`)
  - **Fallback (Briefings / Vision `.jpg`):** e.g., `ai_task.openai_ai_task` (`gpt-6-luna`)
  - **Offline Fallback:** Always keep a Jinja or `unverified` fail-open path so alerts never drop.
- **Telegram Ops Bot (`@your_bot_handle`):**
  - Configured in `polling` mode with `parse_mode: html`.
  - Notify entity: `notify.your_telegram_user`.

## 3. Local Patches to Watch on Updates
- List any custom component or blueprint fixes here so scheduled update audits remind you to re-verify them after upgrading.

## 4. Active Roadmap & Todo Backlog
### Active / Near-Term
1. Review scheduled Watchdog and Critical Logs & Updates Brief outputs after a few cycles.

### Future / Backlog
1. Document multi-hour migrations or hardware upgrades you want to plan later.

## 5. Maintenance Protocol
- Update entries in place rather than appending long logs so this file stays concise (<150 lines) and fast to load.
- Optional public repo reminder: `https://github.com/YOUR_ORG/YOUR_HA_REPO`
