import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'

export interface LightboxItem {
  url: string
  alt: string
}

interface Props {
  items: LightboxItem[]
  index: number | null
  onClose: () => void
  onChange: (index: number) => void
}

/** 站内图片灯箱：不跳出新标签打断复盘心流，支持 Esc 关闭与方向键切换 */
export default function Lightbox({ items, index, onClose, onChange }: Props) {
  const [renderedIndex, setRenderedIndex] = useState<number | null>(index)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    if (index != null) {
      setRenderedIndex(index)
      const raf = requestAnimationFrame(() => setVisible(true))
      return () => cancelAnimationFrame(raf)
    } else {
      setVisible(false)
      const t = window.setTimeout(() => setRenderedIndex(null), 240)
      return () => window.clearTimeout(t)
    }
  }, [index])

  useEffect(() => {
    if (index == null) return
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      } else if (e.key === 'ArrowLeft' && items.length > 1) {
        e.preventDefault()
        onChange((index - 1 + items.length) % items.length)
      } else if (e.key === 'ArrowRight' && items.length > 1) {
        e.preventDefault()
        onChange((index + 1) % items.length)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prevOverflow
      window.removeEventListener('keydown', onKey)
    }
  }, [index, items.length, onClose, onChange])

  if (renderedIndex == null || !items[renderedIndex]) return null
  const item = items[renderedIndex]
  const multi = items.length > 1

  return createPortal(
    <div
      className={`lightbox ${visible ? 'is-open' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={item.alt}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="lightbox-bar">
        <span className="lightbox-caption">
          {multi && <span className="lightbox-count">{renderedIndex + 1} / {items.length}</span>}
          <span>{item.alt}</span>
        </span>
        <div className="lightbox-actions">
          <a href={item.url} target="_blank" rel="noreferrer" className="lightbox-btn">
            新标签打开 ↗
          </a>
          <button type="button" className="lightbox-btn" onClick={onClose} aria-label="关闭预览">
            关闭 (Esc)
          </button>
        </div>
      </div>
      <div className="lightbox-stage" onClick={(e) => e.target === e.currentTarget && onClose()}>
        {multi && (
          <button
            type="button"
            className="lightbox-nav prev"
            aria-label="上一张"
            onClick={() => onChange((renderedIndex - 1 + items.length) % items.length)}
          >
            ‹
          </button>
        )}
        <img key={item.url} src={item.url} alt={item.alt} className="lightbox-img" />
        {multi && (
          <button
            type="button"
            className="lightbox-nav next"
            aria-label="下一张"
            onClick={() => onChange((renderedIndex + 1) % items.length)}
          >
            ›
          </button>
        )}
      </div>
    </div>,
    document.body,
  )
}
