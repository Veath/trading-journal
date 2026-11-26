import { useEffect, useRef, type ReactNode } from 'react'

interface Props {
  open: boolean
  children: ReactNode
  className?: string
}

/**
 * 丝滑折叠容器：利用 CSS Grid 0fr → 1fr 实现真实高度展开，
 * 无需写死 max-height，随时可打断，收起时自动 inert 防止键盘误聚焦。
 */
export default function Collapse({ open, children, className = '' }: Props) {
  const innerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = innerRef.current
    if (!el) return
    if (open) el.removeAttribute('inert')
    else el.setAttribute('inert', '')
  }, [open])

  return (
    <div className={`collapse ${open ? 'is-open' : ''} ${className}`.trim()} aria-hidden={!open}>
      <div ref={innerRef} className="collapse-inner">
        {children}
      </div>
    </div>
  )
}
