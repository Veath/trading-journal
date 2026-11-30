export class FeedError extends Error {}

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
