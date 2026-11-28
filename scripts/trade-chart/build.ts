// 用法：pnpm trade:chart <交易 id>
// 读取 journal/trades/**/<id>.md，从所选行情源拉取 K 线，
// 默认生成日线 / 4H / 1H / 15m 复盘图到 journal/screenshots/<id>-<周期>.svg，并写入交易的 screenshots 字段。
// 入场 / 止损 / 目标 / 出场自动标注；EQH、信号 K 等需要判断的标注写在 journal/charts/<id>.json（可选）。
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { FxcmClient } from '../fxcm/client.ts'
import { readSnapshot, saveSnapshot } from '../fxcm/charts.ts'
import { chartWindow, isFxcmChart, tradeTarget, type ChartSnapshot } from '../../src/lib/chartMarket.ts'
import { exitLabel, parseTrade } from '../../src/lib/parse.ts'
import { render, type Diagram, type Line, type Mark, type Zone } from '../diagrams/render.ts'
import {
  type Candle,
  fetchKlines,
  indexAt,
  offsetMs,
  parseTime,
  tradeTz,
  type Interval,
  type Sidecar,
} from '../../src/lib/market.ts'

const ROOT = join(import.meta.dirname, '../..')

const SETTINGS: Record<Interval, { ms: number; before: number; after: number; step: number; label: string }> = {
  '1d': { ms: 864e5, before: 30, after: 3, step: 18, label: '日线' },
  '4h': { ms: 4 * 36e5, before: 42, after: 6, step: 14, label: '4H' },
  '1h': { ms: 36e5, before: 72, after: 12, step: 10, label: '1H' },
  '15m': { ms: 15 * 6e4, before: 32, after: 32, step: 10, label: '15m' },
}

function findTradeFile(root: string, id: string): string {
  const walk = (dir: string): string | undefined => {
    for (const f of readdirSync(dir)) {
      const p = join(dir, f)
      if (statSync(p).isDirectory()) {
        const hit = walk(p)
        if (hit) return hit
      } else if (f === `${id}.md`) return p
    }
  }
  const file = walk(join(root, 'journal/trades'))
  if (!file) throw new Error(`找不到交易 ${id}（journal/trades/**/${id}.md）`)
  return file
}

export async function buildTradeChart(root: string, id: string) {
  if (!id) {
    throw new Error('用法：pnpm trade:chart <交易 id>')
  }
  const tradeFile = findTradeFile(root, id)
  const raw = readFileSync(tradeFile, 'utf8')
  const trade = parseTrade(id, raw)
  const sidecarFile = join(root, 'journal/charts', `${id}.json`)
  const sidecar: Sidecar = existsSync(sidecarFile) ? JSON.parse(readFileSync(sidecarFile, 'utf8')) : {}

  const target = tradeTarget(trade, sidecar)
  const { symbol, anchor: entryMs, exit: exitMs } = target
  const tz = tradeTz(trade, sidecar)
  if (!trade.time) throw new Error('交易缺少 time 字段，无法定位入场 K 线')
  const shift = offsetMs(tz)
  const local = (ms: number) => new Date(ms + shift) // 用 UTC 方法读取即为 tz 下的时间
  const md = (d: Date) => `${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`
  const dirLabel = trade.direction === 'long' ? '做多' : '做空'

  const client = isFxcmChart(target) ? new FxcmClient('history') : undefined
  const periods: { interval: Interval; candles: Candle[]; snapshot?: ChartSnapshot }[] = []
  try {
    await client?.ready()
    for (const interval of target.intervals) {
      const cfg = SETTINGS[interval]
      const start = entryMs - cfg.before * cfg.ms
      const window = chartWindow(target, interval, Date.now())
      const end = target.live ? window.end : Math.min(window.end, (exitMs ?? entryMs) + cfg.after * cfg.ms)
      const snapshot = client ? await readSnapshot(client, target, interval) : undefined
      const candles = snapshot ? snapshot.candles.filter(c => c.t >= start && c.t <= end) : await fetchKlines(symbol, interval, start, end)
      if (!candles.length) throw new Error(`${symbol} ${interval} 没有数据`)
      periods.push({ interval, candles, snapshot })
    }
  } finally { await client?.close() }

  const files: string[] = []
  for (const { interval, candles, snapshot } of periods) {
    const cfg = SETTINGS[interval]
    if (snapshot) await saveSnapshot(root, target, snapshot)
    const at = (s: string) => indexAt(candles, parseTime(s, tz), cfg.ms)
    const entryIdx = indexAt(candles, entryMs, cfg.ms)
    const spec = sidecar.intervals?.[interval] ?? {}

    const lines: Line[] = []
    if (trade.target != null) lines.push({ from: entryIdx, y: trade.target, kind: 'target', label: `目标 ${trade.target}` })
    if (trade.stop != null) lines.push({ from: entryIdx, y: trade.stop, kind: 'stop', label: `止损 ${trade.stop}` })
    if (trade.entry != null) lines.push({ from: entryIdx, y: trade.entry, kind: 'entry', label: `入场 ${trade.entry}` })
    if (trade.exit != null) {
      const exitIdx = exitMs ? indexAt(candles, exitMs, cfg.ms) : entryIdx
      const label = exitMs ? exitLabel(trade.rMultiple) : '出场价（时间未记）'
      lines.push({ from: exitIdx, y: trade.exit, kind: 'neutral', label: `${label} ${trade.exit}` })
    }
    for (const l of spec.lines ?? []) lines.push({ ...l, from: at(l.from), to: l.to ? at(l.to) : undefined })

    const marks: Mark[] = [{ at: entryIdx, text: '入场', pos: trade.direction === 'short' ? 'below' : 'above' }]
    for (const m of spec.marks ?? []) marks.push({ ...m, at: at(m.at) })

    const zones: Zone[] = (spec.zones ?? []).map((z) => ({ ...z, from: at(z.from), to: z.to ? at(z.to) : undefined }))

    // 1H / 4H 标记本地日期的第一根，兼容 FXCM 没有 00:00 K 线的交易时段。
    const xLabels = candles.flatMap((c, i) => {
      const d = local(c.t)
      if (interval === '1d') return i % 5 === 0 ? [{ at: i, text: md(d) }] : []
      if (interval === '15m') {
        if (d.getUTCMinutes() !== 0 || d.getUTCHours() % 2 !== 0) return []
        return [{ at: i, text: d.getUTCHours() === 0 ? md(d) : `${String(d.getUTCHours()).padStart(2, '0')}:00` }]
      }
      return i === 0 || md(d) !== md(local(candles[i - 1].t)) ? [{ at: i, text: md(d) }] : []
    })

    const diagram: Diagram = {
      file: `${id}-${interval}`,
      title: `${target.fxcm ? 'FXCM Bid · ' : ''}${symbol} ${cfg.label}  ${trade.date} ${dirLabel}（UTC${tz}）`,
      candles: candles.map((c) => [c.open, c.high, c.low, c.close]),
      zones,
      lines,
      marks,
      xLabels,
      yAxis: true,
      step: cfg.step,
    }
    const out = join(root, 'journal/screenshots', `${diagram.file}.svg`)
    writeFileSync(out, render(diagram))
    files.push(`${diagram.file}.svg`)
    console.log(`${interval}: ${candles.length} 根 K 线 → journal/screenshots/${diagram.file}.svg`)
  }

  // 把生成的图加入交易的 screenshots 字段（仅处理单行数组写法）
  const merged = [...new Set([...(trade.screenshots ?? []), ...files])]
  const updated = raw.replace(/^screenshots:\s*\[[^\]\n]*\]/m, `screenshots: [${merged.join(', ')}]`)
  if (updated !== raw) {
    writeFileSync(tradeFile, updated)
    console.log(`已更新 ${tradeFile.replace(root + '/', '')} 的 screenshots`)
  } else if (!files.every((f) => trade.screenshots?.includes(f))) {
    console.log(`请手动把这些文件加入 screenshots：${files.join(', ')}`)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  buildTradeChart(ROOT, process.argv[2]).catch((e: Error) => { console.error(e.message); process.exitCode = 1 })
}
