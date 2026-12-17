# Trading Journal

ICT 交易日志 + 学习笔记 + 统计仪表盘 + AI 导师。

- 交易和每日日志用 **Markdown + YAML frontmatter** 记录，Git 管理版本
- 前端（pnpm + Vite + React + TypeScript）负责回顾、可视化和统计
- 概览分列**实际净盈亏、累计 R、风险加权平均 R**，记录方式参考《Trade Psychology & Effective Journaling》：既统计结果，也统计执行过程和心理状态
- 学习笔记覆盖 ICT 概念（附 K 线示意图）和交易心理；导师资料从 [@Keyshotvv](https://x.com/Keyshotvv) 的公开内容提炼，配合 Claude Code 的 `keyshot-mentor` skill 点评日志
- [Discord 交易工作台](docs/DISCORD.md) 记录 Veath TJ 的频道分工、数据流、版本计划和验收条件

## 快速开始

```bash
pnpm install
pnpm dev              # 启动仪表盘 http://localhost:5173
pnpm new:trade NQ     # 新建交易 → journal/trades/YYYY/YYYY-MM-DD-nq-01.md
pnpm new:day          # 新建今天的日志 → journal/days/YYYY-MM-DD.md
pnpm new:bias         # 新建今天的 Agent偏见 → journal/agent-bias/YYYY-MM-DD.md
pnpm trade:chart <id> # 用 Binance 永续或 FXCM Bid K 线生成交易复盘图（日线 / 4H / 1H / 15m）
pnpm trade:sync <id>  # 用币安只读 API 同步实际成交：仓位、均价、扣费后盈亏、初始止损（Key 在 .env.local）
pnpm trade:sync --fxcm  # 查看 FXCM Demo 最近 30 个日历日的已平仓交割单
pnpm bias:watch       # 终端行情列表（现价、相对昨收的涨跌）+ 监控今天 Agent偏见里的标的，出现清扫 / 收回 / 信号时提醒
pnpm x:watch          # 默认约每 600 秒监控指定 X 账号的发帖和回复，可用 --every <秒> 调整，推送到 Telegram（配置见 .env.local）
pnpm diagrams         # 重新生成笔记中的 K 线示意图（notes/<主题>/img/*.svg）
pnpm mentor:collect   # 生成导师内容采集脚本（复制到剪贴板，在 X 页面控制台运行）
pnpm mentor:ingest    # 合并下载的采集结果，生成待提炼清单
pnpm test             # 单元测试
pnpm build            # 类型检查 + 打包
```

### 终端行情监控

运行 `pnpm bias:watch` 可在终端内原地刷新行情。窗口放不下整张表时，按 ↑ / ↓ 滚动，按 Page Up / Page Down 翻页，Ctrl+C 返回命令行。`pnpm bias:watch --once --no-notify` 输出一轮快照。列表先展示 FXCM Demo 的 15 个自选标的，按股指、贵金属、能源、美元直盘、交叉盘排列；随后展示 Binance 的 7 个 USDT 永续，按 ETF、贵金属、能源、加密货币排列。TradingView 分组展示 `TVC:DXY`（美元指数）和 `CBOE:VIX`（标普 500 波动率指数）。分类、顺序及代码映射都在 `scripts/bias-watch/watchlist.ts`。

FXCM 行情在本地 Node.js 24 下运行。新机器先运行一次 `pnpm fxcm:setup`，脚本用系统的 `unzip` 解开官方示例、核对 SDK 的 SHA-256，并缓存到 `data/fxcm/`。将 Demo 登录名和密码分别填入本机 `.env.local` 的 `FXCM_DEMO_USERNAME` 和 `FXCM_DEMO_PASSWORD`。[SDK 发布方的历史行情示例](https://docs.gehtsoftusa.com/fclite/get_historical_prices_for_an_instrument_instrument.html)

FXCM 行显示最近的 Bid 和报价时间。Bid 缺失或超过 60 秒未更新时，脚本会核对最近已收盘的 1 分钟 Bid K 线，保留时间较新的报价。报价时间带 `*` 表示采用分钟收盘价，时间为该 K 线的起点。休市或暂时取不到更新数据时，保留最后已知的价格和时间，并标注「暂无新报价」。FXCM 的「昨收」取 Demo 的上一根日 K 的 Bid 收盘价，Binance 取 USDT 永续合约上一根日 K 的成交收盘价。DXY 使用 TradingView 日线的 `close` 和 `close[1]`。VIX 的点位取自 TradingView，昨收按该报价的纽约交易日，从 [Cboe 官方日收盘记录](https://www.cboe.com/tradable_products/vix/vix_historical_data) 中取前一条。官方记录未更新到足以确认昨收时，VIX 只显示点位。涨跌额 = 最新价 − 昨收，涨跌幅 = 涨跌额 ÷ 昨收 × 100%。各标的随所属行情源的新日 K 换日。休市期间继续显示最后一个交易日的涨跌，日线不足两根时涨跌额和涨跌幅显示为 `—`。

`bias:watch` 每轮刷新都会通过 TradingView 的网页内部接口读取 DXY 和 VIX。TradingView 的 Cboe 免费指数行情延迟 15 分钟。按 TradingView 条款，自动查询该接口需要事先取得其书面许可。[TradingView 数据覆盖](https://www.tradingview.com/data-coverage/) · [TradingView 使用条款第 12 节](https://www.tradingview.com/policies/)

在 Agent偏见的 `watch[].symbol` 中可写 `FX:USOIL`、`FX:EURUSD` 等自选代码。终端按已收盘的 FXCM 15 分钟 Bid K 线判断阶段。`--symbol FX:USOIL` 只筛选下方的偏见监控，顶部仍展示整份行情列表。

## 部署

推送到 `main` 后，GitHub Actions（`.github/workflows/deploy.yml`）会自动跑测试、打包并部署到 GitHub Pages：
<https://veath.github.io/trading-journal/>

新增交易或笔记后 push 即可更新线上仪表盘。注意仓库是公开的，交易记录对所有人可见。

## 页面

| 页面 | 内容 |
|---|---|
| 概览 | 核心指标、权益曲线（累计 R + 回撤）、R 分布、执行质量、错误的代价、分维度统计；可按时间 / 策略 / 品种筛选 |
| 交易 | 交易列表，点击查看详情（字段、行情图、截图、复盘正文），支持上一笔 / 下一笔 |
| 每日日志 | 盘前计划、心理检查、盘后复盘，并汇总当天交易的 R |
| Agent偏见 | AI 给出的看法和建议（不是你自己的计划），按天归类；详情页是当天要关注的标的，带行情图和点位标注，不进入统计 |
| 学习笔记 | 渲染 `notes/` 下的 Markdown 和插图，按主题分组：ICT、交易心理 & 日志、导师、自然交易理论、RSI |

## 目录结构

```
journal/
  trades/YYYY/        每笔交易一个 .md
  days/               每日日志
  agent-bias/         Agent偏见：每天一个 .md，AI 的看法和建议
  screenshots/        图表截图，以及 trade:chart 生成的复盘图
  charts/             复盘图的旁注（<id>.json：时区、EQH、信号 K 等手动标注）；Agent偏见的标注是 bias-<日期>-<symbol小写>.json
  templates/          trade.md / day.md / agent-bias.md 模板
notes/                学习资料
  ict/                ICT 概念、模型、检查清单、术语表；img/ 为生成的 K 线示意图
  psychology/         交易心理与日志方法、情绪词汇表、错误分类、交易计划模板、课程笔记
  mentors/keyshotvv/  导师资料：风格画像、交易规则、心态、原帖索引
  natural-trading-theory/  自然交易理论
  rsi/                RSI 等指标
docs/STATS.md         统计指标定义与解读
scripts/
  new-entry.ts        新建交易 / 日志
  trade-chart/        交易复盘图生成器
  diagrams/           K 线示意图生成器（数据在 ict.ts / rsi.ts / vwap.ts / frvp.ts / ema.ts / macd.ts / ntt.ts / pa.ts）
  mentor-sync/        导师内容同步：采集 → 合并 → 待提炼清单
.claude/skills/
  keyshot-mentor/     导师 skill：点评日志、分析行情、布置练习、更新导师资料
.github/workflows/    GitHub Pages 部署
data/                 本地数据（导师原文等，已 gitignore，不提交）
src/
  types.ts            数据模型（字段说明见注释）
  lib/parse.ts        frontmatter 解析、R 计算、胜负判定
  lib/stats.ts        统计：胜率、盈亏比、期望值、回撤、分组等
  lib/load.ts         通过 import.meta.glob 加载 journal/ 与 notes/
  pages/ components/  界面
```

## 记录一笔交易

模板见 [`journal/templates/trade.md`](journal/templates/trade.md)。必填只有 `date / symbol / direction / strategy`，其余越完整，统计维度越多。

| 分组 | 字段 |
|---|---|
| 基本 | `date` `time` `symbol` `accountType`(live/demo) `direction`(long/short) `status`(closed/open/missed) |
| ICT 背景 | `strategy` `setup` `session` `timeframe` `htfBias` `biasCorrect` `drawOnLiquidity` `liquiditySweep` `pdArrays` |
| 价格 | `entry` `stop` `target` `exit` `r` `size` |
| 结算与风险 | `pnl`（已扣费） `fees`（费用明细） `pnlCurrency`（结算币种） `initialRisk`（整笔初始风险金额） `riskEstimated`（是否估算） |
| 心理 & 执行 | `grade`(A+/A/B/C) `followedPlan` `confidence`(1-5) `emotions.before/during/after` `mistakes` |
| 其他 | `tags` `screenshots`（文件名，图片放 `journal/screenshots/`） |

- 执行纪律用 `followedPlan` 记录。本人复盘或原计划与成交记录能核实时填 `true` 或 `false`，其余留空，已平仓交易在账本显示「待核」。导师对形态的评价写在 `grade` 和复盘正文。
- 实盘填 `accountType: live`，模拟盘填 `accountType: demo`。概览、交易账本和每日日志的交易汇总共用账户切换，默认显示实盘。历史日志缺少此字段时沿用实盘口径，带 FXCM Demo 交割单票号注释的历史记录归入模拟盘。
- 选择「最新交易日」查看当前账户最新日志日期的三项结果。金额按币种分列，风险加权平均 R 只取净盈亏与风险金额齐全的配对样本。详见[统计说明](docs/STATS.md#三项交易结果)。
- `initialRisk` 填整笔正金额，与 `pnl` 同币种。估算时写 `riskEstimated: true`。USDT 线性合约可按初始止损距离和标的数量估算。未知点值的 CFD 留空，避免错用合约数量。
- `pnpm trade:results <交易ID> [更多交易ID...]` 用仪表盘的同一套函数为 Discord 日报和交割单复算，只读本地日志。
- 填了 `entry / stop / exit` 自动计算 R；填了 `target` 计算计划 R:R
- 分批止盈、移动止损等无法用单一出场价表达时，直接写 `r:`（优先级最高）
- `status: missed`：符合计划但没做的机会，用「如果做了」的 exit 计算潜在 R，不计入正式统计
- 正文按模板写：交易前计划 → 交易中执行 → 交易后复盘 → 一句话教训

### 行情图

交易详情页和 Agent 偏见页使用 TradingView `lightweight-charts`。Binance 永续图读取公开 K 线。FXCM 图读取 Demo 的原生 Bid K 线，使用同一份自选代码映射。

- 默认可切换日线 / 4H / 1H / 15m，旁注的 `timeframes` 可指定周期。优先打开交易记录的 `timeframe`，没有匹配时打开列表最后一个周期
- 入场、止损、目标、出场画成价格线，入场 / 出场 K 线加箭头；`journal/charts/<id>.json` 里的 zones / lines / marks 同样会画上去
- 在日志或 Agent 偏见中填 `symbol: FX:USOIL`、`FX:EURUSD` 等；也可在旁注的 `symbol` 中覆盖行情代码。Binance 的 `CLUSDT` 和 FXCM 的 `FX:USOIL` 分别取对应来源的价格。
- 用 `pnpm dev` 打开本地仪表盘，FXCM 登录和历史行情查询在本机 Node 进程完成。持仓中的交易和观察中的 Agent 偏见每 30 秒刷新。SDK 和 Demo 登录配置见上面的「终端行情监控」。
- 已平仓的交易图最多保留平仓后 7 个自然日的 K 线。平仓时间取 `journal/charts/<交易ID>.json` 的 `exitTime`（按 `tz`）；旧日志缺少平仓时间时，从日志入场时间算 7 天。
- GitHub Pages 使用静态行情。新增或更新 FXCM 日志、偏见后，在本机运行 `pnpm fxcm:charts`，将生成的 `public/fxcm-charts/*.json` 随日志一起提交。命令只导出相应图表用到的 Bid OHLC 和时间，网页会标出快照时间。
- 行情图正常时不再显示 `trade:chart` 生成的静态复盘图；浏览器拉不到行情（网络或地区限制）时，自动改为显示这些静态图兜底

### 复盘图（静态 SVG）

需要静态图（GitHub 上直接查看、离线归档）时，可以用同样的行情生成复盘图：

```bash
pnpm trade:chart 2026-10-28-btc-01
```

- 按标的读取 Binance 或 FXCM 行情，默认生成 `journal/screenshots/<id>-1d.svg`、`-4h.svg`、`-1h.svg`、`-15m.svg`，并自动写入交易的 `screenshots`
- 入场、止损、目标、出场自动标注；EQH、信号 K、震荡区间等写在 `journal/charts/<id>.json`（时间按其中的 `tz` 解释，默认纽约时间）
- 用旁注的 `timeframes` 指定要生成的周期
- 平仓后在旁注里填 `exitTime` 再运行一次，图会延伸到出场位置。FXCM 交易还会同时生成该笔交易的网页 K 线快照。

### 从币安同步实际成交

不用手抄交割单：用币安的 **只读** API Key 查这笔交易的实际成交，自动算出仓位、成交均价和扣费后盈亏，并从条件单里找出初始止损和止盈。

```bash
pnpm trade:sync 2026-11-04-qqqusdt-01          # 预览
pnpm trade:sync 2026-11-04-qqqusdt-01 --write  # 写回交易文件
pnpm trade:sync --pending --write              # 所有 size / pnl / fees 还空着或标了「待补 / 估算」的已平仓交易
```

- Key 在币安「API 管理」创建，**只勾「允许读取」**，建议绑定 IP；写进 `.env.local`（不会提交）：`BINANCE_API_KEY=...`、`BINANCE_API_SECRET=...`。脚本会检查 Key 的权限，开了交易、提现等权限就拒绝使用
- 按交易的 `date` + `time`（时区同旁注 `tz`）找第一笔开仓成交，累计到仓位归零；`pnl` = 已实现盈亏 − 手续费 + 资金费
- 持仓期间的第一张止损条件单作为初始止损填进 `stop`（之后的移动止损只打印，不替换初始风险），第一张止盈条件单填进 `target`；同时打印是止损单触发还是手动平仓
- 只填空着或标了「待补 / 估算」的 `size` / `pnl` / `fees` / `stop` / `target`，手写的值不覆盖；`entry` / `exit` 参与 R 的计算，只在空着时填，否则只打印对比
- 币安只能查最近约 6 个月的成交、约 3 个月的资金费，平仓后尽早同步

每日日志模板见 [`journal/templates/day.md`](journal/templates/day.md)：`mood` `sleep` `dailyBias` `news` `maxTrades` `maxLossR` `rulesFollowed`。

### 从 FXCM Demo 获取交割单和回填日志

复用终端行情监控的本地 SDK 和 Demo 登录配置。命令按日期请求官方账户报表，列出已平仓票的数量、开平仓时间与价格、佣金、隔夜利息和净盈亏。时间统一显示为 UTC，终端同时列出 FXCM 实际返回的起止时间。新账号的报表最早从开户时间开始。[FXCM 交割单说明](https://www.fxcm.com/public-docs/fclite/trading/reporting/)

```bash
pnpm trade:sync --fxcm --from 2026-11-01 --to 2026-11-28 --save
pnpm trade:sync --fxcm <交易日志ID>                         # 预览
pnpm trade:sync --fxcm <交易日志ID> --ticket <票号>         # 核对指定票号的预览
pnpm trade:sync --fxcm <交易日志ID> --ticket <票号> --write # 确认预览后写回
```

- `--save` 将官方原始报表 `statement.xml` 和已平仓明细 `closed-trades.csv` 存入私有的 `data/fxcm/statements/` 子目录。每次导出使用独立目录。一个登录名管理多个交易账号时，用 `--account <交易账号>` 选择。
- 按日志 ID 查询时，默认从日志日期前一天查到今天，可用 `--from`、`--to` 调整。匹配使用品种（如 `FX:USOIL` 或 `EUR/USD`）、方向和开仓时间，日志时区按旁注 `tz`，默认纽约时间。允许记录时间前后各 10 分钟，没有时间则按日志当地日期匹配。多张候选票会逐张列出。单张票对应一篇日志，用 `--ticket` 消除歧义。
- `--write` 只补已平仓日志。空着或标为待补、估算的 `size`、`pnl`、`fees` 可回填，`entry`、`exit` 只补空值。数量沿用报表单位（外汇为基础货币数量，CFD 为合约数），净盈亏取 `net_pl`，手续费将 `comm` 换算为支出正数，金额均为账户币种。来源票号保存在回填字段的注释里。初始止损和止盈仍以原日志为准。[FXCM 已平仓字段定义](https://forex-connect-api-docs.fxcorporate.com/Python/CAS.tables.closed_trades)

## 统计指标

完整定义见 [docs/STATS.md](docs/STATS.md)。

- **结果**：胜率（不含保本）、盈亏比、期望值、利润因子、胜率优势（胜率 − 保本胜率）、最大回撤、连胜 / 连亏、SQN
- **过程**：按计划执行率、按计划 vs 违反计划对比、平均计划 R:R、盈利单兑现率、错误的代价、错过的机会
- **分维度**：Setup · 时段 / Killzone · 策略 · 品种 · PD Array · 评级 · 星期 · 方向 · HTF Bias 是否正确 · 交易前情绪 · 信心

`|R| < 0.1` 视为保本，阈值在 `src/lib/parse.ts` 的 `BREAKEVEN_THRESHOLD`。

## 学习笔记

- **ICT**：从 [学习路线](notes/ict/00-overview.md) 开始，依次是市场结构、流动性、PD Arrays、时间、HTF Bias、交易模型、风险执行；FVG、Order Block、Breaker、Unicorn、Power of 3、2022 Model 等配有 K 线示意图
- **交易心理 & 日志**：从 [目录](notes/psychology/00-overview.md) 开始；[情绪词汇表](notes/psychology/02-emotions.md) 和 [错误分类](notes/psychology/05-mistakes.md) 定义了日志中 `emotions`、`mistakes` 的统一用词
- **PA（价格行为）**：从 [学习路线](notes/pa/00-overview.md) 开始，依次是 K 线解读、信号 K 与入场、结构、趋势与通道、区间、常见形态、突破与失败突破、与 ICT 结合；信号 K、H2、Spike + 通道、区间 MM、三推楔形、失败突破等配有 K 线示意图
- **示意图**：改 `scripts/diagrams/` 下对应主题文件（`ict.ts`、`rsi.ts`、`vwap.ts`、`frvp.ts`、`ema.ts`、`macd.ts`、`ntt.ts`、`pa.ts`）中的 K 线数据和标注，运行 `pnpm diagrams` 重新生成，不要手改 SVG。仪表盘里这些图显示为可拖动、缩放、悬停看价格的交互图（同一份数据，用 `lightweight-charts` 绘制），GitHub 上显示 SVG；RSI、VWAP、成交量分布、EMA、MACD、Fib 回撤 / 趋势时间、量能曲线由 `calc.ts` 从 K 线算出

## AI 导师

`.claude/skills/keyshot-mentor/` 以 [导师资料](notes/mentors/keyshotvv/00-profile.md) 中的规则为标准，在 Claude Code 中直接说：

- 「让导师点评我今天的交易」「按 Keyshot 的标准复盘 2026-10-27-nq-01」：读取日志，逐项对照规则，给出结论、问题和作业
- 「导师怎么看这个行情」+ 日线 / 4H / 进场周期截图：按他的流程做情景分析（看不到实时行情，需要你提供图）
- 「更新导师资料」：见下一节

公开导师笔记使用转述，附原帖链接；导师不以他本人身份发言，也不提供投资建议。

## 更新导师资料

导师资料（`notes/mentors/keyshotvv/`）来自 [@Keyshotvv](https://x.com/Keyshotvv) 的公开内容，不定期同步：

1. `pnpm mentor:collect`：生成采集脚本并复制到剪贴板，自动从上次同步到的时间点继续
2. 在已登录 X 的浏览器先后打开 `https://x.com/Keyshotvv`（帖子）和 `https://x.com/Keyshotvv/with_replies`（回复），分别在控制台（Cmd+Option+J）粘贴运行，等它自动滚动完成并下载 JSON。两个页面内容不重叠，原创推文只在「帖子」页
3. `pnpm mentor:ingest`：读取「下载」目录中帖子、回复（以及补采提问）各自最新的采集文件，去重后合并到 `data/mentors/keyshotvv/posts.json`，生成 `digest-*.md` 待提炼清单
4. 对助手说「更新导师资料」时，助手还会检查 B 站、YouTube 视频答疑及导师社区的六个频道，核对跨平台重复内容，更新索引并按主题[增量同步到 Discord](docs/DISCORD.md#导师资料增量同步)。六个免费频道的有效分享会同步补入[导师画像](notes/mentors/keyshotvv/00-profile.md)、[交易规则](notes/mentors/keyshotvv/01-rules.md)、[心态与成长](notes/mentors/keyshotvv/02-mindset.md)及[来源索引](notes/mentors/keyshotvv/sources.md)。公开笔记只保留转述和来源直链。私密「导师观点」还会同步[三篇完整专题](docs/DISCORD.md#三篇完整专题)，各章保留出处，选段附导师原话。单独运行入库命令只整理本地数据，发布由助手在更新流程中通过已登录的 Discord 完成。

回复会同时记下被回复的那条推文（通常是粉丝的提问），方便理解简短的回答；已有的回复可以用 `pnpm mentor:collect --questions 2026-11-13 --until 2026-11-16` 补采。补采按原帖 ID 和时间核对，覆盖纯图及链接卡片。已核对的图片或视频可在本机 `data/mentors/keyshotvv/media-notes.json` 通过 `x:帖子ID` 关联 `url` 和 `note`。私密阅读稿单独显示整理者的媒体说明，原帖文字保持原样。

原始快照只保存在本地 `data/`（不提交）。私密阅读稿和 Veath TJ 的私密论坛保留原话及去标识的上文，区分导师本人、社区整理和助手概括。公开仓库只收录转述和公开来源。第一次运行时没有本地数据，会从今年 1 月 1 日开始采集。
