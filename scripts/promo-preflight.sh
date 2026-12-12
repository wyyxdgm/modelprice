#!/usr/bin/env bash
# promo-preflight.sh — 发帖前预检：确保发帖用的 Chrome 实例在跑
# 2026-12-12 v2：靶子从 WSL headless 9336 换成 win-chrome proxy 实例（Windows Chrome 9224，
# 登录态在 Windows %TEMP%\chrome-win-proxy）。12-03 全败根因 = 9336 未起（D+7 复盘 7c67dbd1）。
# 本脚本在发帖 crontab 前 10 分钟跑（one-shot marker 自删由 crontab 行自己管）。
set -u
SK=/home/damo/.agent-orchestrator/claude-config/skills/win-chrome/bin
PS=/mnt/c/Windows/System32/windowsPowerShell/v1.0/powershell.exe
LOG_DIR=/home/damo/workspace/modelprice/scripts/.cache/promo-results
mkdir -p "$LOG_DIR"
LOG="$LOG_DIR/preflight.log"
echo "=== preflight $(date) ===" >> "$LOG"

probe() {
  "$PS" -NoProfile -Command "try { (Invoke-RestMethod -Uri 'http://127.0.0.1:9224/json/version' -TimeoutSec 8).Browser } catch { '' }" 2>/dev/null
}

if [ -n "$(probe)" ]; then
  echo "win-chrome proxy 9224 已在线，跳过" >> "$LOG"; exit 0
fi

bash "$SK/win-chrome.sh" proxy start >> "$LOG" 2>&1
sleep 5

if [ -n "$(probe)" ]; then
  echo "win-chrome proxy 9224 已拉起" >> "$LOG"; exit 0
fi
echo "❌ 9224 拉起失败，发帖大概率 chrome-unavailable（看上方日志）" >> "$LOG"
exit 1
