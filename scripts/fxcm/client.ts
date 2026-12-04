import { Worker } from 'node:worker_threads'
import type { Candle, Interval } from '../../src/lib/market.ts'

export interface FxcmQuote {
  price: number
  at: number // Bid 报价时间，或备用 1m K 线的开盘时间
  basis: 'Bid' | '1m Bid'
  stale: boolean // 查过分钟线后，最近可确认的报价仍已超过一分钟
  digits?: number
}

type Request = { action: 'ready' | 'logout' } | { action: 'quote'; symbol: string } |
  { action: 'bars'; symbol: string; from: number; to: number; interval: Interval; count?: number } |
  { action: 'statement'; from: string; to: string; account?: string }

export class FxcmClient {
  private worker?: Worker
  private seq = 0
  private pending = new Map<number, (error?: Error, value?: unknown) => void>()
  private purpose: 'market' | 'history' | 'statement'

  constructor(purpose: 'market' | 'history' | 'statement' = 'market') {
    this.purpose = purpose
  }

  private stop(worker: Worker, message: string) {
    if (this.worker !== worker) return
    this.worker = undefined
    for (const finish of this.pending.values()) finish(new Error(message))
    void worker.terminate()
  }

  private request<T>(request: Request): Promise<T> {
    if (!this.worker) {
      if (request.action !== 'ready') return Promise.reject(new Error('FXCM Demo 已断开'))
      const worker = new Worker(new URL('./worker.mjs', import.meta.url), { execArgv: [], workerData: this.purpose })
      this.worker = worker
      worker.on('message', ({ id, value, error, fatal }) => {
        if (fatal) this.stop(worker, fatal)
        else this.pending.get(id)?.(error ? new Error(error) : undefined, value)
      })
      worker.once('error', () => this.stop(worker, 'FXCM 行情连接出错'))
      worker.once('exit', () => this.stop(worker, 'FXCM 行情连接已结束'))
    }
    const worker = this.worker
    const id = ++this.seq
    return new Promise((resolve, reject) => {
      const timeout = request.action === 'statement' ? 90000 : request.action === 'ready' ? 60000 : 30000
      const timer = setTimeout(() => this.stop(worker, 'FXCM 请求超时'), timeout)
      this.pending.set(id, (error, value) => {
        clearTimeout(timer)
        this.pending.delete(id)
        if (error) reject(error)
        else resolve(value as T)
      })
      worker.postMessage({ id, ...request })
    })
  }

  ready() { return this.request<void>({ action: 'ready' }) }
  quote(symbol: string) { return this.request<FxcmQuote>({ action: 'quote', symbol }) }
  bars(symbol: string, from: number, to: number, interval: Interval = '15m', count?: number) {
    return this.request<Candle[]>({ action: 'bars', symbol, from, to, interval, count })
  }
  statement(from: string, to: string, account?: string) {
    return this.request<{ xml: Uint8Array; account: string }>({ action: 'statement', from, to, account })
  }

  async close() {
    const worker = this.worker
    if (worker) {
      try { await this.request<void>({ action: 'logout' }).catch(() => {}) }
      finally { this.stop(worker, 'FXCM 行情连接已结束') }
    }
  }
}
