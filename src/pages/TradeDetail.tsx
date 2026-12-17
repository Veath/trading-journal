import { Suspense, lazy, useEffect, useMemo, useState } from 'react'
import { screenshotUrl } from '../lib/load'
import { ACCOUNT_LABELS, type Trade } from '../types'
import { fmtMoney, fmtNum, fmtR, planLabel, signClass } from '../lib/format'
import { initialRiskFor } from '../lib/stats'
import { href } from '../lib/router'
import Markdown from '../components/Markdown'
import RiskLadder from '../components/RiskLadder'
import Lightbox, { type LightboxItem } from '../components/Lightbox'
import { handleRepoLinkClick } from '../lib/links'

// 行情图按需加载，不进首页的包
const TradeChart = lazy(() => import('../components/TradeChart'))

export default function TradeDetail({ id, trades }: { id: string; trades: Trade[] }) {
  const index = trades.findIndex((t) => t.id === id)
  const t = trades[index]
  const [chartFailedId, setChartFailedId] = useState<string>()
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null)

  const prev = index > 0 ? trades[index - 1] : undefined
  const next = index >= 0 ? trades[index + 1] : undefined

  // 键盘快捷键：← / → 切换上下一笔，Esc 返回列表（灯箱打开或输入时不触发）
  useEffect(() => {
    if (!t || lightboxIdx != null) return
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      if (e.key === 'ArrowLeft' && prev) {
        e.preventDefault()
        window.location.hash = href('trades', prev.id)
      } else if (e.key === 'ArrowRight' && next) {
        e.preventDefault()
        window.location.hash = href('trades', next.id)
      } else if (e.key === 'Escape') {
        window.location.hash = href('trades')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [t, prev, next, lightboxIdx])

  const generated = t ? new RegExp(`^${t.id}-(1d|4h|1h|15m)\\.svg$`) : null
  const showGenerated = !t?.time || chartFailedId === t?.id
  const shots = useMemo(
    () => (t?.screenshots ?? []).filter((s) => showGenerated || !generated?.test(s)),
    [t, showGenerated, generated],
  )
  const lightboxItems: LightboxItem[] = useMemo(
    () =>
      shots
        .map((s) => {
          const url = screenshotUrl(s)
          return url ? { url, alt: s } : null
        })
        .filter((x): x is LightboxItem => x != null),
    [shots],
  )

  if (!t) {
    return (
      <section className="card empty-panel">
        <p className="eyebrow"><b>Not Found</b></p>
        <h2>找不到交易 {id}</h2>
        <div className="empty-actions">
          <a className="btn-accent" href={href('trades')}>返回交易账本</a>
        </div>
      </section>
    )
  }

  const hasFallback = (t.screenshots ?? []).some((s) => generated!.test(s) && screenshotUrl(s))

  const risk = initialRiskFor(t)
  const fields: [string, React.ReactNode][] = [
    ['日期', `${t.date} ${t.time ?? ''}`],
    ['品种 / 方向', `${t.symbol} · ${t.direction === 'long' ? '做多' : '做空'}`],
    ['策略 / Setup', [t.strategy, t.setup].filter(Boolean).join(' · ')],
    ['时段', t.session],
    ['入场周期', t.timeframe],
    ['HTF Bias', t.htfBias && `${t.htfBias}${t.biasCorrect == null ? '' : t.biasCorrect ? ' ✓' : ' ✗'}`],
    ['DOL', t.drawOnLiquidity],
    ['扫掉的流动性', t.liquiditySweep],
    ['PD Arrays', t.pdArrays?.join(', ')],
    ['入场 / 止损 / 目标 / 出场', <span className="num-v">{[t.entry, t.stop, t.target, t.exit].map((v) => v ?? '—').join(' / ')}</span>],
    ['仓位', t.size != null && <span className="num-v">{t.size}</span>],
    ['实际净盈亏', t.pnl != null && t.status === 'closed' && <span className={`num-v ${signClass(t.pnl)}`}>{fmtMoney(t.pnl)} {t.pnlCurrency}</span>],
    ['初始风险金额', risk && <span className="num-v">{risk.amount.toFixed(2)} {t.pnlCurrency}{risk.estimated && '（估算）'}</span>],
    ['评级', t.grade],
    ['执行纪律', planLabel(t)],
    ['信心', t.confidence && `${t.confidence} / 5`],
    ['情绪 前 → 中 → 后', t.emotions && [t.emotions.before, t.emotions.during, t.emotions.after].map((e) => e ?? '—').join(' → ')],
  ]

  return (
    <div className="stack">
      <div className="pager">
        <a href={href('trades')} className="pager-back">
          ← 全部交易
        </a>
        <span className="pager-steps">
          {prev && (
            <a href={href('trades', prev.id)} title={`${prev.date} ${prev.symbol}（快捷键 ←）`}>
              ‹ {prev.symbol} <span className="pager-date">{prev.date.slice(5)}</span>
            </a>
          )}
          {next && (
            <a href={href('trades', next.id)} title={`${next.date} ${next.symbol}（快捷键 →）`}>
              <span className="pager-date">{next.date.slice(5)}</span> {next.symbol} ›
            </a>
          )}
        </span>
      </div>
      <section className="card">
        <div className="detail-head">
          <div>
            <div className="detail-title">
              <h1>{t.symbol}</h1>
              <span className="tag">{ACCOUNT_LABELS[t.accountType]}</span>
              <span className={`dir ${t.direction}`}>{t.direction === 'long' ? '多' : '空'}</span>
              {t.status !== 'closed' && <span className={`status ${t.status}`}>{t.status === 'open' ? '持仓中' : '错过'}</span>}
            </div>
            <p className="sub">
              {[t.strategy, t.setup].filter(Boolean).join(' · ')} · {t.date} {t.time}
            </p>
          </div>
          {t.status === 'open' ? (
            <div className="big-r">
              <span className="muted">计划 </span>
              {fmtNum(t.plannedRR, 1)}R
            </div>
          ) : (
            <div className={`big-r ${signClass(t.rMultiple)}`}>
              {fmtR(t.rMultiple)}
              <span className="muted"> / 计划 {fmtNum(t.plannedRR, 1)}R</span>
            </div>
          )}
        </div>
        <RiskLadder trade={t} />
        <dl className="fields">
          {fields
            .filter(([, v]) => v != null && v !== '' && v !== false)
            .map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
        </dl>
        {(t.mistakes?.length || t.tags?.length) ? (
          <div className="tags">
            {t.mistakes?.map((m) => <span key={m} className="tag warn">{m}</span>)}
            {t.tags?.map((m) => <span key={m} className="tag">{m}</span>)}
          </div>
        ) : null}
      </section>
      {t.time && (
        <Suspense fallback={<section className="card"><div className="trade-chart"><div className="trade-chart-msg is-loading"><span className="chart-shimmer" /><span>准备行情图…</span></div></div></section>}>
          <TradeChart key={t.id} trade={t} hasFallback={hasFallback} onError={() => setChartFailedId(t.id)} />
        </Suspense>
      )}
      {shots.length ? (
        <section className="card shots">
          <div className="card-head">
            <div>
              <p className="eyebrow"><b>Screenshots</b> / {shots.length} 张复盘图</p>
              <h2>复盘截图</h2>
            </div>
            <span className="muted num-v">点击放大查看</span>
          </div>
          {shots.map((s) => {
            const url = screenshotUrl(s)
            const lbIndex = lightboxItems.findIndex((x) => x.url === url)
            return url ? (
              <button
                key={s}
                type="button"
                className="shot-btn"
                onClick={() => setLightboxIdx(lbIndex >= 0 ? lbIndex : 0)}
                aria-label={`放大查看 ${s}`}
              >
                <img src={url} alt={s} loading="lazy" />
              </button>
            ) : (
              <div key={s} className="empty">找不到截图 journal/screenshots/{s}</div>
            )
          })}
        </section>
      ) : null}
      {t.body && (
        <section className="card" onClick={(e) => handleRepoLinkClick(e, `journal/trades/${t.date.slice(0, 4)}/${t.id}.md`)}>
          <Markdown source={t.body} />
        </section>
      )}
      <Lightbox
        items={lightboxItems}
        index={lightboxIdx}
        onClose={() => setLightboxIdx(null)}
        onChange={setLightboxIdx}
      />
    </div>
  )
}
