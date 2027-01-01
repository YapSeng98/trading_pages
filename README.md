# XAUUSD 黄金交易中心 · Gold Trading Hub

每日黄金（XAUUSD）盘面分析与交易策略参考站。纯静态网站，可直接用 GitHub Pages 托管。

## 页面

| 文件 | 说明 |
|------|------|
| [`index.html`](index.html) | 首页 · 导航中心 |
| [`daily.html`](daily.html) | **每日深度分析**（每日更新，也显示在黄金页里）— 先看实时结论和“写完之后的变化”，再看今天怎么做、场景、关键价位（按实时价格标注已跌破 / 已突破）、时段、日历；背景资料可折叠 |
| [`report.html`](report.html) | **黄金 XAU/USD**（主功能）— 黄金的一切都在这一页：浏览器端用现货金 K 线实时计算 W / D / 4H / 1H / 15M 的方向，五个周期同向才给出入场方案并算好手数；持仓跟踪、新信号浏览器提醒、问 Claude；下方「分析 · 消息 · 日历」里是每日分析、快讯、日历与风险（每天 10:10 SGT 更新）。「成绩记录」只放真实记录 |
| [`gold-signal.html`](gold-signal.html) | **简易黄金信号**（英文，独立页面，不在导航栏里）— 一个大字答案：Buy / Sell / Wait，用 Coinbase 的 PAXG 实时计算，附虚拟交易日记。规则与黄金页不同（止损在 1H 摆动点外，目标 2R），2007–2026 回放约为打平，只供练习 |
| [`btc.html`](btc.html) | **比特币 BTC/USD** — 同一套五周期规则，用币安 BTC/USDT 实时计算；附 2018 年以来的回放成绩（`data/btc-backtest.json`）：规则在比特币上优势不明显，页面照实写出 |
| [`forex.html`](forex.html) | **外汇趋势扫描** — 同一套黄金规则原样用在 11 个货币对上（只看外汇），在浏览器里实时计算 |
| [`stocks.html`](stocks.html) | **股票精选** — 美 / 新 / 马的成长股与股息股，每只股票有图表与统计（见下方「股票行情」） |
| [`potential.html`](potential.html) | **潜力精选** — 美 / 新 / 马的低价高成长股 |
| [`journal.html`](journal.html) | **盈亏日历** — 自己记录每天的盈亏，月历、每周与全年合计、累计曲线；可从 MT5 的历史报告导入。记录先存在本机，登录后同步到云端（Supabase，表见 `supabase/journal.sql`，每人只看得到自己的记录），也可导出备份 |
| [`news.html`](news.html) | 市场快讯 — 最新黄金消息聚合、明日关键价位、来源链接 |
| [`risk.html`](risk.html) | 未来风险与计划 — ForexFactory 经济日历、前瞻情景、分阶段交易计划、风险铁律 |
| [`strategy.html`](strategy.html) | 策略与形态手册 — 9 形态图鉴、4 套策略、K 线信号、交易心法 |

**股票行情**：`stocks.html` 的价格、涨跌、52 周区间和股息率来自 `data/quotes.json`，由 `scripts/update_quotes.py`（Yahoo Finance 日线）生成，GitHub Actions 工作流 `.github/workflows/quotes.yml` 每个交易日运行两次；页面由 `assets/stocks-live.js` 在浏览器里填入。手动更新：`python3 scripts/update_quotes.py`。

**黄金数据**：`report.html` 的 K 线是现货金 XAU/USD（Dukascopy 公开图表数据，按纽约 17:00 换日），连不上时改用 Binance 的 PAXG 并提示。`.github/workflows/market.yml` 用同一套引擎生成 `data/xau-state.json`（价位、各周期方向、结论）和 `data/calendar.json`（本周美国数据），另有快讯、比特币和相关市场的数据文件，并由 `scripts/xau_track.js` 把每个信号当作纸面交易跟到止损或目标（`data/xau-signals.json`）。每日刷新任务的数字都取自这些文件。运行频率：周一至周五约每 15 分钟一次，周末每 6 小时一次；GitHub 的定时常常迟到或漏跑，所以每次运行结束时由 `scripts/keep_going.sh` 接着启动下一次（详见 `market.yml` 开头的说明）。手动更新：`node scripts/update_gold.js`、`python3 scripts/update_calendar.py`。

**工作流一览**（`.github/workflows/`）：`market.yml`（市场数据，见上）、`quotes.yml`（股票行情，每个交易日两次）、`update-price.yml`（每小时改写 `news.html` 里的静态金价；截至 2026-12-09 它从未产生过提交，页面上的金价本来就由浏览器实时获取）。

**实时金价**：所有带价格的页面通过浏览器端 fetch（`api.gold-api.com`，免费无密钥，CORS 开放）实时刷新，每 60 秒更新一次。首页与每日页另含 TradingView 实时图表/报价组件。

## 本地预览

直接用浏览器打开 `index.html` 即可，无需构建。

## 部署到 GitHub Pages

仓库 Settings → Pages → Source 选择 `main` 分支 `/ (root)`，保存后访问
`https://<用户名>.github.io/<仓库名>/`。

## 自动刷新（Cloud Agent）

网站文字内容由一个 Claude Code **云端定时任务**（CCR routine）自动刷新，无需手动操作。

- **频率**：每天一次，新加坡时间 10:10
- **Cron**：`10 2 * * *`（UTC）
- **流程**：云端 agent 读取仓库里的数据文件（`data/xau-state.json`、`data/calendar.json`、`data/quotes.json`）取得所有数字，联网搜索只用来了解行情背后的原因，然后更新 `daily.html` / `risk.html` / `stocks.html` / `potential.html` 的文字并推送到 `main`。周一另做一次股票研究内容的深度刷新。规则见 `CLAUDE.md`
- **更新凭证**：首页页脚显示 `⟳ 自动刷新 · 最后更新 YYYY-MM-DD HH:MM SGT`，可据此确认上次刷新时间
- **管理**：https://claude.ai/code/routines/trig_01LkvxUQJ5hfe3EJacyN5Zrf （查看运行记录、改时间、停用）

> 注意：实时金价与 TradingView 图表始终为浏览器端实时数据，与定时任务无关；定时任务刷新的是**文字分析内容**。

## 手动更新流程（备用）

若需手动刷新而非等待定时任务：

1. 用新的当日分析替换 `daily.html` 的正文内容
2. 更新 `index.html` 顶部的价格、偏向标签与日期、页脚时间戳
3. 先 `git pull`（GitHub 上的自动任务每天推送几十次，本地副本很快落后），再只提交改过的两个文件并推送：`git add daily.html index.html && git commit -m "Update daily analysis" && git push`。不要用 `git add -A`：它会把本地的 `.claude/` 设置文件一起提交。

## 免责声明

本站内容仅供参考，不构成投资建议。XAUUSD 交易具有高风险，可能导致本金损失。
