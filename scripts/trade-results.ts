// 按私密日报或交割单实际关联的交易 ID 复算，不假设开仓日就是平仓日。
import { readFileSync } from 'node:fs'
import { parseTrade } from '../src/lib/parse.ts'
import { computeStats } from '../src/lib/stats.ts'
import { fmtMoney, fmtR } from '../src/lib/format.ts'

const ids = process.argv.slice(2)
if (!ids.length || new Set(ids).size !== ids.length) throw Error('请传入不重复的交易 ID')
const trades = ids.map(id => {
  if (!/^\d{4}-\d{2}-\d{2}-[a-z0-9_-]+-\d+$/.test(id)) throw Error('无效交易 ID')
  return parseTrade(id, readFileSync(`journal/trades/${id.slice(0, 4)}/${id}.md`, 'utf8'))
})
if (new Set(trades.map(t => t.accountType)).size !== 1) throw Error('请分开核对实盘和模拟盘')
const s = computeStats(trades)
const coverage = (n: number, total: number) => `${n}/${total} 笔`
console.log(`已平仓 ${coverage(s.settledCount, trades.length)}`)
for (const row of s.settlements) {
  console.log(`实际净盈亏　${fmtMoney(row.totalPnl)} ${row.currency || '币种待核'} · ${coverage(row.pnlCount, row.count)}`)
}
console.log(`累计 R　${s.trades ? fmtR(s.totalR) : '待核'} · ${coverage(s.trades, s.settledCount)}`)
for (const row of s.settlements) {
  const detail = row.totalRisk == null ? '缺少配对数据' :
    `${fmtMoney(row.weightedPnl)} ÷ ${row.totalRisk.toFixed(2)} ${row.currency || '币种待核'}`
  console.log(`风险加权平均 R　${row.estimatedCount ? '≈ ' : ''}${fmtR(row.riskWeightedR, 3)} · ${detail} · ${coverage(row.weightedCount, row.count)}，含估算 ${row.estimatedCount} 笔`)
}
