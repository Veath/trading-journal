import { existsSync, readFileSync, statSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { parseArgs } from 'node:util'
import { parseTrade } from '../../src/lib/parse.ts'
import { tradeTz, type Sidecar } from '../../src/lib/market.ts'
import { FxcmClient } from '../fxcm/client.ts'
import { matchTickets, parseStatement, ticketUpdates, type ClosedTicket, type FxcmStatement } from './fxcm-statement.ts'

const DAY = 864e5
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10)

function dayMs(date: string) {
  const ms = Date.parse(date + 'T00:00:00Z')
  if (!Number.isFinite(ms) || isoDay(ms) !== date) throw new Error('日期请使用有效的 YYYY-MM-DD')
  return ms
}

export function statementRange(from?: string, to?: string, tradeDate?: string, now = Date.now()) {
  const end = to ?? isoDay(now)
  const endMs = dayMs(end)
  // 日志日期可能与报表相差一天，留出跨时区的边界。历史报表按平仓日期收录。
  const start = from ?? isoDay(tradeDate ? dayMs(tradeDate) - DAY : endMs - 29 * DAY)
  if (dayMs(start) > endMs) throw new Error('起始日期晚于结束日期')
  return { from: start, to: end }
}

const columns = ['票号', '品种', '方向', '数量', '开仓时间 UTC', '平仓时间 UTC', '开仓价', '平仓价',
  '毛盈亏', '佣金（带符号）', '隔夜利息', '调整', '净盈亏', '币种']
function values(t: ClosedTicket, currency: string) {
  return [t.id, t.symbol, t.direction === 'long' ? '多' : '空', t.size, t.opened, t.closed, t.entry, t.exit,
    t.gross, t.commission, t.rollover, t.adjustment, t.net, currency]
}

async function saveReport(root: string, from: string, to: string, xml: Uint8Array, report: FxcmStatement) {
  const base = join(root, 'data/fxcm/statements')
  await mkdir(base, { recursive: true, mode: 0o700 })
  const dir = await mkdtemp(join(base, `${from}_${to}-`))
  try {
    await writeFile(join(dir, 'statement.xml'), xml, { mode: 0o600 })
    const rows = [columns, ...report.tickets.map(t => values(t, report.currency))]
    const csv = rows.map(r => r.map(v => '"' + String(v ?? '').replaceAll('"', '""') + '"').join(',')).join('\r\n')
    await writeFile(join(dir, 'closed-trades.csv'), '\uFEFF' + csv + '\r\n', { mode: 0o600 })
  } catch (e) {
    await rm(dir, { recursive: true, force: true })
    throw e
  }
  return dir
}

function printTickets(tickets: ClosedTicket[], currency: string) {
  for (const t of tickets) {
    console.log(`#${t.id}  ${t.symbol} ${t.direction === 'long' ? '多' : '空'} ${t.size}  ${t.opened} @ ${t.entry} → ${t.closed} @ ${t.exit} UTC`)
    console.log(`  毛盈亏 ${t.gross}，佣金 ${t.commission ?? '—'}，隔夜利息 ${t.rollover ?? '—'}，调整 ${t.adjustment ?? '—'}，净盈亏 ${t.net} ${currency}`)
  }
}

const ticketMarks = (raw: string) => [...raw.slice(0, raw.indexOf('\n---', 3)).matchAll(/# FXCM Demo 交割单 #(\d+)\b/g)].map(m => m[1])

async function writePreview(file: string, original: string, updated: string) {
  const tmp = await mkdtemp(join(dirname(file), '.fxcm-sync-'))
  try {
    const staged = join(tmp, 'trade')
    await writeFile(staged, updated, { mode: statSync(file).mode & 0o777 })
    if (await readFile(file, 'utf8') !== original) throw new Error('交易日志已发生变化，请重新预览')
    await rename(staged, file)
  } finally {
    await rm(tmp, { recursive: true, force: true })
  }
}

export async function syncFxcm(args: string[], root: string, files: string[]) {
  const { values: opts, positionals } = parseArgs({ args, allowPositionals: true, options: {
    from: { type: 'string' }, to: { type: 'string' }, ticket: { type: 'string' }, account: { type: 'string' },
    save: { type: 'boolean' }, write: { type: 'boolean' },
  } })
  const [id] = positionals
  if (positionals.length > 1 || (opts.write && !id)) throw new Error('回填时请指定一个交易日志 ID')
  if (opts.ticket !== undefined && !/^\d+$/.test(opts.ticket)) throw new Error('--ticket 需要数字票号')
  const file = id && files.find(f => basename(f, '.md') === id)
  if (id && !file) throw new Error(`找不到交易日志 ${id}`)
  const raw = file ? readFileSync(file, 'utf8') : ''
  const trade = file ? parseTrade(id, raw) : undefined
  const { from, to } = statementRange(opts.from, opts.to, trade?.date)
  const client = new FxcmClient('statement')
  let response: Awaited<ReturnType<FxcmClient['statement']>>
  try {
    await client.ready()
    response = await client.statement(from, to, opts.account)
  } finally { await client.close() }
  const report = parseStatement(response.xml, response.account)
  console.log(`FXCM Demo 交割单  ${from} 至 ${to}，账户币种 ${report.currency}`)
  console.log(`报表实际期间  ${report.from} → ${report.to} UTC，已平仓 ${report.tickets.length} 笔`)
  if (opts.save) console.log('已导出官方 XML 和已平仓明细 CSV 至 ' + await saveReport(root, from, to, response.xml, report))
  if (!trade || !file) {
    const selected = report.tickets.filter(t => !opts.ticket || t.id === opts.ticket)
    if (opts.ticket && !selected.length) throw new Error('本期交割单中没有此票号')
    printTickets(selected, report.currency)
    return
  }
  const sidecarFile = join(root, 'journal/charts', id + '.json')
  const sidecar: Sidecar = existsSync(sidecarFile) ? JSON.parse(readFileSync(sidecarFile, 'utf8')) : {}
  const candidates = matchTickets(report.tickets, trade, tradeTz(trade, sidecar), opts.ticket)
  printTickets(candidates, report.currency)
  if (!candidates.length) throw new Error(`${id} 没有匹配的已平仓票，请核对品种、方向、开仓时间和报表日期范围`)
  if (candidates.length !== 1) throw new Error('匹配到多张票。若日志对应单张票，可用 --ticket 指定；合并仓位请按实际成交复核')
  const [ticket] = candidates
  if (ticketMarks(raw).some(mark => mark !== ticket.id)) throw new Error('该日志已关联其他 FXCM 票号')
  const checkTicketOwner = () => {
    const other = files.find(f => f !== file && ticketMarks(readFileSync(f, 'utf8')).includes(ticket.id))
    if (other) throw new Error(`该票号已关联日志 ${basename(other, '.md')}`)
  }
  checkTicketOwner()
  const updated = ticketUpdates(raw, trade, ticket, report.currency)
  if (!updated.changes.length) { console.log(id + ' 没有需要回填的字段'); return }
  console.log(id + '  ' + updated.changes.join('，'))
  if (opts.write) {
    const dir = join(root, 'data/fxcm')
    await mkdir(dir, { recursive: true })
    const lock = join(dir, 'statement-write.lock')
    try { await mkdir(lock) } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'EEXIST') throw new Error(`交割单回填正在使用 ${lock}。若之前异常退出，确认没有回填进程后可移除此空目录`)
      throw e
    }
    try {
      checkTicketOwner()
      await writePreview(file, raw, updated.raw)
    } finally { await rm(lock, { recursive: true }) }
    console.log('已写回交易日志')
  } else console.log('以上为预览。确认后使用相同参数加 --write 写回')
}
