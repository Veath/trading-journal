# AGENTS.md

给在本仓库工作的 AI 编码助手的说明。面向用户的介绍见 [README.md](README.md)。

## 项目背景

- 仓库主人是 ICT 策略交易者，正在学习《Trade Psychology & Effective Journaling》，也在学自然交易理论、RSI 等。
- 仓库内容：**交易数据**（`journal/`）、**学习资料**（`notes/`，含导师资料 `notes/mentors/`）、**仪表盘代码**（`src/`）、**脚本**（`scripts/`）、**导师 skill**（`.claude/skills/keyshot-mentor/`）、**本地数据**（`data/`，gitignore）。
- 与用户交流、写文档和界面文案都用**中文**；ICT 术语保留英文原文（FVG、Order Block、Killzone、DOL、Silver Bullet 等）。

## 常用命令

```bash
pnpm dev             # 开发服务器
pnpm test            # vitest 单元测试（src/lib/*.test.ts、scripts/diagrams/*.test.ts）
pnpm typecheck       # tsc --noEmit
pnpm build           # 类型检查 + vite build
pnpm new:trade NQ    # 按模板新建交易
pnpm new:day         # 按模板新建当日日志
pnpm new:bias        # 按模板新建当日 Agent偏见
pnpm trade:chart <id># 用 Binance 永续或 FXCM Bid K 线生成复盘图到 journal/screenshots/
pnpm trade:sync <id> # 用 Binance 只读 API 查实际成交和条件单，填 size / pnl / fees / stop / target（预览；--write 写回；--pending 处理所有待补的已平仓交易）
pnpm bias:watch      # 终端行情列表 + 轮询当天 Agent偏见的标的，阶段变化时响铃 + macOS 通知
pnpm x:watch         # 监控 scripts/x-watch/watchlist.ts 里 X 账号的发帖和回复，推送到 Telegram（TG_BOT_TOKEN / TG_CHAT_ID 在 .env.local；data/x-watch/browser 是保存 X 登录的独立 Chrome 目录）
pnpm diagrams        # 由 scripts/diagrams/*.ts 生成 notes/<主题>/img/*.svg
pnpm mentor:collect  # 生成 X 采集脚本（会覆盖用户剪贴板）
pnpm mentor:ingest   # 合并采集结果到 data/，生成 digest 清单
pnpm mentor:discord  # 核对导师原话归档和三篇完整专题，整理本地待发批次与回执
```

改动代码后至少跑 `pnpm typecheck && pnpm test`。

## 架构

- 没有后端也没有数据库。`src/lib/load.ts` 在构建时用 `import.meta.glob` 读取 `journal/**/*.md` 和 `notes/**/*.md`。
- 数据流：Markdown → `parse.ts`（解析 frontmatter，计算 `rMultiple`、`plannedRR`、`outcome`）→ `stats.ts`（纯函数统计）→ `pages/` 渲染。
- 路由是 `src/lib/router.ts` 里的极简 hash 路由（`#/trades/:id`、`#/notes/...`），不要引入 react-router。
- 统计图表用手写 SVG（`EquityChart`、`RHistogram`），不要引入图表库。K 线类图表例外，统一用 TradingView 的 `lightweight-charts`：交易详情的行情图 `TradeChart`，以及笔记里的交互示意图 `DiagramChart`。两者共用 `src/lib/chartTheme.ts`（配色）和 `src/lib/chartOverlay.ts`（区域、线段、括号、竖线、成交量分布、右侧标签等标注，横坐标用 K 线下标）。lightweight-charts 内部用 `<table>` 排版，`styles.css` 里有对应的样式隔离，改表格样式时注意不要影响它。
- 行情图由 `src/lib/chartMarket.ts` 统一解析旁注、标的和时间范围。Binance 永续使用公开接口，FXCM 在本地 Vite 开发服务和复盘图脚本中复用 Node 行情客户端。GitHub Pages 使用本地 `pnpm fxcm:charts` 导出的 `public/fxcm-charts/` 快照。已平仓交易最多显示平仓后 7 天，缺 `exitTime` 按入场时间截取。
- 样式集中在 `src/styles.css`，颜色用 CSS 变量。站点**只有深色主题**（暖黑底 + 香槟金强调，标题用 Didot / 宋体衬线、标签用等宽小号大写字、细线分隔），不要再加浅色模式。盈利 = 绿色（`--pos`），亏损 = 红色（`--neg`），与 K 线图的看涨 / 看跌同色；数字始终带 +/- 号。
- K 线类图表（`TradeChart`、`DiagramChart`、`scripts/diagrams` 生成的 SVG、交易复盘图）另用 `--chart-*` 变量：站点内的 K 线图沿用暖黑底、K 线为米白（阳线空心、实体透明，阴线实心）；`scripts/diagrams` 生成的 SVG 会在 GitHub 上看，仍保留浅色（米色纸面 `#e8e0d3` + 黑白 K 线）和深色两套。颜色语义：看涨 / 看跌 = 绿 / 红（`--chart-bull` / `--chart-bear`，与盈亏色一致）；入场 = 蓝（`--chart-accent`）；关键区 / HTF 区 = 赭黄（`--chart-key`）；FRVP POC = 紫（`--chart-poc`）；红色不要用于方向和亏损以外的含义。区域标注只填充、不画边框（中性区保留虚线边）。改配色时 `styles.css` 和 `render.ts` 的 `STYLE` / `INDICATOR_STYLE` 要同步。
- 部署：push 到 `main` 触发 `.github/workflows/deploy.yml`，测试 + 构建后发布到 GitHub Pages；`vite.config.ts` 的 `base` 由 CI 的 `BASE_PATH` 设为 `/trading-journal/`。

## 数据约定

- 数据模型以 `src/types.ts` 为准。新增字段时，要同步改 `types.ts`、`journal/templates/trade.md`（或 `day.md`）、`README.md` 的字段表；需要参与统计的，还要改 `stats.ts` / `Dashboard.tsx` 的 `DIMENSIONS`。
- **单笔 R 口径**：`R = (exit - entry) / |entry - stop|`，空单取反；手填的 `r` 优先。`|R| < BREAKEVEN_THRESHOLD`（0.1）为保本。
- 仪表盘、Discord 日报和交割单均按 [三项交易结果](docs/STATS.md#三项交易结果) 分列实际净盈亏、累计 R、风险加权平均 R。用 `pnpm trade:results <交易ID...>` 复算同一批交易，按币种列出金额及风险加权结果，注明配对覆盖率和估算情况。
- 胜率**不含保本单**；只有 `status: closed` 进入统计；`missed` 单独统计；`open` 忽略。
- 交易文件名：`journal/trades/YYYY/YYYY-MM-DD-<symbol小写>-NN.md`，文件名（不含扩展名）即交易 id。
- 新增或修改指标时，同步更新 `docs/STATS.md` 的公式和解读，并在 `stats.test.ts` 补测试。
- 交易复盘图：`scripts/trade-chart/build.ts` 复用 `scripts/diagrams/render.ts`（`step`、`xLabels`、`yAxis` 选项）。需要判断的标注写在 `journal/charts/<id>.json`，标注必须基于实际拉取的 K 线数据，不要凭印象画；生成的 SVG 不要手改。FXCM 网页快照只写标的、周期、时间和 Bid OHLC，Demo 登录配置与账户报表只留在本机。
- `mistakes` 标签和 `emotions` 情绪词以 `notes/psychology/05-mistakes.md`、`02-emotions.md` 为准，分析或补录日志时使用这些统一名称。

## Discord 交易记录

- 用户要求在 Veath TJ 登记或更新交易时，按[每日复盘与单笔日志](docs/DISCORD.md#每日复盘与单笔日志)整理。盘中操作保留时间线，交易日志一笔一帖，每日复盘按交易日和账户类型各维护一条汇总，交割单按平仓日、平台及账户汇总。优先回读并编辑原日报，确认链接后在本机 `data/discord/daily/` 保存回执。仅有持仓快照时不填已实现盈亏和 R。频道权限、公开归档及交易日志写入仍按原授权范围处理。

## Agent偏见

- `journal/agent-bias/YYYY-MM-DD.md` 每天一个文件，`watch` 列出当天关注的标的，数据模型见 `src/types.ts` 的 `AgentBiasFrontmatter`。页面 `#/bias`（按天列表）、`#/bias/<日期>`（当天标的和行情图）。
- 终端行情列表保留 Binance 永续，FXCM 自选的代码映射见 `scripts/bias-watch/watchlist.ts`。FXCM 的 Bid 报价和 15m 历史通过 `scripts/fxcm/` 在本地 Node 读取；`pnpm fxcm:setup` 将官方 SDK 校验后缓存到 `data/fxcm/`。Demo 配置 `FXCM_DEMO_USERNAME`、`FXCM_DEMO_PASSWORD` 只在本机 `.env.local`，不能打印、提交或放入前端。
- 这里是 AI 的看法和建议，**不是用户的交易计划**：不进入统计，点评交易时也不能拿它当用户自己的规则。示例进场 / 止损只用于估算 R，不是交易指令。
- 用户要求时才新增；状态变化（`status`）也按用户要求或核对实际 K 线后更新，不要事后改写当时的判断。
- 计划进场区写在 `entryZone`，所有周期自动画成蓝色区域，不用在旁注里重复。
- 标注写在 `journal/charts/bias-<日期>-<symbol小写>.json`，格式与交易旁注相同，必须基于实际拉取的 K 线数据。
- `pnpm bias:watch [日期] [--symbol X] [--every 秒] [--once] [--no-notify]`：只读。顶部是行情列表（现价、相对昨收的涨跌额和涨跌幅，昨收取各自上一根原生日 K 的收盘价，FXCM 用 Bid、Binance 用 USDT 永续成交价、`TVC:DXY` 用 TradingView 日线的 `close[1]`，`CBOE:VIX` 按 TradingView 报价的纽约交易日取 Cboe 官方前一条日收盘；标的在 `scripts/bias-watch/watchlist.ts`，增删关注品种改这里）；下面监控 `watching` / `triggered` 且有 `entryZone` 的标的，当天没有 Agent偏见时只显示行情列表。判断逻辑在 `scripts/bias-watch/signal.ts`（有测试），模型固定为「15m 刺破 `entryZone` 外侧（偏多为 bottom）→ 收盘收回内侧 → 收盘突破清扫前最近的摆动点（MSS）」，清扫后连续 4 根收在外侧算放弃，没扫就收到 TP1 算错过。所以写需要监控的 Agent偏见时，`entryZone` 的外侧要是清扫位、内侧是收回位；回踩类计划不适用。时段、日线收盘等文字条件脚本不检查。

## 笔记约定

- `notes/<主题>/` 下用数字前缀控制顺序（`00-overview.md` 为目录页），第一行 `# 标题` 即导航名。
- 笔记之间用相对路径链接（`./02-liquidity.md`、`../ict/checklist.md`）；仪表盘会在站内跳转，指向仓库其他文件的链接会打开 GitHub。
- 笔记插图用相对路径引用（`![说明](./img/fvg.svg)`），仪表盘会自动解析。
- K 线示意图由 `scripts/diagrams/` 生成：在对应主题文件（`ict.ts`、`rsi.ts`、`vwap.ts`、`frvp.ts`、`ema.ts`、`macd.ts`、`ntt.ts`（自然交易理论）、`pa.ts`（价格行为），在 `all.ts` 登记）里改 OHLC 和标注，然后运行 `pnpm diagrams`，不要手改生成的 SVG。仪表盘里，笔记引用的这些 SVG 会自动换成 `DiagramChart` 交互图（`Notes.tsx` 按 `notes/<主题>/img/<file>.svg` 匹配定义），GitHub 上仍显示 SVG；所以新增标注类型时，`render.ts` 和 `DiagramChart.tsx` 要一起改。RSI / VWAP / Volume Profile / EMA / MACD / Fib 回撤与趋势时间 / 多空量能曲线由 `calc.ts` 从 K 线 + 成交量计算，不要手填指标值。`diagrams.test.ts` 会检查 OHLC 是否合法并测试指标公式。
- 新主题目录需要在 `src/pages/Notes.tsx` 的 `CATEGORY_LABELS` 里加中文名。
- `notes/psychology/course-notes.md` 是用户自己的课程笔记，不要代写课程内容；其余通用笔记不是课程摘录，不要声称出自该课程。

## 导师 skill 与同步

- 补采时最多使用 5 个工作标签页，其中 X 最多 2 个。优先复用一个 X 页面串行读取，第二个用于人工核对。碰到限流立即暂停，连续加载失败时也保存进度，恢复后从未完成项继续。不要关闭用户自己打开的标签页。
- `.claude/skills/keyshot-mentor/`：以 `notes/mentors/keyshotvv/` 的规则为标准点评日志、分析行情、布置练习、更新导师资料。具体流程以 SKILL.md 为准。
- 公开导师笔记（`notes/`）只保存转述和真实原帖链接。私密资料库和 Veath TJ 私密 Discord 采用原话优先，逐条保留已核实的正文、上文、日期、出处及变化。原话、提问、社区整理和助手解读必须分开。缺文、缺图、缺上文或存疑时明确标记，不从摘要还原。X 以 `data/mentors/*/posts.json` 或 digest 为准，视频以已核实的评论快照为准，Discord 以 Keyshotvv 交易之家免费频道里核实过的原消息为准。区分导师本人发言和社区整理，不编造观点。
- 不以第一人称冒充被引用的交易员。
- 同步流程：`pnpm mentor:collect` → 用户在已登录 X 的浏览器的「帖子」页（`x.com/<handle>`）和「回复」页（`/with_replies`）分别运行脚本并下载 JSON（两页内容不重叠，只采回复页会漏掉全部原创推文） → `pnpm mentor:ingest` → 按 skill 的「更新导师资料」提炼，并在 `00-profile.md` 的「更新记录」追加一行。
- `scripts/mentor-sync/`：`collector.js` 是浏览器端模板（`__HANDLE__` 等占位符由 `collect.ts` 替换），依赖 X 的 DOM（`article[data-testid="tweet"]`、`time`、`tweetText`）；采集为 0 条时优先检查这些选择器。长帖在时间线上会被截断（`tweet-text-show-more-link`），脚本滚动结束后会用 `history.pushState` 站内跳到原帖页按作者、帖子 ID 和发帖时间匹配补全，失败的仍记为 `truncated`。「回复」页的每条回复会记下被回复的推文 `replyTo`（取对话串里紧挨着的上一个 cell，没显示的同样跳原帖页取；`undefined` = 没查过，`null` = 没找到）；`pnpm mentor:collect --questions <起始日期> [--until <日期>]` 生成补采脚本，给未记录直接上文的回复补 `replyTo`，包括纯图和卡片，已有明确不可见记录的除外，下载 `<handle>-questions-YYYY-MM-DD.json`。digest 里回复上方的「问：」是别人的提问，只用来理解语境：带身份的原始快照仅留在 `data/`，私密社区展示去除账号和联系方式的上文与原答，公开笔记仅转述大意。`store.ts` 存储与 `nextSince`，`ingest.ts` 合并、去重并生成 `digest-YYYYMMDD-HHMM.md`。
- 用户已授权：说「更新导师资料」时，由 AI 用浏览器工具完成采集 + 下载 + 同步全流程，下载采集脚本生成的 `<handle>-posts/replies/questions-YYYY-MM-DD.json` 不需要再询问。授权只覆盖这类采集结果文件，下载其他文件仍要先问。
- 每次「更新导师资料」都要按 [Keyshot 导师 skill 任务四](.claude/skills/keyshot-mentor/SKILL.md) 检查 X 帖子、回复、B 站和 YouTube 视频评论及 Keyshotvv 交易之家六个已授权频道。提炼后自动执行 [Discord 增量同步](docs/DISCORD.md#导师资料增量同步)。用户已授权将核实的原话、去标识上文、整理要点和真实出处写入 Veath TJ 三个私密论坛的 13 个既有主题帖并维护目录。涉及「交易心得摘录」时同步维护本机 `data/trading-excerpts/` 和该私密论坛的对应原帖，优先引用已有归档，保留原帖地址。只发正文，不发附件。导师社区仅作只读来源。用户已确认每次更新都可将六个免费公开频道的有效内容转述和来源直链补入 `notes/mentors/keyshotvv/` 的现有四份笔记，无需重复询问。不得将用户私密服务器链接、账号、指纹、队列和回执写入公开笔记。不要改个人交易规则或日志。不采集 VIP、付款、返佣和其他成员发言。X 零新增也要检查视频、社区和未完成批次。按来源 ID、内容版本和语境去重，以 `originals-pending.json` 为原话队列，回读后才确认。无新增不发消息。不要把更新请求变成定时采集。

- 每次更新导师资料时，用户已授权一并维护 Veath TJ 私密「导师观点」的交易规则、心态与成长、交易体系演变三篇完整专题。按 [专题流程](docs/DISCORD.md#三篇完整专题) 核对三份笔记及选用原话，处理 `guides-pending.json` 的增量、旧页和首楼目录，优先原位编辑，逐页回读后以 `--guides` 确认。来源帖和专题分开检查，未完成项分别报告。

## 币安成交同步

- `scripts/trade-sync/`：`binance.ts` 只发签名的 GET 请求（`userTrades`、`income`、`allAlgoOrders`、`apiRestrictions`），启动时检查 Key 只有读取权限，有交易 / 提现 / 划转等权限就拒绝；`position.ts` 是纯函数（找仓位、找保护单、改 frontmatter 单行），有测试。账户是双向持仓，按 `positionSide` 区分多空，反手单不会串。持仓期间第一张止损条件单是初始止损（R 按它算），之后的视为移动止损。
- 密钥 `BINANCE_API_KEY` / `BINANCE_API_SECRET` 只放在 `.env.local`，由用户自己填写。AI 不要读取、打印、复述或提交密钥，也不要让用户把密钥发到对话里。Binance 密钥仅供本地成交同步使用，不能进入 `src/`（仪表盘是公开部署的）。
- 写回规则：只填空着或注释标了「待补 / 估算」的 `size` / `pnl` / `fees` / `stop` / `target`，`entry` / `exit` 只在空着时填。改交易文件属于修改用户的交易记录，先不带 `--write` 预览，用户同意后再写。

## FXCM Demo 交割单

- 本地 `pnpm trade:sync --fxcm [交易日志ID] [--from 日期] [--to 日期] [--ticket 票号]` 读取官方 UTC 账户报表。用 `--save` 导出的原始 XML 和明细 CSV 只放在 gitignore 的 `data/fxcm/statements/`。报表链接带登录令牌，不能打印或保存。
- 只用 `closed_trades` 的逐票记录匹配已平仓日志，按品种、方向、开仓时间筛选。多张候选票时由用户选定。先预览并取得用户同意再使用 `--write`，补仓位、净盈亏、手续费和空缺的开平仓价。以账户币种的 `net_pl` 为准，初始止损和止盈由日志记录。

## 边界

- `journal/` 下全部是用户的真实交易记录（示例数据已移除）。除非用户明确要求，**不要修改、删除或批量改写**交易和日志文件。
- 不要编造交易数据或统计结果。分析交易时只依据文件内容，缺失的字段如实说明。
- 不提供个性化投资建议，也不替用户下单。可以做的是：基于日志数据做统计、复盘，指出执行和纪律上的问题。
- 学习笔记（`notes/`）由用户整理，补充内容前先确认，不要覆盖用户原有笔记。
- 不要提交 `dist/`、`node_modules/`、`data/`；只有用户要求时才 commit。
