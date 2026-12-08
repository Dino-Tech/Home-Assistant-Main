<div align="center">
  <p>
    <a href="../README.md"><img src="../screenshots_tablet/btn_back_to_readme.svg" alt="Back to README" height="34"/></a>
    <a href="#lane-1"><img src="https://img.shields.io/badge/01_SAFE_AI_LOOP-0a0d24?style=for-the-badge&color=0a0d24&labelColor=00f0ff" alt="Safe AI Engineering Loop"/></a>
    <a href="#lane-2"><img src="https://img.shields.io/badge/02_TELEGRAM_OPS-0a0d24?style=for-the-badge&color=0a0d24&labelColor=d946ef" alt="Telegram Ops Loop"/></a>
    <a href="#lane-3"><img src="https://img.shields.io/badge/03_FAIL_OPEN_AI-0a0d24?style=for-the-badge&color=0a0d24&labelColor=00ffaa" alt="Fail-Open AI"/></a>
    <a href="#setup-guide"><img src="https://img.shields.io/badge/04_STARTER_TEMPLATES-0a0d24?style=for-the-badge&color=0a0d24&labelColor=f59e0b" alt="Starter Templates"/></a>
  </p>

  <h1>AI Operations Workflow &amp; Resilient Smart-Home Architecture</h1>
  <p>
    <strong>Dino Tech Smart Home &bull; Home Assistant 2026.12+ &bull; Live <code>ha-mcp</code> &bull; Scheduled Telegram Ops</strong><br>
    <sub>How an AI operations assistant safely maintains a 3,200+ entity production Home Assistant instance with strict safety gates, unattended scheduled health briefs, and multi-provider failover.</sub>
  </p>

  <img src="../screenshots_tablet/ai_workflow_neon.svg" alt="Dino Tech Smart Home — AI Operations &amp; Resilient Architecture" width="100%">
</div>

<hr>

<h2 id="lane-1">1. Safe AI Engineering Loop (Guardrails &amp; Live <code>ha-mcp</code>)</h2>

AI coding assistants work best against live Home Assistant configurations when they operate under **explicit persistent memory** and **hard validation gates** rather than guessing entity names or editing files blindly.

- **Persistent Operations Registry (`GEMINI.md`):** Automatically loaded in every session (IDE, Desktop, Mobile, or Scheduled runs). Stores pinned model choices, hardware quirks, local component patches to watch during updates, and "Do Not Touch" scripts/integrations so hard-won decisions are never forgotten across sessions.
- **9-Point Pre-Flight Audit (`AGENT_INSTRUCTIONS.md`):** Before applying YAML edits, the agent verifies target file format (list vs. dictionary), Home Assistant `2026.12+` plural syntax (`triggers:`, `conditions:`, `actions:`, `action:`, `target:`), `continue_on_error: true` on non-critical steps, zero secret leaks, and backup status.
- **WAF Safety Shield:** Household-critical automations (alarm arming/disarming, morning/bedtime routines, bathroom motion lighting) are explicitly flagged so they cannot be altered without homeowner sign-off.
- **Live Validation & Zero Blind Restarts:** Edits go through Home Assistant APIs (`ha-mcp`) — never direct `.storage/*` file edits — followed by `ha_get_system_health(include="config_check,repairs")` and targeted domain reloads (`automation`, `script`, `template`). Restarts require explicit homeowner approval.

<p align="center">
  <img src="../screenshots_tablet/workflow_lane1_engineering.svg" alt="Lane 01 — Safe AI Engineering Loop &amp; Live ha-mcp Validation" width="100%">
</p>

<hr>

<h2 id="lane-2">2. Away-From-Keyboard Ops &amp; Telegram Approval Loop</h2>

Instead of sitting at a desk clicking prompts for routine maintenance, a **3-part ops suite** runs automatically on the local host and communicates through **Telegram Bot (`polling` mode + HTML formatting + inline buttons)** backed by Home Assistant helpers:

- **7:00 AM Daily — HA Health &amp; Log Watchdog:** Checks `config_check`, Repairs, error logs, offline devices, and entity anomalies; alerts immediately on Telegram only if action or attention is needed.
- **8:30 AM &amp; 8:30 PM Twice Daily — Critical Logs &amp; Updates Brief:** Audits recent warnings/errors plus pending HA Core, App/Add-on, and HACS updates **for breaking changes first**, categorizes safe updates vs. pinned/risky ones, queues any safe action in `input_text.ha_brief_pending_action`, and sends a concise Telegram brief with one-tap inline buttons:
  - **`Acknowledge` (`/brief_ack`)** — Clears the brief cleanly.
  - **`Approve Safe Updates` (`/brief_proceed`)** — Marks safe pending actions `approved` in Home Assistant for immediate pickup.
  - **`Hold / Ask Later` (`/brief_hold`)** — Leaves everything untouched.
  - **`/status` Command** — On-demand live snapshot of Alarmo, locks, garage, main water valve, active leak sensors, pending updates, and queue state.
- **Every 60 Seconds (Zero LLM When Idle) — Instant Telegram Approval Watcher:** Polls `input_text.ha_brief_approval_status` over local LAN (`zero` open inbound firewall ports, `zero` LLM tokens when nothing is approved). As soon as you tap **Approve Safe Updates**, it writes an atomic `running ...` lock + local dedup entry, launches a scoped non-destructive run (limited to 7 read/update/notify `ha-mcp` tools), verifies `config_check` &amp; repairs, resets the helpers, and sends your Telegram completion receipt *(with automatic fallback to the 8:30 AM/PM brief)*.

<p align="center">
  <img src="../screenshots_tablet/workflow_lane2_telegram.svg" alt="Lane 02 — Away-From-Keyboard Scheduled Ops &amp; Telegram Approval Sequence" width="100%">
</p>

<hr>

<h2 id="lane-3">3. 3-Tier Fail-Open AI Stack &amp; Dual-Channel Safety Alerts</h2>

Security notifications and daily voice/TTS briefings should **never fail silently** because a single AI provider has a transient timeout or HTTP 503. Every AI pipeline uses **cross-provider failover** paired with an offline/fail-open safety net:

- **Motion Camera Triage (All 5 Exterior Zones + `script.analyze_motion_clip`):** Snapshot taken (`1s` buffer after capture so disk write completes) &rarr; **Tier 1:** `ai_task.google_ai_task` (`Gemini 2.5 Flash`, `thinking_budget: 0`) &rarr; **Tier 2:** `ai_task.openai_ai_task` (`GPT-6 Luna` `.jpg` fallback) &rarr; **Tier 3 Fail-Open:** Publishes an `unverified` motion alert and raw snapshot so real movement is never dropped.
- **Voice Search &amp; Daily/Bedtime TTS Briefings:** `GPT-6 Luna` (`reasoning_effort: none`) &harr; `Gemini 2.5 Flash` &rarr; offline Jinja/plain-text fallback.
- **Dual-Channel Critical Safety Redundancy:** Water leaks, HVAC pan leaks, smoke/CO/heat alarms, utility voltage/grid-hazard events, and triggered Alarmo alerts dispatch non-blocking notifications (`continue_on_error: true`) simultaneously to **Companion App mobile push** and **Telegram**.

<p align="center">
  <img src="../screenshots_tablet/workflow_lane3_failopen.svg" alt="Lane 03 — 3-Tier Fail-Open AI Pipelines &amp; Dual-Channel Safety Alerts" width="100%">
</p>

<hr>

<h2 id="setup-guide">4. How to Set This Up in Your Own Home Assistant</h2>

Everything required to adapt this pattern for your own smart home is included as sanitized templates inside [`docs/templates/`](templates/):

1. **Create your persistent rules file (`GEMINI.md`):** Start from [`GEMINI.template.md`](templates/GEMINI.template.md) in your Home Assistant config root so your AI assistant remembers pinned models, local quirks, and safety boundaries across every session.
2. **Connect `ha-mcp` for live inspection & validation:** Configure [Home Assistant MCP (`ha-mcp`)](https://github.com/homeassistant-ai/ha-mcp) in your AI IDE/agent so proposed YAML changes are checked against real entity states, validated with `config_check`, and domain-reloaded safely.
3. **Add Telegram Bot (`polling`) + Callback Automation:** Set up the official HA Telegram Bot integration in **polling** mode with `parse_mode: html`, create two `input_text` helpers (`ha_brief_approval_status` and `ha_brief_pending_action`, max length `255`), and import [`telegram_agent_callbacks.template.yaml`](templates/telegram_agent_callbacks.template.yaml).
4. **Add 3-Tier Fail-Open AI pipelines:** Configure both Google AI and OpenAI `ai_task` entities in Home Assistant and adapt [`camera_alert_3tier_failopen.template.yaml`](templates/camera_alert_3tier_failopen.template.yaml) so security notifications degrade gracefully instead of dropping on API hiccups.
5. **Schedule your unattended health &amp; update briefs:** Schedule your AI agent to run a morning health check and twice-daily log/update audit that posts HTML summaries with `/brief_ack`, `/brief_proceed`, and `/brief_hold` inline buttons.
6. **Add the 60-second zero-LLM instant approval watcher *(optional)*:** Adapt [`telegram_approval_watcher.template.ps1`](templates/telegram_approval_watcher.template.ps1) on a 1-minute local cron (`-DryRun` included for safe verification) so Telegram approvals execute in ~60 seconds without exposing any inbound ports.

### Included Sanitized Templates

| File | Purpose |
| --- | --- |
| [`docs/templates/GEMINI.template.md`](templates/GEMINI.template.md) | Persistent AI agent operations registry &amp; safety guardrails template |
| [`docs/templates/telegram_agent_callbacks.template.yaml`](templates/telegram_agent_callbacks.template.yaml) | HA `2026.12+` automation handling `/brief_ack`, `/brief_proceed`, `/brief_hold`, and `/status` |
| [`docs/templates/telegram_approval_watcher.template.ps1`](templates/telegram_approval_watcher.template.ps1) | Zero-LLM 60s LAN polling watcher with atomic lock &amp; `-DryRun` verification |
| [`docs/templates/camera_alert_3tier_failopen.template.yaml`](templates/camera_alert_3tier_failopen.template.yaml) | HA `2026.12+` motion alert pattern using Primary AI &rarr; Fallback AI &rarr; Fail-Open alert |
