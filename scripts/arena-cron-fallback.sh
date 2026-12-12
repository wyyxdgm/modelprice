#!/usr/bin/env bash
# arena-cron-fallback.sh — WSL 每日 arena 全量刷新（crontab 09:17 调用, 2026-12-12 起 WSL 主责）
# 平台: Mac launchd(app.damolabs.modelprice-refresh.plist)已于 2026-12-12 卸载, WSL cron 全责接管。
#       抓取走 win-chrome proxy 实例(Windows Chrome 9224, tbaaa 主力号)——WSL profile-arena 是超额号, arena 红线禁用。
# 防重: 当日已有「data: 榜单刷新」commit 则跳过(手动跑过/重跑保护)。
# 失败 → ao notify 双通道。exit 2(价格跳变)→ 自动派「价格核对」task 给 WSL 13000 的 modelprice 户口。
set -u
export PATH="/home/damo/.nvm/versions/node/v24.13.1/bin:$PATH"
REPO=/home/damo/workspace/modelprice
AO=/home/damo/workspace/agent-orchestrator/scripts/ao
export AO_BASE_URL=http://localhost:13000
export FEISHU_SHEET_URL="https://my.feishu.cn/wiki/L9WPwawaiiRWX0kwJXzc9xGKnsg"
export FEISHU_SHEET_NAME="modelprice"
LOG_DIR=$REPO/scripts/.cache/cron-arena
mkdir -p "$LOG_DIR"
LOG="$LOG_DIR/cron-$(date +%F).log"
cd "$REPO" || exit 1

echo "=== arena-cron $(date) ===" >> "$LOG"
git pull --rebase -q 2>>"$LOG" || true

TODAY=$(date +%F)
if git log --oneline --since="$TODAY 00:00" --grep="data: 榜单刷新" 2>>"$LOG" | grep -q .; then
  echo "今日已刷新 → 跳过" >> "$LOG"
  exit 0
fi
echo "今日无刷新 commit → 跑" >> "$LOG"

notify_fail() {
  bash "$AO" notify --channel both \
    --subject "modelprice 每日刷新失败" \
    --body "WSL 每日刷新失败($1) → 今日数据缺。人工: cd $REPO && bash scripts/arena-scrape-win.sh && bash scripts/refresh-data.sh --from-scrape" \
    --message "modelprice 每日刷新失败($1), 今日榜单数据缺。日志 WSL $LOG" >/dev/null 2>&1 || true
}

if ! bash scripts/arena-scrape-win.sh >> "$LOG" 2>&1; then notify_fail "抓取段"; exit 1; fi
bash scripts/refresh-data.sh --from-scrape >> "$LOG" 2>&1
code=$?
echo "=== refresh exit=$code $(date)" >> "$LOG"
if [ "$code" -eq 2 ]; then
  echo "=== auto-dispatch price review" >> "$LOG"
  bash scripts/dispatch-price-review.sh >> "$LOG" 2>&1 || echo "⚠️ auto-dispatch 失败（平台不可达/token 失效?）— 请人工派核对 task" >> "$LOG" 2>&1
elif [ "$code" -ne 0 ]; then
  notify_fail "处理段 exit=$code"
  exit 1
fi
echo "🎉 每日刷新成功 $(date)" >> "$LOG"
