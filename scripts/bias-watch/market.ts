import { fetchKlinePage, fetchKlines, fetchPrices } from '../../src/lib/market.ts'
import { FxcmClient, type FxcmQuote } from '../fxcm/client.ts'
import { VixDailyCloses } from './vix.ts'
import { resolveSymbol, WATCH_GROUPS, WATCHLIST, type WatchSymbol } from './watchlist.ts'

const binance = Object.values(WATCH_GROUPS['Binance USDT 永续']).flat()
const tradingView = Object.values(WATCH_GROUPS.TradingView).flat()
const fxSymbols = WATCHLIST.filter((w): w is WatchSymbol & { fxcm: string } => !!w.fxcm)

export interface QuoteRow {
  price?: number
  previousClose?: number
  quote?: FxcmQuote
  error?: string
}

async function tradingViewQuote(symbol: string, vixCloses: VixDailyCloses, now: number): Promise<QuoteRow> {
  const vix = symbol === 'CBOE:VIX'
  const url = new URL('https://scanner.tradingview.com/symbol')
  url.search = new URLSearchParams({ symbol, fields: vix ? 'close,time' : 'close,close[1]' }).toString()
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) })
    if (!res.ok) return { error: `TradingView HTTP ${res.status}` }
    const data = await res.json()
    if (!Number.isFinite(data?.close)) return { error: 'TradingView 缺少最新价' }
    const previousClose = vix
      ? await vixCloses.previousClose(data.time, now).catch(() => undefined)
      : data['close[1]']
    if (!Number.isFinite(previousClose)) return { price: data.close, error: vix ? 'Cboe 缺少可核实的昨收' : 'TradingView 缺少昨收' }
    return { price: data.close, previousClose }
  } catch { return { error: 'TradingView 行情请求失败' } }
}

export class WatchMarket {
  private fx = new FxcmClient()
  private fxReady?: Promise<void>
  private vixCloses = new VixDailyCloses()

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
    if (/^(TVC|CBOE):/.test(symbol)) throw new Error(`${symbol} 仅提供报价，暂无历史 K 线`)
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
      Promise.all(tradingView.map(async w => { rows.set(w.symbol, await tradingViewQuote(w.symbol, this.vixCloses, now)) })),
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
