import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { agentBias, notes, trades } from './lib/load'
import { applyFilters, defaultFilters, hasActiveFilters, type Filters } from './lib/filters'
import { fmtR } from './lib/format'
import { href, useRoute } from './lib/router'
import FilterBar from './components/FilterBar'
import Segmented from './components/Segmented'
import { ACCOUNT_LABELS, type AccountType } from './types'
import { tradesForAccount } from './lib/stats'
import ToastHost from './components/Toast'
import BackToTop from './components/BackToTop'
import Dashboard from './pages/Dashboard'
import TradeList from './pages/TradeList'
import TradeDetail from './pages/TradeDetail'
import Days from './pages/Days'
import AgentBiasList from './pages/AgentBiasList'
import AgentBiasDetail from './pages/AgentBiasDetail'
import Notes from './pages/Notes'
import Calculator from './pages/Calculator'

// 图标为 24×24 描边路径；窄屏时导航移到底部标签栏
const NAV = [
  { path: '', label: '概览', icon: 'M4 19V11M10 19V5M16 19v-6M22 19H2' },
  { path: 'trades', label: '交易', icon: 'M4 6h16M4 12h16M4 18h10' },
  { path: 'days', label: '每日日志', icon: 'M7 3v3M17 3v3M4 8h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z' },
  { path: 'bias', label: 'Agent偏见', icon: 'M12 3l2.2 5.8L20 11l-5.8 2.2L12 19l-2.2-5.8L4 11l5.8-2.2z' },
  { path: 'calc', label: '计算器', icon: 'M7 3h10a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM8 7h8M8 12h2M14 12h2M8 16h2M14 16h2' },
  { path: 'notes', label: '学习笔记', icon: 'M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 21V5M8 7h7' },
]

const accountOptions = (['live', 'demo'] as const).map(value => ({ value, label: ACCOUNT_LABELS[value] }))

function formatToday() {
  return new Date()
    .toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
    .toUpperCase()
    .replace(/, (\d{4})$/, ' · $1')
}

export default function App() {
  const route = useRoute()
  const [filters, setFilters] = useState<Filters>(defaultFilters)
  const [page = '', param] = route
  const [selectedAccount, setSelectedAccount] = useState<AccountType>('live')
  const detailAccount = page === 'trades' && param ? trades.find(t => t.id === param)?.accountType : undefined
  const account = detailAccount ?? selectedAccount
  const accountTrades = useMemo(() => tradesForAccount(trades, account), [account])
  const filtered = useMemo(() => applyFilters(accountTrades, filters), [accountTrades, filters])
  const openTrades = useMemo(() => accountTrades.filter(t => t.status === 'open'), [accountTrades])
  const changeAccount = useCallback((value: AccountType) => {
    setSelectedAccount(value)
    setFilters(defaultFilters)
  }, [])
  useEffect(() => {
    if (detailAccount && detailAccount !== selectedAccount) changeAccount(detailAccount)
  }, [detailAccount, selectedAccount, changeAccount])
  const notePath = route.slice(1).join('/')
  const showFilters = page === '' || (page === 'trades' && !param)
  const today = useMemo(formatToday, [])

  // 主导航共享滑移指示条（宽屏顶栏底线 + 窄屏底栏顶线共用同一套测量与弹性曲线）
  const navRef = useRef<HTMLElement>(null)
  const linkRefs = useRef<(HTMLAnchorElement | null)[]>([])
  const [navInd, setNavInd] = useState<{ left: number; width: number; ready: boolean }>({
    left: 0,
    width: 0,
    ready: false,
  })
  const navMeasuredRef = useRef(false)
  const [navAnimated, setNavAnimated] = useState(false)

  const measureNav = useCallback(() => {
    const idx = NAV.findIndex((n) => n.path === page)
    const link = linkRefs.current[idx]
    if (!link) return
    const isMobile = window.matchMedia('(max-width: 720px)').matches
    const inset = isMobile ? Math.max(0, (link.offsetWidth - 24) / 2) : 14
    const next = {
      left: link.offsetLeft + inset,
      width: Math.max(16, link.offsetWidth - inset * 2),
      ready: true,
    }
    setNavInd((prev) =>
      prev.left === next.left && prev.width === next.width && prev.ready === next.ready ? prev : next,
    )
    if (!navMeasuredRef.current) {
      navMeasuredRef.current = true
    } else {
      setNavAnimated(true)
    }
  }, [page])

  useLayoutEffect(() => {
    measureNav()
    const el = navRef.current
    if (!el) return
    const ro = new ResizeObserver(measureNav)
    ro.observe(el)
    window.addEventListener('resize', measureNav)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', measureNav)
    }
  }, [measureNav])

  // 根据当前页面动态更新浏览器标签页标题
  useEffect(() => {
    const base = '交易日志'
    let title = `${base} · Trading Journal`
    if (page === 'trades' && param) {
      const t = trades.find((x) => x.id === param)
      if (t) {
        const res = t.status === 'closed' ? fmtR(t.rMultiple) : t.status === 'open' ? '持仓中' : '错过'
        title = `${t.symbol} ${res} · ${base}`
      }
    } else if (page === 'trades') {
      title = `交易记录 · ${base}`
    } else if (page === 'days') {
      title = `每日日志 · ${base}`
    } else if (page === 'bias' && param) {
      const d = agentBias.find((x) => x.id === param)
      title = d ? `${d.date} Agent偏见 · ${base}` : `Agent偏见 · ${base}`
    } else if (page === 'bias') {
      title = `Agent偏见 · ${base}`
    } else if (page === 'calc') {
      title = `仓位计算器 · ${base}`
    } else if (page === 'notes') {
      const n = notes.find((x) => x.path === notePath) ?? notes[0]
      title = n ? `${n.title} · 学习笔记` : `学习笔记 · ${base}`
    }
    document.title = title
  }, [page, param, notePath])

  const jumpToMistake = useCallback((mistake: string) => {
    setFilters((prev) => ({ ...prev, mistake }))
    window.location.hash = href('trades')
  }, [])

  const resetFilters = useCallback(() => setFilters(defaultFilters), [])

  // 用于平滑的页面进入过渡（不包含 notes 内部侧边栏切换以免侧栏闪动）
  const viewKey = page === 'notes' ? 'notes' : `${page}:${param ?? ''}`

  return (
    <div className="app">
      <header className="topbar">
        <a className="brand" href={href()}>
          <img
            className="brand-logo"
            src={`${import.meta.env.BASE_URL}brand/logo.png`}
            width="32"
            height="32"
            alt=""
          />
          <span className="brand-copy">
            <span className="brand-name">交易日志</span>
            <span className="brand-tagline" aria-hidden="true">Private Trading Journal</span>
          </span>
        </a>
        <nav
          ref={navRef}
          className={`nav ${navAnimated ? 'is-animated' : ''}`}
          aria-label="主导航"
        >
          {navInd.ready && (
            <span
              className="nav-indicator"
              aria-hidden="true"
              style={{
                width: `${navInd.width}px`,
                transform: `translate3d(${navInd.left}px, 0, 0)`,
              }}
            />
          )}
          {NAV.map((n, idx) => (
            <a
              key={n.path}
              ref={(el) => {
                linkRefs.current[idx] = el
              }}
              href={href(...(n.path ? [n.path] : []))}
              className={page === n.path ? 'active' : ''}
              aria-current={page === n.path ? 'page' : undefined}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
                <path d={n.icon} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span data-label={n.label}>{n.label}</span>
            </a>
          ))}
        </nav>
        <div className="topbar-right">
          {openTrades.length > 0 ? (
            <a
              className="topbar-live"
              href={openTrades.length === 1 ? href('trades', openTrades[0].id) : href('trades')}
              title={openTrades.length === 1 ? `查看持仓：${openTrades[0].symbol}` : '查看所有持仓中交易'}
            >
              <span className="status open">
                {openTrades.length === 1 ? `持仓 ${openTrades[0].symbol}` : `${openTrades.length} 笔持仓中`}
              </span>
            </a>
          ) : (
            <span className="topbar-meta" aria-hidden="true">{today}</span>
          )}
        </div>
      </header>
      <main>
        {(showFilters || page === 'days') && (
          <div className="filters">
            <Segmented label="账户类型" variant="pill" value={account} options={accountOptions} onChange={changeAccount} />
            {showFilters && (
              <FilterBar trades={accountTrades} filteredCount={filtered.length} value={filters} onChange={setFilters} />
            )}
          </div>
        )}
        <div key={viewKey} className="page-view">
          {page === '' && (
            <Dashboard
              trades={filtered}
              allTradesCount={accountTrades.length}
              isFiltered={hasActiveFilters(filters)}
              onResetFilters={resetFilters}
              onSelectMistake={jumpToMistake}
            />
          )}
          {page === 'trades' && !param && (
            <TradeList
              trades={filtered}
              isFiltered={hasActiveFilters(filters)}
              onResetFilters={resetFilters}
            />
          )}
          {page === 'trades' && param && <TradeDetail trades={accountTrades} id={param} />}
          {page === 'days' && <Days trades={accountTrades} />}
          {page === 'bias' && !param && <AgentBiasList />}
          {page === 'bias' && param && <AgentBiasDetail id={param} />}
          {page === 'calc' && <Calculator />}
          {page === 'notes' && <Notes path={notePath} />}
        </div>
      </main>
      <BackToTop />
      <ToastHost />
    </div>
  )
}
