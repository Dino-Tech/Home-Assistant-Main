<#
  Sanitized Starter Template — 60-Second Zero-LLM Instant Telegram Approval Watcher
  Runs on a 1-minute local cron (`* * * * *`) with ZERO LLM tokens while idle and ZERO open inbound firewall ports.

  Prerequisites:
    1. Create two Input Text helpers in Home Assistant (max length: 255):
       - input_text.ha_brief_approval_status
       - input_text.ha_brief_pending_action
    2. Configure your Home Assistant Long-Lived Access Token via environment variable `HA_LLAT`
       or load it from your local secrets store at runtime (NEVER hardcode tokens in scripts).
    3. Test safely before enabling:
       powershell -NoProfile -ExecutionPolicy Bypass -File .\telegram_approval_watcher.ps1 -DryRun
#>
param(
  [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
$utf8NoBom = [System.Text.UTF8Encoding]::new($false)

# Replace with your local Home Assistant URL and Antigravity CLI path
$haBaseUrl = 'http://YOUR_HA_IP:8123'
$notifyTarget = 'notify.your_telegram_user'
$agyExe = 'C:\path\to\agy.exe'

# 1. Load token from environment or local config (never hardcode or print)
$token = $env:HA_LLAT
if ([string]::IsNullOrWhiteSpace($token)) { exit 0 }

$headers = @{
  Authorization = "Bearer $token"
}

# 2. Poll Home Assistant state over local LAN
try {
  $statusResp = Invoke-RestMethod -Uri "$haBaseUrl/api/states/input_text.ha_brief_approval_status" -Headers $headers -TimeoutSec 5
  $pendingResp = Invoke-RestMethod -Uri "$haBaseUrl/api/states/input_text.ha_brief_pending_action" -Headers $headers -TimeoutSec 5
} catch {
  exit 0
}

$status = ([string]$statusResp.state).Trim()
$pending = ([string]$pendingResp.state).Trim()

# 3. Exit silently with zero LLM usage unless status begins with 'approved' and pending has a real target
if ($status -notmatch '(?i)^approved\b') { exit 0 }
if ([string]::IsNullOrWhiteSpace($pending) -or $pending -in @('none', 'unknown', 'unavailable')) { exit 0 }

# 4. Local dedup guard prevents duplicate launches for the same approval timestamp
$dataDir = if (-not [string]::IsNullOrWhiteSpace($env:ANTIGRAVITY_EXECUTABLE_DATA_DIR)) {
  $env:ANTIGRAVITY_EXECUTABLE_DATA_DIR
} else {
  Join-Path $PSScriptRoot 'data'
}
if (-not (Test-Path $dataDir)) {
  New-Item -ItemType Directory -Path $dataDir -Force | Out-Null
}
$dedupFile = Join-Path $dataDir 'last_triggered.txt'
if (Test-Path $dedupFile) {
  $prevStatus = ([System.IO.File]::ReadAllText($dedupFile, $utf8NoBom)).Trim()
  if ($prevStatus -eq $status) { exit 0 }
}

# 5. Scoped prompt enforces strict guardrails before applying the approved action
$prompt = @"
Execute ONLY the Telegram-approved Home Assistant action.
Step 1: Verify live state via ha_get_state on ['input_text.ha_brief_approval_status', 'input_text.ha_brief_pending_action'].
Step 2: Apply ONLY the approved safe target ($pending): zero-restart frontend cards or safe non-breaking app updates (with backup).
Guardrails: NEVER install HA Core or OS updates, NEVER call ha_restart, NEVER edit .storage/* files, and skip any pinned integrations listed in GEMINI.md.
Step 3: Verify config_check and active repairs are clean, set input_text.ha_brief_approval_status to 'completed <MM/dd hh:mm tt>' and input_text.ha_brief_pending_action to 'none', and send a concise HTML Telegram receipt to $notifyTarget.
"@

# 6. Safe dry-run verification without modifying HA or invoking the agent
if ($DryRun) {
  Write-Output "DRY_RUN: Detected approved action | status=$status | pending=$pending"
  exit 0
}

# 7. Atomically claim the job FIRST so neither the next 60s tick nor scheduled briefs double-fire
[System.IO.File]::WriteAllText($dedupFile, $status, $utf8NoBom)

$runningVal = "running $(Get-Date -Format 'MM/dd hh:mm tt') | $pending"
if ($runningVal.Length -gt 250) { $runningVal = $runningVal.Substring(0, 250) }

$claimBody = @{
  entity_id = 'input_text.ha_brief_approval_status'
  value     = $runningVal
} | ConvertTo-Json -Compress

try {
  Invoke-RestMethod -Uri "$haBaseUrl/api/services/input_text/set_value" -Method Post -Headers $headers -ContentType 'application/json' -Body $claimBody -TimeoutSec 5 | Out-Null
} catch {
  # Local dedup file already prevents duplicate launches
}

& $agyExe agentapi new-conversation --title="Telegram Approved Action" -- $prompt | Out-Null
if ($LASTEXITCODE -ne 0) {
  $failBody = @{
    entity_id = 'input_text.ha_brief_approval_status'
    value     = "failed_trigger $(Get-Date -Format 'MM/dd hh:mm tt')"
  } | ConvertTo-Json -Compress
  try {
    Invoke-RestMethod -Uri "$haBaseUrl/api/services/input_text/set_value" -Method Post -Headers $headers -ContentType 'application/json' -Body $failBody -TimeoutSec 5 | Out-Null
    $warnBody = @{
      entity_id = $notifyTarget
      message   = "⚠️ <b>Telegram Approval Trigger Failed</b>`nCould not launch local run for <code>$pending</code> (exit code $LASTEXITCODE)."
    } | ConvertTo-Json -Compress
    Invoke-RestMethod -Uri "$haBaseUrl/api/services/notify/send_message" -Method Post -Headers $headers -ContentType 'application/json' -Body $warnBody -TimeoutSec 5 | Out-Null
  } catch {
    # Ignore secondary notification error
  }
}
