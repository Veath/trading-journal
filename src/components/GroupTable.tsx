import type { GroupRow } from '../lib/stats'
import { fmtNum, fmtPct, fmtR, signClass } from '../lib/format'

/** 分组统计表：每行一个维度值，带期望值条形；compact 用于双栏半宽卡片，确保不截断 */
export default function GroupTable({ rows, label, compact = false }: { rows: GroupRow[]; label: string; compact?: boolean }) {
  if (rows.length === 0) return <div className="empty">暂无数据</div>
  const maxAbs = Math.max(...rows.map((r) => Math.abs(r.stats.expectancyR ?? 0)), 0.01)
  return (
    <div className={`table-wrap ${compact ? 'table-compact' : ''}`}>
      <table>
        <thead>
          <tr>
            <th>{label}</th>
            <th className="num" title="括号内为 胜 / 负 / 保本">笔数</th>
            <th className="num">胜率</th>
            <th className="num">盈亏比</th>
            {!compact && <th className="num">利润因子</th>}
            <th className="num">总 R</th>
            <th>期望值 / 笔</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ key, stats: s }) => {
            const exp = s.expectancyR ?? 0
            const pct = (Math.abs(exp) / maxAbs) * 50
            return (
              <tr key={key} className="stat-row">
                <td>{key}</td>
                <td className="num">
                  {s.trades}
                  <span className="muted"> ({s.wins}/{s.losses}/{s.breakevens})</span>
                </td>
                <td className="num">{fmtPct(s.winRate)}</td>
                <td className="num">{fmtNum(s.payoffRatio)}</td>
                {!compact && <td className="num">{fmtNum(s.profitFactor)}</td>}
                <td className={`num ${signClass(s.totalR)}`}>{fmtR(s.totalR, 1)}</td>
                <td>
                  <div className="bar-cell">
                    <div className="bar-track">
                      <div
                        className={`bar-fill ${exp >= 0 ? 'pos-bg' : 'neg-bg'}`}
                        style={{
                          width: `${pct}%`,
                          left: exp >= 0 ? '50%' : `${50 - pct}%`,
                        }}
                      />
                    </div>
                    <span className={signClass(s.expectancyR)}>{fmtR(s.expectancyR)}</span>
                  </div>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
