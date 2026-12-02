import { days } from '../lib/load'
import type { Trade } from '../types'
import { closedTrades } from '../lib/stats'
import { fmtR, signClass, WEEKDAYS } from '../lib/format'
import { href } from '../lib/router'
import Markdown from '../components/Markdown'
import { handleRepoLinkClick } from '../lib/links'

const BIAS_MAP = {
  bullish: { label: '偏多', cls: 'long' },
  bearish: { label: '偏空', cls: 'short' },
  neutral: { label: '中性', cls: '' },
}

function weekdayOf(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  if (!y || !m || !d) return ''
  return WEEKDAYS[new Date(y, m - 1, d).getDay()] ?? ''
}

export default function Days({ trades }: { trades: Trade[] }) {
  if (days.length === 0) {
    return (
      <section className="card empty-panel">
        <p className="eyebrow"><b>Daily Journal</b></p>
        <h2>还没有每日日志</h2>
        <p className="sub">运行 <code>pnpm new:day</code> 新建今天的盘前计划与盘后复盘。</p>
      </section>
    )
  }

  return (
    <div className="stack">
      <header className="page-head">
        <div>
          <p className="eyebrow"><b>Daily Journal</b> / {days.length} entries</p>
          <h1 className="display">
            盘前定规，<em>盘后复盘。</em>
          </h1>
        </div>
        <p className="sub">每日状态、市场偏见、纪律自检与当日交易汇总。</p>
      </header>

      {[...days].reverse().map((d) => {
        const dayTrades = trades.filter((t) => t.date === d.date)
        const dayClosed = closedTrades(dayTrades)
        const dayR = dayClosed.reduce((a, t) => a + t.rMultiple, 0)
        const bias = d.dailyBias ? BIAS_MAP[d.dailyBias] : null
        const wd = weekdayOf(d.date)

        return (
          <section key={d.id} className="card" onClick={(e) => handleRepoLinkClick(e, `journal/days/${d.id}.md`)}>
            <div className="detail-head">
              <div className="detail-title">
                <h2 className="day-date">{d.date}</h2>
                {wd && <span className="muted num-v">{wd}</span>}
                {bias && <span className={`dir ${bias.cls}`}>{bias.label}</span>}
              </div>
              <div className={`big-r ${signClass(dayR)}`}>
                {dayClosed.length ? fmtR(dayR, 1) : <span className="muted">{dayTrades.some(t => t.status === 'closed') ? 'R 待补' : dayTrades.length ? '未平仓' : '无交易'}</span>}
              </div>
            </div>
            <div className="tags">
              {d.mood != null && (
                <span className="tag mood-tag" title={`盘前状态 ${d.mood} / 5`}>
                  状态
                  <span className="mood-dots" aria-hidden="true">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <i key={n} className={n <= d.mood! ? 'on' : ''} />
                    ))}
                  </span>
                  <span className="num-v">{d.mood}/5</span>
                </span>
              )}
              {d.sleep != null && <span className="tag">睡眠 {d.sleep}h</span>}
              {d.maxTrades != null && <span className="tag">上限 {d.maxTrades} 笔</span>}
              {d.maxLossR != null && <span className="tag">止损上限 -{Math.abs(d.maxLossR)}R</span>}
              {d.news?.map((n) => <span key={n} className="tag">{n}</span>)}
              {d.rulesFollowed != null && (
                <span className={`tag ${d.rulesFollowed ? 'ok' : 'warn'}`}>
                  {d.rulesFollowed ? '✓ 守住纪律' : '✗ 未守纪律'}
                </span>
              )}
              {dayTrades.map((t) => (
                <a
                  key={t.id}
                  className={`tag trade-link-tag ${t.status === 'closed' ? signClass(t.rMultiple) : ''}`}
                  href={href('trades', t.id)}
                >
                  {t.symbol} {t.status === 'closed' ? fmtR(t.rMultiple, 1) : t.status === 'open' ? '持仓中' : '错过'}
                </a>
              ))}
            </div>
            {d.body && <Markdown source={d.body} />}
          </section>
        )
      })}
    </div>
  )
}
