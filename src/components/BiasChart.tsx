import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  CandlestickSeries,
  type AutoscaleInfo,
  LineStyle,
  createChart,
  createSeriesMarkers,
  type IChartApi,
  type IRange,
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts'
import type { AgentBiasDay } from '../types'
import { chartSidecar } from '../lib/load'
import { baseChartOptions, candleColors, themeColors } from '../lib/chartTheme'
import { Overlay, sidecarOverlayItems } from '../lib/chartOverlay'
import { biasTarget, chartSource, type ChartTarget } from '../lib/chartMarket'
import { liveChart, loadChart, pollChart } from '../lib/webChartMarket'
import Segmented from './Segmented'
import { INTERVALS, indexAt, offsetMs, parseTime, type Candle, type Interval, type Sidecar } from '../lib/market'

type Watch = AgentBiasDay['watch'][number]

/** 初始显示分析时间之前多少根 */
const VIEW: Record<Interval, number> = { '1d': 60, '4h': 72, '1h': 72, '15m': 64 }
const ENTRY_ZONE_LEAD = 8

const decimals = (n: number) => String(Number(n.toFixed(8))).split('.')[1]?.length ?? 0

export default function BiasChart({ day, watch }: { day: AgentBiasDay; watch: Watch }) {
  const sidecar = chartSidecar(`bias-${day.id}-${watch.symbol.toLowerCase()}`)
  const target = useMemo(() => biasTarget(day, watch, sidecar), [day, watch, sidecar])
  const [snapshotAt, setSnapshotAt] = useState<number>()
  const timeframes = target.intervals
  const [tab, setTab] = useState<Interval>(timeframes[timeframes.length - 1])
  const [resetTick, setResetTick] = useState(0)
  const tz = day.tz ?? '+08:00'
  const live = liveChart(target)

  const tfOptions = useMemo(
    () => timeframes.map((t) => ({ value: t, label: INTERVALS[t].label })),
    [timeframes],
  )

  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2>{watch.symbol} 行情图</h2>
          <p className="sub chart-meta-line">
            <span>{chartSource(target)} · 时间 UTC{tz}</span>
            {snapshotAt != null && <span>快照 {new Date(snapshotAt + offsetMs(tz)).toISOString().slice(0, 16).replace('T', ' ')}</span>}
            {live && <span className="status open chart-live-tag">每 30 秒刷新</span>}
          </p>
        </div>
        <div className="chart-controls">
          <button
            type="button"
            className="chart-reset-btn"
            onClick={() => setResetTick((n) => n + 1)}
            title="恢复初始视野"
          >
            重置视图
          </button>
          <Segmented label="周期" value={tab} options={tfOptions} onChange={setTab} />
        </div>
      </div>
      <CandleChart target={target} onSnapshot={setSnapshotAt} day={day} watch={watch} sidecar={sidecar} interval={tab} resetTick={resetTick} tz={tz} live={live} />
    </section>
  )
}

function CandleChart({
  target,
  onSnapshot,
  day,
  watch,
  sidecar,
  interval,
  resetTick,
  tz,
  live,
}: {
  target: ChartTarget
  onSnapshot: (at: number | undefined) => void
  day: AgentBiasDay
  watch: Watch
  sidecar: Sidecar
  interval: Interval
  resetTick: number
  tz: string
  live: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  const chartRef = useRef<IChartApi | null>(null)
  const initialRangeRef = useRef<IRange<number> | null>(null)
  const [error, setError] = useState<string>()
  const [loading, setLoading] = useState(true)

  const resetView = useCallback(() => {
    if (chartRef.current && initialRangeRef.current) {
      chartRef.current.timeScale().setVisibleLogicalRange(initialRangeRef.current)
      chartRef.current.priceScale('right').applyOptions({ autoScale: true })
    }
  }, [])

  useEffect(() => {
    if (resetTick > 0) resetView()
  }, [resetTick, resetView])

  useEffect(() => {
    const el = ref.current
    if (!el) return
    let cancelled = false
    let stopPolling: (() => void) | undefined
    onSnapshot(undefined)
    setError(undefined)
    setLoading(true)

    const c = themeColors()
    const { ms } = INTERVALS[interval]
    const shift = offsetMs(tz)
    // lightweight-charts 按 UTC 显示时间，平移到分析用的时区
    const toTime = (t: number) => Math.floor((t + shift) / 1000) as UTCTimestamp

    const base = baseChartOptions(c)
    const chart = createChart(el, {
      ...base,
      timeScale: { ...base.timeScale, timeVisible: interval !== '1d', secondsVisible: false },
      localization: { locale: 'zh-CN', dateFormat: 'yyyy-MM-dd' },
    })
    chartRef.current = chart
    initialRangeRef.current = null

    const series = chart.addSeries(CandlestickSeries, {
      ...candleColors(c),
      priceLineVisible: live,
      // 纵轴包含进场 / 止损 / 第一目标和关键点位；更远的目标不压缩 K 线，在大周期上看
      autoscaleInfoProvider: (base: () => AutoscaleInfo | null) => {
        const info = base()
        const levels = [watch.entry, watch.stop, watch.targets?.[0], watch.entryZone?.top, watch.entryZone?.bottom, ...(watch.levels ?? []).map((l) => l.price)].filter((v): v is number => v != null)
        if (!info?.priceRange || !levels.length) return info
        const { minValue, maxValue } = info.priceRange
        return { ...info, priceRange: { minValue: Math.min(minValue, ...levels), maxValue: Math.max(maxValue, ...levels) } }
      },
    })

    const analysisMs = parseTime(`${day.date} ${day.time ?? '00:00'}`, tz)

    const draw = (candles: Candle[]) => {
      const precision = Math.min(target.fxcm ? 8 : 4, Math.max(...candles.slice(-50).map((k) => decimals(k.close))))
      series.applyOptions({ priceFormat: { type: 'price', precision, minMove: 10 ** -precision } })
      series.setData(candles.map((k) => ({ time: toTime(k.t), open: k.open, high: k.high, low: k.low, close: k.close })))

      const priceLine = (price: number | undefined, title: string, color: string, lineStyle: LineStyle) =>
        price != null && series.createPriceLine({ price, title, color, lineStyle, lineWidth: 1, axisLabelVisible: true })
      priceLine(watch.entry, '示例进场', c.accent, LineStyle.Solid)
      priceLine(watch.stop, '止损', c.bear, LineStyle.Dashed)
      watch.targets?.forEach((t, i) => priceLine(t, `TP${i + 1}`, c.bull, LineStyle.Dashed))
      for (const l of watch.levels ?? []) priceLine(l.price, l.label, l.kind === 'key' ? c.key : c.text2, LineStyle.Dotted)

      const idx = (s: string) => indexAt(candles, parseTime(s, tz), ms)
      const spec = sidecar.intervals?.[interval] ?? {}
      const markers: SeriesMarker<Time>[] = (spec.marks ?? []).map((m) => {
        const above = m.pos === 'above'
        return { time: toTime(candles[idx(m.at)].t), position: above ? 'aboveBar' : 'belowBar', shape: above ? 'arrowDown' : 'arrowUp', color: c.text2, text: m.text }
      })
      createSeriesMarkers(series, markers.sort((a, b) => (a.time as number) - (b.time as number)))
      const items = sidecarOverlayItems(spec, idx, c)
      // 计划进场区：从分析时间前几根开始，向右延伸到边缘，入场用蓝色
      const zone = watch.entryZone
      if (zone) {
        const from = Math.max(0, indexAt(candles, analysisMs, ms) - ENTRY_ZONE_LEAD)
        items.zones = [...(items.zones ?? []), { from, top: zone.top, bottom: zone.bottom, label: zone.label ?? '计划进场区', color: c.accent }]
      }
      series.attachPrimitive(new Overlay(items, { font: c.font, text: c.text, muted: c.text2, halo: c.bg }))

      const range: IRange<number> = {
        from: Math.max(0, indexAt(candles, analysisMs, ms) - VIEW[interval]),
        to: candles.length - 1 + 8,
      }
      initialRangeRef.current = range
      chart.timeScale().setVisibleLogicalRange(range)
    }

    loadChart(target, interval)
      .then(({ candles, snapshotAt }) => {
        if (cancelled) return
        if (!candles.length) throw new Error(`${chartSource(target)} 在此时段没有 ${target.symbol} ${interval} 的 K 线`)
        draw(candles)
        onSnapshot(snapshotAt)
        setLoading(false)
        if (liveChart(target)) {
          stopPolling = pollChart(target, interval, candles[candles.length - 1].t, k => {
            series.update({ time: toTime(k.t), open: k.open, high: k.high, low: k.low, close: k.close })
          })
        }
      })
      .catch((e: Error) => {
        if (cancelled) return
        setLoading(false)
        setError(e.message)
      })

    return () => {
      cancelled = true
      stopPolling?.()
      chartRef.current = null
      chart.remove()
    }
  }, [day, watch, sidecar, interval, tz, live, target, onSnapshot])

  return (
    <div className={error ? 'trade-chart failed' : 'trade-chart'}>
      <div ref={ref} className={`trade-chart-canvas ${loading ? 'is-loading' : ''}`} />
      <div className={`trade-chart-msg is-loading ${loading ? 'is-visible' : ''}`} aria-hidden={!loading}>
        <span className="chart-shimmer" />
        <span>加载 {INTERVALS[interval].label} K 线…</span>
      </div>
      {error && (
        <div className="trade-chart-msg is-visible">
          <p>行情加载失败：{error}</p>
        </div>
      )}
    </div>
  )
}
