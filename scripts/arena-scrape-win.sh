#!/usr/bin/env bash
# arena-scrape-win.sh — WSL 侧：借 win-chrome proxy 实例(Windows Chrome 9224, tbaaa 主力号)抓 arena.ai 7 板
# 背景: 2026-12-12 damo 拍板「数据刷新定时任务铺到 WSL」+ arena 红线(WSL profile-arena 是超额号禁自动化) →
#       WSL 侧抓取走 win-chrome proxy 桥(同 promo-post-win.sh 模式: mjs 拷 %TEMP% 用 Windows node 连 127.0.0.1:9224)
# 链路: preflight 9224(幂等 start) → mjs+extract 拷 %TEMP% → Windows node 跑 7 板 → JSON 拷回 scripts/.scrape/
# 后续: bash scripts/refresh-data.sh --from-scrape 完成 解析/构建/测试/commit/deploy（机器无关段, WSL 全依赖已验证）
# 用法: bash scripts/arena-scrape-win.sh
set -u
REPO=/home/damo/workspace/modelprice
SK=/home/damo/.agent-orchestrator/claude-config/skills/win-chrome/bin
PS=/mnt/c/Windows/System32/windowsPowerShell/v1.0/powershell.exe
WUSER=Damo
WINTMP_WSL="/mnt/c/Users/$WUSER/AppData/Local/Temp"
WINTMP_WIN='C:\Users\Damo\AppData\Local\Temp'
WIN_NODE="/mnt/c/Program Files/nodejs/node.exe"
OUT_WIN="$WINTMP_WSL/modelprice-arena-scrape"
SCRATCH="$REPO/scripts/.scrape"

probe() {
  "$PS" -NoProfile -Command "try { (Invoke-RestMethod -Uri 'http://127.0.0.1:9224/json/version' -TimeoutSec 8).Browser } catch { '' }" 2>/dev/null
}

if [ -z "$(probe)" ]; then
  echo "9224 不在线, 幂等拉起 win-chrome proxy…"
  bash "$SK/win-chrome.sh" proxy start
  sleep 5
fi
[ -n "$(probe)" ] || { echo "❌ win-chrome proxy 9224 拉起失败"; exit 1; }
echo "✓ 9224 在线: $(probe)"

mkdir -p "$OUT_WIN" "$SCRATCH"
rm -f "$OUT_WIN"/*.json
cp "$REPO/scripts/arena-scrape-win.mjs" "$WINTMP_WSL/modelprice-arena-scrape.mjs" || exit 1
cp "$REPO/scripts/arena_extract.js" "$WINTMP_WSL/arena_extract.js" || exit 1

"$WIN_NODE" "$WINTMP_WIN\\modelprice-arena-scrape.mjs" \
  --base http://127.0.0.1:9224 \
  --out "$WINTMP_WIN\\modelprice-arena-scrape" \
  --extract "$WINTMP_WIN\\arena_extract.js"
# Windows node + WebSocket 退出时偶发 libuv assertion(噪音, 非 0 退出)——按产物文件判定成败, 不信 exit code
N_OK=$(ls "$OUT_WIN"/*.json 2>/dev/null | wc -l)
if [ "$N_OK" -lt 7 ]; then
  echo "❌ 产物只有 $N_OK/7 板（node exit=$?）"; exit 1
fi

cp "$OUT_WIN"/*.json "$SCRATCH"/ || { echo "❌ 产物拷回失败"; exit 1; }
ls -la "$SCRATCH"/*.json | awk '{print $NF, $5"B"}'
echo "🎉 抓取完成 → bash scripts/refresh-data.sh --from-scrape"
