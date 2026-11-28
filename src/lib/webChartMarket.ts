import { chartWindow, isFxcmChart, snapshotFile, type ChartSnapshot, type ChartTarget } from './chartMarket.ts'
import { fetchKlines, fetchKlinesCached, type Candle, type Interval } from './market.ts'

export function liveChart(target: ChartTarget) {
  return target.live && (!isFxcmChart(target) || import.meta.env.DEV)
}

export async function loadChart(target: ChartTarget, interval: Interval, since?: number): Promise<{ candles: Candle[]; snapshotAt?: number }> {
  const { start, end } = chartWindow(target, interval, Date.now())
  if (!isFxcmChart(target)) {
    const candles = since !== undefined ? await fetchKlines(target.symbol, interval, Math.max(start, since), end) :
      await fetchKlinesCached(target.symbol, interval, start, end, target.live ? 20000 : 0)
    return { candles }
  }
  if (!target.fxcm) throw new Error(`未配置的 FXCM 标的 ${target.symbol}`)
  const url = import.meta.env.BASE_URL + 'fxcm-charts/' + encodeURIComponent(snapshotFile(target, interval))
  const res = await fetch(url + (since === undefined ? '' : '?since=' + since), { cache: 'no-cache' })
  if (!res.ok || !res.headers.get('content-type')?.includes('application/json')) {
    if (import.meta.env.DEV && res.headers.get('content-type')?.includes('application/json')) {
      throw new Error((await res.json()).error ?? '本地 FXCM 行情请求失败')
    }
    throw new Error('本次发布缺少该周期的 FXCM 快照，请在本机运行 pnpm fxcm:charts 后重新构建')
  }
  const snapshot: ChartSnapshot = await res.json()
  if (snapshot.symbol !== target.symbol || snapshot.interval !== interval || !Array.isArray(snapshot.candles) || !Number.isFinite(snapshot.asOf)) {
    throw new Error('FXCM 快照与当前标的或周期不符')
  }
  return { candles: snapshot.candles.filter(c => c.t >= start && c.t <= end), snapshotAt: import.meta.env.DEV ? undefined : snapshot.asOf }
}

/** 从上一根 K 线开始补数据，也覆盖切回后台标签页时错过的时段。 */
export function pollChart(target: ChartTarget, interval: Interval, last: number, update: (bar: Candle) => void) {
  let stopped = false
  let pending = false
  const timer = setInterval(async () => {
    if (pending) return
    pending = true
    try {
      const { candles } = await loadChart(target, interval, last)
      for (const bar of candles) {
        if (stopped || bar.t < last) continue
        update(bar)
        last = bar.t
      }
    } catch {
      // 暂时断线时保留当前图，下次从同一根继续。
    } finally { pending = false }
  }, 30_000)
  return () => { stopped = true; clearInterval(timer) }
}
