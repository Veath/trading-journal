import { beforeEach, expect, it, vi } from 'vitest'
import { fetchKlines, fetchPrices } from '../../src/lib/market.ts'
import { WatchMarket } from './market.ts'
import { resolveSymbol, WATCHLIST } from './watchlist.ts'

const fx = vi.hoisted(() => ({ ready: vi.fn(), bars: vi.fn(), quote: vi.fn(), close: vi.fn() }))
vi.mock('../fxcm/client.ts', () => ({ FxcmClient: class { constructor() { return fx } } }))
vi.mock('../../src/lib/market.ts', async (load) => ({
  ...await load<typeof import('../../src/lib/market.ts')>(),
  fetchKlines: vi.fn(), fetchPrices: vi.fn(),
}))

const start = Date.parse('2026-11-28T00:00:00+08:00')
const m15 = 900000
const candle = (t: number) => ({ t, open: 82, high: 83, low: 81, close: 82 })

beforeEach(() => {
  vi.resetAllMocks()
  fx.ready.mockResolvedValue(undefined)
  fx.bars.mockResolvedValue([candle(start)])
  fx.quote.mockResolvedValue({ price: 83, at: start, basis: 'Bid', digits: 3 })
  vi.mocked(fetchPrices).mockResolvedValue(new Map([['CLUSDT', 80]]))
  vi.mocked(fetchKlines).mockResolvedValue([candle(start)])
})

it('15 个自选的 TradingView、Demo 和简写代码都指向同一行情源', () => {
  const list = WATCHLIST.filter(w => w.fxcm)
  expect(new Set(list.map(w => w.fxcm)).size).toBe(15)
  for (const w of list) {
    for (const alias of [w.symbol, w.fxcm!, w.symbol.slice(3), w.symbol.replace('FX:', 'FXCM:')]) {
      expect(resolveSymbol(alias.toLowerCase())).toEqual(w)
    }
  }
})

it('Agent偏见的原油和币安永续读各自的 15m K 线', async () => {
  const market = new WatchMarket()
  await market.bars('usoil', start, start + m15)
  await market.bars('CLUSDT', start, start + m15)
  await expect(market.bars('FX:UNKNOWN', start, start + m15)).rejects.toThrow('未配置')
  expect(fx.bars.mock.calls).toEqual([['USOil', start, start + m15]])
  expect(vi.mocked(fetchKlines).mock.calls).toEqual([['CLUSDT', '15m', start, start + m15]])
})

it.each([
  { result: '空区间', candles: [] },
  { result: '仅有午夜前的 K 线', candles: [candle(start - m15)] },
])('$result：保留报价和时间，午夜开盘价留空，跨日重新读取', async ({ candles }) => {
  const market = new WatchMarket()
  fx.bars.mockResolvedValue(candles)
  const first = await market.quotes(start, start + m15)
  expect(first.issues.size).toBe(0)
  expect(first.rows.get('FX:USOIL')).toMatchObject({ price: 83, open: undefined, quote: { at: start } })
  expect(fx.ready).toHaveBeenCalledTimes(1)
  await market.quotes(start, start + 2 * m15)
  expect(fx.bars).toHaveBeenCalledTimes(15)
  const next = start + 864e5
  fx.bars.mockResolvedValue([candle(next)])
  const second = await market.quotes(next, next + m15)
  expect(second.rows.get('FX:USOIL')?.open).toBe(82)
  expect(fx.bars).toHaveBeenCalledTimes(30)
})

it('午夜历史行情请求失败时保留报价，下一轮重试', async () => {
  const market = new WatchMarket()
  fx.bars.mockImplementation(async symbol => {
    if (symbol === 'USOil') throw new Error('历史行情请求失败')
    return [candle(start)]
  })
  const first = await market.quotes(start, start + m15)
  expect([...first.issues]).toEqual(['FX:USOIL 午夜开盘价请求失败'])
  expect(first.rows.get('FX:USOIL')?.price).toBe(83)
  fx.bars.mockClear().mockResolvedValue([candle(start)])
  const next = await market.quotes(start, start + 2 * m15)
  expect(fx.bars).toHaveBeenCalledTimes(1)
  expect(next.issues.size).toBe(0)
  expect(next.rows.get('FX:USOIL')?.open).toBe(82)
})

it('Demo 登录失败时币安正常显示，下一轮可恢复 FXCM', async () => {
  const market = new WatchMarket()
  fx.ready.mockRejectedValueOnce(new Error('Demo 登录失败'))
  const first = await market.quotes(start, start + m15)
  expect(first.issues.has('Demo 登录失败')).toBe(true)
  expect(first.rows.get('CLUSDT')).toMatchObject({ price: 80, open: 82 })
  expect(first.rows.get('FX:USOIL')?.price).toBeUndefined()
  expect(fx.quote).not.toHaveBeenCalled()
  vi.mocked(fetchPrices).mockRejectedValueOnce(new Error('离线'))
  const second = await market.quotes(start, start + 2 * m15)
  expect(second.rows.get('FX:USOIL')).toMatchObject({ price: 83, open: 82 })
  expect(second.issues.has('Binance 最新价请求失败')).toBe(true)
})
