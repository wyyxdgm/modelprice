#!/usr/bin/env bash
# promo-post-win.sh — 在 Windows 侧跑 promo-post.mjs（桥接 win-chrome proxy 实例）
# 背景: WSL→Windows CDP 端口 NAT 不通（win-chrome 坑 5），必须把 mjs 拷到 Windows %TEMP%
#       用 Windows node.exe 跑，CDP WebSocket 才能连上 127.0.0.1:9224。
# 用法: promo-post-win.sh <hn|reddit> [inspect|post]
# 结果: Windows %TEMP%\modelprice-promo-results\*.json → 拷回 WSL scripts/.cache/promo-results/
set -u
CH="${1:?usage: promo-post-win.sh <hn|reddit> [inspect|post]}"
MODE="${2:-post}"
REPO=/home/damo/workspace/modelprice
WUSER=Damo
WINTMP_WSL="/mnt/c/Users/$WUSER/AppData/Local/Temp"
WIN_NODE="/mnt/c/Program Files/nodejs/node.exe"
OUT_WSL="$REPO/scripts/.cache/promo-results"
mkdir -p "$OUT_WSL" "$WINTMP_WSL/modelprice-promo-results"

cp "$REPO/scripts/promo-post.mjs" "$WINTMP_WSL/modelprice-promo-post.mjs" || exit 1

"$WIN_NODE" 'C:\Users\Damo\AppData\Local\Temp\modelprice-promo-post.mjs' \
  --channel "$CH" --mode "$MODE" \
  --base http://127.0.0.1:9224 \
  --out 'C:\Users\Damo\AppData\Local\Temp\modelprice-promo-results'
code=$?

# 结果 JSON 拷回 WSL 台账（同名不覆盖）
cp -n "$WINTMP_WSL/modelprice-promo-results/"promo-*.json "$OUT_WSL"/ 2>/dev/null || true
exit $code
