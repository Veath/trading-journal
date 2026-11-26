import { useEffect, useRef, useState } from 'react'

export interface ToastPayload {
  message: string
  tone?: 'default' | 'pos' | 'warn'
  actionLabel?: string
  onAction?: () => void
  durationMs?: number
}

type Listener = (payload: ToastPayload) => void
const listeners = new Set<Listener>()

/** 触发全站统一的轻提示（复制成功、可撤销操作等），不打断手上的事 */
export function showToast(payload: ToastPayload | string) {
  const p: ToastPayload = typeof payload === 'string' ? { message: payload } : payload
  listeners.forEach((fn) => fn(p))
}

export default function ToastHost() {
  const [toast, setToast] = useState<(ToastPayload & { id: number }) | null>(null)
  const [visible, setVisible] = useState(false)
  const hideTimer = useRef<number | undefined>(undefined)
  const unmountTimer = useRef<number | undefined>(undefined)
  const seq = useRef(0)

  useEffect(() => {
    const onToast: Listener = (payload) => {
      window.clearTimeout(hideTimer.current)
      window.clearTimeout(unmountTimer.current)
      const id = ++seq.current
      setToast({ ...payload, id })
      requestAnimationFrame(() => setVisible(true))
      const dur = payload.durationMs ?? (payload.onAction ? 5000 : 2000)
      hideTimer.current = window.setTimeout(() => {
        setVisible(false)
        unmountTimer.current = window.setTimeout(() => {
          setToast((curr) => (curr?.id === id ? null : curr))
        }, 260)
      }, dur)
    }
    listeners.add(onToast)
    return () => {
      listeners.delete(onToast)
      window.clearTimeout(hideTimer.current)
      window.clearTimeout(unmountTimer.current)
    }
  }, [])

  if (!toast) return null

  const dismiss = () => {
    window.clearTimeout(hideTimer.current)
    window.clearTimeout(unmountTimer.current)
    setVisible(false)
    const id = toast.id
    unmountTimer.current = window.setTimeout(() => {
      setToast((curr) => (curr?.id === id ? null : curr))
    }, 240)
  }

  return (
    <div className="toast-host" role="status" aria-live="polite">
      <div className={`toast toast--${toast.tone ?? 'default'} ${visible ? 'is-visible' : ''}`}>
        <span className="toast-dot" aria-hidden="true" />
        <span className="toast-msg">{toast.message}</span>
        {toast.actionLabel && toast.onAction && (
          <button
            type="button"
            className="toast-action"
            onClick={() => {
              toast.onAction?.()
              dismiss()
            }}
          >
            {toast.actionLabel}
          </button>
        )}
      </div>
    </div>
  )
}
