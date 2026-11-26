import { Suspense, lazy, useEffect } from 'react'
import type { AgentBiasDay, BiasDirection, WatchStatus } from '../types'
import { agentBias } from '../lib/load'
import { fmtNum } from '../lib/format'
import { plannedRR } from '../lib/parse'
import { href } from '../lib/router'
import Markdown from '../components/Markdown'
import { handleRepoLinkClick } from '../lib/links'

// 行情图按需加载，不进首页的包
const BiasChart = lazy(() => import('../components/BiasChart'))

export const BIAS_LABEL: Record<BiasDirection, string> = { bullish: '偏多', bearish: '偏空', neutral: '中性' }
export const BIAS_CLASS: Record<BiasDirection, string> = { bullish: 'long', bearish: 'short', neutral: '' }
export const STATUS_LABEL: Record<WatchStatus, string> = { watching: '观察中', triggered: '已触发', invalidated: '已失效', expired: '已过期' }
export const STATUS_CLASS: Record<WatchStatus, string> = { watching: 'open', triggered: '', invalidated: 'missed', expired: 'missed' }

function Watch({ day, watch: w }: { day: AgentBiasDay; watch: AgentBiasDay['watch'][number] }) {
  const prices = [w.entry, w.stop].some((v) => v != null) ? `${w.entry ?? '—'} / ${w.stop ?? '—'}` : undefined
  const targets = w.targets?.map((t, i) => {
    const rr = plannedRR(w.entry, w.stop, t)
    return `TP${i + 1} ${t}${rr == null ? '' : `（${fmtNum(rr, 1)}R）`}`
  }).join('，')
  const firstTarget = w.targets?.[0]
  const risk = w.entry != null && w.stop != null ? Math.abs(w.entry - w.stop) : 0
  const reward = w.entry != null && firstTarget != null ? Math.abs(firstTarget - w.entry) : 0
  const showLadder = risk > 0 && reward > 0 && w.entry != null && w.stop != null && firstTarget != null

  const fields: [string, string | undefined][] = [
    ['为什么关注', w.reason],
    ['等什么条件', w.trigger],
    ['什么情况放弃', w.invalidation],
    ['计划进场区', w.entryZone && `${w.entryZone.bottom}–${w.entryZone.top}`],
    ['示例进场 / 止损', prices],
    ['目标', targets],
  ]

  return (
    <div id={`watch-${w.symbol}`} className="stack watch-block">
      <section className="card">
        <div className="detail-head">
          <div>
            <div className="detail-title">
              <h1>{w.symbol}</h1>
              <span className={`dir ${BIAS_CLASS[w.bias]}`}>{BIAS_LABEL[w.bias]}</span>
              <span className={`status ${STATUS_CLASS[w.status]}`}>{STATUS_LABEL[w.status]}</span>
            </div>
            {w.setup && <p className="sub">{w.setup}</p>}
          </div>
          {showLadder && (
            <div className="big-r">
              <span className="muted">TP1 </span>
              {fmtNum(reward / risk, 1)}R
            </div>
          )}
        </div>
        {showLadder && (
          <div className="ladder">
            <div className="ladder-bar" aria-hidden="true">
              <i className="risk" style={{ flex: risk }} />
              <i className="reward" style={{ flex: reward }} />
              <span className="ladder-entry-tick" style={{ left: `${(risk / (risk + reward)) * 100}%` }} />
            </div>
            <div className="ladder-labels">
              <span style={{ flex: risk }}>止损 {w.stop}</span>
              <span style={{ flex: reward }}>
                示例 {w.entry}
                <span>TP1 {firstTarget}</span>
              </span>
            </div>
          </div>
        )}
        <dl className="bias-fields">
          {fields.filter(([, v]) => v).map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      </section>
      <Suspense fallback={<section className="card"><div className="trade-chart"><div className="trade-chart-msg is-loading is-visible"><span className="chart-shimmer" /><span>准备行情图…</span></div></div></section>}>
        <BiasChart day={day} watch={w} />
      </Suspense>
    </div>
  )
}

export default function AgentBiasDetail({ id }: { id: string }) {
  const index = agentBias.findIndex((d) => d.id === id)
  const d = agentBias[index]
  const prev = index > 0 ? agentBias[index - 1] : undefined
  const next = index >= 0 ? agentBias[index + 1] : undefined

  useEffect(() => {
    if (!d) return
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      if (e.key === 'ArrowLeft' && prev) {
        e.preventDefault()
        window.location.hash = href('bias', prev.id)
      } else if (e.key === 'ArrowRight' && next) {
        e.preventDefault()
        window.location.hash = href('bias', next.id)
      } else if (e.key === 'Escape') {
        window.location.hash = href('bias')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [d, prev, next])

  if (!d) {
    return (
      <section className="card empty-panel">
        <p className="eyebrow"><b>Not Found</b></p>
        <h2>找不到 {id} 的 Agent偏见</h2>
        <div className="empty-actions">
          <a className="btn-accent" href={href('bias')}>返回全部日期</a>
        </div>
      </section>
    )
  }

  const jumpToWatch = (symbol: string) => {
    const el = document.getElementById(`watch-${symbol}`)
    if (!el) return
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' })
  }

  return (
    <div className="stack">
      <div className="pager">
        <a href={href('bias')} className="pager-back">← 全部日期</a>
        <span className="pager-steps">
          {prev && <a href={href('bias', prev.id)}>‹ {prev.date}</a>}
          {next && <a href={href('bias', next.id)}>{next.date} ›</a>}
        </span>
      </div>
      <section className="card" onClick={(e) => handleRepoLinkClick(e, `journal/agent-bias/${d.id}.md`)}>
        <div className="detail-title">
          <h1>{d.date}</h1>
          <span className="tag">Agent 的看法，不是交易指令</span>
        </div>
        {d.time && <p className="sub">分析时间 {d.time}（UTC{d.tz ?? '+08:00'}）</p>}
        {d.watch.length > 1 && (
          <div className="watch-anchors" aria-label="快速跳转关注标的">
            {d.watch.map((w) => (
              <button
                key={w.symbol}
                type="button"
                className="watch-anchor-btn"
                onClick={() => jumpToWatch(w.symbol)}
              >
                <span className="symbol">{w.symbol}</span>
                <span className={`dir ${BIAS_CLASS[w.bias]}`}>{BIAS_LABEL[w.bias]}</span>
                <span className={`status ${STATUS_CLASS[w.status]}`}>{STATUS_LABEL[w.status]}</span>
              </button>
            ))}
          </div>
        )}
        {d.body && <Markdown source={d.body} />}
      </section>
      {d.watch.map((w) => <Watch key={w.symbol} day={d} watch={w} />)}
    </div>
  )
}
