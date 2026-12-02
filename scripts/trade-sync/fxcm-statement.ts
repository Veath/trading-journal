import { SaxesParser } from 'saxes'
import type { Trade } from '../../src/types.ts'
import { parseTime } from '../../src/lib/market.ts'
import { setField } from './position.ts'
import { splitFrontmatter } from '../../src/lib/parse.ts'

export interface ClosedTicket {
  id: string
  symbol: string
  direction: 'long' | 'short'
  size: number
  opened: string // 经报表确认的 UTC，YYYY-MM-DD HH:mm:ss
  closed: string
  entry: number
  exit: number
  gross: number
  commission: number | null // 报表原始符号，支出为负
  rollover: number | null
  adjustment: number | null
  net: number
}

const xmlNamespace = 'http://re.fxcm.com/2008/2.0/format-xml'

function timestamp(value: string | undefined): string {
  const ms = Date.parse((value ?? '').replace(' ', 'T') + 'Z')
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 19).replace('T', ' ') !== value) {
    throw new Error('交割单时间格式无效')
  }
  return value
}

function toTicket(row: Map<string, string>): ClosedTicket {
  const optional = (key: string) => {
    const text = row.get(key)
    if (!text) return null
    const n = Number(text)
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text) || !Number.isFinite(n)) {
      throw new Error(`交割单字段 ${key} 不是有效数字`)
    }
    return n
  }
  const required = (key: string) => {
    const n = optional(key)
    if (n === null) throw new Error(`交割单缺少 ${key}`)
    return n
  }
  const id = row.get('ticket_id') ?? ''
  const symbol = row.get('symbol') ?? ''
  const qty = required('quantity')
  const size = required('volume')
  const opened = timestamp(row.get('open_date'))
  const closed = timestamp(row.get('close_date'))
  if (!/^\d+$/.test(id) || !symbol || /[\x00-\x1f]/.test(symbol) || !qty || size <= 0 || closed < opened) {
    throw new Error('交割单的票号、品种、数量或开平仓时间无效')
  }
  return {
    id, symbol, direction: qty > 0 ? 'long' : 'short', size, opened, closed,
    entry: required('open_rate'), exit: required('close_rate'), gross: required('gross_pl'),
    commission: optional('comm'), rollover: optional('rollover'), adjustment: optional('adj'), net: required('net_pl'),
  }
}

/** FXCM Combined Account Statement 的 closed_trades 表。单张票一行，grouping_type=3 是合计。 */
export function parseStatement(bytes: Uint8Array, account: string) {
  const parser = new SaxesParser({ xmlns: true })
  const path: string[] = []
  const metadata = new Map<string, string>()
  const tickets: ClosedTicket[] = []
  const ids = new Set<string>()
  let table = ''
  let foundBody = false
  let row: Map<string, string> | undefined
  let field: { target: Map<string, string>; key: string; value: string } | undefined
  parser.on('doctype', () => { throw new Error('不支持带 DTD 的交割单') })
  parser.on('error', () => { throw new Error('FXCM 未返回有效的 XML 交割单') })
  parser.on('opentag', tag => {
    if (tag.uri !== xmlNamespace) throw new Error('FXCM 返回的内容不是账户交割单')
    path.push(tag.local)
    const at = path.join('/')
    const key = tag.attributes.name?.value ?? ''
    if (at === 'report/data/table') table = key
    if (table === 'closed_trades' && at === 'report/data/table/body') {
      if (foundBody) throw new Error('交割单包含重复的已平仓表')
      foundBody = true
    }
    if (table === 'closed_trades' && at === 'report/data/table/body/row') row = new Map()
    if (at === 'report/parameters/parameter' || at === 'report/data/constants/constant') {
      field = { target: metadata, key, value: '' }
    } else if (row && at === 'report/data/table/body/row/cell') {
      field = { target: row, key, value: '' }
    }
  })
  const append = (text: string) => { if (field) field.value += text }
  parser.on('text', append)
  parser.on('cdata', append)
  parser.on('closetag', tag => {
    if (field && ['parameter', 'constant', 'cell'].includes(tag.local)) {
      if (field.target.has(field.key)) throw new Error('交割单包含重复字段')
      field.target.set(field.key, field.value.trim())
      field = undefined
    }
    if (row && tag.local === 'row') {
      if (row.get('grouping_type') === '2') {
        const ticket = toTicket(row)
        if (ids.has(ticket.id)) throw new Error('交割单包含重复票号，无法唯一匹配')
        ids.add(ticket.id)
        tickets.push(ticket)
      } else if (row.get('grouping_type') !== '3') throw new Error('交割单包含未知行类型')
      row = undefined
    }
    if (tag.local === 'table') table = ''
    path.pop()
  })
  parser.write(new TextDecoder('utf-8', { fatal: true }).decode(bytes)).close()
  if (metadata.get('reporttype') !== 'combined_account_statement' || !foundBody) {
    throw new Error('交割单缺少已平仓表，无法用于日志回填')
  }
  if (!account || metadata.get('account') !== account) throw new Error('交割单账号与所选 Demo 账号不一致')
  if (metadata.get('time_format') !== 'UTC') throw new Error('交割单未确认 UTC 时区')
  const currency = metadata.get('base_currency') ?? ''
  if (!/^[A-Z]{3}$/.test(currency)) throw new Error('交割单缺少有效的账户币种')
  return { currency, from: timestamp(metadata.get('from')), to: timestamp(metadata.get('till')), tickets }
}

export type FxcmStatement = ReturnType<typeof parseStatement>

const symbolKey = (s: string) => s.trim().toUpperCase().replace(/^(?:FX|FXCM):/, '').replaceAll('/', '')

export function matchTickets(tickets: ClosedTicket[], trade: Trade, tz: string, ticketId?: string) {
  if (trade.status !== 'closed' || !['long', 'short'].includes(trade.direction)) throw new Error('只回填方向明确的已平仓日志')
  const start = parseTime(`${trade.date} ${trade.time || '00:00'}`, tz)
  if (!Number.isFinite(start)) throw new Error('交易日志日期或开仓时间无效')
  const low = trade.time ? start - 10 * 60000 : start
  const high = trade.time ? start + 11 * 60000 : start + 864e5
  return tickets.filter(t => {
    const opened = Date.parse(t.opened.replace(' ', 'T') + 'Z')
    return (!ticketId || t.id === ticketId) && symbolKey(t.symbol) === symbolKey(trade.symbol) &&
      t.direction === trade.direction && opened >= low && opened < high
  })
}

export function ticketUpdates(raw: string, trade: Trade, ticket: ClosedTicket, currency: string) {
  const declared = splitFrontmatter(raw).data.accountType
  if (declared != null && declared !== 'demo') throw new Error('FXCM Demo 交割单只可回填模拟盘，请核对日志的实盘或模拟盘标记')
  const note = `FXCM Demo 交割单 #${ticket.id}`
  // 老日志可能缺整行，用已有字段作插入点。
  const fields: [string, number | string, string, string][] = [
    ['accountType', 'demo', '模拟盘', 'symbol'],
    ['size', ticket.size, '成交数量（外汇为基础货币单位，CFD 为合约数）', 'symbol'],
    ['pnl', ticket.net, `净盈亏 ${currency}`, 'size'],
  ]
  if (ticket.commission !== null) fields.push(['fees', -ticket.commission, `手续费 ${currency}`, 'pnl'])
  if (trade.entry == null) fields.push(['entry', ticket.entry, '开仓成交价', 'symbol'])
  if (trade.exit == null) fields.push(['exit', ticket.exit, '平仓成交价', 'entry'])
  const changes: string[] = []
  for (const [key, value, label, after] of fields) {
    const result = setField(raw, key, value, `${note}，${label}`, after)
    if (result.changed) changes.push(`${key}: ${result.previous || '空'} → ${value}`)
    raw = result.raw
  }
  return { raw, changes }
}
