import { useMemo, useState } from 'react'
import type { Trade } from '../types'
import { closedTrades } from '../lib/stats'
import { fmtNum, fmtR, signClass } from '../lib/format'
import { href } from '../lib/router'

const STATUS_LABEL = { closed: '', open: '持仓中', missed: '错过' }

type QuickFilter = 'all' | 'win' | 'loss' | 'breakeven' | 'open' | 'missed' | 'unplanned'
type SortKey = 'date' | 'r'

/** 已平仓显示 R，其余显示状态标签 */
function Result({ t }: { t: Trade }) {
  return t.status === 'closed' ? <>{fmtR(t.rMultiple)}</> : <span className={`status ${t.status}`}>{STATUS_LABEL[t.status]}</span>
}

interface Props {
  trades: Trade[]
  isFiltered: boolean
  onResetFilters: () => void
}

export default function TradeList({ trades, isFiltered, onResetFilters }: Props) {
  const [quick, setQuick] = useState<QuickFilter>('all')
  const [query, setQuery] = useState('')
  const [sortBy, setSortBy] = useState<SortKey>('date')
  const [sortAsc, setSortAsc] = useState(false)

  // 只展示当前数据集里真实存在的状态芯片（此刻没用的，就不出现）
  const quickCounts = useMemo(() => {
    const c = { all: trades.length, win: 0, loss: 0, breakeven: 0, open: 0, missed: 0, unplanned: 0 }
    for (const t of trades) {
      if (t.status === 'open') c.open++
      else if (t.status === 'missed') c.missed++
      else if (t.outcome === 'win') c.win++
      else if (t.outcome === 'loss') c.loss++
      else if (t.outcome === 'breakeven') c.breakeven++
      if (t.followedPlan === false) c.unplanned++
    }
    return c
  }, [trades])

  const effectiveQuick: QuickFilter = quick !== 'all' && quickCounts[quick] === 0 ? 'all' : quick

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = trades.filter((t) => {
      if (effectiveQuick === 'win' && !(t.status === 'closed' && t.outcome === 'win')) return false
      if (effectiveQuick === 'loss' && !(t.status === 'closed' && t.outcome === 'loss')) return false
      if (effectiveQuick === 'breakeven' && !(t.status === 'closed' && t.outcome === 'breakeven')) return false
      if (effectiveQuick === 'open' && t.status !== 'open') return false
      if (effectiveQuick === 'missed' && t.status !== 'missed') return false
      if (effectiveQuick === 'unplanned' && t.followedPlan !== false) return false
      if (q) {
        const hay = [
          t.symbol,
          t.date,
          t.strategy,
          t.setup,
          t.session,
          t.grade,
          ...(t.mistakes ?? []),
          ...(t.tags ?? []),
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })

    if (sortBy === 'date') {
      return sortAsc ? list : [...list].reverse()
    }
    // 按 R 排序：已平仓在前，其余在后
    return [...list].sort((a, b) => {
      const av = a.status === 'closed' ? a.rMultiple : null
      const bv = b.status === 'closed' ? b.rMultiple : null
      if (av == null && bv == null) return 0
      if (av == null) return 1
      if (bv == null) return -1
      return sortAsc ? av - bv : bv - av
    })
  }, [trades, effectiveQuick, query, sortBy, sortAsc])

  const closed = useMemo(() => closedTrades(rows), [rows])
  const netR = useMemo(() => closed.reduce((a, t) => a + t.rMultiple, 0), [closed])

  const toggleSort = (key: SortKey) => {
    if (sortBy === key) {
      setSortAsc((v) => !v)
    } else {
      setSortBy(key)
      setSortAsc(false)
    }
  }

  const openTrade = (e: React.MouseEvent | React.KeyboardEvent, id: string) => {
    const url = href('trades', id)
    if ('metaKey' in e && (e.metaKey || e.ctrlKey)) {
      window.open(url, '_blank', 'noopener')
      return
    }
    window.location.hash = url
  }

  if (trades.length === 0) {
    return (
      <section className="card empty-panel">
        <p className="eyebrow"><b>Trade Ledger</b> / 0 笔匹配</p>
        <h2>当前筛选下没有交易</h2>
        <p className="sub">
          {isFiltered ? '可以放宽筛选条件，或一键恢复全部交易记录。' : <>运行 <code>pnpm new:trade</code> 新建第一笔交易。</>}
        </p>
        {isFiltered && (
          <div className="empty-actions">
            <button type="button" className="btn-accent" onClick={onResetFilters}>
              重置全部筛选
            </button>
          </div>
        )}
      </section>
    )
  }

  const allQuickDefs: { key: QuickFilter; label: string; tone?: string }[] = [
    { key: 'all', label: '全部' },
    { key: 'open', label: '持仓中' },
    { key: 'win', label: '盈利', tone: 'pos' },
    { key: 'loss', label: '亏损', tone: 'neg' },
    { key: 'breakeven', label: '保本' },
    { key: 'missed', label: '错过' },
    { key: 'unplanned', label: '违反计划', tone: 'warn' },
  ]
  const quickDefs = allQuickDefs.filter((item) => item.key === 'all' || quickCounts[item.key] > 0)

  const hasLocalFilter = effectiveQuick !== 'all' || query.trim() !== ''

  return (
    <div className="stack">
      <header className="page-head">
        <div>
          <p className="eyebrow"><b>Trade Ledger</b> / {rows.length} entries</p>
          <h1 className="display">
            交易<em>账本。</em>
          </h1>
        </div>
        {closed.length > 0 && (
          <div className="ledger-summary">
            <span className="muted">{closed.length} 笔已平仓</span>
            <span className={`ledger-net ${signClass(netR)}`}>{fmtR(netR, 1)}</span>
          </div>
        )}
      </header>

      <section className="card">
        <div className="list-toolbar">
          <div className="quick-chips" role="group" aria-label="快捷筛选">
            {quickDefs.map((item) => (
              <button
                key={item.key}
                type="button"
                aria-pressed={effectiveQuick === item.key}
                className={`quick-chip ${effectiveQuick === item.key ? 'on' : ''} ${item.tone ? `tone-${item.tone}` : ''}`}
                onClick={() => setQuick(effectiveQuick === item.key && item.key !== 'all' ? 'all' : item.key)}
              >
                <span>{item.label}</span>
                <em className="quick-chip-n">{quickCounts[item.key]}</em>
              </button>
            ))}
          </div>

          <label className="search-box">
            <svg className="search-icon" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="1.8" />
              <path d="M20 20l-3.8-3.8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜品种、Setup、错误、日期…"
              aria-label="搜索交易"
            />
            {query && (
              <button type="button" className="search-clear" onClick={() => setQuery('')} aria-label="清空搜索">
                ×
              </button>
            )}
          </label>
        </div>

        {rows.length === 0 ? (
          <div className="empty">
            没有匹配的交易记录
            {hasLocalFilter && (
              <div className="empty-actions">
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => {
                    setQuick('all')
                    setQuery('')
                  }}
                >
                  清空筛选条件
                </button>
              </div>
            )}
          </div>
        ) : (
          <>
            {/* 窄屏：卡片列表 */}
            <ul className="trade-cards">
              {rows.map((t) => (
                <li key={t.id}>
                  <a href={href('trades', t.id)}>
                    <div className="tc-main">
                      <span className="tc-symbol">
                        {t.symbol}
                        <span className={`dir ${t.direction}`}>{t.direction === 'long' ? '多' : '空'}</span>
                      </span>
                      <span className="tc-setup">{t.setup ?? t.strategy}</span>
                    </div>
                    <div className={`tc-r ${t.status === 'closed' ? signClass(t.rMultiple) : ''}`}>
                      <Result t={t} />
                    </div>
                    <div className="tc-meta">
                      {t.date} {t.time} {t.session && `· ${t.session}`} {t.grade && `· ${t.grade}`}
                    </div>
                    {(t.followedPlan === false || t.mistakes?.length) ? (
                      <div className="tc-tags">
                        {t.followedPlan === false && <span className="tag warn">违反计划</span>}
                        {t.mistakes?.map((m) => (
                          <span key={m} className="tag">{m}</span>
                        ))}
                      </div>
                    ) : null}
                  </a>
                </li>
              ))}
            </ul>

            <div className="table-wrap trade-table">
              <table>
                <thead>
                  <tr>
                    <th>
                      <button
                        type="button"
                        className={`th-sort ${sortBy === 'date' ? 'is-active' : ''}`}
                        onClick={() => toggleSort('date')}
                      >
                        日期
                        <span className="sort-ind" aria-hidden="true">
                          {sortBy === 'date' ? (sortAsc ? '↑' : '↓') : '↕'}
                        </span>
                      </button>
                    </th>
                    <th>品种</th>
                    <th>方向</th>
                    <th>策略 / Setup</th>
                    <th>时段</th>
                    <th>评级</th>
                    <th className="num">计划 R:R</th>
                    <th className="num">
                      <button
                        type="button"
                        className={`th-sort is-right ${sortBy === 'r' ? 'is-active' : ''}`}
                        onClick={() => toggleSort('r')}
                      >
                        结果
                        <span className="sort-ind" aria-hidden="true">
                          {sortBy === 'r' ? (sortAsc ? '↑' : '↓') : '↕'}
                        </span>
                      </button>
                    </th>
                    <th>纪律</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((t) => (
                    <tr
                      key={t.id}
                      className="clickable"
                      tabIndex={0}
                      onClick={(e) => {
                        if ((e.target as HTMLElement).closest('a')) return
                        openTrade(e, t.id)
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') openTrade(e, t.id)
                      }}
                    >
                      <td>
                        <a className="num-v" href={href('trades', t.id)}>{t.date}</a>{' '}
                        <span className="muted num-v">{t.time}</span>
                      </td>
                      <td className="symbol">{t.symbol}</td>
                      <td>
                        <span className={`dir ${t.direction}`}>{t.direction === 'long' ? '多' : '空'}</span>
                      </td>
                      <td>
                        {t.strategy}
                        {t.setup && <span className="muted"> · {t.setup}</span>}
                      </td>
                      <td>{t.session}</td>
                      <td>{t.grade}</td>
                      <td className="num">{fmtNum(t.plannedRR, 1)}</td>
                      <td className={`num result ${t.status === 'closed' ? signClass(t.rMultiple) : ''}`}>
                        <Result t={t} />
                      </td>
                      <td>
                        {t.followedPlan === false ? <span className="tag warn">违反计划</span> : null}
                        {t.mistakes?.map((m) => (
                          <span key={m} className="tag">{m}</span>
                        ))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </div>
  )
}
