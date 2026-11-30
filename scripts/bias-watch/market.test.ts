import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { fetchKlinePage, fetchKlines, fetchPrices } from '../../src/lib/market.ts'
import { WatchMarket } from './market.ts'
import { resolveSymbol, WATCHLIST } from './watchlist.ts'

const fx = vi.hoisted(() => ({ ready: vi.fn(), bars: vi.fn(), quote: vi.fn(), close: vi.fn() }))
vi.mock('../fxcm/client.ts', () => ({ FxcmClient: class { constructor() { return fx } } }))
vi.mock('../../src/lib/market.ts', async (load) => ({
  ...await load<typeof import('../../src/lib/market.ts')>(),
  fetchKlinePage: vi.fn(), fetchKlines: vi.fn(), fetchPrices: vi.fn(),
}))

const start = Date.parse('2026-11-28T00:00:00+08:00')
const day = 864e5
const m15 = 900000
const candle = (t: number, close = 82) => ({ t, open: 81, high: Math.max(83, close), low: 80, close })

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ close: 104.214, 'close[1]': 104.035 })))
  fx.ready.mockResolvedValue(undefined)
  fx.bars.mockResolvedValue([candle(start - day), candle(start)])
  fx.quote.mockResolvedValue({ price: 83, at: start, basis: 'Bid', digits: 3 })
  vi.mocked(fetchPrices).mockResolvedValue(new Map([['CLUSDT', 80]]))
  vi.mocked(fetchKlinePage).mockResolvedValue([candle(start - day), candle(start)])
})

afterEach(() => vi.unstubAllGlobals())

it('美元指数用同一份 TradingView 日线报价取当前点位和昨收', async () => {
  const market = new WatchMarket()
  const { rows } = await market.quotes(start)
  expect(resolveSymbol('TVC:DXY').note).toBe('美元指数')
  expect(rows.get('TVC:DXY')).toMatchObject({ price: 104.214, previousClose: 104.035 })
  expect(fetch).toHaveBeenCalledTimes(1)
  const url = new URL(String(vi.mocked(fetch).mock.calls[0][0]))
  expect(url.hostname).toBe('scanner.tradingview.com')
  expect(url.searchParams.get('symbol')).toBe('TVC:DXY')
  expect(url.searchParams.get('fields')?.split(',')).toEqual(['close', 'close[1]'])
  expect(vi.mocked(fetchPrices).mock.calls[0][0]).not.toContain('TVC:DXY')
  expect(vi.mocked(fetchKlinePage).mock.calls.some(([symbol]) => symbol === 'TVC:DXY')).toBe(false)
  await expect(market.bars('TVC:DXY', start, start + m15)).rejects.toThrow('历史 K 线')
  expect(fetchKlines).not.toHaveBeenCalled()
})

it('TradingView 故障只影响美元指数，缺昨收时仍显示点位，下一轮可恢复', async () => {
  const market = new WatchMarket()
  vi.mocked(fetch).mockRejectedValueOnce(new Error('离线'))
    .mockResolvedValueOnce(Response.json({ close: 104.214, 'close[1]': null }))
  const failed = await market.quotes(start)
  expect(failed.rows.get('TVC:DXY')?.error).toMatch(/TradingView/)
  expect(failed.rows.get('FX:USOIL')?.price).toBe(83)
  expect(failed.rows.get('CLUSDT')?.price).toBe(80)
  const partial = (await market.quotes(start)).rows.get('TVC:DXY')
  expect(partial?.price).toBe(104.214)
  expect(partial?.previousClose).toBeUndefined()
  const recovered = (await market.quotes(start)).rows.get('TVC:DXY')
  expect(recovered?.previousClose).toBe(104.035)
  expect(recovered?.error).toBeUndefined()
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

it('两家使用原生日 K 的上一根收盘价，周末沿用最后一个交易日的涨跌', async () => {
  const market = new WatchMarket()
  const friday = Date.parse('2026-11-26T22:00Z') // FXCM 周五交易日的日线起点
  const sunday = Date.parse('2026-11-29T00:00Z')
  fx.bars.mockResolvedValue([candle(friday - day, 82), candle(friday, 84)])
  vi.mocked(fetchKlinePage).mockResolvedValue([candle(sunday - day, 85), candle(sunday, 86)])
  const weekend = await market.quotes(sunday)
  expect(weekend.rows.get('FX:USOIL')).toMatchObject({ price: 83, previousClose: 82 })
  expect(weekend.rows.get('CLUSDT')).toMatchObject({ price: 80, previousClose: 85 })
  expect(fx.bars).toHaveBeenCalledWith('USOil', 0, sunday, '1d', 2)
  expect(fetchKlinePage).toHaveBeenCalledWith('CLUSDT', '1d', sunday, 2)

  const mondayFX = friday + 3 * day
  fx.bars.mockResolvedValue([candle(friday, 84), candle(mondayFX, 87)])
  const reopened = await market.quotes(mondayFX)
  expect(reopened.rows.get('FX:USOIL')?.previousClose).toBe(84)
  expect(reopened.rows.get('CLUSDT')?.previousClose).toBe(85)

  const mondayUTC = sunday + day
  vi.mocked(fetchKlinePage).mockResolvedValue([candle(sunday, 86), candle(mondayUTC, 88)])
  const next = await market.quotes(mondayUTC)
  expect(next.rows.get('CLUSDT')?.previousClose).toBe(86)
  expect(next.rows.get('FX:USOIL')?.previousClose).toBe(84)
})

it('日线不足两根时保留最新价，取得上一根日线后补上昨收', async () => {
  const market = new WatchMarket()
  fx.bars.mockResolvedValue([candle(start)])
  vi.mocked(fetchKlinePage).mockResolvedValue([])
  const first = await market.quotes(start + m15)
  expect(first.issues.size).toBe(0)
  expect(first.rows.get('FX:USOIL')).toMatchObject({ price: 83, previousClose: undefined, quote: { at: start } })
  expect(first.rows.get('CLUSDT')).toMatchObject({ price: 80, previousClose: undefined })
  fx.bars.mockResolvedValue([candle(start - day, 81), candle(start)])
  const second = await market.quotes(start + 2 * m15)
  expect(second.rows.get('FX:USOIL')?.previousClose).toBe(81)
})

it('昨收请求失败时保留报价，下一轮重试', async () => {
  const market = new WatchMarket()
  fx.bars.mockImplementation(async symbol => {
    if (symbol === 'USOil') throw new Error('历史行情请求失败')
    return [candle(start - day), candle(start)]
  })
  const first = await market.quotes(start + m15)
  expect([...first.issues]).toEqual(['FX:USOIL 昨收请求失败'])
  expect(first.rows.get('FX:USOIL')?.price).toBe(83)
  fx.bars.mockResolvedValue([candle(start - day), candle(start)])
  const next = await market.quotes(start + 2 * m15)
  expect(next.issues.size).toBe(0)
  expect(next.rows.get('FX:USOIL')?.previousClose).toBe(82)
})

it('Demo 登录失败时币安正常显示，下一轮可恢复 FXCM', async () => {
  const market = new WatchMarket()
  fx.ready.mockRejectedValueOnce(new Error('Demo 登录失败'))
  const first = await market.quotes(start + m15)
  expect(first.issues.has('Demo 登录失败')).toBe(true)
  expect(first.rows.get('CLUSDT')).toMatchObject({ price: 80, previousClose: 82 })
  expect(first.rows.get('FX:USOIL')?.price).toBeUndefined()
  expect(fx.quote).not.toHaveBeenCalled()
  vi.mocked(fetchPrices).mockRejectedValueOnce(new Error('离线'))
  const second = await market.quotes(start + 2 * m15)
  expect(second.rows.get('FX:USOIL')).toMatchObject({ price: 83, previousClose: 82 })
  expect(second.issues.has('Binance 最新价请求失败')).toBe(true)
})
