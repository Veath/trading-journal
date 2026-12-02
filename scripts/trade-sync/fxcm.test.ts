import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { parseTrade } from '../../src/lib/parse.ts'
import { matchTickets, parseStatement, ticketUpdates } from './fxcm-statement.ts'
import { statementRange, syncFxcm } from './fxcm.ts'

const feed = vi.hoisted(() => ({ ready: vi.fn(), statement: vi.fn(), close: vi.fn() }))
vi.mock('../fxcm/client.ts', () => ({ FxcmClient: class { constructor() { return feed } } }))

// 测试数据使用 FXCM 的列定义，不含任何账户或真实交易记录。
const record = {
  grouping_type: '2', ticket_id: '000123', symbol: 'EUR/USD', quantity: '-2000', volume: '2000',
  open_date: '2026-11-27 23:05:02', close_date: '2026-11-28 00:10:32',
  open_rate: '1.09321', close_rate: '1.09021', gross_pl: '6.00', comm: '-0.50',
  rollover: '0.02', adj: '-0.10', net_pl: '5.42', statement_comm: '0',
}
function row(data: Record<string, string>) {
  return '<r:row>' + Object.entries(data).map(([k, v]) => `<r:cell name="${k}">${v}</r:cell>`).join('') + '</r:row>'
}
function xml(rows: string, format = 'UTC') {
  return Buffer.from(`<r:report xmlns:r="http://re.fxcm.com/2008/2.0/format-xml"><r:parameters>
    <r:parameter name="reporttype">combined_account_statement</r:parameter><r:parameter name="account">demo</r:parameter>
    <r:parameter name="from">2026-11-20 00:00:00</r:parameter><r:parameter name="till">2026-11-29 00:00:00</r:parameter>
    <r:parameter name="time_format">${format}</r:parameter></r:parameters><r:data><r:constants>
    <r:constant name="base_currency">USD</r:constant></r:constants>
    <r:table name="open_floating_positions"><r:body>${row({grouping_type: '2'})}</r:body></r:table>
    <r:table name="closed_trades"><r:head/><r:body>${rows}</r:body></r:table></r:data></r:report>`)
}

const id = '2026-11-27-eurusd-01'
const raw = ['---', 'date: 2026-11-27', 'time: "18:05"', 'symbol: FX:EURUSD', 'direction: short', 'status: closed',
  'size: 1 # 估算', 'entry: 1.1', 'exit:', 'stop: 1.11', 'target: 1.08', 'pnl:', '---', '复盘正文'].join('\n')
const trade = parseTrade(id, raw)
const dirs: string[] = []
afterEach(async () => {
  vi.restoreAllMocks()
  await Promise.all(dirs.splice(0).map(p => rm(p, { recursive: true, force: true })))
})

it('只采用逐票终身盈亏和佣金，跳过合计和持仓，不将空手续费当成零', () => {
  const { tickets, currency } = parseStatement(xml(row(record) + row({grouping_type: '3'})), 'demo')
  expect(tickets).toHaveLength(1)
  expect(tickets[0]).toMatchObject({ id: '000123', direction: 'short', entry: 1.09321, size: 2000, net: 5.42, commission: -0.50 })
  expect(currency).toBe('USD')
  const absent = parseStatement(xml(row({...record, comm: ''})), 'demo').tickets[0]
  expect(absent.commission).toBeNull()
  expect(ticketUpdates(raw, trade, absent, currency).raw).not.toContain('fees:')
})

it('有效空表返回零笔，登录页、错账号、非 UTC、缺表、坏数值和重复票号均报错', () => {
  expect(parseStatement(xml(''), 'demo').tickets).toEqual([])
  for (const bad of [Buffer.from('<html/>'), xml('', 'Server'), xml(row({...record, net_pl: ''})), xml(row(record).repeat(2)),
    Buffer.from(xml('').toString().replace('closed_trades','other_table'))]) {
    expect(() => parseStatement(bad, 'demo')).toThrow()
  }
  expect(() => parseStatement(xml(''), 'other')).toThrow('账号')
})

it('旧日志缺少成交字段时补行，保留票价精度和原正文', () => {
  const legacy = raw.replace(/^(?:entry|exit|pnl|size):[^\n]*\n/gm, '')
  const ticket = parseStatement(xml(row(record)), 'demo').tickets[0]
  const updated = ticketUpdates(legacy, parseTrade(id, legacy), ticket, 'USD')
  expect(updated.raw).toMatch(/^accountType: demo\b/m)
  expect(parseTrade(id, updated.raw)).toMatchObject({ size: 2000, pnl: 5.42, fees: 0.5, entry: 1.09321, exit: 1.09021 })
  expect(updated.raw).toContain('---\n复盘正文')
})

it('禁止用 Demo 交割单回填明确标记的实盘交易', () => {
  const live = raw.replace('status: closed', 'status: closed\naccountType: live')
  const ticket = parseStatement(xml(row(record)), 'demo').tickets[0]
  expect(() => ticketUpdates(live, parseTrade(id, live), ticket, 'USD')).toThrow(/实盘/)
})

it('按同品种、方向和日志时区找票，显式票号也要匹配；支持日志次日跨 UTC 匹配', () => {
  const { tickets } = parseStatement(xml(row(record) + row({...record, ticket_id:'9', quantity:'2000'}) +
    row({...record, ticket_id:'8', symbol:'USD/JPY'})), 'demo')
  expect(matchTickets(tickets, trade, '-05:00').map(t => t.id)).toEqual(['000123'])
  expect(matchTickets(tickets, { ...trade, date:'2026-11-28', time:'07:05' }, '+08:00')).toHaveLength(1)
  expect(matchTickets(tickets, trade, '+08:00', '000123')).toEqual([])
  expect(matchTickets(tickets, trade, '-05:00', '9')).toEqual([])
  expect(() => matchTickets(tickets, { ...trade, status:'open' }, '-05:00')).toThrow('已平仓')
})

it('拒绝无效日期范围，指定结束日期时默认向前查 30 个日历日', () => {
  expect(statementRange(undefined, '2026-11-28')).toEqual({from:'2026-10-30', to:'2026-11-28'})
  expect(() => statementRange('2026-02-30', '2026-03-12')).toThrow()
  expect(() => statementRange('2026-04-01', '2026-03-01')).toThrow()
})

it('预览、选择票号、实际写回、重复运行、跨日志重复用票和原文保护', async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {})
  const dir = await mkdtemp(join(tmpdir(),'fxcm-sync-test-'))
  dirs.push(dir)
  const file = join(dir, id + '.md')
  await writeFile(file, raw)
  feed.statement.mockResolvedValue({account:'demo', xml:xml(row(record) + row({...record, ticket_id:'7'}))})
  const run = (...args: string[]) => syncFxcm([id, '--to', '2026-11-28', ...args], dir, [file])
  await expect(run('--write')).rejects.toThrow('多张')
  await run('--ticket', '000123')
  expect(await readFile(file, 'utf8')).toBe(raw)
  await run('--ticket', '000123', '--write')
  const result = await readFile(file, 'utf8')
  for (const text of ['size: 2000','pnl: 5.42','fees: 0.5','entry: 1.1\n','exit: 1.09021','stop: 1.11','target: 1.08','复盘正文']) {
    expect(result).toContain(text)
  }
  await run('--ticket', '000123', '--write')
  expect(await readFile(file, 'utf8')).toBe(result)
  await expect(run('--ticket', '7', '--write')).rejects.toThrow('已关联其他')
  const other = join(dir, 'another.md')
  await writeFile(other, raw)
  await expect(syncFxcm(['another','--ticket','000123','--write'],dir,[file,other])).rejects.toThrow('已关联日志')
  expect(await readFile(other,'utf8')).toBe(raw)
})
