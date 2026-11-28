import { resolveSymbol } from '../../scripts/bias-watch/watchlist.ts'
import type { AgentBiasDay, Trade } from '../types.ts'
import { binanceSymbol, DEFAULT_TIMEFRAMES, INTERVALS, parseTime, tradeTz, type Candle, type Interval, type Sidecar } from './market.ts'

export interface ChartTarget {
  kind: 'trade' | 'bias'
  id: string
  symbol: string
  fxcm?: string
  anchor: number
  exit?: number
  live: boolean
  intervals: Interval[]
}

export function tradeTarget(trade: Trade, sidecar: Sidecar): ChartTarget {
  const code = resolveSymbol(sidecar.symbol ?? trade.symbol)
  const tz = tradeTz(trade, sidecar)
  return {
    kind: 'trade', id: trade.id, symbol: code.fxcm || /^(FX|FXCM):/.test(code.symbol) ? code.symbol : binanceSymbol(trade, sidecar),
    fxcm: code.fxcm, anchor: parseTime(`${trade.date} ${trade.time ?? '00:00'}`, tz),
    exit: sidecar.exitTime ? parseTime(sidecar.exitTime, tz) : undefined,
    live: trade.status === 'open', intervals: sidecar.timeframes ?? DEFAULT_TIMEFRAMES,
  }
}

export function biasTarget(day: AgentBiasDay, watch: AgentBiasDay['watch'][number], sidecar: Sidecar): ChartTarget {
  const code = resolveSymbol(sidecar.symbol ?? watch.symbol)
  return {
    kind: 'bias', id: day.id + '-' + watch.symbol.toLowerCase(), symbol: code.symbol, fxcm: code.fxcm,
    anchor: parseTime(`${day.date} ${day.time ?? '00:00'}`, day.tz ?? '+08:00'),
    live: watch.status === 'watching' || watch.status === 'triggered', intervals: sidecar.timeframes ?? DEFAULT_TIMEFRAMES,
  }
}

export const isFxcmChart = (target: ChartTarget) => !!target.fxcm || /^(?:FX|FXCM):/.test(target.symbol)
export const chartSource = (target: ChartTarget) => isFxcmChart(target) ? 'FXCM Bid' : 'Binance 永续'

const before = { '1d': 180, '4h': 240, '1h': 300, '15m': 300 }
export function chartWindow(target: ChartTarget, interval: Interval, now: number) {
  const step = INTERVALS[interval].ms
  const start = target.anchor - (target.kind === 'bias' && interval === '1d' ? 120 : before[interval]) * step
  // 截止的是 K 线收盘时间。缺少实际出场时间时，用日志的入场时间作回退。
  const cutoff = target.kind === 'trade' && !target.live ? (target.exit ?? target.anchor) + 7 * 864e5 - step : now
  const end = Math.min(now, cutoff)
  if (![start, end].every(Number.isFinite) || (target.exit !== undefined && target.exit < target.anchor)) {
    throw new Error('行情图的交易时间或平仓时间无效')
  }
  return { start, end }
}

export const snapshotFile = (target: ChartTarget, interval: Interval) =>
  target.kind + '-' + encodeURIComponent(target.id) + '-' + interval + '.json'

export interface ChartSnapshot {
  symbol: string
  interval: Interval
  asOf: number
  candles: Candle[]
}
