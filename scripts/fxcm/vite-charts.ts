import type { Plugin } from 'vite'
import { snapshotFile, type ChartTarget } from '../../src/lib/chartMarket.ts'
import type { Interval } from '../../src/lib/market.ts'
import { FxcmClient } from './client.ts'
import { journalTargets, readSnapshot } from './charts.ts'

export function fxcmCharts(): Plugin {
  return {
    name: 'fxcm-local-charts',
    configureServer(server) {
      const prefix = server.config.base + 'fxcm-charts/'
      const history = new FxcmClient('history')
      let catalog: Map<string, { target: ChartTarget; interval: Interval }> | undefined
      server.watcher.on('all', (_, path) => { if (path.includes('/journal/')) catalog = undefined })
      server.httpServer?.once('close', () => { void history.close() })
      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url ?? '/', 'http://localhost')
        if (!url.pathname.startsWith(prefix)) return next()
        const send = (status: number, value: unknown) => {
          res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
          res.end(JSON.stringify(value))
        }
        if (req.method !== 'GET') return send(405, { error: '行情图只支持 GET' })
        try {
          if (!catalog) {
            catalog = new Map(journalTargets(server.config.root).flatMap(target => target.intervals.map(interval =>
              [snapshotFile(target, interval), { target, interval }] as const)))
          }
          const chart = catalog.get(decodeURIComponent(url.pathname.slice(prefix.length)))
          if (!chart) return send(404, { error: '日志中找不到此 FXCM 行情图或周期' })
          const since = url.searchParams.has('since') ? Number(url.searchParams.get('since')) : undefined
          if (since !== undefined && !Number.isSafeInteger(since)) return send(400, { error: '行情起始时间无效' })
          await history.ready()
          send(200, await readSnapshot(history, chart.target, chart.interval, since))
        } catch (e) { send(502, { error: e instanceof Error ? e.message : 'FXCM 行情读取失败' }) }
      })
    },
  }
}
