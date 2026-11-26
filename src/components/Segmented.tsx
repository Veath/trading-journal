import { useCallback, useLayoutEffect, useRef, useState } from 'react'

export interface SegmentedOption<T extends string> {
  value: T
  label: string
  badge?: string | number
}

interface Props<T extends string> {
  value: T
  options: SegmentedOption<T>[]
  onChange: (value: T) => void
  label: string
  /** subtle = 底线滑块（筛选栏/周期），pill = 胶囊底槽滑块（计算器/开关） */
  variant?: 'underline' | 'pill'
  className?: string
}

/**
 * 统一分段控制器：
 * - 单一实体滑块在选项间平滑滑移，解释「从哪来、到哪去」
 * - 首次挂载不飞入，切换与窗口缩放实时跟手、可随时打断
 * - 支持左右方向键切换
 */
export default function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  variant = 'underline',
  className = '',
}: Props<T>) {
  const trackRef = useRef<HTMLDivElement>(null)
  const btnRefs = useRef<(HTMLButtonElement | null)[]>([])
  const [indicator, setIndicator] = useState<{ left: number; width: number; ready: boolean }>({
    left: 0,
    width: 0,
    ready: false,
  })
  const hasMeasuredRef = useRef(false)
  const [animate, setAnimate] = useState(false)

  const measure = useCallback(() => {
    const idx = options.findIndex((o) => o.value === value)
    const btn = btnRefs.current[idx]
    if (!btn) return
    const next = { left: btn.offsetLeft, width: btn.offsetWidth, ready: true }
    setIndicator((prev) =>
      prev.left === next.left && prev.width === next.width && prev.ready === next.ready ? prev : next,
    )
    if (!hasMeasuredRef.current) {
      hasMeasuredRef.current = true
    } else {
      setAnimate(true)
    }
  }, [options, value])

  useLayoutEffect(() => {
    measure()
    const el = trackRef.current
    if (!el) return
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [measure])

  const onKeyDown = (e: React.KeyboardEvent, idx: number) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
    e.preventDefault()
    const nextIdx = (idx + (e.key === 'ArrowRight' ? 1 : -1) + options.length) % options.length
    onChange(options[nextIdx].value)
    btnRefs.current[nextIdx]?.focus()
  }

  return (
    <div
      ref={trackRef}
      className={`segmented segmented--${variant} ${animate ? 'is-animated' : ''} ${className}`.trim()}
      role="group"
      aria-label={label}
    >
      {indicator.ready && (
        <span
          className="segmented-indicator"
          aria-hidden="true"
          style={{
            width: `${indicator.width}px`,
            transform: `translate3d(${indicator.left}px, 0, 0)`,
          }}
        />
      )}
      {options.map((opt, idx) => {
        const active = opt.value === value
        return (
          <button
            key={opt.value}
            ref={(el) => {
              btnRefs.current[idx] = el
            }}
            type="button"
            aria-pressed={active}
            className={active ? 'on' : ''}
            onClick={() => onChange(opt.value)}
            onKeyDown={(e) => onKeyDown(e, idx)}
          >
            <span>{opt.label}</span>
            {opt.badge != null && <em className="segmented-badge">{opt.badge}</em>}
          </button>
        )
      })}
    </div>
  )
}
