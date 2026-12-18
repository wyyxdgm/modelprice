# modelprice — LLM Price-Performance Calculator（模型比价站）

> 线上: https://modelprice.damolabs.app ｜ 治理归属: autorev 纲领仓 **EXP-006**（预算 / 红线 / 判读都在那边）
> 冷启动顺序: 读本文件 → 读 `/home/damo/workspace/autorev/docs/modelprice-plan.md`（当前方案与执行顺序）→ `autorev/EXPERIMENTS.md` §EXP-006

## 一句话

用 WebDev Arena（code 榜 + Text-to-Image 榜）分数做「能力门槛」→ 门槛内找最便宜（Pareto 前沿 + per-task 成本），在裸榜数据上修正三类系统性偏差：峰谷时变价（168h 曲线）、缓存命中偏差（0%→95% 可调）、统计噪声（95% CI 重叠档位合并）。

## 仓结构（src/ 进 git，dist/ 不进）

- `src/templates/index.html` 页面骨架（`__DATA__` 构建时填充）
- `src/js/01~11-*.js` 模块按文件名序加载（11=计算器，10=排行榜页签）；`src/css/` 桌面/平板/手机三档响应式
- `src/i18n/` 5 语言字典（350 keys ×5，**key 集必须一致——test 强制**；改 en.json 必须同步其余 4 语言）+ boot/source/method 长文
- `data/datasets.json` 数字本体；`scripts/` 抓取/构建/部署管线；`test/`（build.py + cases.js 主站 93 条 + test_price_drops.py 调价页 12 条）
- 全部构建命令经 `scripts/deploy.sh`，不要单独手跑构建段

## 构建 + 部署（一条命令）

- `bash scripts/deploy.sh` = 三段构建（build_page → build_site → build_seo_pages）→ rsync dist/ → `wd:/www/wwwroot/modelprice.damolabs.app/` → 冒烟（首页 / 5 语言 / method / all.json / llms / robots / sitemap 全 200 断言 + 排行榜页签 + t2i 榜在线）
- `--verify-only` 只冒烟不部署；回滚命令（vhost / 证书 / DNS 三层独立可撤）见 deploy.sh 头注释
- 部署前 `git pull --rebase`；直接 master 提交，message 附 revert 命令
- WSL 已配 `ssh wd`（root@193.180.211.32）；本机部署机配置不进仓库（`.env.example` 只含 DEPLOY_TARGET / SMOKE_RESOLVE，无密钥）
- 🔴 **收尾待办全自理（damo 2026-12-12 拍板）**：部署（deploy.sh）、社区帖发布（按 RPA 身份原则以 damo 本人账号+口吻发真实内容）、GSC 数据读取等收尾动作，agent 直接做、不回问；**只有真的处理不了（缺凭据 / 不可撤回 / 要拍板的大方向）才喊 damo**。

## 数据管线（WSL 全责, 2026-12-12 从 Mac 迁来）

- **WSL crontab 每日两条**（Mac launchd 两个 plist 已 bootout 卸载, plist 文件保留作回滚参考）：
  - `47 8 * * *` `scripts/cron-or-daily.sh`：OpenRouter 价格日快照（纯 API 免 key）→ commit「data: OpenRouter 价格日快照 <日期>」→ history.json 单文件上线
  - `17 9 * * *` `scripts/arena-cron-fallback.sh`：arena 7 板全量刷新 = `arena-scrape-win.sh`（win-chrome proxy 9224 桥抓取，🔴 arena 账号红线：走 tbaaa 实例，禁 WSL profile-arena）+ `refresh-data.sh --from-scrape`（构建/106 测试/commit/push/部署/冒烟）；当日已有「data: 榜单刷新」commit 则跳过（重跑保护）；**exit 2 价格跳变 → 自动派「价格核对」task 到 WSL 13000 的 modelprice 户口**；失败 → ao notify 双通道
- WSL 依赖全验证（2026-12-12 e2e 实测 106/106 + 部署冒烟绿）：python3.12+PIL、nvm node v24.13、ssh wd、win-chrome 桥（mjs 拷 %TEMP% 用 Windows node 连 127.0.0.1:9224，WSL→Win CDP NAT 不通所致）
- 手动刷新：`bash scripts/arena-scrape-win.sh && bash scripts/refresh-data.sh --from-scrape`（WSL）；Mac 回滚 = `launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/app.damolabs.modelprice-{or-daily,refresh}.plist`

## 测量

- **umami 已接入**（2026-11-26 P0，autorev `umami-onboard` playbook 适配本仓）：`src/analytics.js`（构建期拷到 `dist/analytics.js`，模板尾注入 `/analytics.js`）+ wd vhost 双精确反代（`/js/script.js` 200、`/api/send` GET 405，见 `docs/deploy/modelprice.damolabs.app.conf`）；与 cozy/games/tools 共用同一 Umami Cloud websiteId（hostname 区分），事件带 `mp_` 前缀
- 事件（EXP-006 判读指标）：`mp_share_click`（分享栏 X/Reddit/Copy + 计算器复制结论/导出图，`props.channel` = x|reddit|copy|copy-verdict|export-image）；`mp_calc_complete` **已接入**（W1 2026-11-26，W2 2026-11-27 payload 升级）——唯一触发面 = 计算器「算这笔账」按钮（`11-calculator.js` calcTrack，payload 带 preset/board/bar/tasks_per_day/spend/blend_month/winner/flagship/dir，dir = save|over|tie|estimate）；深链/切页签不触发；`mp_scene_click`（首屏场景卡点击，props.scene = coding|agent|offpeak）+ `mp_tab_click`（页签切换，props.tab，**简化前后对比基线**）2026-12-09 简化轮接入
- **首屏简化**（2026-12-09 damo 拍板「页面太复杂」轮）：① 场景卡内联答案——每卡挂一行「该场景最便宜赢家 ≈ $/月」（`10-rank.js` renderSceneAnswers，与页签①答案卡同口径，renderRank 尾部同步）；② 左栏默认只开「数据源」组，价格时段/缓存/输出占比组收起；不动计算引擎/深链/SEO 落点
- 页签③ = **AI 月度账单体检与混搭配置器**（W2，2026-11-27 重构自 W1 包月 vs API）：真实账单勾选（ChatGPT Plus/Claude Pro/Cursor Pro 各 $20 + 国产包月 ¥140 + 中转充值 ¥）→ 双币实时汇总；主力场景单选（映射 light/dev/heavy 画像 + 默认频次）；引擎 = 80% 常规用门槛内最便宜赢家 + 20% 攻坚用高一档旗舰（分数严格更高者中最便宜，榜首则退化并明示）；结果卡对比账单 vs 直连混搭给每月省/多花 + 盈亏平衡 + 勾了中转时追加「缓存盲区」提示；Canvas 导出改账单体检样式；深链参数 = cb/bl(账单逗号串)/cr(中转¥)/cn/cp/ct（旧 cf/cc 兼容忽略）
- 冒烟已锁：deploy.sh 检查 og.png 200 / analytics.js 200 / umami 双端点 / og:image+twitter:card+shareBar+无 `--:00`
- 流量口径: wd nginx vhost 日志（autorev `traffic-baseline.sh` 同族，豁免 IP + bot 过滤）

## 红线（继承 autorev 纲领 AUTONOMOUS_REVENUE_CHARTER.md）

- 预算 $0 新增；不编造数据——价格声明必须带来源链接 + 生效日期；不刷量不自购
- 不把「Arena 分数 ÷ 价格」做成连续排名（分数无真实零点，会被技术社区挑战）；峰谷建议只基于 verified 规则
- 生成素材商用授权未确认前不发布（autorev WAITING_FOR_HUMAN 管）
- i18n key 集不一致会被 test 拦——改 en.json 当轮同步 5 语言

## 平台户口（两实例并存，别混）

- **WSL localhost:13000** = 本仓派发户口（project `e217652d-edfc-40df-bb38-14027edc4795`，version `67ecfa6b`，飞书 sheet=modelprice `xQObT6`）——本仓开发任务派在这里
- **WSL localhost:13000 同时是价格核对 cron 的派发目标**（2026-12-12 定时任务迁 WSL 后, exit 2 自动派的核对 task 就在本实例 modelprice 户口）；Mac 127.0.0.1:13000 的同名项目已停派（Mac launchd 已卸载）——历史核对 task 才在那边

## 能力声明

| 能力声明 / 派发边界 | `docs/capabilities.md` —— 当前能力 / 未来方向 / 协助边界 / 平台角色 / 怎么使用 |
|---|---|
