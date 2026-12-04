// 用法：pnpm bias:watch [日期] [--symbol CLUSDT] [--every 30] [--once] [--no-notify]
// 顶部是 watchlist.ts 的行情列表（现价、相对昨收的涨跌）；下面读取 journal/agent-bias/<日期>.md（默认今天，没有就只看行情列表），对 status 为 watching / triggered、写了 entryZone 的标的
// 按标的轮询 Binance 或 FXCM 的 15m K 线，按 signal.ts 的模型判断阶段；阶段变化时响铃并发 macOS 通知。
// 只读，不修改任何日志文件；输出是 Agent 的看法，不是交易指令。
import { execFile } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseAgentBias } from '../../src/lib/parse.ts'
import { INTERVALS, offsetMs, parseTime } from '../../src/lib/market.ts'
import { WatchMarket } from './market.ts'
import { displayWidth, openWatchScreen } from './screen.ts'
import { resolveSymbol, WATCH_GROUPS, WATCHLIST } from './watchlist.ts'
import { ACCEPT_BARS, evaluate, type Setup, type SignalState, type Stage } from './signal.ts'

const ROOT = join(import.meta.dirname, '../..')
const M15 = INTERVALS['15m'].ms
const LOOKBACK = 48 // 分析时间之前多拉的 15m 根数，用来找摆动点

const args = process.argv.slice(2)
const flag = (name: string) => args.includes(`--${name}`)
const option = (name: string) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 ? args[i + 1] : undefined
}
const positional = args.filter((a, i) => !a.startsWith('--') && !args[i - 1]?.match(/^--(symbol|every)$/))

const color = (code: number) => (s: string) => (process.stdout.isTTY ? `\x1b[${code}m${s}\x1b[0m` : s)
const green = color(32)
const red = color(31)
const yellow = color(33)
const dim = color(2)
const bold = color(1)

const STAGE_LABEL: Record<Stage, string> = {
  waiting: '等待清扫',
  swept: '已清扫',
  reclaimed: '已收回',
  signal: '信号',
  failed: '放弃',
  missed: '错过',
}

const fmtTime = (ms: number, tz: string) => new Date(ms + offsetMs(tz)).toISOString().slice(5, 16).replace('T', ' ')
function cell(s: string, width: number, align: 'left' | 'right' = 'right') {
  const pad = ' '.repeat(Math.max(0, width - displayWidth(s)))
  return align === 'left' ? s + pad : pad + s
}
const fmtR = (r: number) => `${r >= 0 ? '+' : ''}${r.toFixed(1)}R`

function changeCell(value: number, magnitude: string, width: number) {
  const sign = value > 0 ? '+' : value < 0 ? '-' : ''
  const paint = value > 0 ? green : value < 0 ? red : dim
  return paint(cell(sign + magnitude, width))
}

function describe(w: Setup, s: SignalState, tz: string): string {
  const up = w.bias === 'bullish'
  const [beyond, back, br] = up ? ['跌破', '站上', '突破'] : ['涨破', '跌回', '跌破']
  switch (s.stage) {
    case 'waiting':
      return `等 15m ${up ? '低点' : '高点'}${beyond} ${s.sweepLevel}`
    case 'swept':
      return `${fmtTime(s.extremeAt!, tz)} 扫到 ${s.extreme}；等 15m 收盘${back} ${s.reclaimLevel}` +
        (s.outsideBars ? `（已连续 ${s.outsideBars}/${ACCEPT_BARS} 根收在 ${s.sweepLevel} 外侧）` : '')
    case 'reclaimed':
      return `已收盘${back} ${s.reclaimLevel}；等 15m 收盘${br} ${s.mssLevel}（MSS）`
    case 'signal': {
      const rr = s.rr?.map((r, i) => `TP${i + 1} ${fmtR(r)}`).join('，')
      const weak = s.rr?.[0] != null && s.rr[0] < 1.5 ? red('（TP1 不到 1.5R）') : ''
      return `${fmtTime(s.signalAt!, tz)} 15m 收盘 ${s.entry} ${br} ${s.mssLevel}；示例进场 ${s.entry} / 止损 ${s.extreme}` +
        (rr ? `，${rr}` : '') + weak
    }
    case 'failed':
      return `${beyond} ${s.sweepLevel} 后连续 ${ACCEPT_BARS} 根 15m 收在外侧，价格被接受，放弃`
    case 'missed':
      return `没清扫就收到 TP1 ${w.targets?.[0]}，错过不追`
  }
}

function stageColor(stage: Stage) {
  if (stage === 'signal') return green
  if (stage === 'failed' || stage === 'missed') return red
  if (stage === 'waiting') return dim
  return yellow
}

function notify(title: string, message: string) {
  process.stdout.write('\x07')
  if (flag('no-notify') || process.platform !== 'darwin') return
  const script = `display notification ${JSON.stringify(message)} with title ${JSON.stringify(title)} sound name "Glass"`
  execFile('osascript', ['-e', script], () => {})
}

function todayIn(tz: string) {
  return new Date(Date.now() + offsetMs(tz)).toISOString().slice(0, 10)
}

/** 各合约价格的小数位数（按 tickSize），让 93 显示成 93.00 */
async function tickDigits(): Promise<Map<string, number>> {
  const res = await fetch('https://fapi.binance.com/fapi/v1/exchangeInfo', { signal: AbortSignal.timeout(10000) })
  const info = (await res.json()) as { symbols: { symbol: string; filters: { filterType: string; tickSize?: string }[] }[] }
  return new Map(info.symbols.map((s) => {
    const tick = s.filters.find((f) => f.filterType === 'PRICE_FILTER')?.tickSize ?? '1'
    return [s.symbol, tick.replace(/0+$/, '').split('.')[1]?.length ?? 0]
  }))
}

async function main() {
  const date = positional[0] ?? todayIn('+08:00')
  const file = join(ROOT, 'journal/agent-bias', `${date}.md`)
  const day = existsSync(file) ? parseAgentBias(date, readFileSync(file, 'utf8')) : undefined
  const tz = day?.tz ?? '+08:00'
  const from = parseTime(`${date} ${day?.time ?? '00:00'}`, tz)
  const only = resolveSymbol(option('symbol') ?? '').symbol
  const every = Math.max(10, Number(option('every') ?? 30)) * 1000
  const once = flag('once')

  const watches = (day?.watch ?? []).filter((w) => !only || resolveSymbol(w.symbol).symbol === only)
  const active = watches.filter(
    (w) => (w.status === 'watching' || w.status === 'triggered') && w.entryZone && w.bias !== 'neutral',
  )
  const skipped = watches
    .filter((w) => !active.includes(w))
    .map((w) => dim(`跳过 ${w.symbol}：${w.bias === 'neutral' ? '中性' : !w.entryZone ? '没有 entryZone' : `状态 ${w.status}`}`))
  const biasStatus = !day ? '无 Agent偏见' : active.length ? `Agent偏见 · ${active.length} 个监控中` : '无可监控标的'

  const last = new Map<string, Stage>()
  const log: string[] = []

  const monitored = new Set(active.map((w) => resolveSymbol(w.symbol).symbol))
  const digits = await tickDigits().catch(() => new Map<string, number>())
  for (const w of WATCHLIST) if (w.digits != null) digits.set(w.symbol, w.digits)
  const fmtPrice = (symbol: string, p: number) => (digits.has(symbol) ? p.toFixed(digits.get(symbol)) : String(p))
  const market = new WatchMarket()
  const symbolWidth = Math.max(...WATCHLIST.map(w => w.symbol.length))
  const categoryWidth = Math.max(...Object.values(WATCH_GROUPS).flatMap(group => Object.keys(group).map(displayWidth)))
  const quoteList = async (now: number) => {
    const { rows, issues } = await market.quotes(now)
    const lines: string[] = []
    for (const [source, categories] of Object.entries(WATCH_GROUPS)) {
      const fxcm = source === 'FXCM Demo'
      const count = Object.values(categories).reduce((n, list) => n + list.length, 0)
      if (!count) continue
      lines.push('', bold(source) + dim(` · ${count} 个标的`))
      const headings = [
        cell('类别', categoryWidth, 'left'), cell('标的', symbolWidth, 'left'),
        cell(fxcm ? '最新 Bid' : '最新价', 10), cell('涨跌', 9), cell('涨跌幅', 7),
      ]
      if (fxcm) headings.push(cell('报价时间', 12, 'left'))
      lines.push(dim('  ' + [...headings, '说明'].join('  ')))
      let hasMinuteClose = false
      for (const [category, symbols] of Object.entries(categories)) {
        for (const [i, { symbol, note }] of symbols.entries()) {
          const { price, previousClose, quote, error } = rows.get(symbol)!
          if (quote?.digits != null) digits.set(symbol, quote.digits)
          const fields = [
            bold(cell(i === 0 ? category : '', categoryWidth, 'left')), symbol.padEnd(symbolWidth),
            price == null ? red(cell('无报价', 10)) : bold(cell(fmtPrice(symbol, price), 10)),
          ]
          if (price != null && previousClose != null) {
            const diff = price - previousClose
            fields.push(changeCell(diff, fmtPrice(symbol, Math.abs(diff)), 9))
            const percent = diff / previousClose * 100
            fields.push(Number.isFinite(percent) ? changeCell(percent, Math.abs(percent).toFixed(2) + '%', 7) : dim(cell('—', 7)))
          } else {
            fields.push(dim(cell('—', 9)), dim(cell('—', 7)))
          }
          if (fxcm) {
            const minuteClose = quote?.basis === '1m Bid'
            if (minuteClose) hasMinuteClose = true
            const time = quote ? fmtTime(quote.at, tz) + (minuteClose ? '*' : '') : '—'
            fields.push(dim(cell(time, 12, 'left')))
          }
          fields.push([dim(note), quote?.stale && dim('暂无新报价'), monitored.has(symbol) && bold('监控中'), error && red(error)].filter(Boolean).join(' · '))
          lines.push('  ' + fields.join('  '))
        }
      }
      if (hasMinuteClose) lines.push(dim('  * 最近已收盘的 1m Bid，时间为该 K 线起点。'))
    }
    return lines.concat([...issues].map(msg => red('  ' + msg)))
  }

  const screen = once ? undefined : openWatchScreen()
  let first = true
  const tick = async () => {
    const now = Date.now()
    const time = new Date(now + offsetMs(tz)).toISOString().slice(0, 19).replace('T', ' ')
    const lines: string[] = []
    const showHeader = Boolean(screen) || first
    if (showHeader) {
      lines.push(bold('行情') + dim(' · 涨跌对比昨收' + (once ? '' : ` · 每 ${every / 1000} 秒刷新 · Ctrl+C 退出`)))
      if (active.length) lines.push(dim('信号按已收盘的 15m 判断，其他条件见 Agent偏见原文。'))
      lines.push(...skipped)
    }
    const biasDate = date === time.slice(0, 10) ? '' : date + ' '
    lines.push(bold(time) + dim(`（UTC${tz}）` + (showHeader ? ` · ${biasDate}${biasStatus}` : '')), ...(await quoteList(now)))
    if (active.length) lines.push('')
    for (const w of active) {
      const setup: Setup = { bias: w.bias as Setup['bias'], zone: w.entryZone!, targets: w.targets }
      try {
        const candles = await market.bars(w.symbol, from - LOOKBACK * M15, now)
        const closed = candles.filter((c) => c.t + M15 <= now)
        const live = candles.at(-1)
        if (!live) throw new Error('此时段没有 15m K 线')
        const forming = live.t + M15 > now
        const s = evaluate(setup, closed, from)
        const paint = stageColor(s.stage)
        const dir = w.bias === 'bullish' ? green('偏多') : red('偏空')
        const fmt = (p: number) => fmtPrice(resolveSymbol(w.symbol).symbol, p)
        lines.push(`${bold(w.symbol)} ${dir}  最近 15m 价格 ${bold(fmt(live.close))}  ${paint(`[${STAGE_LABEL[s.stage]}]`)}`)
        lines.push(`  ${paint(describe(setup, s, tz))}`)
        const pierced = w.bias === 'bullish' ? live.low < s.sweepLevel : live.high > s.sweepLevel
        if (forming && s.stage === 'waiting' && pierced) lines.push(yellow(`  当前 15m 已刺破 ${s.sweepLevel}，收盘后才算数`))
        lines.push(dim(`  计划区 ${w.entryZone!.bottom}–${w.entryZone!.top}` +
          (w.targets?.length ? ` · 目标 ${w.targets.join(' / ')}` : '') +
          ` · 最近 15m（${fmtTime(live.t, tz)}，${forming ? '未收盘' : '已收盘'}）高 ${fmt(live.high)} 低 ${fmt(live.low)}`))
        lines.push('')

        const prev = last.get(w.symbol)
        if (prev !== s.stage) {
          last.set(w.symbol, s.stage)
          const msg = `${w.symbol} ${STAGE_LABEL[s.stage]}：${describe(setup, s, tz).replace(/\x1b\[\d+m/g, '')}`
          log.push(`${fmtTime(now, tz)} ${msg}`)
          // 启动时只提醒已经出现的信号，之后每次阶段变化都提醒
          if (prev != null || s.stage === 'signal') notify(`Agent偏见 · ${w.symbol}`, msg)
        }
      } catch (e) {
        lines.push(`${bold(w.symbol)} ${red(`拉取失败：${(e as Error).message}`)}`, '')
      }
    }
    if (log.length) lines.push(bold('阶段变化'), ...log.slice(-10).map((l) => `  ${l}`))
    if (screen) screen.render(lines)
    else console.log(lines.join('\n'))
    first = false
  }

  try {
    do {
      const started = Date.now()
      await tick()
      if (once) break
      await new Promise(resolve => setTimeout(resolve, Math.max(0, started + every - Date.now())))
    } while (true)
  } finally {
    screen?.close()
    await market.close()
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
