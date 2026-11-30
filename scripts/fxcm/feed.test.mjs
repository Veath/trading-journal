import { expect, it } from 'vitest'
import { readBidBars } from './feed.mjs'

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
