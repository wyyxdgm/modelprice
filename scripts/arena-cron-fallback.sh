#!/usr/bin/env bash
# arena-cron-fallback.sh — WSL 每日兜底刷新（crontab 11:17 调用）
# 双机分工: Mac launchd 09:19 主跑(browse 桥); 本脚本 11:17 兜底 —— 当日已有「data: 榜单刷新」commit 则跳过,
# 否则 win-chrome proxy 桥抓取 + 全管线(--from-scrape)。每天实际只跑一方, arena 请求频率不叠加。
# 失败 → ao notify 双通道(damo 只在两台都失败时被吵)。
set -u
export PATH="/home/damo/.nvm/versions/node/v24.13.1/bin:$PATH"
REPO=/home/damo/workspace/modelprice
AO=/home/damo/workspace/agent-orchestrator/scripts/ao
LOG_DIR=$REPO/scripts/.cache/cron-arena
mkdir -p "$LOG_DIR"
LOG="$LOG_DIR/cron-$(date +%F).log"
cd "$REPO" || exit 1

echo "=== arena-cron-fallback $(date) ===" >> "$LOG"
git pull --ff-only -q 2>>"$LOG" || true

TODAY=$(date +%F)
if git log --oneline --since="$TODAY 00:00" --grep="data: 榜单刷新" 2>>"$LOG" | grep -q .; then
  echo "今日已刷新（Mac 主跑成功）→ 跳过" >> "$LOG"
  exit 0
fi
echo "今日无刷新 commit → WSL 兜底跑" >> "$LOG"

notify_fail() {
  bash "$AO" notify --channel both \
    --subject "modelprice WSL 兜底刷新失败" \
    --body "WSL 兜底刷新失败($1)。Mac 也未成功 → 今日数据缺。人工: cd $REPO && bash scripts/arena-scrape-win.sh && bash scripts/refresh-data.sh --from-scrape" \
    --message "modelprice 数据两台机器都没刷成($1), 今日榜单数据缺。日志 WSL $LOG" >/dev/null 2>&1 || true
}

if ! bash scripts/arena-scrape-win.sh >> "$LOG" 2>&1; then notify_fail "抓取段"; exit 1; fi
if ! bash scripts/refresh-data.sh --from-scrape >> "$LOG" 2>&1; then notify_fail "处理段"; exit 1; fi
echo "🎉 兜底刷新成功 $(date)" >> "$LOG"
