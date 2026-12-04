export class FeedError extends Error {}

const minute = 60_000

// 分钟收盘价覆盖整根 K 线，展示时仍保留 FXCM 返回的 K 线起点。
function quoteThrough(quote) {
  return quote.basis === '1m Bid' ? quote.at + minute - 1 : quote.at
}

export class BidQuotes {
  latest = new Map()
  nextRefresh = 0

  constructor(bars, refreshOffers) {
    this.bars = bars
    this.refreshOffers = refreshOffers
  }

  remember(symbol, quote) {
    const last = this.latest.get(symbol)
    if (!last || quoteThrough(quote) >= quoteThrough(last)) this.latest.set(symbol, quote)
  }

  async quote(symbol, offer, now = Date.now()) {
    const price = offer?.getBid()
    const at = offer?.getTime()?.getTime()
    const validBid = Number.isFinite(price) && price !== 0 && Number.isFinite(at)
    if (validBid) this.remember(symbol, { price, at, basis: 'Bid' })
    const known = this.latest.get(symbol)
    if (known && now - quoteThrough(known) < minute) return { ...known, stale: false }

    const end = Math.floor(now / minute) * minute - 1
    try {
      const bar = (await this.bars(symbol, '1m', end - 7 * 864e5, end, 1)).at(-1)
      if (bar) {
        this.remember(symbol, { price: bar.close, at: bar.t, basis: '1m Bid' })
        // 历史报价已推进，推送却仍停在更早的分钟。每个会话最多每分钟刷新一次。
        if (validBid && bar.t > at && now >= this.nextRefresh) {
          this.nextRefresh = now + minute
          this.refreshOffers()
        }
      }
    } catch (error) {
      if (!this.latest.has(symbol)) throw error
    }
    const latest = this.latest.get(symbol)
    if (!latest) throw new FeedError(`${symbol} 近七天没有 FXCM 报价`)
    return { ...latest, stale: now - quoteThrough(latest) >= minute }
  }
}

export async function readBidBars(manager, symbol, timeframe, from, to, count = -1) {
  // SDK 以秒为精度且不含终点，调用方传入的是允许的最后一个开盘时间（含）。
  const until = Math.min(Date.now(), (Math.floor(to / 1000) + 1) * 1000)
  const data = await new Promise((resolve, reject) => {
    manager.getPrices(symbol, timeframe, new Date(from), new Date(until), count, {
      onSuccess: resolve,
      onError(error) {
        // FXCM 也通过 onError 报告休市等原因造成的空区间。
        if (/\bNo data found\b/i.test(error?.getMessage?.())) resolve(null)
        else reject(new FeedError(`${symbol} 的 FXCM 历史行情请求失败`))
      },
      onCancel() { reject(new FeedError('FXCM 历史行情请求已取消')) },
    })
  })
  if (data === null) return []
  const rows = new Map()
  for (let i = 0; i < data.getCount(); i++) {
    const t = data.getDate(i).getTime()
    if (t < from || t > to) continue
    const row = { t, open: data.getBidOpen(i), high: data.getBidHigh(i), low: data.getBidLow(i), close: data.getBidClose(i) }
    if (!Object.values(row).every(Number.isFinite)) throw new FeedError(`${symbol} 的 FXCM K 线数值无效`)
    rows.set(t, row)
  }
  return [...rows.values()].sort((a, b) => a.t - b.t)
}
