---
date: {{date}}
time: "09:50"            # 纽约时间
symbol: NQ
accountType:             # live 实盘 / demo 模拟盘，按实际账户填写
direction: long          # long / short
status: closed           # closed / open / missed（符合计划但没做）

# —— ICT 背景 ——
strategy: ICT            # ICT / 自然交易理论 / RSI ...
setup: Silver Bullet     # Silver Bullet / 2022 Model / OTE / Turtle Soup / Unicorn / Breaker ...
session: NY AM           # Asia / London / NY AM / NY Lunch / NY PM
timeframe: 1m
htfBias: bullish         # bullish / bearish / neutral
biasCorrect:             # 事后填：bias 是否正确 true / false
drawOnLiquidity: PDH     # DOL
liquiditySweep: London Low
pdArrays: [FVG]          # FVG / OB / Breaker / BPR / IFVG / Mitigation ...

# —— 价格（R 自动计算；分批止盈时直接填 r） ——
entry:
stop:
target:
exit:
# r: 1.5
size: 1
pnl:                     # 账户盈亏（扣费后），可选
pnlCurrency:             # 结算币种，如 USD、USDT
initialRisk:             # 整笔初始风险金额，与 pnl 同币种，正数
riskEstimated:           # 估算填 true，已核实填 false

# —— 心理 & 执行 ——
grade: A                 # A+ / A / B / C
followedPlan:            # true 按计划，false 有据可核的偏离，留空待核
confidence: 4            # 1-5
emotions:                # 词汇表见 notes/psychology/02-emotions.md
  before: calm           # calm / confident / anxious / fearful / FOMO / greedy / frustrated / revenge / euphoric / bored / tired
  during:
  after:
mistakes: []             # 统一标签见 notes/psychology/05-mistakes.md，如 no-setup / FOMO / chased / moved-stop / early-exit / revenge
tags: []
screenshots: []          # 放到 journal/screenshots/ 下，这里写文件名
---

## 交易前：计划
- HTF 叙事 / Bias：
- 目标流动性（DOL）：
- 入场模型与触发条件：
- 失效条件：

## 交易中：执行
- 实际入场是否符合计划：
- 持仓中的想法和情绪：

## 交易后：复盘
- 做对了什么：
- 做错了什么：
- 如果重来一次：

## 一句话教训
>
