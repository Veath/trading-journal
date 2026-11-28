// Node 端的行情图读取与快照导出。公开目录只写时间戳和 Bid OHLC。
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { basename, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { biasTarget, chartWindow, isFxcmChart, snapshotFile, tradeTarget, type ChartSnapshot, type ChartTarget } from '../../src/lib/chartMarket.ts'
import { INTERVALS, type Candle, type Interval, type Sidecar } from '../../src/lib/market.ts'
import { parseTrade, parseAgentBias } from '../../src/lib/parse.ts'
import { FxcmClient } from './client.ts'

export function journalTargets(root: string): ChartTarget[] {
  const targets: ChartTarget[] = []
  function sidecar(id: string): Sidecar {
    const file = join(root, 'journal/charts', id + '.json')
    return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
  }
  for (const kind of ['trades', 'agent-bias']) {
    const dir = join(root, 'journal', kind)
    for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.md')) continue
      const id = basename(entry.name, '.md')
      const raw = readFileSync(join(entry.parentPath, entry.name), 'utf8')
      if (kind === 'trades') {
        const trade = parseTrade(id, raw)
        if (trade.time) targets.push(tradeTarget(trade, sidecar(id)))
      } else {
        const day = parseAgentBias(id, raw)
        for (const watch of day.watch) targets.push(biasTarget(day, watch, sidecar(`bias-${id}-${watch.symbol.toLowerCase()}`)))
      }
    }
  }
  return targets.filter(isFxcmChart)
}

export async function readSnapshot(client: FxcmClient, target: ChartTarget, interval: Interval, since?: number): Promise<ChartSnapshot> {
  if (!target.fxcm) throw new Error(`未配置的 FXCM 标的 ${target.symbol}`)
  const asOf = Date.now()
  const { start, end } = chartWindow(target, interval, asOf)
  const step = INTERVALS[interval].ms
  const candles: Candle[] = []
  for (let from = Math.max(start, since ?? start); from <= end;) {
    const to = Math.min(end, from + 900 * step - 1)
    const bars = await client.bars(target.fxcm, from, to, interval)
    candles.push(...bars)
    from = to + 1
  }
  return { symbol: target.symbol, interval, asOf, candles }
}

export async function saveSnapshot(root: string, target: ChartTarget, snapshot: ChartSnapshot) {
  if (!snapshot.candles.length) throw new Error(`${target.symbol} ${snapshot.interval} 没有可导出的 K 线`)
  const dir = join(root, 'public/fxcm-charts')
  const file = join(dir, snapshotFile(target, snapshot.interval))
  await mkdir(dir, { recursive: true })
  const tmp = file + '.' + randomUUID() + '.tmp'
  try {
    await writeFile(tmp, JSON.stringify(snapshot))
    await rename(tmp, file)
  } finally { await rm(tmp, { force: true }) }
}

async function exportCharts() {
  const root = join(import.meta.dirname, '../..')
  const targets = journalTargets(root)
  if (!targets.length) { console.log('现有交易和 Agent 偏见中没有 FXCM 行情图'); return }
  const client = new FxcmClient('history')
  try {
    await client.ready()
    for (const target of targets) for (const interval of target.intervals) {
      const snapshot = await readSnapshot(client, target, interval)
      await saveSnapshot(root, target, snapshot)
      console.log(`${target.id} ${target.symbol} ${interval} · ${snapshot.candles.length} 根`)
    }
  } finally { await client.close() }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  exportCharts().catch(e => { console.error(e.message); process.exitCode = 1 })
}
