#!/usr/bin/env bash
# promo-preflight.sh — 发帖前预检：确保 headless Chrome 9336（profile-arena）在跑
# 背景: 12-03 首次定时发帖因 9336 不在（ECONNREFUSED）双发全败；本脚本在发帖 crontab 前 10 分钟跑，根治该失败模式
# 用法: crontab 21:07/21:43 发帖行之前加 20:57 一行调本脚本（one-shot 自删由各自 marker 管）
#   注: 若 damo 的有头登录窗口还开着，会先杀掉（登录态已落 profile 磁盘，无需窗口常开）
set -u
CHROME=/home/damo/.cache/puppeteer/chrome/linux-121.0.6167.85/chrome-linux64/chrome
PROFILE=/home/damo/chrome-wsl/profile-arena
LOG_DIR=/home/damo/workspace/modelprice/scripts/.cache/promo-results
mkdir -p "$LOG_DIR"
LOG="$LOG_DIR/preflight.log"
echo "=== preflight $(date) ===" >> "$LOG"

if curl -s --max-time 5 http://127.0.0.1:9336/json/version | grep -q Browser; then
  echo "9336 已在线，跳过" >> "$LOG"; exit 0
fi

# 杀掉可能占用 profile 的有头实例（pkill 模式用 [] 防自匹配；单独跑避免误杀调用方）
pkill -f "user-data-dir=/home/damo/chrome-wsl/profile-are[n]a" 2>/dev/null || true
sleep 3
rm -f "$PROFILE"/SingletonLock "$PROFILE"/SingletonSocket "$PROFILE"/SingletonCookie

DISPLAY=:0 setsid nohup "$CHROME" --headless=new --remote-debugging-port=9336 \
  --proxy-server=http://192.168.3.243:1087 --user-data-dir="$PROFILE" \
  --no-first-run --disable-session-crashed-bubble >> "$LOG" 2>&1 < /dev/null &
sleep 6

if curl -s --max-time 5 http://127.0.0.1:9336/json/version | grep -q Browser; then
  echo "9336 已拉起（headless/profile-arena）" >> "$LOG"; exit 0
fi
echo "❌ 9336 拉起失败，发帖大概率 ECONNREFUSED（看上方日志）" >> "$LOG"
exit 1
