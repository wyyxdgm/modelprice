#!/usr/bin/env bash
# promo-cron.sh — W2 推广定时 wrapper（crontab 调用，one-shot 自清理）
# 用法: promo-cron.sh hn|reddit|review
#   hn/reddit → promo-post.mjs post；失败 5 分钟后自重试一次，仍败 → ao notify 双通道通知 damo
#   review    → D+7 复盘：ao dispatch 派「复盘 task」给 modelprice 项目（读数+写 EXP 观察+通知）
# 纪律: 成功/失败都不留常驻 crontab 行（按 marker 自删，失败已通知人工可手动重跑）
set -u
NODE=/home/damo/.nvm/versions/node/v24.13.1/bin/node
AO=/home/damo/workspace/agent-orchestrator/scripts/ao
export AO_BASE_URL=http://localhost:13000
export FEISHU_SHEET_URL="https://my.feishu.cn/wiki/L9WPwawaiiRWX0kwJXzc9xGKnsg"
export FEISHU_SHEET_NAME="modelprice"
REPO=/home/damo/workspace/modelprice
LOG_DIR=$REPO/scripts/.cache/promo-results
CH="$1"
MARKER="# modelprice-promo-$CH"
mkdir -p "$LOG_DIR"
cd "$REPO" || exit 1

notify_fail() {
  bash "$AO" notify --channel both \
    --subject "modelprice $1 定时发布失败" \
    --body "定时发帖两次尝试均失败（$2）。人工重试命令: cd $REPO && $NODE scripts/promo-post.mjs --channel $1 --mode post ；日志: $LOG_DIR/cron-$1.log" \
    --message "modelprice $1 定时发帖失败（$2）。日志在 WSL $LOG_DIR/cron-$1.log，人工重跑见推广包 docs" >/dev/null 2>&1 || true
}

case "$CH" in
  hn|reddit)
    "$NODE" scripts/promo-post.mjs --channel "$CH" --mode post >> "$LOG_DIR/cron-$CH.log" 2>&1
    code=$?
    if [ $code -ne 0 ]; then
      echo "=== retry after 300s ===" >> "$LOG_DIR/cron-$CH.log"
      sleep 300
      "$NODE" scripts/promo-post.mjs --channel "$CH" --mode post >> "$LOG_DIR/cron-$CH.log" 2>&1
      code=$?
    fi
    if [ $code -ne 0 ]; then notify_fail "$CH" "exit=$code"; else echo "=== success $(date) ===" >> "$LOG_DIR/cron-$CH.log"; fi
    ;;
  review)
    PROMPT='你是 modelprice 项目的执行 agent（W2 D+7 推广复盘，自动派发，无人值守）。步骤：
1. 冷启动: 读 /home/damo/workspace/autorev/docs/modelprice-w2-promo.md（渠道与判据）+ 本仓 scripts/.cache/promo-results/ 下发帖结果 JSON（hn/reddit 的帖子 URL）+ docs/feishu/modelprice/rows/R8.md
2. 渠道读数（拿不到的明确标「未取到」，不编造）：① wd nginx 日志 referer 真人访客分渠道统计（ssh wd；vhost modelprice.damolabs.app；口径=autorev traffic-baseline 同族豁免 IP+bot；渠道=v2ex.com / news.ycombinator.com / reddit.com；区间 12-01 至今）② HN 帖 points/comments：curl https://hn.algolia.com/api/v1/items/<hn_item_id>（免鉴权，id 见 promo-results JSON）③ Reddit 帖 score：curl <permalink>.json（免鉴权 UA 随意）④ umami 事件（若可读则 mp_calc_complete/mp_share_click 分渠道；不可读就写「未取到」）
3. 复盘判定按 autorev docs/modelprice-w2-promo.md §六：三渠道哪条有效、哪条无效、下一步动作（继续/换渠道/内容迭代三选一）
4. 落盘: autorev 仓 docs/log/<今日>.md 追加「D+7 复盘」小节（含三渠道数字表）+ EXPERIMENTS.md §EXP-006 追加一行观察；git pull --rebase 后 commit+push（message 附 revert 命令）
5. 完成后 ao notify --channel both --subject "modelprice W2 D+7 复盘" --message "三渠道数字摘要 + 判定（一句话）"
验收: autorev 两处有真实数字；通知已发。边界: 不改产品代码、不新增渠道、不重复发帖。'
    "$AO" dispatch -p modelprice -t "W2 D+7 推广复盘（自动派发 12-08）" -m "$PROMPT" --auto-approve --max-turns 300 --effort medium >> "$LOG_DIR/cron-review.log" 2>&1 || notify_fail review "dispatch 失败（看 cron-review.log）"
    ;;
  *) echo "usage: promo-cron.sh hn|reddit|review"; exit 2 ;;
esac
# one-shot 自清理：删掉本 channel 的 crontab 行
(crontab -l 2>/dev/null | grep -v "$MARKER" | crontab -) 2>/dev/null || true
exit 0
