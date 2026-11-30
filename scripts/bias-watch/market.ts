import { fetchKlinePage, fetchKlines, fetchPrices } from '../../src/lib/market.ts'
import { FxcmClient, type FxcmQuote } from '../fxcm/client.ts'
import { resolveSymbol, WATCHLIST, type WatchSymbol } from './watchlist.ts'

const binance = WATCHLIST.filter(w => !w.fxcm)
const fxSymbols = WATCHLIST.filter((w): w is WatchSymbol & { fxcm: string } => !!w.fxcm)

export interface QuoteRow {
  price?: number
  previousClose?: number
  quote?: FxcmQuote
  error?: string
}

export class WatchMarket {
  private fx = new FxcmClient()
  private fxReady?: Promise<void>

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

  async quotes(now: number) {
    this.fxReady = undefined // 每轮确认会话；上一轮断线可重连，同一轮共用登录结果
    const rows = new Map<string, QuoteRow>(WATCHLIST.map(w => [w.symbol, {}]))
    const issues = new Set<string>()
    const loadPreviousClose = async (w: WatchSymbol) => {
      try {
        const daily = w.fxcm
          ? await this.fx.bars(w.fxcm, 0, now, '1d', 2)
          : await fetchKlinePage(w.symbol, '1d', now, 2)
        // 休市期间最后一根仍代表最近交易日，直到数据源发布新的日线。
        rows.get(w.symbol)!.previousClose = daily.at(-2)?.close
      } catch { issues.add(`${w.symbol} 昨收请求失败`) }
    }
    await Promise.all([
      fetchPrices(binance.map(w => w.symbol))
        .then(prices => { for (const w of binance) rows.get(w.symbol)!.price = prices.get(w.symbol) })
        .catch(() => { issues.add('Binance 最新价请求失败') }),
      Promise.all(binance.map(loadPreviousClose)),
      this.connect().then(() => Promise.all(fxSymbols.map(async w => {
        const row = rows.get(w.symbol)!
        await Promise.all([
          this.fx.quote(w.fxcm).then(q => { row.quote = q; row.price = q.price })
            .catch((e: Error) => { row.error = e.message }),
          loadPreviousClose(w),
        ])
      }))).catch((e: Error) => { issues.add(e.message) }),
    ])
    return { rows, issues }
  }

  close() { return this.fx.close() }
}
