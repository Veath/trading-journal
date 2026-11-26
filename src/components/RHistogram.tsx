import { useId, useState } from 'react'
import type { Bucket } from '../lib/stats'
import { useWidth } from './useWidth'

const H = 200
const PAD = { top: 14, right: 8, bottom: 28, left: 32 }

/** 单笔 R 分布直方图：负 R 红、正 R 绿、保本灰 */
export default function RHistogram({ buckets }: { buckets: Bucket[] }) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)
  const gid = useId().replace(/[^\w-]/g, '')
  const total = buckets.reduce((a, b) => a + b.count, 0)
  const maxCount = Math.max(1, ...buckets.map((b) => b.count))
  const innerW = Math.max(0, width - PAD.left - PAD.right)
  const innerH = H - PAD.top - PAD.bottom
  const bw = innerW / buckets.length
  const y = (c: number) => PAD.top + innerH - (c / maxCount) * innerH
  const hb = hover != null ? buckets[hover] : null
  const label = (b: Bucket, i: number) => (i === 0 ? `≤ ${b.center}R` : i === buckets.length - 1 ? `≥ ${b.center}R` : `${b.center > 0 ? '+' : ''}${b.center}R`)

  const tipW = 132
  const barCenter = hover != null ? PAD.left + (hover + 0.5) * bw : 0
  const tipX = hover != null ? Math.max(6, Math.min(width - tipW - 6, barCenter - tipW / 2)) : 0

  return (
    <div className="chart" ref={ref}>
      {width > 0 && (
        <svg width={width} height={H} role="img" aria-label="R 倍数分布">
          <defs>
            {(['pos', 'neg'] as const).map((k) => (
              <linearGradient key={k} id={`${gid}-bar-${k}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" style={{ stopColor: `var(--${k}-mark)` }} />
                <stop offset="1" style={{ stopColor: `var(--${k}-mark)`, stopOpacity: 0.32 }} />
              </linearGradient>
            ))}
          </defs>
          <line className="axis" x1={PAD.left} x2={width - PAD.right} y1={y(0)} y2={y(0)} />
          <text className="tick" x={PAD.left - 6} y={y(maxCount)} dy="0.32em" textAnchor="end">{maxCount}</text>
          {buckets.map((b, i) => {
            const h = y(0) - y(b.count)
            const bx = PAD.left + i * bw + 1.5
            const w = Math.max(1, bw - 3)
            const r = Math.min(3, h, w / 2)
            return (
              <g
                key={b.center}
                onPointerEnter={() => setHover(i)}
                onPointerDown={() => setHover(i)}
                onPointerLeave={() => setHover(null)}
              >
                <rect x={PAD.left + i * bw} y={PAD.top} width={bw} height={innerH} fill="transparent" />
                {b.count > 0 && (
                  <path
                    className={`hist-bar ${b.center < 0 ? 'bar-neg' : b.center > 0 ? 'bar-pos' : 'bar-zero'}${hover === i ? ' bar-hot' : ''}`}
                    fill={b.center < 0 ? `url(#${gid}-bar-neg)` : b.center > 0 ? `url(#${gid}-bar-pos)` : undefined}
                    style={{
                      opacity: hover == null || hover === i ? 1 : 0.38,
                      animationDelay: `${Math.min(i * 14, 180)}ms`,
                    }}
                    d={`M${bx},${y(0)} V${y(b.count) + r} q0,-${r} ${r},-${r} H${bx + w - r} q${r},0 ${r},${r} V${y(0)}Z`}
                  />
                )}
                {Number.isInteger(b.center) && (
                  <text className={`tick ${hover === i ? 'is-hot' : ''}`} x={PAD.left + (i + 0.5) * bw} y={H - 8} textAnchor="middle">
                    {b.center}
                  </text>
                )}
              </g>
            )
          })}
        </svg>
      )}
      <div
        className={`tooltip ${hb ? 'is-visible' : ''}`}
        style={{ transform: `translate3d(${tipX}px, 8px, 0)`, width: `${tipW}px`, minWidth: 0 }}
        aria-hidden={!hb}
      >
        {hb && hover != null && (
          <>
            <div className="tt-title">{label(hb, hover)}</div>
            <div className="tt-row">
              笔数 <b>{hb.count} 笔</b>
            </div>
            {total > 0 && (
              <div className="tt-row">
                占比 <b>{((hb.count / total) * 100).toFixed(0)}%</b>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
