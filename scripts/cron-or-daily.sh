#!/usr/bin/env bash
# cron-or-daily.sh — OpenRouter 价格快照每日任务（Mac launchd 入口 + WSL cron 入口, 双平台共用）。
# 为什么单独一个 job：OR API 公开免 key 无 CF，每日抓零成本；arena 全量 refresh 要过
# Cloudflare + 限流间隔。历史曲线密度 = OR 日级 + arena 日级（damo 2026-11-24 拍板, 2026-12-12 起 arena 也日刷）。
# 链路: fetch_openrouter.py → git commit 快照 → build_history.py → rsync 单文件上线
# 平台: 2026-12-12 Mac→WSL 迁移 —— WSL crontab 47 8 * * * 跑本脚本; Mac launchd 已卸载(plist 保留文件作回滚参考)
# Mac 回滚: launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/app.damolabs.modelprice-or-daily.plist
export PATH="$HOME/.nvm/versions/node/v24.20.0/bin:$HOME/.nvm/versions/node/v24.13.1/bin:/usr/local/bin:/usr/bin:/bin:/opt/homebrew/bin:$PATH"
DIR="$(cd "$(dirname "$0")/.." && pwd)"
if [ -d "$HOME/Library/Logs" ]; then LOG="$HOME/Library/Logs/modelprice-or-daily.log"; else LOG="$DIR/scripts/.cache/cron-arena/or-daily.log"; fi
mkdir -p "$(dirname "$LOG")"

{
  echo "=== $(date '+%F %T') or-daily start"
  cd "$DIR"
  if python3 scripts/fetch_openrouter.py; then
    git add data/history/or/
    if ! git diff --cached --quiet; then
      git commit -m "data: OpenRouter 价格日快照 $(ls data/history/or | tail -1 | sed 's/.json//')" --quiet
      echo "   ✓ $(git log -1 --format='%h %s')"
    else
      echo "   - 快照无变化（API 不可达时的同日重跑?）跳过 commit"
    fi
    python3 scripts/build_history.py || echo "!! build_history 失败"
    # history.json 单文件上线（无需全量 build；页面运行时 fetch）
    TARGET="${DEPLOY_TARGET:-wd:/www/wwwroot/modelprice.damolabs.app/}"
    [[ -f .env ]] && { set -a; source .env; set +a; TARGET="${DEPLOY_TARGET:-$TARGET}"; }
    rsync -az dist/data/v1/history.json "$TARGET"data/v1/history.json \
      && echo "   ✓ history.json 已上线" \
      || echo "!! rsync 失败 — 检查 DEPLOY_TARGET"
  else
    echo "!! fetch_openrouter 失败 — 本日无快照"
  fi
  echo "=== $(date '+%F %T') or-daily done"
  echo
} >> "$LOG" 2>&1

osascript -e 'display notification "OpenRouter 快照完成" with title "ModelPrice 每日价格" sound name "Pop"' 2>/dev/null || true
exit 0
