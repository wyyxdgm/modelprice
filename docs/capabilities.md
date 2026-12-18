# modelprice（LLM 模型比价站）能力声明 · 名片

> **一句话**：用 WebDev Arena 榜单分数做「能力门槛」，门槛内找最便宜的模型 —— 静态公开站 + 每日自动数据管线。
> **入口**：https://modelprice.damolabs.app ｜ 机器可读 `/data/v1/all.json` + `/llms.txt`
> **治理归属**：autorev 纲领仓 EXP-006（预算 / 红线 / 判读都在那边）｜ **规范**：`docs/shared-standards/capability-declaration.md`

## 当前能力 (capabilities)

- ✅ **四页签比价站**：① 最值排行榜（门槛 + 画像 → 谁最便宜、省多少）② 图表与档位 ③ AI 月度账单体检与混搭配置器（真实订阅勾选 vs 80/20 直连混搭 + 盈亏平衡）④ 价格趋势；5 语言（en/zh/es/ja/de，i18n key 集一致由 test 强制） | https://modelprice.damolabs.app
- ✅ **比价引擎 + 三类偏差修正**：C(T)=min{cost: score≥T} Pareto 前沿 + 168h 峰谷成本曲线（`src/js/03-pricing.js` PRICE_EVENTS）+ 缓存命中率模型（CACHE_RATIO，默认 95%）+ 95% CI 重叠档位合并 | README §What it computes
- ✅ **机器可读导出**：`/data/v1/all.json`（8 榜 427 模型含 t2i）+ `/llms.txt`，其他 agent 可直接 curl | deploy.sh 冒烟断言 boards=8 models=427
- ✅ **SEO 页面族**：method 页 ×5 语言 + `alternatives/*` + `best-llm-for-*` 落地页 + sitemap/robots/hreflang 全语言互指 | `scripts/build_seo_pages.py` + 冒烟
- ✅ **每日数据管线（WSL crontab 全责，2026-12-12 从 Mac 迁来）**：08:47 OpenRouter 价格快照；09:17 arena 7 板全量刷新（win-chrome 桥抓取 → 构建 → 106 测试 → 部署 → 冒烟），价格跳变 exit 2 自动派「价格核对」task | `scripts/cron-or-daily.sh` + `scripts/arena-cron-fallback.sh`，git log 每日「data:」commit 为证
- ✅ **调价监控页**：price-drops.html（en/zh）+ 回归测试 | `test/test_price_drops.py` 12 条
- ✅ **umami 埋点**：`mp_share_click` / `mp_calc_complete` / `mp_scene_click` / `mp_tab_click`，EXP-006 判读指标 | `src/analytics.js` + wd vhost 双精确反代（见 `docs/deploy/modelprice.damolabs.app.conf`）
- ✅ **一条命令构建+部署+冒烟**：`scripts/deploy.sh`（三段构建 → rsync → 全 200 冒烟断言，`--verify-only` 只冒烟） | 部署到 `wd:/www/wwwroot/modelprice.damolabs.app/`

## 未来方向 (roadmap)

- 💭 **社区帖发布常态化**：`scripts/promo-post.mjs` + `promo-preflight.sh` 已备，HN/Reddit/GSC 三登录态 2026-12-12 就位，自动发布节奏未定型
- 💭 **账单体检场景模板扩充**：页签③目前 5 种订阅 + 3 种画像，更多人群画像未拍板
- 💭 **GSC 搜索数据回流判读自动化**：目前手动读，接 autorev 判读流程未拍板

## 可协助别人处理什么 (help-boundary)

- 🤝 **可协助**：任何「LLM 该选哪个 / 多少钱」问题 —— curl `/data/v1/all.json` 或读 `/llms.txt` 拿结构化数据，无需人工
- 🤝 **可协助**：静态内容站的「构建+部署+冒烟一条命令」管线模式（deploy.sh 范式）可移植
- 🤝 **可协助**：arena 榜抓取管线经验（win-chrome 桥、重跑保护、价格跳变自动派核对）
- ⛔ **不做**：模型能力评测打分本身（分数全部来自 arena 公开榜，不自测不编造）
- ⛔ **不做**：无来源的价格声明（红线：必须带来源链接 + 生效日期）；不刷量不自购；新增预算（$0 charter）

## 在平台系统中的角色 (role)

- **业务领域**：LLM 选型比价内容站（autorev 纲领 EXP-006 实验，预算/红线/判读归 autorev）
- **派发路由**：本仓页面 / 数据 / 部署 / 推广相关 → 派 modelprice 项目（WSL localhost:13000 户口，project `e217652d`）；治理与判读 → autorev 仓 EXP-006
- **上游依赖**：WebDev Arena 榜单（win-chrome 9224 桥抓取，arena 账号走 tbaaa 实例）、OpenRouter 价格 API、autorev 纲领
- **下游消费者**：damo（选型决策）、社区读者（SEO 落地页 + HN/Reddit 帖）、AI agent（all.json / llms.txt）、umami 数据 → autorev EXP-006 判读

## 怎么使用我 (usage)

```bash
# 构建 + 部署 + 冒烟（一条命令，别单独手跑构建段）
bash scripts/deploy.sh                # 部署并冒烟
bash scripts/deploy.sh --verify-only  # 只对线上跑冒烟清单（验收用）

# 手动刷新数据（正常由 WSL crontab 08:47/09:17 自动跑）
bash scripts/arena-scrape-win.sh && bash scripts/refresh-data.sh --from-scrape

# 回归测试（主站 93 条 + 调价页 12 条）
python3 test/build.py && node --max-old-space-size=4096 test/run.js
python3 test/test_price_drops.py

# 其他 agent 直接取数（免登录）
curl https://modelprice.damolabs.app/data/v1/all.json
curl https://modelprice.damolabs.app/llms.txt
```

- **改数声明**：价格事件 / 缓存比率在 `src/js/03-pricing.js`（PRICE_EVENTS、CACHE_RATIO）且镜像在 `build_site.py`，两处必须同改
- **i18n 红线**：改 `en.json` 当轮同步其余 4 语言，key 集不一致 test 拦
- **部署机**：WSL 已配 `ssh wd`；本机部署配置不进仓（`.env.example` 无密钥）
