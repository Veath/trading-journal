import { fetchKlines, fetchPrices, INTERVALS } from '../../src/lib/market.ts'
import { FxcmClient, type FxcmQuote } from '../fxcm/client.ts'
import { resolveSymbol, WATCHLIST, type WatchSymbol } from './watchlist.ts'

const M15 = INTERVALS['15m'].ms
const binance = WATCHLIST.filter(w => !w.fxcm)
const fxSymbols = WATCHLIST.filter((w): w is WatchSymbol & { fxcm: string } => !!w.fxcm)

export interface QuoteRow {
  price?: number
  open?: number
  quote?: FxcmQuote
  error?: string
}

export class WatchMarket {
  private fx = new FxcmClient()
  private fxReady?: Promise<void>
  private dayStart?: number
  private opens = new Map<string, number | undefined>()

  private connect() {
    return this.fxReady ??= this.fx.ready()
  }

  async bars(input: string, start: number, end: number) {
    const { symbol, fxcm } = resolveSymbol(input)
    if (fxcm) {
      await this.connect()
      return this.fx.bars(fxcm, start, end)
    }
    if (/^(FX|FXCM):/.test(symbol)) throw new Error(`未配置的 FXCM 标的 ${symbol}`)
    return fetchKlines(symbol, '15m', start, end)
  }

  private async dayOpen(w: WatchSymbol, midnight: number, now: number) {
    if (!this.opens.has(w.symbol)) {
      const candles = await this.bars(w.symbol, midnight, Math.min(midnight + M15 - 1, now))
      const open = candles.find(c => c.t === midnight)?.open
      // 午夜休市时保留空值。首根 K 线在形成期间可能还没发布，等收盘后再缓存缺失。
      if (open !== undefined || now >= midnight + M15) this.opens.set(w.symbol, open)
    }
    return this.opens.get(w.symbol)
  }

  async quotes(midnight: number, now: number) {
    this.fxReady = undefined // 每轮确认会话；上一轮断线可重连，同一轮共用登录结果
    if (midnight !== this.dayStart) {
      this.opens.clear()
      this.dayStart = midnight
    }
    const rows = new Map<string, QuoteRow>(WATCHLIST.map(w => [w.symbol, {}]))
    const issues = new Set<string>()
    const loadOpen = async (w: WatchSymbol) => {
      try { rows.get(w.symbol)!.open = await this.dayOpen(w, midnight, now) }
      catch { issues.add(`${w.symbol} 午夜开盘价请求失败`) }
    }
    await Promise.all([
      fetchPrices(binance.map(w => w.symbol))
        .then(prices => { for (const w of binance) rows.get(w.symbol)!.price = prices.get(w.symbol) })
        .catch(() => { issues.add('Binance 最新价请求失败') }),
      Promise.all(binance.map(loadOpen)),
      this.connect().then(() => Promise.all(fxSymbols.map(async w => {
        const row = rows.get(w.symbol)!
        await Promise.all([
          this.fx.quote(w.fxcm).then(q => { row.quote = q; row.price = q.price })
            .catch((e: Error) => { row.error = e.message }),
          loadOpen(w),
        ])
      }))).catch((e: Error) => { issues.add(e.message) }),
    ])
    return { rows, issues }
  }

  close() { return this.fx.close() }
}
