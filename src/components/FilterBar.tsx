import type { Trade } from '../types'
import { defaultFilters, hasActiveFilters, PERIOD_LABELS, type Filters, type Period } from '../lib/filters'
import Select from './Select'
import Segmented from './Segmented'

interface Props {
  trades: Trade[]
  filteredCount: number
  value: Filters
  onChange: (f: Filters) => void
}

const unique = (xs: string[]) => [...new Set(xs)].sort()

const PERIOD_OPTIONS = (Object.keys(PERIOD_LABELS) as Period[]).map((p) => ({
  value: p,
  label: PERIOD_LABELS[p],
}))

export default function FilterBar({ trades, filteredCount, value, onChange }: Props) {
  const strategies = unique(trades.map((t) => t.strategy))
  const symbols = unique(trades.map((t) => t.symbol))
  const active = hasActiveFilters(value)

  // 此刻没用的不出现：只有单一选项且未选中时隐藏下拉框
  const showStrategy = strategies.length > 1 || Boolean(value.strategy)
  const showSymbol = symbols.length > 1 || Boolean(value.symbol)

  return (
    <div className="filters">
      <Segmented
        label="时间范围"
        value={value.period}
        options={PERIOD_OPTIONS}
        onChange={(period) => onChange({ ...value, period })}
      />
      <div className="filter-right">
        {value.mistake && (
          <button
            type="button"
            className="filter-chip is-warn"
            onClick={() => onChange({ ...value, mistake: '' })}
            title="点击移除该错误筛选"
          >
            <span>错误：{value.mistake}</span>
            <span className="filter-chip-x" aria-hidden="true">×</span>
          </button>
        )}
        {(showStrategy || showSymbol) && (
          <div className="filter-selects">
            {showStrategy && (
              <Select
                label="策略"
                value={value.strategy}
                onChange={(strategy) => onChange({ ...value, strategy })}
                options={[{ value: '', label: '全部策略' }, ...strategies.map((s) => ({ value: s, label: s }))]}
              />
            )}
            {showSymbol && (
              <Select
                label="品种"
                value={value.symbol}
                onChange={(symbol) => onChange({ ...value, symbol })}
                options={[{ value: '', label: '全部品种' }, ...symbols.map((s) => ({ value: s, label: s }))]}
              />
            )}
          </div>
        )}
        {active && (
          <div className="filter-summary">
            <span className="filter-count">
              <b>{filteredCount}</b> / {trades.length} 笔
            </span>
            <button
              type="button"
              className="filter-reset"
              onClick={() => onChange(defaultFilters)}
            >
              重置
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
