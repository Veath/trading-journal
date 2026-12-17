import { describe, expect, it } from 'vitest'
import { applyFilters, defaultFilters } from './filters'
import { classifyOutcome, computePlannedRR, computeRMultiple, parseTrade } from './parse'
import { computeStats, equityCurve, groupStats, mistakeCosts, rDistribution, tradesForAccount } from './stats'
import type { Trade } from '../types'

function trade(id: string, r: number, extra: Partial<Trade> = {}): Trade {
  return {
    id,
    accountType: 'live',
    date: '2026-10-01',
    symbol: 'NQ',
    direction: 'long',
    strategy: 'ICT',
    status: 'closed',
    body: '',
    rMultiple: r,
    plannedRR: null,
    outcome: classifyOutcome(r),
    weekday: 3,
    ...extra,
  }
}

describe('R 计算', () => {
  it('多单', () => {
    expect(computeRMultiple({ direction: 'long', entry: 100, stop: 90, exit: 130 } as never)).toBe(3)
  })
  it('空单', () => {
    expect(computeRMultiple({ direction: 'short', entry: 100, stop: 110, exit: 110 } as never)).toBe(-1)
  })
  it('手填 r 优先', () => {
    expect(computeRMultiple({ direction: 'long', entry: 100, stop: 90, exit: 130, r: 1.5 } as never)).toBe(1.5)
  })
  it('计划 R:R', () => {
    expect(computePlannedRR({ direction: 'short', entry: 100, stop: 105, target: 85 } as never)).toBe(3)
  })
  it('保本阈值', () => {
    expect(classifyOutcome(0.05)).toBe('breakeven')
    expect(classifyOutcome(-0.5)).toBe('loss')
  })
})

describe('parseTrade', () => {
  it('旧日志归实盘，已核实的 Demo 交割单和显式模拟盘独立统计', () => {
    const log = (id: string, fields: string) => parseTrade(id, `---\ndate: 2026-12-01\nsymbol: NQ\ndirection: long\nr: 1\n${fields}\n---\n`)
    const records = [log('旧日志', 'pnl: 1'), log('实盘', 'accountType: live'), log('模拟盘', 'accountType: demo'),
      log('旧模拟单', 'pnl: 7  # FXCM Demo 交割单 #123，净盈亏 USD')]
    expect(tradesForAccount(records, 'live').map(t => t.id)).toEqual(['旧日志', '实盘'])
    expect(tradesForAccount(records, 'demo').map(t => t.id)).toEqual(['模拟盘', '旧模拟单'])
  })
  it('解析 frontmatter 与日期', () => {
    const t = parseTrade('x', '---\ndate: 2026-10-27\nsymbol: NQ\ndirection: long\nstrategy: ICT\nentry: 100\nstop: 95\nexit: 110\n---\n## 复盘\nok')
    expect(t.date).toBe('2026-10-27')
    expect(t.rMultiple).toBe(2)
    expect(t.outcome).toBe('win')
    expect(t.body).toBe('## 复盘\nok')
  })
  it('持仓中的单不计算 R', () => {
    const t = parseTrade('x', '---\ndate: 2026-10-27\nsymbol: NQ\ndirection: long\nstrategy: ICT\nstatus: open\nentry: 100\nstop: 95\nexit: 110\n---\n')
    expect(t.rMultiple).toBeNull()
  })
})

describe('computeStats', () => {
  it('已平仓但缺 R 时保留账户净盈亏，持仓中的浮盈不计入', () => {
    const result = computeStats([trade('closed', 0, { rMultiple: null, pnl: 12 }), trade('open', 0, { status: 'open', pnl: 7 })])
    expect(result.totalPnl).toBe(12)
    expect(result.winRate).toBeNull()
  })
  // +2, -1, +3, 0, -1, -1, +2  → 3 胜 3 负 1 保本
  const trades = [2, -1, 3, 0, -1, -1, 2].map((r, i) =>
    trade(`t${i}`, r, { followedPlan: i !== 4, mistakes: i === 4 ? ['FOMO'] : [] }),
  )
  const s = computeStats(trades)

  it('胜率不含保本', () => {
    expect(s.wins).toBe(3)
    expect(s.losses).toBe(3)
    expect(s.breakevens).toBe(1)
    expect(s.winRate).toBe(0.5)
    expect(s.winRateInclBE).toBeCloseTo(3 / 7)
  })
  it('盈亏比 / 利润因子 / 期望', () => {
    expect(s.avgWinR).toBeCloseTo(7 / 3)
    expect(s.avgLossR).toBe(-1)
    expect(s.payoffRatio).toBeCloseTo(7 / 3)
    expect(s.profitFactor).toBeCloseTo(7 / 3)
    expect(s.expectancyR).toBeCloseTo(4 / 7)
    expect(s.totalR).toBe(4)
    expect(s.breakevenWinRate).toBeCloseTo(0.3)
  })
  it('回撤与连亏', () => {
    // 累计: 2,1,4,4,3,2,4 → 峰值 4 回落到 2
    expect(s.maxDrawdownR).toBe(-2)
    expect(s.maxLossStreak).toBe(2)
    expect(s.maxWinStreak).toBe(1)
  })
  it('执行纪律', () => {
    expect(s.planAdherence).toBeCloseTo(6 / 7)
    expect(mistakeCosts(trades)).toEqual([{ mistake: 'FOMO', count: 1, totalR: -1, avgR: -1 }])
  })
  it('没有亏损单时利润因子为 ∞', () => {
    expect(computeStats([trade('a', 1)]).profitFactor).toBe(Infinity)
  })
  it('空数据', () => {
    const e = computeStats([])
    expect(e.trades).toBe(0)
    expect(e.winRate).toBeNull()
    expect(e.maxDrawdownR).toBe(0)
  })
})

describe('分组 / 曲线 / 分布', () => {
  const trades = [
    trade('a', 2, { setup: 'Silver Bullet', pdArrays: ['FVG', 'OB'] }),
    trade('b', -1, { setup: 'Silver Bullet', pdArrays: ['FVG'] }),
    trade('c', 1, { setup: 'OTE' }),
  ]
  it('groupStats 支持多值字段', () => {
    const bySetup = groupStats(trades, (t) => t.setup)
    expect(bySetup[0]).toMatchObject({ key: 'Silver Bullet' })
    expect(bySetup[0].stats.totalR).toBe(1)
    const byPd = groupStats(trades, (t) => t.pdArrays)
    expect(byPd.find((g) => g.key === 'FVG')?.stats.trades).toBe(2)
    expect(byPd.find((g) => g.key === '（未填）')?.stats.trades).toBe(1)
  })
  it('equityCurve', () => {
    expect(equityCurve(trades).map((p) => p.cumR)).toEqual([2, 1, 2])
  })
  it('rDistribution 截断极值', () => {
    const b = rDistribution([trade('x', 20), trade('y', -9), trade('z', -1)])
    expect(b.at(-1)).toEqual({ center: 6, count: 1 })
    expect(b[0]).toEqual({ center: -3, count: 1 })
    expect(b.find((x) => x.center === -1)!.count).toBe(1)
  })
})

describe('实际净盈亏、累计 R 和风险加权平均 R', () => {
  const cash = (id: string, r: number, pnl: number, initialRisk: number, extra: Partial<Trade> = {}) =>
    trade(id, r, { pnl, initialRisk, pnlCurrency: 'USD', ...extra })

  it('按各笔初始风险加权。累计 R 为正时，净盈亏与加权平均仍可为负', () => {
    const s = computeStats([cash('a', -0.5, -10, 20), cash('b', 0.9, 9, 10, { riskEstimated: true })])
    expect(s.totalPnl).toBe(-1)
    expect(s.totalR).toBeCloseTo(0.4)
    expect(s.riskWeightedR).toBeCloseTo(-1 / 30)
    expect(s.settlements[0]).toMatchObject({ totalRisk: 30, weightedPnl: -1, estimatedCount: 1, weightedCount: 2 })
  })

  it('只用有净盈亏和正风险的同一批平仓交易，保留零净盈亏，不再扣费用', () => {
    const s = computeStats([
      cash('a', 1, 8, 10, { fees: 2 }), cash('b', 0, 0, 10, { rMultiple: null }),
      cash('c', -1, -3, 0), cash('d', 1, 1, -1), cash('e', 1, 1, Infinity),
      trade('缺金额', 1, { initialRisk: 50, pnlCurrency: 'USD' }),
      cash('open', 1, 90, 90, { status: 'open' }), cash('missed', 1, 80, 20, { status: 'missed' }),
    ])
    expect(s.settlements[0]).toMatchObject({ count: 6, pnlCount: 5, totalPnl: 7, weightedPnl: 8, totalRisk: 20, weightedCount: 2 })
    expect(s.riskWeightedR).toBe(0.4)
    expect(s.trades).toBe(5)
  })

  it('币种分列，不将 USD 与 USDT 作等值合并', () => {
    const s = computeStats([cash('a', 1, 10, 10), cash('b', -1, -5, 5, { pnlCurrency: 'USDT' })])
    expect(s.totalPnl).toBeNull()
    expect(s.riskWeightedR).toBeNull()
    expect(s.settlements.map(m => [m.currency, m.riskWeightedR])).toEqual([['USD', 1], ['USDT', -1]])
  })

  it('USDT 线性合约可用数量估算，显式金额优先。未知点值的 CFD 不推算', () => {
    const t = trade('a', 2, { symbol: 'ABCUSDT', pnlCurrency: 'USDT', entry: 10, stop: 8, size: 3, pnl: 11 })
    expect(computeStats([t]).settlements[0]).toMatchObject({ totalRisk: 6, estimatedCount: 1 })
    expect(computeStats([{ ...t, initialRisk: 7 }]).settlements[0]).toMatchObject({ totalRisk: 7, estimatedCount: 0 })
    expect(computeStats([{ ...t, initialRisk: 0 }]).riskWeightedR).toBeNull()
    expect(computeStats([{ ...t, symbol: 'XAUUSD', pnlCurrency: 'USD' }]).riskWeightedR).toBeNull()
    expect(computeStats([]).riskWeightedR).toBeNull()
  })

  it('旧日志从交割单及合约信息辨认币种，显式设置优先', () => {
    const legacy = (symbol: string, extra: string, body = '') =>
      parseTrade('old', `---\ndate: 2026-01-01\nsymbol: ${symbol}\npnl: -2  # ${extra}\n---\n${body}`)
    expect(legacy('TEST', '净盈亏 USD').pnlCurrency).toBe('USD')
    expect(legacy('TESTUSDT', '').pnlCurrency).toBe('USDT')
    expect(legacy('ABC', '', 'Binance USDT 永续 ABCUSDT').pnlCurrency).toBe('USDT')
    expect(legacy('TESTUSDT', '净盈亏 USDT\npnlCurrency: USD').pnlCurrency).toBe('USD')
    expect(legacy('TEST', '').pnlCurrency).toBeUndefined()
  })

  it('最新交易日沿用日期筛选口径，账户先分开，支持手填 R 和估算字段', () => {
    const t = parseTrade('new', '---\ndate: 2026-10-02\nsymbol: TEST\npnlCurrency: usd\ninitialRisk: 20\nriskEstimated: true\npnl: 5\nr: 0.3\n---\n')
    const sample = [t, trade('demo', 1, { date: '2026-10-03', accountType: 'demo' }), trade('old', -1)]
    const s = computeStats(applyFilters(tradesForAccount(sample, 'live'), { ...defaultFilters, period: 'latest' }))
    expect(s.totalR).toBe(0.3)
    expect(s.riskWeightedR).toBe(0.25)
    expect(s.settlements[0]).toMatchObject({ currency: 'USD', estimatedCount: 1 })
  })
})
