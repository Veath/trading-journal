import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_TIMEFRAMES, INTERVALS, binanceSymbol, fetchKlines, indexAt, newYorkOffset, offsetMs, parseTime, tradeTz, type Candle } from './market'

describe('market', () => {
  it('默认行情周期包含 15m', () => {
    expect(DEFAULT_TIMEFRAMES).toEqual(['1d', '4h', '1h', '15m'])
  })

  it('纽约时区随夏令时切换', () => {
    expect(newYorkOffset('2026-07-01')).toBe('-04:00')
    expect(newYorkOffset('2026-12-01')).toBe('-05:00')
  })

  it('按 tz 解析旁注时间', () => {
    expect(parseTime('2026-10-28 09:26', '+08:00')).toBe(Date.UTC(2026, 9, 28, 1, 26))
    expect(offsetMs('+08:00')).toBe(8 * 36e5)
    expect(offsetMs('-04:30')).toBe(-4.5 * 36e5)
    expect(() => offsetMs('UTC+8')).toThrow()
  })

  it('旁注 tz 优先，否则用纽约时间', () => {
    expect(tradeTz({ date: '2026-10-28' }, { tz: '+08:00' })).toBe('+08:00')
    expect(tradeTz({ date: '2026-10-28' }, {})).toBe('-04:00')
  })

  it('推断交易所代码', () => {
    expect(binanceSymbol({ symbol: 'BTC' }, {})).toBe('BTCUSDT')
    expect(binanceSymbol({ symbol: 'XAUUSDT' }, {})).toBe('XAUUSDT')
    expect(binanceSymbol({ symbol: 'BTC' }, { symbol: 'BTCUSDC' })).toBe('BTCUSDC')
  })

  it('时间定位到所在 K 线，越界取两端', () => {
    const k = (t: number): Candle => ({ t, open: 1, high: 1, low: 1, close: 1 })
    const candles = [k(0), k(100), k(200)]
    expect(indexAt(candles, 150, 100)).toBe(1)
    expect(indexAt(candles, -50, 100)).toBe(0)
    expect(indexAt(candles, 999, 100)).toBe(2)
  })

  it('长持仓跨过币安单页上限时仍能取到出场后一周的末根 K 线', async () => {
    const ms = INTERVALS['15m'].ms
    const row = (i: number) => [i * ms, '20', '21', '19', '20']
    const api = vi.fn().mockResolvedValueOnce(Response.json(Array.from({ length: 1000 }, (_, i) => row(i))))
      .mockResolvedValueOnce(Response.json([row(1000), row(1001)]))
    vi.stubGlobal('fetch', api)
    try {
      const candles = await fetchKlines('BTCUSDT', '15m', 0, 1001 * ms)
      expect(candles).toHaveLength(1002)
      expect(candles.at(-1)?.t).toBe(1001 * ms)
      expect(new URL(api.mock.calls[1][0]).searchParams.get('startTime')).toBe(String(1000 * ms))
    } finally { vi.unstubAllGlobals() }
  })
})
