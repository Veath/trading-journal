// 三篇专题的正文与首楼单独核验。仅生成本机队列，浏览器回读后才接受消息直链。
import { createHash } from 'node:crypto'
import type { Originals } from './originals.ts'
import type { Archive } from './discord.ts'

export const books = {
  profile: { file: '00-profile.md', name: '交易体系演变' },
  mindset: { file: '02-mindset.md', name: '心态与成长' },
  rules: { file: '01-rules.md', name: '交易规则' },
}
type Book = keyof typeof books
const ids = Object.keys(books) as Book[]
type BookMap<T> = Record<Book, T>
export type GuideConfig = BookMap<{ thread: string; intro: string; quotes: Record<string, string> }>
export type Receipt = { key: string; version: string; link: string }
export interface GuidePage {
  key: string; version: string; threadUrl: string; body: string; edit?: string
}
const hash = (body: string) => createHash('sha256').update(body).digest('hex')
const link = (label: string, url: string) => '[' + label + '](<' + url + '>)'
const tag = (s: string) => '`' + s + '`'

// 将 Markdown 表格逐行展开，保留列名和每个单元格，避免 Discord 展示原始管道符。
function paragraphs(text: string) {
  const out: string[] = []
  let columns: string[] = []
  for (const line of text.trim().split('\n')) {
    if (!line.trim()) continue
    if (line.startsWith('|')) {
      const cells = line.slice(1, -1).split('|').map(c => c.trim())
      if (!line.endsWith('|')) throw Error('请检查表格结尾')
      if (!columns.length) { columns = cells; continue }
      if (cells.length !== columns.length) throw Error('专题表格列数不符')
      if (cells.every(c => /^:?-+:?$/.test(c))) continue
      out.push('**' + cells[0].replaceAll('**', '') + '**\n' +
        cells.slice(1).map((c, i) => tag(columns[i+1]) + ' ' + c).join('\n'))
    } else {
      columns = []
      const v = line.replace(/^> /, '').replace(/^  - /, '　◦ ').replace(/^- /, '• ')
      const last = out.at(-1) ?? ''
      const step = /^\d+\. /.test(v) && /^\d+\. /.test(last)
      const subheading = last.startsWith('### ') && !last.includes('\n')
      if (step || subheading) out[out.length - 1] += '\n' + v
      else out.push(v)
    }
  }
  // Discord 的有序列表渲染会在步骤之间插入独立逗号。
  return out.map(item => item.replace(/^([1-9])\. /gm, (_, n) => '①②③④⑤⑥⑦⑧⑨'[Number(n) - 1] + '　'))
}

export function planGuides(s: Archive, config: GuideConfig, docs: BookMap<string>, originals: Originals, history: Receipt[]) {
  if (!/^\d+$/.test(s.server) || s.server === s.community?.server) throw Error('请检查专题服务器')
  const known = new Set(Object.values(s.entries).map(e => e.url))
  const threads = ids.map(b => config[b].thread)
  if (new Set(threads).size !== 3 || threads.some(t => !/^\d+$/.test(t) || Object.values(s.threads).includes(t)))
    throw Error('专题须绑定三个独立私密帖')
  const target = (b: Book) => 'https://discord.com/channels/' + s.server + '/' + config[b].thread
  const top = (b: Book) => target(b) + '/' + config[b].thread
  for (const r of history) {
    const b = ids.find(id => r.key.startsWith(id + '/'))
    if (!b || !validLink(target(b), r.link) || (r.key === b + '/目录') !== (r.link === top(b)))
      throw Error('专题回执与目标不符 ' + r.key)
  }
  const old = new Map(history.map(r => [r.key, r]))
  if (old.size !== history.length || new Set(history.map(r => r.link)).size !== history.length) throw Error('专题回执重复')
  // 在较早的章节末尾补页时，新消息实际落在整帖末尾。按正式消息编号判断是否需要跨页跳转。
  const order = new Map<string, number>()
  for (const id of ids) {
    history.filter(r => r.key.startsWith(id + '/'))
      .sort((a, b) => BigInt(a.link.split('/').at(-1)!) < BigInt(b.link.split('/').at(-1)!) ? -1 : 1)
      .forEach((r, i) => order.set(r.key, i))
  }
  const batches: GuidePage[] = []
  const current = new Set<string>()
  function enqueue(b: Book, key: string, body: string, directory = false) {
    if (current.has(key) || body.length > 1990 || /@|<#[0-9]+>|\]\(\.\//.test(body)) throw Error('检查专题长度、提及或重复章节 ' + key)
    current.add(key)
    const prev = old.get(key)
    const threadUrl = target(b)
    const edit = directory ? top(b) : prev?.link
    const version = hash(body)
    if (prev?.version !== version) batches.push({ key, version, threadUrl, body, edit })
    return prev?.link
  }

  for (const b of ids) {
    const { name } = books[b]
    const { intro, quotes } = config[b]
    const [opening, ...sections] = docs[b].trim().split(/^## /m)
    if (!sections.length || !opening.startsWith('# ')) throw Error('未找到专题章节 ' + name)
    const toc: string[] = []
    const start = batches.length
    for (const heading of Object.keys(quotes)) {
      if (!sections.some(sec => sec.trim().split('\n')[0] === heading)) throw Error('章节改名后请重新核对引文 ' + heading)
    }
    let count = 0
    for (const [index, section] of sections.entries()) {
      const [heading, ...lines] = section.trim().split('\n')
      const title = heading.replace(/^[一二三四五六七八九十]+、/, '')
      const text = (index ? '' : opening.split('\n').slice(1).join('\n')) + '\n' + lines.join('\n')
      const clean = text.replace('[@Keyshotvv]', '[Keyshotvv]').replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, url) => {
        if (url === './sources.md') return label + '（见各段出处）'
        const other = ids.find(k => './' + books[k].file === url)
        if (other) return link(label, top(other))
        if (!known.has(url) && url !== 'https://x.com/Keyshotvv') throw Error('专题来源未入库 ' + url)
        return link(label, url)
      })
      const items = paragraphs(clean)
      const q = quotes[heading]
      if (q) {
        const a = originals[q], url = s.entries[q]?.url
        if (!url || !text.includes('](' + url + ')') || a?.author !== 'Keyshotvv' || !a.text || /[@<>\n]|https?:/.test(a.text))
          throw Error('核对专题引文 ' + heading)
        items.unshift(link('导师原话 · ' + a.date.slice(0, 10), url) + '\n> ' + a.text + '\n\n**笔记整理**')
      }
      const parts: string[] = []
      let part = ''
      for (const item of items) {
        if (item.length > 1800) throw Error('请按语义拆分超长段落 ' + heading)
        if (part && part.length + item.length + 2 > 1800) { parts.push(part); part = '' }
        part += (part ? '\n\n' : '') + item
      }
      if (part) parts.push(part)
      if (!parts.length) throw Error('空白章节 ' + heading)
      for (const [n, chunk] of parts.entries()) {
        const page = parts.length > 1 ? '　' + (n+1) + ' / ' + parts.length : ''
        const key = b + '/' + title + '/' + (n + 1)
        const next = b + '/' + title + '/' + (n + 2)
        const nextLink = n + 1 < parts.length && old.get(next)?.link
        const jump = nextLink && order.get(next) !== (order.get(key) ?? -2) + 1
          ? link('续读', nextLink) + ' · ' : ''
        const body = tag(name) + '　**' + title + '**' + page + '\n\n' + chunk + '\n\n-# ' + jump + link('返回本篇目录', top(b))
        const href = enqueue(b, key, body)
        if (!n && href) toc.push(link(title, href) + '　' + parts.length + ' 页')
        count++
      }
    }
    // 目录只指向已核实的章节。正文变动时优先原位编辑，保留原来的消息地址。
    if (start !== batches.length) current.add(b + '/目录')
    else {
      const others = ids.filter(k => k !== b).map(k => link(books[k].name, top(k))).join('　·　')
      const body = tag(name) + '　**Keyshotvv · 专题笔记**\n' + intro +
        '\n\n**章节目录**　' + sections.length + ' 章 · ' + count + ' 页\n' + toc.join('\n') +
        '\n\n**关联阅读**　' + others + '\n-# 标明「导师原话」的引文可点日期回看。其余为整理与转述，品种偏好和风险数字保留当时语境。'
      enqueue(b, b + '/目录', body, true)
    }
  }
  return { batches, review: history.filter(r => !current.has(r.key)) }
}

function validLink(url: string, value: string) {
  return value.startsWith(url + '/') && /^\d+$/.test(value.slice(url.length+1))
}

export function acceptGuides(history: Receipt[], pages: GuidePage[], receipts: Receipt[]) {
  const pending = new Map(pages.map(p => [p.key, p]))
  const saved = new Map(history.map(r => [r.key, r]))
  const used = new Set(history.map(r => r.link))
  if (!Array.isArray(receipts) || !receipts.length) throw Error('专题回执为空')
  for (const r of receipts) {
    const p = pending.get(r.key)
    if (!p || p.version !== r.version || !validLink(p.threadUrl, r.link) ||
        (p.edit ? p.edit !== r.link : used.has(r.link) || r.link.endsWith('/' + p.threadUrl.split('/').at(-1))))
      throw Error('专题回执重复、版本过期或目标不符 ' + r.key)
    saved.set(r.key, { key: r.key, version: r.version, link: r.link })
    used.add(r.link)
    pending.delete(r.key)
  }
  return [...saved.values()]
}
