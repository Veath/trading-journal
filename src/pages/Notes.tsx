import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { noteAssetUrl, notes, type Note } from '../lib/load'
import { allDiagrams } from '../../scripts/diagrams/all.ts'
import type { Diagram } from '../../scripts/diagrams/render.ts'
import { href } from '../lib/router'
import Markdown from '../components/Markdown'
import { handleRepoLinkClick, resolveRepoPath } from '../lib/links'

// 交互图表按需加载，不进首页的包
const DiagramChart = lazy(() => import('../components/DiagramChart'))

/** 生成的示意图 notes/<主题>/img/<file>.svg → 定义，笔记里引用这些图时换成交互版 */
const DIAGRAMS = new Map<string, Diagram>(
  Object.entries(allDiagrams).flatMap(([topic, list]) => list.map((d) => [`notes/${topic}/img/${d.file}.svg`, d] as const)),
)

const CATEGORY_LABELS: Record<string, string> = {
  ict: 'ICT',
  psychology: '交易心理 & 日志',
  mentors: '导师',
  'natural-trading-theory': '自然交易理论',
  pa: 'PA',
  rsi: 'RSI',
  vwap: 'VWAP',
  frvp: 'FRVP',
  ema: 'EMA',
  macd: 'MACD',
}

export default function Notes({ path }: { path: string }) {
  const current = notes.find((n) => n.path === path) ?? notes[0]
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [tocQuery, setTocQuery] = useState('')
  const progressRef = useRef<HTMLDivElement>(null)
  const activeLinkRef = useRef<HTMLAnchorElement>(null)

  const order = Object.keys(CATEGORY_LABELS)
  const rank = (c: string) => (order.includes(c) ? order.indexOf(c) : order.length)
  const categories = useMemo(
    () => [...new Set(notes.map((n) => n.category))].sort((a, b) => rank(a) - rank(b)),
    [],
  )
  // 按侧边栏的显示顺序排列，用于上一篇 / 下一篇
  const ordered: Note[] = useMemo(
    () => categories.flatMap((c) => notes.filter((n) => n.category === c)),
    [categories],
  )
  const index = current ? ordered.indexOf(current) : -1
  const prev = ordered[index - 1]
  const next = ordered[index + 1]

  // 目录快捷检索（同时匹配标题、分类、路径与正文关键词，如搜索 FVG）
  const filteredByCategory = useMemo(() => {
    const q = tocQuery.trim().toLowerCase()
    return categories
      .map((c) => {
        const catLabel = CATEGORY_LABELS[c] ?? c
        const items = notes.filter((n) => {
          if (n.category !== c) return false
          if (!q) return true
          return (
            n.title.toLowerCase().includes(q) ||
            catLabel.toLowerCase().includes(q) ||
            n.path.toLowerCase().includes(q) ||
            n.body.toLowerCase().includes(q)
          )
        })
        return { category: c, label: catLabel, items }
      })
      .filter((g) => g.items.length > 0)
  }, [categories, tocQuery])

  useEffect(() => setDrawerOpen(false), [path])

  // 窄屏抽屉打开时锁定背景滚动 + 支持 Esc 关闭
  useEffect(() => {
    if (!drawerOpen) return
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setDrawerOpen(false)
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prevOverflow
      window.removeEventListener('keydown', onKey)
    }
  }, [drawerOpen])

  // 切换文章后，自动把侧边栏当前项滚入视野
  useEffect(() => {
    activeLinkRef.current?.scrollIntoView({ block: 'nearest' })
  }, [current?.path])

  // 顶部极细阅读进度条（纯 GPU scaleX，零重排）
  useEffect(() => {
    let raf = 0
    const update = () => {
      raf = 0
      const bar = progressRef.current
      if (!bar) return
      const doc = document.documentElement
      const max = doc.scrollHeight - window.innerHeight
      const ratio = max > 120 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0
      bar.style.transform = `scaleX(${ratio})`
      bar.style.opacity = ratio > 0.01 ? '1' : '0'
    }
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update)
    }
    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll, { passive: true })
    return () => {
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
      if (raf) cancelAnimationFrame(raf)
    }
  }, [current?.path])

  const notePath = `notes/${current?.path}`
  const resolveImage = useCallback((src: string) => {
    const p = resolveRepoPath(notePath, src)
    return p ? noteAssetUrl(p) : undefined
  }, [notePath])
  const embedImage = useCallback((src: string) => {
    const p = resolveRepoPath(notePath, src)
    const diagram = p ? DIAGRAMS.get(p) : undefined
    return diagram && (
      <Suspense fallback={<div className="diagram-loading"><span className="chart-shimmer" /><span>{diagram.title}</span></div>}>
        <DiagramChart diagram={diagram} />
      </Suspense>
    )
  }, [notePath])

  if (!current) return <div className="empty card">notes/ 目录下还没有笔记</div>
  const noteHref = (n: Note) => href('notes', ...n.path.split('/'))

  return (
    <div className="notes">
      {createPortal(<div ref={progressRef} className="reading-progress" aria-hidden="true" />, document.body)}
      <button type="button" className="toc-toggle" aria-expanded={drawerOpen} onClick={() => setDrawerOpen(true)}>
        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 6h16M4 12h16M4 18h10" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
        目录
        <span className="muted">{CATEGORY_LABELS[current.category] ?? current.category} / {current.title}</span>
      </button>
      <div
        className={`drawer-backdrop ${drawerOpen ? 'is-open' : ''}`}
        aria-hidden={!drawerOpen}
        onClick={() => setDrawerOpen(false)}
      />
      <aside className={`card toc ${drawerOpen ? 'open' : ''}`} aria-label="笔记目录">
        <div className="toc-head">
          <label className="toc-search">
            <svg width="13" height="13" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="1.8" />
              <path d="M20 20l-3.8-3.8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
            <input
              type="search"
              value={tocQuery}
              onChange={(e) => setTocQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Escape' && tocQuery && (e.stopPropagation(), setTocQuery(''))}
              placeholder="筛选笔记…"
              aria-label="筛选笔记目录"
            />
            {tocQuery && (
              <button type="button" className="search-clear" onClick={() => setTocQuery('')} aria-label="清空目录筛选">
                ×
              </button>
            )}
          </label>
          <button type="button" className="toc-close" onClick={() => setDrawerOpen(false)} aria-label="关闭目录">
            ×
          </button>
        </div>
        <div className="toc-list">
          {filteredByCategory.length === 0 ? (
            <div className="toc-empty">没有匹配的笔记</div>
          ) : (
            filteredByCategory.map((g) => (
              <div key={g.category}>
                <div className="nav-cat">{g.label}</div>
                {g.items.map((n) => (
                  <a
                    key={n.path}
                    ref={n === current ? activeLinkRef : undefined}
                    href={noteHref(n)}
                    className={n === current ? 'active' : ''}
                    aria-current={n === current ? 'page' : undefined}
                  >
                    {n.title}
                  </a>
                ))}
              </div>
            ))
          )}
        </div>
      </aside>
      <article key={current.path} className="card note-body note-fade" onClick={(e) => handleRepoLinkClick(e, notePath)}>
        <Markdown source={current.body} resolveImage={resolveImage} embedImage={embedImage} />
        <nav className="note-pager" aria-label="翻页">
          {prev ? (
            <a href={noteHref(prev)}>
              <span className="muted">‹ 上一篇</span>
              <span className="note-pager-title">{prev.title}</span>
            </a>
          ) : <span />}
          {next && (
            <a href={noteHref(next)} className="next">
              <span className="muted">下一篇 ›</span>
              <span className="note-pager-title">{next.title}</span>
            </a>
          )}
        </nav>
      </article>
    </div>
  )
}
