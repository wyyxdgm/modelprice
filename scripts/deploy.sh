#!/usr/bin/env bash
# deploy.sh — modelprice.damolabs.app 构建 + 部署 + 冒烟（纯静态）
# 用法：scripts/deploy.sh [--verify-only]
#   默认          本地构建（src/ → dist/）→ rsync 到 wd → 冒烟
#   --verify-only 不部署，只对线上跑冒烟清单
# 环境变量 SMOKE_RESOLVE=<ip>：冒烟 curl 全部加 --resolve（本机 DNS 负缓存时绕过解析）
# 前置（一次性，已随 2026-11-21 首次上线完成）：
#   DNS  NameSilo A modelprice.damolabs.app -> <部署机 IP，见本机 ~/.ssh/config 的 wd>
#   SSL  ssh wd '~/.acme.sh/acme.sh --issue --dns dns_namesilo -d modelprice.damolabs.app --server letsencrypt'
#        ssh wd '~/.acme.sh/acme.sh --install-cert -d modelprice.damolabs.app --ecc
#                --key-file /var/www/ssl/modelprice.damolabs.app.key
#                --fullchain-file /var/www/ssl/modelprice.damolabs.app.pem
#                --reloadcmd "nginx -s reload"'
#   vhost scp docs/deploy/modelprice.damolabs.app.conf wd:/www/server/nginx/conf/vhost/ && nginx -s reload
# 回滚（各自独立可撤）：
#   ssh wd 'rm /www/server/nginx/conf/vhost/modelprice.damolabs.app.conf && nginx -t && nginx -s reload'
#   ssh wd '~/.acme.sh/acme.sh --uninstall-cert -d modelprice.damolabs.app --ecc && rm -f /var/www/ssl/modelprice.damolabs.app.{pem,key}'
#   NameSilo API dnsDeleteRecord（host=modelprice）
set -euo pipefail
cd "$(dirname "$0")/.."

# 部署目标 = ssh 别名+路径；本机部署机配置不进仓库，用环境变量覆盖（见 .env.example）
TARGET="${DEPLOY_TARGET:-wd:/www/wwwroot/modelprice.damolabs.app/}"
DOMAIN="https://modelprice.damolabs.app"
mode="${1:-deploy}"

if [[ "$mode" != "--verify-only" ]]; then
  # 构建产物（dist/ 不进 git —— 仓库里只有源；每次发版从 src/ 重建）
  python3 scripts/build_page.py
  python3 build_site.py "$DOMAIN"
  python3 scripts/build_seo_pages.py "$DOMAIN"   # 程序化 SEO 子页（读 all.json + 追加 sitemap）
  # 部署 = dist/ 整目录（index.html + assets/ + data/v1/all.json + method.html + seo 子页 + llms/robots/sitemap）
  rsync -az --delete dist/ "$TARGET" && echo "✅ rsync dist/ → $TARGET"
fi

fail=0
smoke_curl() {
  if [[ -n "${SMOKE_RESOLVE:-}" ]]; then
    curl --resolve "modelprice.damolabs.app:443:$SMOKE_RESOLVE" "$@"
  else
    curl "$@"
  fi
}
check() { local code; code=$(smoke_curl -s -o /dev/null -w '%{http_code}' --max-time 20 "$1") || true; [[ "$code" == "$2" ]] || { echo "❌ $3: $code (期望 $2)"; fail=1; } } || true
B=https://modelprice.damolabs.app

# ① 验收清单：首页 / assets / method / all.json / llms.txt / robots.txt / sitemap 全 200
#    + i18n：每个 locale 的首页与 method 页全 200（en = 根，其余 /<lc>/ 子目录）
check "$B/" 200 home
check "$B/assets/style.css" 200 css
check "$B/assets/js/01-util.js" 200 js-first
check "$B/assets/js/09-boot.js" 200 js-last
check "$B/assets/og.png" 200 og-image
check "$B/analytics.js" 200 analytics
check "$B/js/script.js" 200 umami-tracker-js
check "$B/api/send" 405 umami-api-send-get405
check "$B/method.html" 200 method
check "$B/data/v1/all.json" 200 alljson
check "$B/llms.txt" 200 llms
check "$B/robots.txt" 200 robots
check "$B/sitemap.xml" 200 sitemap
for LC in zh ja ko fr; do
  check "$B/$LC/" 200 "home-$LC"
  check "$B/$LC/method.html" 200 "method-$LC"
done

# ② 首页 title + 新工程结构确认（外链 assets；DATA JSON 内嵌）
#    title 目标词随 SEO D1（1c59171，2026-11-29）切到 llm api pricing comparison；再换词此处同步改
home=$(smoke_curl -s --max-time 20 "$B/")
echo "$home" | grep -o '<title>[^<]*</title>' | head -1 | grep -q 'LLM API Pricing Comparison 2026' \
  || { echo "❌ 首页 title 不含 SEO 目标词（LLM API Pricing Comparison 2026）"; fail=1; }
n=$(echo "$home" | grep -c 'src="/assets/js/' || true)
[[ "$n" -ge 10 ]] || { echo "❌ 首页外链 js 引用数异常: $n (期望 ≥10，含 10-rank.js)"; fail=1; }
# ⚠️ 不用 echo|grep -q：pipefail 下 grep -q 早退会让左侧写进程收 SIGPIPE（exit 141）→ 误报 MISS
#    （实测：匹配位置越靠前/数据越冷越必现）。改用 bash 原生子串匹配，零进程零 SIGPIPE。
[[ "$home" == *'<script id="DATA" type="application/json">'* ]] \
  || { echo "❌ 首页缺 DATA JSON 块"; fail=1; }
# ②b 排行榜页签 + 文生图榜（t2i）必须在线
[[ "$home" == *'id="rankView"'* ]] || { echo "❌ 首页缺排行榜页签容器 rankView"; fail=1; }
# ②c 分享链路（og/twitter/分享栏，2026-11-26 P0）+ 首屏无 --:00 占位符（构建期静态默认）
[[ "$home" == *'property="og:image"'* ]] || { echo "❌ 首页缺 og:image"; fail=1; }
[[ "$home" == *'name="twitter:card"'* ]] || { echo "❌ 首页缺 twitter:card"; fail=1; }
[[ "$home" == *'id="shareBar"'* ]] || { echo "❌ 首页缺分享栏 shareBar"; fail=1; }
[[ "$home" != *'--:00'* ]] || { echo "❌ 首页仍含 --:00 占位符（应构建期注入静态默认）"; fail=1; }
[[ "$home" == *'src="/analytics.js"'* ]] || { echo "❌ 首页缺 analytics.js 引用（umami）"; fail=1; }
# ②d W1 回本计算器（2026-11-26）：页签 + 容器 + 提交按钮在位，11-calculator.js 外链在列
[[ "$home" == *'id="calcView"'* ]] || { echo "❌ 首页缺回本计算器容器 calcView（W1）"; fail=1; }
[[ "$home" == *'data-tab="calc"'* ]] || { echo "❌ 首页缺计算器页签 data-tab=calc"; fail=1; }
[[ "$home" == *'id="calcGo"'* ]] || { echo "❌ 首页缺计算器提交按钮 calcGo"; fail=1; }
n11=$(echo "$home" | grep -c '11-calculator.js' || true)
[[ "$n11" -ge 1 ]] || { echo "❌ 首页缺 11-calculator.js 外链"; fail=1; }
t2i=$(smoke_curl -s --max-time 20 "$B/data/v1/all.json")
[[ "$t2i" == *'"id":"t2i"'* ]] || { echo "❌ all.json 缺 t2i 文生图榜"; fail=1; }

# ③ CSP 已收紧：script-src 必须是 'self' 且不含 unsafe-inline（style-src 的 unsafe-inline 是允许的——win 卡有内联 style 属性）
csp=$(smoke_curl -s -o /dev/null -D - --max-time 20 "$B/" | grep -i '^content-security-policy:' | head -1) || true
echo "$csp" | grep -q "script-src 'self'" || { echo "❌ CSP 缺 script-src 'self': $csp"; fail=1; }
ss=$(echo "$csp" | sed -n 's/.*script-src \([^;]*\).*/\1/p')
[[ "$ss" == *'unsafe-inline'* ]] && { echo "❌ script-src 仍含 unsafe-inline: $csp"; fail=1; } || true

# ④ all.json 可解析且 boards=8、models>=420（榜单新增模型是常态; 下限防数据丢失；2026-11-22 起含 t2i）
js=$(smoke_curl -s --max-time 20 "$B/data/v1/all.json")
echo "$js" | python3 -c "
import json,sys
d=json.load(sys.stdin)
bs=d['leaderboards'] if 'leaderboards' in d else d.get('boards',[])
n=len(bs)
m=sum(len(b.get('models',[])) for b in bs)
units={b['id']:b.get('unit','task') for b in bs}
print(f'  all.json: boards={n} models={m} t2i_unit={units.get(\"t2i\")}')
sys.exit(0 if n==8 and m>=420 and units.get('t2i')=='image' else 1)
" || { echo "❌ all.json 解析/计数不符（期望 boards=8 models>=420 且 t2i unit=image）"; fail=1; }

# ⑤ 证书链无告警（curl -v 无 SSL error 即通过，--fail 挂了会非零）
smoke_curl -s --max-time 20 -o /dev/null "$B/" || { echo "❌ TLS/请求失败"; fail=1; }

# ⑥ 产物内绝对 URL 指向最终域名（防 build 带错域名上线）
u=$(smoke_curl -s --max-time 20 "$B/sitemap.xml" | grep -c 'https://modelprice.damolabs.app' || true)
[[ "$u" -ge 3 ]] || { echo "❌ sitemap.xml 绝对 URL 数异常: $u"; fail=1; }

# ⑦ i18n 抽检：zh 首页 title 为中文 + hreflang 互指完整（5 语言 + x-default = 6 条）+ 切换器在位
zhhome=$(smoke_curl -s --max-time 20 "$B/zh/")
[[ "$zhhome" =~ 中文 && "$zhhome" == *'<title>'* ]] || { echo "❌ /zh/ title 非中文"; fail=1; }
n_hf=$(echo "$zhhome" | grep -o 'rel="alternate" hreflang=' | wc -l | tr -d ' ')
[[ "$n_hf" -ge 6 ]] || { echo "❌ /zh/ hreflang 条数异常: $n_hf (期望 ≥6，5 语言 + x-default)"; fail=1; }
[[ "$zhhome" == *'id="langNav"'* ]] || { echo "❌ /zh/ 缺语言切换器"; fail=1; }
[[ "$zhhome" == *'<html lang="zh">'* ]] || { echo "❌ /zh/ html lang 非 zh"; fail=1; }
[[ "$zhhome" == *'data-tab="calc"'* ]] || { echo "❌ /zh/ 缺计算器页签（W1 i18n）"; fail=1; }

# ⑧ SEO 静态化抽检（构建期落地，搜索引擎可直接抓）：日期 + JSON-LD + 场景卡
# ⚠️ 用 [[ == *…* ]] 不用 echo|grep -q：zhhome ~116KB > 管道缓冲，pipefail 下 grep -q 早退 → SIGPIPE 误报（同 24ff09d）
[[ "$zhhome" == *'id="scraped">20'* ]] || { echo "❌ /zh/ 抓取日期未静态落地（应为构建期注入的日期）"; fail=1; }
[[ "$zhhome" == *'application/ld+json'* ]] || { echo "❌ /zh/ 缺 JSON-LD 结构化数据"; fail=1; }
[[ "$zhhome" == *'FAQPage'* ]] || { echo "❌ /zh/ JSON-LD 缺 FAQPage"; fail=1; }
[[ "$home" == *'data-scene="coding"'* ]] || { echo "❌ 首页缺首屏场景卡（data-scene）"; fail=1; }

# ⑨ 程序化 SEO 子页抽检（alternatives 平替页 + 场景着陆页，构建期纯静态）
# alt slug 随榜换代（2026-12-12: 写死 kimi 页在它掉出 frontier 被清理后 404）→ 取 frontier 最便宜档（与 build_seo_pages cheap3 同口径）
alt_slug=$(python3 -c "
import json,re
d=json.load(open('dist/data/v1/all.json'))
b=[x for x in d['leaderboards'] if x['id']=='overall_os'][0]
t=sorted([x for x in b['frontier'] if x.get('cost_per_task_p50_usd') is not None], key=lambda x:x['cost_per_task_p50_usd'])[0]
print(re.sub(r'[^a-z0-9]+','-',t['model'].lower()).strip('-'))" 2>/dev/null || echo mimo-v2-6-flash)
s1=$(smoke_curl -s -o /dev/null -w '%{http_code}' --max-time 20 "$B/zh/alternatives/$alt_slug.html")
s2=$(smoke_curl -s -o /dev/null -w '%{http_code}' --max-time 20 "$B/best-llm-for-coding.html")
s3=$(smoke_curl -s -o /dev/null -w '%{http_code}' --max-time 20 "$B/zh/best-llm-for-offpeak.html")
[[ "$s1" == "200" && "$s2" == "200" && "$s3" == "200" ]] || { echo "❌ SEO 子页状态码: alt($alt_slug)=$s1 coding=$s2 offpeak=$s3"; fail=1; }
n_sm=$(smoke_curl -s --max-time 20 "$B/sitemap.xml" | grep -c 'alternatives/\|best-llm-for-' || true)
[[ "$n_sm" -ge 40 ]] || { echo "❌ sitemap 缺 SEO 子页条目: $n_sm (期望 ≥40)"; fail=1; }

# ⑩ W1 /price-drops 静态调价页（2026-11-26）：5 语言 200 + 表格直出（禁 JS 后内容仍在）
#    + canonical/og/twitter + sitemap/llms.txt 含新页 + 数据新鲜度脚注
p1=$(smoke_curl -s -o /dev/null -w '%{http_code}' --max-time 20 "$B/price-drops.html")
p2=$(smoke_curl -s -o /dev/null -w '%{http_code}' --max-time 20 "$B/zh/price-drops.html")
p3=$(smoke_curl -s -o /dev/null -w '%{http_code}' --max-time 20 "$B/ja/price-drops.html")
[[ "$p1" == "200" && "$p2" == "200" && "$p3" == "200" ]] || { echo "❌ price-drops 状态码: en=$p1 zh=$p2 ja=$p3"; fail=1; }
pd=$(smoke_curl -s --max-time 20 "$B/price-drops.html")
[[ "$pd" == *'<link rel="canonical" href="https://modelprice.damolabs.app/price-drops.html">'* ]] || { echo "❌ price-drops 缺 canonical"; fail=1; }
[[ "$pd" == *'property="og:image"'* && "$pd" == *'name="twitter:card"'* ]] || { echo "❌ price-drops 缺 og:image/twitter:card"; fail=1; }
n_pd=$(echo "$pd" | grep -o 'data-pd-row' | wc -l | tr -d ' ')
# ⚠️ 用 grep -o|wc -l 不用 grep -c：grep -c 数物理行，整页表格可能挤在一行 → 假性不足
[[ "$n_pd" -ge 10 ]] || { echo "❌ price-drops 表格行数异常: $n_pd (期望 ≥10 调价行)"; fail=1; }
[[ "$pd" == *'pd-on'* || "$pd" == *'pd-off'* ]] || { echo "❌ price-drops 缺结论列判定（pd-on/pd-off）"; fail=1; }
[[ "$pd" == *'Data as of 20'* && "$pd" == *'generated 20'* ]] || { echo "❌ price-drops 缺 Data as of/generated 脚注"; fail=1; }
[[ "$pd" == *'src="/analytics.js"'* ]] || { echo "❌ price-drops 缺 analytics.js"; fail=1; }
pdz=$(smoke_curl -s --max-time 20 "$B/zh/price-drops.html")
[[ "$pdz" == *'降价与调价'* ]] || { echo "❌ /zh/price-drops title 非 中文"; fail=1; }
[[ "$pdz" == *'<html lang="zh">'* ]] || { echo "❌ /zh/price-drops html lang 非 zh"; fail=1; }
n_pdsm=$(smoke_curl -s --max-time 20 "$B/sitemap.xml" | grep -c 'price-drops' || true)
[[ "$n_pdsm" -ge 5 ]] || { echo "❌ sitemap 缺 price-drops 条目: $n_pdsm (期望 ≥5 语言)"; fail=1; }
ll=$(smoke_curl -s --max-time 20 "$B/llms.txt")
[[ "$ll" == *'/price-drops.html'* ]] || { echo "❌ llms.txt 缺 price-drops 条目"; fail=1; }

# ⑪ /new-models 新模型雷达页（2026-12-04）：5 语言 200 + 雷达表直出（禁 JS 后内容仍在）
#    + canonical/og/twitter + sitemap/llms.txt 含新页 + 数据新鲜度脚注
r1=$(smoke_curl -s -o /dev/null -w '%{http_code}' --max-time 20 "$B/new-models.html")
r2=$(smoke_curl -s -o /dev/null -w '%{http_code}' --max-time 20 "$B/zh/new-models.html")
r3=$(smoke_curl -s -o /dev/null -w '%{http_code}' --max-time 20 "$B/ja/new-models.html")
[[ "$r1" == "200" && "$r2" == "200" && "$r3" == "200" ]] || { echo "❌ new-models 状态码: en=$r1 zh=$r2 ja=$r3"; fail=1; }
rd=$(smoke_curl -s --max-time 20 "$B/new-models.html")
[[ "$rd" == *'<link rel="canonical" href="https://modelprice.damolabs.app/new-models.html">'* ]] || { echo "❌ new-models 缺 canonical"; fail=1; }
[[ "$rd" == *'property="og:image"'* && "$rd" == *'name="twitter:card"'* ]] || { echo "❌ new-models 缺 og:image/twitter:card"; fail=1; }
n_rd=$(echo "$rd" | grep -o 'data-nr-row' | wc -l | tr -d ' ')
# ⚠️ grep -o|wc -l 数出现次数（同 ⑤ 的教训）：雷达表可能挤在一行，grep -c 会假性不足
[[ "$n_rd" -ge 1 ]] || { echo "❌ new-models 雷达表行数异常: $n_rd (期望 ≥1 新上架行)"; fail=1; }
[[ "$rd" == *'Data as of 20'* && "$rd" == *'generated 20'* ]] || { echo "❌ new-models 缺 Data as of/generated 脚注"; fail=1; }
[[ "$rd" == *'src="/analytics.js"'* ]] || { echo "❌ new-models 缺 analytics.js"; fail=1; }
rdz=$(smoke_curl -s --max-time 20 "$B/zh/new-models.html")
[[ "$rdz" == *'新模型雷达'* ]] || { echo "❌ /zh/new-models title 非 中文"; fail=1; }
[[ "$rdz" == *'<html lang="zh">'* ]] || { echo "❌ /zh/new-models html lang 非 zh"; fail=1; }
n_rdsm=$(smoke_curl -s --max-time 20 "$B/sitemap.xml" | grep -c 'new-models' || true)
[[ "$n_rdsm" -ge 5 ]] || { echo "❌ sitemap 缺 new-models 条目: $n_rdsm (期望 ≥5 语言)"; fail=1; }
ll2=$(smoke_curl -s --max-time 20 "$B/llms.txt")
[[ "$ll2" == *'/new-models.html'* ]] || { echo "❌ llms.txt 缺 new-models 条目"; fail=1; }

[[ $fail -eq 0 ]] && echo "🎉 冒烟全过" || { echo "💥 冒烟有失败项"; exit 1; }
