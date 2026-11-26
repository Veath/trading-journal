import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'

export interface Option {
  value: string
  label: string
  hint?: string
}

interface Props {
  value: string
  options: Option[]
  onChange: (value: string) => void
  label: string // 无障碍名称
}

/** 自定义下拉框：键盘可操作，弹出层自动贴合视口并从触发按钮自然展开 / 收起 */
export default function Select({ value, options, onChange, label }: Props) {
  const [open, setOpen] = useState(false)
  const [mounted, setMounted] = useState(false)
  const [visible, setVisible] = useState(false)
  const [active, setActive] = useState(0)
  const [placement, setPlacement] = useState<{ alignRight: boolean; up: boolean }>({ alignRight: false, up: false })
  const rootRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const closeTimer = useRef<number | undefined>(undefined)
  const id = useId()
  const current = options.find((o) => o.value === value) ?? options[0]

  const openList = () => {
    window.clearTimeout(closeTimer.current)
    setActive(Math.max(0, options.findIndex((o) => o.value === value)))
    setMounted(true)
    setOpen(true)
  }

  const closeList = () => {
    setOpen(false)
    setVisible(false)
    window.clearTimeout(closeTimer.current)
    closeTimer.current = window.setTimeout(() => setMounted(false), 180)
  }

  const choose = (i: number) => {
    onChange(options[i].value)
    closeList()
  }

  useEffect(() => () => window.clearTimeout(closeTimer.current), [])

  // 根据剩余空间决定向左/右对齐、向上/下弹出，再触发进场过渡
  useLayoutEffect(() => {
    if (!open || !mounted || !rootRef.current || !listRef.current) return
    const btn = rootRef.current.getBoundingClientRect()
    const list = listRef.current.getBoundingClientRect()
    setPlacement({
      alignRight: btn.left + list.width > window.innerWidth - 12,
      up: btn.bottom + list.height > window.innerHeight - 12 && btn.top > list.height,
    })
    const raf = requestAnimationFrame(() => setVisible(true))
    return () => cancelAnimationFrame(raf)
  }, [open, mounted])

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) closeList()
    }
    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
  }, [open])

  useEffect(() => {
    if (open) listRef.current?.children[active]?.scrollIntoView({ block: 'nearest' })
  }, [open, active])

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
        e.preventDefault()
        openList()
      }
      return
    }
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault()
        setActive((a) => Math.min(options.length - 1, a + 1))
        break
      case 'ArrowUp':
        e.preventDefault()
        setActive((a) => Math.max(0, a - 1))
        break
      case 'Home':
        e.preventDefault()
        setActive(0)
        break
      case 'End':
        e.preventDefault()
        setActive(options.length - 1)
        break
      case 'Enter':
      case ' ':
        e.preventDefault()
        choose(active)
        break
      case 'Escape':
      case 'Tab':
        closeList()
        break
    }
  }

  return (
    <div className="select" ref={rootRef}>
      <button
        type="button"
        className={`select-btn ${value !== options[0]?.value ? 'is-set' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-label={`${label}：${current?.label}`}
        onClick={() => (open ? closeList() : openList())}
        onKeyDown={onKeyDown}
      >
        <span className="select-value">{current?.label}</span>
        <svg className="select-chevron" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
          <path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {mounted && (
        <ul
          ref={listRef}
          id={`${id}-list`}
          role="listbox"
          aria-label={label}
          className={`select-list ${placement.alignRight ? 'align-right' : ''} ${placement.up ? 'up' : ''} ${visible ? 'is-open' : ''}`}
        >
          {options.map((o, i) => (
            <li
              key={o.value}
              role="option"
              aria-selected={o.value === value}
              className={`${i === active ? 'active' : ''} ${o.value === value ? 'selected' : ''}`}
              onPointerEnter={() => setActive(i)}
              onClick={() => choose(i)}
            >
              <span className="select-opt-main">
                <span>{o.label}</span>
                {o.hint && <span className="select-opt-hint">{o.hint}</span>}
              </span>
              {o.value === value && (
                <svg className="select-check" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
                  <path d="M2.5 6.2 5 8.5 9.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
