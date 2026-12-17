import { useEffect, useId, useRef, useState } from 'react'

interface Props {
  label: string
  value: React.ReactNode
  hint?: string
  tone?: string
  title?: string
  /** 0–1 的进度条；mark 为参考线位置（如保本胜率） */
  meter?: { value: number; mark?: number | null; tone?: string }
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x))

export default function Kpi({ label, value, hint, tone = '', title, meter }: Props) {
  const [hovered, setHovered] = useState(false)
  const [pinned, setPinned] = useState(false)
  const tipOpen = hovered || pinned
  const tipId = useId()
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!pinned) return
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) {
        setPinned(false)
        setHovered(false)
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPinned(false)
        setHovered(false)
      }
    }
    document.addEventListener('pointerdown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [pinned])

  return (
    <div
      ref={rootRef}
      className={`kpi ${title ? 'has-tip' : ''}`}
      onMouseLeave={() => setHovered(false)}
    >
      <div className="kpi-top">
        <div className="kpi-label">{label}</div>
        {title && (
          <button
            type="button"
            className={`kpi-info-btn ${tipOpen ? 'is-open' : ''}`}
            aria-label={`关于「${label}」`}
            aria-expanded={tipOpen}
            aria-describedby={tipOpen ? tipId : undefined}
            onClick={() => setPinned((v) => !v)}
            onMouseEnter={() => setHovered(true)}
            onFocus={() => setHovered(true)}
            onBlur={() => setHovered(false)}
          >
            ?
          </button>
        )}
      </div>
      <div className={`kpi-value ${tone}`}>{value}</div>
      {meter && (
        <div className="meter" aria-hidden="true">
          <i className={meter.tone === 'neg' ? 'neg-bg' : 'pos-bg'} style={{ width: `${clamp01(meter.value) * 100}%` }} />
          {meter.mark != null && <b style={{ left: `${clamp01(meter.mark) * 100}%` }} />}
        </div>
      )}
      {hint && <div className="kpi-hint">{hint}</div>}
      {title && (
        <div id={tipId} role="tooltip" className={`kpi-popover ${tipOpen ? 'is-open' : ''}`}>
          {title}
        </div>
      )}
    </div>
  )
}
