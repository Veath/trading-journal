import { expect, it, vi } from 'vitest'
import { BidQuotes, readBidBars } from './feed.mjs'

const midnight = Date.parse('2026-11-30T00:00:00+08:00')

function rejectedHistory(message) {
  return {
    getPrices(_symbol, _timeframe, _from, _until, _count, callback) {
      callback.onError({ getMessage: () => message })
    },
  }
}

it('FXCM 通过错误回调告知该区间无数据时返回空 K 线', async () => {
  const history = rejectedHistory('No data found for interval')
  await expect(readBidBars(history, 'USOil', 'm15', midnight, midnight + 899999)).resolves.toEqual([])
})

it('FXCM 历史服务故障仍返回请求失败', async () => {
  const history = rejectedHistory('Connection lost')
  await expect(readBidBars(history, 'USOil', 'm15', midnight, midnight + 899999))
    .rejects.toThrow('USOil 的 FXCM 历史行情请求失败')
})

const minute = 60_000
const now = Date.parse('2026-12-04T15:50:30+08:00')
const lastMinute = Date.parse('2026-12-04T15:49:00+08:00')
const offer = (price, at) => ({ getBid: () => price, getTime: () => new Date(at) })

it('多个标的 Bid 卡在 15:10 时采用最新已收盘分钟线，共用一次报价刷新，推送恢复后优先用 Bid', async () => {
  const bars = vi.fn().mockResolvedValue([{ t: lastMinute, close: 3633 }])
  const refresh = vi.fn()
  const feed = new BidQuotes(bars, refresh)
  const frozen = offer(3643.80, now - 40 * minute)
  expect(await feed.quote('XAU/USD', frozen, now - 40 * minute)).toMatchObject({ price: 3643.80, basis: 'Bid', stale: false })
  expect(bars).not.toHaveBeenCalled()
  const q = await feed.quote('XAU/USD', frozen, now)
  expect(q).toMatchObject({ price: 3633, at: lastMinute, basis: '1m Bid', stale: false })
  expect(bars).toHaveBeenCalledWith('XAU/USD', '1m', expect.any(Number), lastMinute + minute - 1, 1)
  expect(await feed.quote('XAU/USD', frozen, now + 1000)).toEqual(q)
  await feed.quote('EUR/USD', frozen, now)
  expect(refresh).toHaveBeenCalledTimes(1)
  const recovered = await feed.quote('XAU/USD', offer(3632, now + 5000), now + 6000)
  expect(recovered).toMatchObject({ price: 3632, at: now + 5000, basis: 'Bid', stale: false })
  expect(bars).toHaveBeenCalledTimes(2)
})

it('分钟历史暂时失败时保留较新的已知报价和原时间，休市的旧分钟线不能覆盖后到的 Bid', async () => {
  const bars = vi.fn().mockResolvedValueOnce([{ t: lastMinute, close: 3633 }])
    .mockRejectedValueOnce(new Error('离线')).mockResolvedValue([{ t: lastMinute, close: 3633 }])
  const feed = new BidQuotes(bars, vi.fn())
  await feed.quote('XAU/USD', undefined, now)
  const previous = await feed.quote('XAU/USD', offer(3643.80, now - 40 * minute), now + minute)
  expect(previous).toMatchObject({ price: 3633, at: lastMinute, basis: '1m Bid', stale: true })
  const closed = await feed.quote('XAU/USD', offer(3632, now), now + 20 * minute)
  expect(closed).toMatchObject({ price: 3632, at: now, basis: 'Bid', stale: true })
})

it('没有任何可用报价时保留历史接口的错误或无数据提示', async () => {
  const bars = vi.fn().mockRejectedValueOnce(new Error('离线')).mockResolvedValue([])
  const feed = new BidQuotes(bars, vi.fn())
  await expect(feed.quote('USOil', undefined, now)).rejects.toThrow('离线')
  await expect(feed.quote('USOil', offer(0, now), now)).rejects.toThrow('近七天没有 FXCM 报价')
})
