import type { Settlement, Stats } from '../lib/stats'
import { fmtMoney, fmtR, signClass } from '../lib/format'
import Kpi from './Kpi'

function CashResult({ row, weighted = false }: { row: Settlement; weighted?: boolean }) {
  const value = weighted ? row.riskWeightedR : row.totalPnl
  const estimated = weighted && row.estimatedCount > 0
  const unit = row.currency || '币种待核'
  const calculation = row.totalRisk == null ? '缺少配对数据'
    : `净额 ${fmtMoney(row.weightedPnl)} ÷ 风险 ${row.totalRisk.toFixed(2)}`
  const note = weighted
    ? `${unit} · ${row.weightedCount}/${row.count} 笔 · ${calculation}${estimated ? '（含估算）' : ''}`
    : `已记录 ${row.pnlCount}/${row.count} 笔 · 扣费后`
  return (
    <span className="result-line">
      <span className={signClass(value)}>{estimated && '≈ '}{weighted ? fmtR(value, 3) : fmtMoney(value)}</span>
      {!weighted && <span className="result-unit">{unit}</span>}
      <span className="kpi-hint">{note}</span>
    </span>
  )
}

export default function ResultSummary({ stats: s }: { stats: Stats }) {
  const details = s.settlements.filter(row => row.weightedCount).map(row =>
    `${row.currency || '币种待核'}　${fmtMoney(row.weightedPnl)} ÷ ${row.totalRisk?.toFixed(2)}，含 ${row.estimatedCount} 笔估算。`
  )
  return (
    <section className="kpis result-summary" aria-label="已平仓交易结果">
      <Kpi label="实际净盈亏"
        value={s.settlements.map(row => <CashResult key={row.currency} row={row} />)}
        title="已平仓交易的扣费后净盈亏合计。按结算币种分列，缺失的金额不按零计算。" />
      <Kpi label="累计 R" value={s.trades ? fmtR(s.totalR) : '—'} tone={signClass(s.totalR)}
        hint={`${s.trades}/${s.settledCount} 笔 · 逐笔 R 相加`}
        title="每笔按自己的初始风险计算 R，再直接相加。每笔承担的金额可能不同，因此正负号可以与实际净盈亏不同。" />
      <Kpi label="风险加权平均 R"
        value={s.settlements.map(row => <CashResult key={row.currency} row={row} weighted />)}
        title={['同币种、同一批交易的净盈亏合计 ÷ 初始风险金额合计。只纳入两项齐全的交易。', ...details].join(' ')} />
    </section>
  )
}
