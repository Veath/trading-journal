import { useMemo, useState } from 'react'
import type { Trade } from '../types'
import { computeStats, equityCurve, groupStats, mistakeCosts, rDistribution } from '../lib/stats'
import { fmtNum, fmtPct, fmtR, signClass, WEEKDAYS } from '../lib/format'
import { href } from '../lib/router'
import ResultSummary from '../components/ResultSummary'
import Kpi from '../components/Kpi'
import EquityChart from '../components/EquityChart'
import RHistogram from '../components/RHistogram'
import GroupTable from '../components/GroupTable'
import Select from '../components/Select'
import RiskLadder from '../components/RiskLadder'

const DIMENSIONS: { key: string; label: string; fn: (t: Trade) => string | string[] | undefined }[] = [
  { key: 'setup', label: 'Setup', fn: (t) => t.setup },
  { key: 'session', label: '时段 / Killzone', fn: (t) => t.session },
  { key: 'strategy', label: '策略', fn: (t) => t.strategy },
  { key: 'symbol', label: '品种', fn: (t) => t.symbol },
  { key: 'pdArrays', label: 'PD Array', fn: (t) => t.pdArrays },
  { key: 'grade', label: '评级', fn: (t) => t.grade },
  { key: 'weekday', label: '星期', fn: (t) => WEEKDAYS[t.weekday] },
  { key: 'direction', label: '方向', fn: (t) => (t.direction === 'long' ? '做多' : '做空') },
  { key: 'bias', label: 'HTF Bias 是否正确', fn: (t) => (t.biasCorrect == null ? undefined : t.biasCorrect ? '正确' : '错误') },
  { key: 'emotion', label: '交易前情绪', fn: (t) => t.emotions?.before },
  { key: 'confidence', label: '信心 (1-5)', fn: (t) => (t.confidence == null ? undefined : String(t.confidence)) },
]

interface Props {
  trades: Trade[]
  allTradesCount: number
  isFiltered: boolean
  onResetFilters: () => void
  onSelectMistake: (mistake: string) => void
}

export default function Dashboard({ trades, allTradesCount, isFiltered, onResetFilters, onSelectMistake }: Props) {
  const s = useMemo(() => computeStats(trades), [trades])
  const curve = useMemo(() => equityCurve(trades), [trades])
  const buckets = useMemo(() => rDistribution(trades), [trades])
  const mistakes = useMemo(() => mistakeCosts(trades), [trades])
  const openTrades = useMemo(() => trades.filter((t) => t.status === 'open'), [trades])

  // 系统自动判断每个维度在当前样本下是否有有效分组，过滤掉全空维度（只剩「（未填）」的）
  const availableDims = useMemo(() => {
    const computed = DIMENSIONS.map((d) => {
      const rows = groupStats(trades, d.fn)
      const meaningful = rows.filter((r) => r.key !== '（未填）')
      return { ...d, rows, meaningfulCount: meaningful.length }
    })
    const populated = computed.filter((d) => d.meaningfulCount > 0)
    return populated.length > 0 ? populated : computed
  }, [trades])

  const [dimKey, setDimKey] = useState<string>(DIMENSIONS[0].key)
  const activeDim = availableDims.find((d) => d.key === dimKey) ?? availableDims[0]
  const byPlan = useMemo(
    () => groupStats(trades.filter((t) => t.followedPlan != null), (t) => (t.followedPlan ? '按计划执行' : '违反计划')),
    [trades],
  )
  // 错过的单按「如果做了」的 exit 计算潜在 R
  const missedR = trades.filter((t) => t.status === 'missed').reduce((a, t) => a + (t.rMultiple ?? 0), 0)
  const edge = s.winRate != null && s.breakevenWinRate != null ? s.winRate - s.breakevenWinRate : null
  const maxMistakeAbs = useMemo(() => Math.max(...mistakes.map((m) => Math.abs(m.totalR)), 0.01), [mistakes])

  if (s.trades === 0) {
    const closed = trades.filter(t => t.status === 'closed')
    if (closed.length) return (
      <div className="stack">
        <ResultSummary stats={s} />
        <section className="card empty-panel">
          <h2>{closed.length} 笔已平仓，累计 R 待补</h2>
          <p className="sub">补齐初始止损和开平仓价，或填写实际 R 后，即可查看累计 R。</p>
          <a className="btn-ghost" href={href('trades')}>查看交易记录 →</a>
        </section>
      </div>
    )
    return (
      <NoClosedTrades
        trades={trades}
        allTradesCount={allTradesCount}
        isFiltered={isFiltered}
        onResetFilters={onResetFilters}
      />
    )
  }

  return (
    <div className="stack">
      <header className="page-head">
        <div>
          <p className="eyebrow"><b>Overview</b> / {s.settledCount} 笔已平仓{trades[0].date === trades.at(-1)?.date && ' · ' + trades[0].date}</p>
          <h1 className="display">
            结果不等于<em>过程。</em>
          </h1>
        </div>
        <p className="sub">净盈亏看实际金额，累计 R 看逐笔表现，加权平均 R 看每单位初始风险的净回报。</p>
      </header>

      {openTrades.length > 0 && (
        <section className="card open-strip">
          <div className="open-strip-head">
            <p className="eyebrow"><b>Live</b> / 当前持仓 · {openTrades.length} 笔</p>
            <span className="status open">持仓监控中</span>
          </div>
          <ul className="open-strip-list">
            {openTrades.map((t) => (
              <li key={t.id}>
                <a href={href('trades', t.id)} className="open-strip-item">
                  <div className="open-strip-top">
                    <span className="tc-symbol">
                      {t.symbol}
                      <span className={`dir ${t.direction}`}>{t.direction === 'long' ? '多' : '空'}</span>
                    </span>
                    <span className="muted num-v">
                      {t.setup ?? t.strategy} · {t.date} {t.time} · 计划 {fmtNum(t.plannedRR, 1)}R
                    </span>
                    <span className="row-arrow" aria-hidden="true">查看详情 →</span>
                  </div>
                  <RiskLadder trade={t} />
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}

      <ResultSummary stats={s} />

      <section className="kpis">
        <Kpi
          label="胜率"
          value={fmtPct(s.winRate)}
          hint={`${s.wins} 胜 ${s.losses} 负 ${s.breakevens} 平`}
          title="盈 / (盈 + 亏)，保本单不计入；金色竖线为当前盈亏比下的保本胜率"
          meter={s.winRate == null ? undefined : { value: s.winRate, mark: s.breakevenWinRate, tone: edge != null && edge < 0 ? 'neg' : 'pos' }}
        />
        <Kpi label="盈亏比" value={fmtNum(s.payoffRatio)} hint={`${fmtR(s.avgWinR, 1)} / ${fmtR(s.avgLossR, 1)}`} title="平均盈利 R ÷ |平均亏损 R|" />
        <Kpi label="期望值" value={fmtR(s.expectancyR)} tone={signClass(s.expectancyR)} hint="平均每笔" />
        <Kpi label="利润因子" value={fmtNum(s.profitFactor)} hint="盈利 R ÷ 亏损 R" />
        <Kpi
          label="胜率优势"
          value={edge == null ? '—' : `${edge > 0 ? '+' : ''}${(edge * 100).toFixed(1)}%`}
          tone={signClass(edge)}
          hint={`保本线 ${fmtPct(s.breakevenWinRate)}`}
          title="实际胜率 − 当前盈亏比下的保本胜率，正值说明具备统计优势"
        />
        <Kpi label="最大回撤" value={fmtR(s.maxDrawdownR, 1)} tone={signClass(s.maxDrawdownR)} hint="累计 R 从峰值到谷底" />
        <Kpi label="最长连亏" value={`${s.maxLossStreak} 笔`} hint={`最长连胜 ${s.maxWinStreak} 笔`} />
        <Kpi label="SQN" value={fmtNum(s.sqn)} hint={sqnLabel(s.sqn)} title="√N × 期望 ÷ R 标准差；样本 < 30 笔时参考意义有限" />
      </section>

      <section className="card">
        <p className="eyebrow"><b>01</b> / Equity curve</p>
        <h2>累计 R <em>与回撤</em></h2>
        <p className="sub">按交易顺序累加单笔 R。悬停查看明细，点击任意点跳转复盘。</p>
        <EquityChart points={curve} />
      </section>

      <div className="grid-2">
        <section className="card">
          <p className="eyebrow"><b>02</b> / Distribution</p>
          <h2>R 分布</h2>
          <p className="sub">好的系统：亏损集中在 -1R，盈利有右侧长尾</p>
          <RHistogram buckets={buckets} />
        </section>
        <section className="card">
          <p className="eyebrow"><b>03</b> / Execution</p>
          <h2>执行质量</h2>
          <p className="sub">Trade Psychology：结果之外，更要统计过程</p>
          <div className="kpis compact">
            <Kpi label="按计划执行率" value={fmtPct(s.planAdherence)} />
            <Kpi label="平均计划 R:R" value={fmtNum(s.avgPlannedRR)} />
            <Kpi label="盈利单兑现率" value={fmtPct(s.avgCaptureRatio)} title="盈利单实际 R ÷ 计划 R:R，过低说明经常提前离场" />
            <Kpi label="错过的机会" value={String(s.missed)} hint={s.missed ? `潜在 ${fmtR(missedR, 1)}` : undefined} />
          </div>
          {byPlan.length > 0 && <GroupTable rows={byPlan} label="纪律" compact />}
        </section>
      </div>

      <section className="card">
        <p className="eyebrow"><b>04</b> / Mistakes</p>
        <h2>错误的<em>代价</em></h2>
        <p className="sub">每类错误出现在哪些交易里，一共贡献了多少 R；点击任意一行筛选对应交易</p>
        {mistakes.length === 0 ? (
          <div className="empty">当前范围内没有记录错误标签</div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>错误</th>
                  <th className="num">次数</th>
                  <th className="num">平均 R</th>
                  <th>合计 R 影响</th>
                </tr>
              </thead>
              <tbody>
                {mistakes.map((m) => {
                  const pct = (Math.abs(m.totalR) / maxMistakeAbs) * 50
                  return (
                    <tr
                      key={m.mistake}
                      className="clickable"
                      tabIndex={0}
                      onClick={() => onSelectMistake(m.mistake)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          onSelectMistake(m.mistake)
                        }
                      }}
                    >
                      <td>
                        <span className="mistake-name">{m.mistake}</span>
                      </td>
                      <td className="num">{m.count}</td>
                      <td className={`num ${signClass(m.avgR)}`}>{fmtR(m.avgR)}</td>
                      <td>
                        <div className="bar-cell">
                          <div className="bar-track">
                            <div
                              className={`bar-fill ${m.totalR >= 0 ? 'pos-bg' : 'neg-bg'}`}
                              style={{
                                width: `${pct}%`,
                                left: m.totalR >= 0 ? '50%' : `${50 - pct}%`,
                              }}
                            />
                          </div>
                          <span className={signClass(m.totalR)}>{fmtR(m.totalR, 1)}</span>
                          <span className="row-arrow" aria-hidden="true">→</span>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <p className="eyebrow"><b>05</b> / Breakdown</p>
            <h2>分维度统计</h2>
            <p className="sub">找出真正赚钱的 setup、时段和状态</p>
          </div>
          <Select
            label="统计维度"
            value={activeDim.key}
            onChange={setDimKey}
            options={availableDims.map((d) => ({
              value: d.key,
              label: d.label,
              hint: `${d.rows.length} 组`,
            }))}
          />
        </div>
        <GroupTable rows={activeDim.rows} label={activeDim.label} />
      </section>
    </div>
  )
}

function sqnLabel(sqn: number | null): string {
  if (sqn == null) return '样本不足'
  if (sqn < 1.6) return '较差'
  if (sqn < 2) return '一般'
  if (sqn < 2.5) return '良好'
  if (sqn < 3) return '优秀'
  return '极佳'
}

/** 当前范围内还没有已平仓交易时，按是否处于筛选状态给出精准反馈 */
function NoClosedTrades({
  trades,
  allTradesCount,
  isFiltered,
  onResetFilters,
}: {
  trades: Trade[]
  allTradesCount: number
  isFiltered: boolean
  onResetFilters: () => void
}) {
  const open = trades.filter((t) => t.status === 'open')

  if (isFiltered && allTradesCount > 0) {
    return (
      <section className="card empty-panel">
        <p className="eyebrow"><b>Empty View</b> / 当前筛选无已平仓交易</p>
        <h2>当前筛选条件下没有已平仓交易</h2>
        <p className="sub">
          {open.length > 0
            ? `该范围内有 ${open.length} 笔持仓中交易，平仓后会自动计入统计。`
            : '可以放宽时间范围、切换策略或品种，或一键恢复全部交易。'}
        </p>
        <div className="empty-actions">
          <button type="button" className="btn-accent" onClick={onResetFilters}>
            重置全部筛选
          </button>
          {open.length > 0 && (
            <a className="btn-ghost" href={href('trades', open[0].id)}>
              查看持仓 {open[0].symbol} →
            </a>
          )}
        </div>
      </section>
    )
  }

  return (
    <section className="card onboarding">
      <h2>还没有已平仓的交易</h2>
      <p className="sub">胜率、盈亏比、权益曲线等统计从第一笔平仓交易开始计算。</p>
      {open.length > 0 && (
        <>
          <h3>持仓中 {open.length} 笔</h3>
          <ul className="trade-cards">
            {open.map((t) => (
              <li key={t.id}>
                <a href={href('trades', t.id)}>
                  <div className="tc-main">
                    <span className="tc-symbol">
                      {t.symbol}
                      <span className={`dir ${t.direction}`}>{t.direction === 'long' ? '多' : '空'}</span>
                    </span>
                    <span className="tc-setup">{t.setup ?? t.strategy}</span>
                  </div>
                  <div className="tc-r">
                    <span className="status open">持仓中</span>
                  </div>
                  <div className="tc-meta">
                    {t.date} {t.time} · 计划 {fmtNum(t.plannedRR, 1)}R
                  </div>
                  <RiskLadder trade={t} />
                </a>
              </li>
            ))}
          </ul>
        </>
      )}
      <h3>开始记录</h3>
      <ol className="steps">
        <li>
          盘前运行 <code>pnpm new:day</code>，写下当天的 bias、关键流动性和风控上限
        </li>
        <li>
          入场后运行 <code>pnpm new:trade 品种</code>，填写入场、止损、目标和交易理由
        </li>
        <li>
          平仓后把 <code>status</code> 改为 <code>closed</code> 并填写 <code>exit</code>（分批出场直接填 <code>r</code>），统计会自动更新
        </li>
      </ol>
    </section>
  )
}
