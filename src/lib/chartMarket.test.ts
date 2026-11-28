import { describe, expect, it } from 'vitest'
import { biasTarget, chartWindow, isFxcmChart, snapshotFile, tradeTarget } from './chartMarket.ts'
import { parseAgentBias, parseTrade } from './parse.ts'
import { DEFAULT_TIMEFRAMES, INTERVALS, type Candle, indexAt } from './market.ts'

const day = 864e5
const entry = Date.parse('2026-11-05T17:00Z')
const exit = Date.parse('2026-11-08T19:30Z')
const trade = parseTrade('2026-11-05-usoil-01', '---\ndate: 2026-11-05\ntime: "12:00"\nsymbol: USOil\ndirection: long\nstatus: closed\n---\n')
const closed = tradeTarget(trade, { exitTime: '2026-11-08 14:30' })

describe('网页行情图和静态复盘图的取数范围', () => {
  it('FXCM 自选与外汇原始代码使用 Bid，旁注优先，原有币安代码仍可用', () => {
    for (const symbol of ['FX:EURUSD','FXCM:EURUSD','EUR/USD','eurusd']) {
      expect(tradeTarget({ ...trade, symbol }, {})).toMatchObject({ symbol:'FX:EURUSD', fxcm:'EUR/USD' })
    }
    expect(closed).toMatchObject({ anchor:entry, exit, fxcm:'USOil' })
    expect(tradeTarget(trade,{symbol:'CLUSDT'})).toMatchObject({ symbol:'CLUSDT', fxcm:undefined })
    expect(tradeTarget({...trade, symbol:'BTC'}, {})).toMatchObject({ symbol:'BTCUSDT', fxcm:undefined })
    expect(isFxcmChart(tradeTarget(trade,{symbol:'FX:UNKNOWN'}))).toBe(true)
  })

  it.each(DEFAULT_TIMEFRAMES)('%s 的最后一根收盘不超过出场后一周，未来再打开也得到同一范围', interval => {
    const limit = exit + 7 * day
    const step = INTERVALS[interval].ms
    for (const target of [closed, tradeTarget({...trade, symbol:'BTC'}, {exitTime:'2026-11-08 14:30'})]) {
      expect(chartWindow(target, interval, exit + day).end).toBe(exit + day)
      expect(chartWindow(target, interval, limit + 30 * day).end + step).toBe(limit)
      expect(chartWindow(target, interval, limit + 365 * day)).toEqual(chartWindow(target, interval, limit + day))
    }
  })

  it('未记出场按入场时间截取，持仓继续到现在，并拒绝错误的出场时间', () => {
    const now = exit + 90 * day
    expect(chartWindow(tradeTarget(trade,{}), '15m', now).end).toBe(entry + 7 * day - INTERVALS['15m'].ms)
    expect(chartWindow(tradeTarget({...trade,status:'open'},{}), '15m', now).end).toBe(now)
    expect(() => chartWindow({...closed,exit:entry-1}, '15m', now)).toThrow('时间')
  })

  it('偏见快照分标的和周期保存，周末空档里的标注定位到最近的前一根', () => {
    const bias = parseAgentBias('2026-11-05', '---\ndate: 2026-11-05\nwatch:\n  - symbol: FX:EURUSD\n---\n')
    const target = biasTarget(bias, bias.watch[0], {})
    expect(target.fxcm).toBe('EUR/USD')
    expect(snapshotFile(target,'4h')).not.toBe(snapshotFile(target,'1h'))
    expect(snapshotFile(target,'4h')).not.toBe(snapshotFile(closed,'4h'))
    const bars = [0, 100, 800, 900].map(t => ({t, open:1, high:1, low:1, close:1}) satisfies Candle)
    expect(indexAt(bars,500,100)).toBe(1)
  })
})
