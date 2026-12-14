// 私密阅读稿与 Discord 正文共用来源。公开笔记不读取这里的原文。
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fingerprint, communityKey } from './community.ts'
import type { Archive } from './discord.ts'
import type { Post } from './store.ts'

type Entry = Archive['entries'][string]
interface CommunityText {
  url: string; author: 'Keyshotvv' | 'VVbot'; text: string; visible: string; part?: string
}
interface Comment {
  id: string; text: string; url: string; time?: string; time_display?: string
  author_uid?: string; author_channel_id?: string; images?: unknown[]
}
export interface Original {
  text: string; date: string; author: 'Keyshotvv' | 'VVbot'
  context?: string; media?: boolean; contextMedia?: boolean; video?: string
  mediaNote?: string
  localContextOnly?: boolean
}
export type Originals = Record<string, Original>
export const labels = ['流动性与结构', '入场与执行', '风险与出场', '方向、周期与品种', '复盘与心理', '工具与交流']
const digest = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 20)
const localDate = (t: string | number) => new Date(new Date(t).getTime() + 28800000).toISOString().slice(0, 16).replace('T', ' ')
export function loadOriginals(s: Archive, base: string, posts: Post[], community: CommunityText[]): Originals {
  const result: Originals = {}
  const file = join(base, 'media-notes.json')
  const notes: Record<string, { url: string; note: string }> = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
  const localFile = join(base, 'context-privacy.json')
  const localOnly = existsSync(localFile) ? JSON.parse(readFileSync(localFile, 'utf8')) : {}
  for (const p of posts) {
    const key = 'x:' + p.id
    if (!s.entries[key] || p.truncated || !p.source) continue
    if (s.entries[key].url !== p.url) throw Error('核对 X 地址 ' + key)
    const note = notes[key]
    if (note && (note.url !== p.url || !note.note.trim())) throw Error('核对媒体说明 ' + key)
    if (!result[key] || p.source === 'posts') result[key] = {
      text: p.text, date: localDate(p.date), author: 'Keyshotvv', media: p.hasMedia,
      context: p.replyTo?.text, contextMedia: p.replyTo?.hasMedia,
      mediaNote: note?.note,
      localContextOnly: Object.hasOwn(localOnly, key),
    }
  }
  for (const platform of ['bilibili', 'youtube'] as const) {
    const folder = join(base, platform)
    if (!existsSync(folder)) continue
    for (const file of readdirSync(folder).filter(f => /^视频评论问答-.*\.json$/.test(f)).sort().reverse()) {
      const snap: { videos: { title: string; pairs: { question: Comment; answer: Comment }[] }[] } =
        JSON.parse(readFileSync(join(folder, file), 'utf8'))
      for (const video of snap.videos) for (const { question: q, answer: a } of video.pairs) {
        const key = platform + ':' + a.id
        if (!s.entries[key] || result[key]) continue
        const ok = platform === 'bilibili' ? a.author_uid === '21408445' : a.author_channel_id === 'UC5jsmhad3HEXb0T7FQQn4SQ'
        if (!ok || a.url !== s.entries[key].url) throw Error('核对视频答疑 ' + key)
        // 旧视频再次采集时保留首次归档的采集日期，防止相对时间刷新触发重发。
        if (!a.time) s.entries[key].captureDate ??= file.match(/\d{4}-\d\d-\d\d/)?.[0] ?? '日期待核'
        result[key] = {
          text: a.text, context: q?.text, media: !!a.images?.length, contextMedia: !!q?.images?.length,
          date: a.time ? localDate(a.time) : '采集于 ' + s.entries[key].captureDate,
          author: 'Keyshotvv', video: video.title,
        }
      }
    }
  }
  for (const c of community) {
    const key = communityKey(s.community, c.url, c.part)
    const e = s.entries[key]
    if (!e || !['Keyshotvv', 'VVbot'].includes(c.author) || !c.text ||
        (c.url.split('/')[5] === s.community?.channels.chat && c.author !== 'Keyshotvv') ||
        fingerprint(c.visible).fingerprint !== e.fingerprint ||
        fingerprint(c.text).fingerprint !== e.fingerprint)
      throw Error('社区正文与来源不符，人工核对 ' + key)
    result[key] = { text: c.text, author: c.author, date: localDate(Number(BigInt(key.split(':')[1]) >> 22n) + 1420070400000) }
  }
  return result
}

// 原始快照不变。展示时移除账号和外链，禁止提及、伪装链接及外部预览。
export function displayText(text: string) {
  return text.replace(/^回复\s*[@＠][^\n:：]*[:：]\s*/, '')
    // 引用卡片有时将域名和 /账号/status/编号 分成两行。
    .replace(/(?:https?:\/\/\s*)?(?:(?:www\.)?(?:x|twitter)\.com\s*)?\/[a-z0-9_]{1,15}\/status\/\d+[^\s，。]*/gi, '〔外链见出处〕')
    .replace(/https?:\/\/\s*[^\s，。]+|(?:discord\.gg|www\.)[^\s，。]+/gi, '〔外链见出处〕')
    .replace(/[\w.+-]+@[\w.-]+\.[a-z]+/gi, '〔邮箱已隐去〕')
    .replace(/[@＠][^\s,，:：。！？、@＠]*/g, '〔账号已隐去〕')
    .replace(/\b\d{10,}\b/g, '〔长号码已隐去〕')
    .replace(/[\u202a-\u202e\u2066-\u2069]/g, '').trim()
}
function quote(text: string) {
  return displayText(text).replace(/([\\*`_~|<>\[\]])/g, '\\$1').split('\n').map(line => '> ' + line).join('\n')
}
function topic(e: Entry) {
  return e.topic === '-' ? '补充归档' : labels['ABCDEF'.indexOf(e.topic ?? '?')] ?? '待核'
}
export function originalBlock(e: Entry, a: Original) {
  const question = a.context ? '**上文**' + (a.contextMedia ? '（含图）' : '') + '\n' + quote(a.context) + '\n**回复**\n' :
    a.contextMedia ? '〔上文仅含媒体，请查看来源〕\n**回复**\n' :
    e.route === 'replies' || e.route === 'bilibili' || e.route === 'youtube' ? '〔上文缺失〕\n' : ''
  const kind = a.author === 'VVbot' ? '社区整理' : a.text ? '导师原话' : '无文字'
  const tag = e.topic !== '-' && e.tag && e.tag !== '转述' ? '`' + displayText(e.tag).replaceAll('`', '') + '`　' : ''
  const header = tag + '[' + a.date + '](<' + e.url + '>)' + ' · ' + kind + (a.media ? ' · 含媒体' : '')
  const note = a.mediaNote ? '**媒体说明（整理者）**　' + quote(a.mediaNote).slice(2) : ''
  return header + '\n' + question + ([a.text && quote(a.text), note].filter(Boolean).join('\n') || '〔未采到文字，请查看来源〕')
}

export interface Page {
  id: string; route: Entry['route']; threadUrl: string; topic: string; keys: string[]; body: string
  versions: string[]
}
export interface Receipt { id: string; link: string }
export type History = Record<string, { route: Page['route']; topic: string; keys: string[]; versions: string[]; link: string }>
export function acceptPages(s: Archive, pages: Page[], history: History, receipts: Receipt[]) {
  const used = new Set(Object.values(history).map(h => h.link))
  const updates: History = {}
  for (const { id, link } of receipts) {
    if (!/^原档[a-f0-9]{20}$/.test(id) || typeof link !== 'string') throw Error('原话回执格式不正确')
    if (history[id]?.link === link) continue
    const p = pages.find(b => b.id === id)
    if (!p || !s.threads[p.route] || history[id] || updates[id] || used.has(link) ||
        !new RegExp('^https://discord[.]com/channels/' + s.server + '/' + s.threads[p.route] + '/[0-9]+$').test(link) ||
        link.endsWith('/' + s.threads[p.route])) throw Error('原话回执缺失、重复或位置不符 ' + id)
    used.add(link)
    updates[id] = { route: p.route, topic: p.topic, keys: p.keys, versions: p.versions, link }
  }
  // 不能先确认长文最后一页，再丢失前面的分段。
  const missing = new Set<string>()
  for (const p of pages) {
    if (updates[p.id] && p.keys.some(k => missing.has(k))) throw Error('请按原文顺序核对前一页')
    if (!updates[p.id] && !history[p.id]) p.keys.forEach(k => missing.add(k))
  }
  return { ...history, ...Object.fromEntries(pages.filter(p => updates[p.id]).map(p => [p.id, updates[p.id]])) }
}

export function planOriginals(s: Archive, raw: Originals, history: History = {}, previous: Page[] = []) {
  const versions = new Map<string, string>()
  for (const h of Object.values(history)) h.keys.forEach((k, i) => versions.set(k, h.versions[i]))
  const frozen = new Set<string>()
  for (const b of previous) {
    if (b.threadUrl !== 'https://discord.com/channels/' + s.server + '/' + s.threads[b.route] ||
        b.keys.some(k => s.entries[k]?.route !== b.route) || !b.body.endsWith('-# ' + b.id))
      throw Error('已冻结的正文与目标不匹配，请核实原帖和队列')
    b.keys.forEach(k => frozen.add(k))
  }
  const batches: Page[] = []
  const gaps: string[] = []
  const groups = new Map<string, { key: string; block: string; version: string; title: string }[]>()
  for (const [key, e] of Object.entries(s.entries)) {
    const a = raw[key]
    if (!a || !e.topic) { gaps.push(key); continue }
    if (e.duplicateOf) {
      const other = raw[e.duplicateOf]
      if (!other || !versions.has(e.duplicateOf)) { gaps.push(key); continue }
      // 上文不同或后续新补了证据，不能再沿用旧的重复判断。
      if (!s.entries[e.duplicateOf]?.duplicateOf && other.text === a.text && other.context === a.context &&
          !a.media && !other.media && !a.contextMedia && !other.contextMedia && !a.mediaNote && !other.mediaNote) continue
    }
    // 部分第三方上文含招募或与交易无关的敏感内容。仅本机保留，原回复和出处不变。
    const block = a.localContextOnly && a.context
      ? originalBlock(e, { ...a, context: undefined, contextMedia: false })
        .replace('〔上文缺失〕', '〔第三方上文仅存本机〕\n**回复**')
      : originalBlock(e, a)
    const version = digest(block)
    if (versions.get(key) === version || frozen.has(key)) continue
    const title = (versions.has(key) ? '补充或修订 · ' : '') + topic(e)
    const g = e.route + ':' + title
    if (!groups.has(g)) groups.set(g, [])
    groups.get(g)!.push({ key, block, version, title })
  }
  for (const list of groups.values()) {
    const { title } = list[0]
    const route = s.entries[list[0].key].route
    const thread = s.threads[route]
    if (!thread) throw Error('未配置私密目标帖 ' + route)
    const threadUrl = 'https://discord.com/channels/' + s.server + '/' + thread
    let part: typeof list = [], size = 0
    const flush = () => {
      if (!part.length) return
      const keys = part.map(x => x.key), versions = part.map(x => x.version)
      const id = '原档' + digest(JSON.stringify([thread, keys, versions, part.map(x => x.block)]))
      const body = '`' + title + '`　**原文** · ' + keys.length + ' 条\n\n' + part.map(x => x.block).join('\n\n') + '\n-# ' + id
      if (body.length > 1995 || /[@＠]/.test(body)) throw Error('正文长度或提及需核实 ' + id)
      batches.push({ id, route, threadUrl, keys, versions, body, topic: title })
      part = []; size = 0
    }
    for (const row of list) {
      if (size + row.block.length + 2 > 1910) flush()
      if (row.block.length > 1910) {
        // 超长原话按 Unicode 字符分段。只有末段收齐后才将整条标记完成。
        const chars = Array.from(row.block)
        for (let i = 0; i < chars.length;) {
          const limit = i ? 1880 - s.entries[row.key].url.length : 1850
          if (limit < 500) throw Error('请核对原始链接长度')
          let n = Math.min(limit, chars.length - i)
          if (i + n < chars.length) {
            const line = chars.slice(i, i + n).lastIndexOf('\n')
            if (line > 850) n = line + 1
          }
          while (chars.slice(i, i + n).join('').length > limit) n -= 25
          const body = chars.slice(i, i + n).join('')
          const block = (i ? '[续文](<' + s.entries[row.key].url + '>)\n' + (body.startsWith('> ') ? '' : '> ') : '') + body
          i += n
          part.push({ ...row, block, version: i === chars.length ? row.version : row.version + '-' + i })
          flush()
        }
      } else {
        part.push(row); size += row.block.length + 2
      }
    }
    flush()
  }
  return { batches: [...previous, ...batches], gaps }
}

export function readingCopy(s: Archive, originals: Originals, history: History, names: Record<string, string>) {
  const links = new Map<string, string[]>()
  for (const page of Object.values(history)) for (const key of page.keys) {
    const urls = links.get(key) ?? []
    urls.push(page.link)
    links.set(key, urls)
  }
  const rows = Object.entries(s.entries).map(([key, e]) => {
    const a = originals[key]
    const heading = '### ' + (a?.date ?? e.label) + ' · ' + topic(e)
    const located = (links.get(key) ?? links.get(e.duplicateOf ?? '') ?? []).map((url, i) => '[私密原文 ' + (i + 1) + '](' + url + ')')
    return [
      heading, a?.video && '视频 · ' + displayText(a.video),
      a ? originalBlock(e, a) : '原文待核 · [查看来源](' + e.url + ')',
      e.topic && e.topic !== '-' && e.summary && '**整理要点**　' + e.summary,
      located.join(' · '),
    ].filter(Boolean).join('\n\n')
  })
  const entries = Object.values(s.entries)
  return ['# Keyshotvv · 私密原文库', '原话与整理分列。上文可能是提问、评论或自引，未核实的上文不补写。账号、联系方式和外链在阅读稿中隐去，含图请看原始来源。时间按上海时区，采集日期不等于发言日期。',
    ...Object.keys(names).flatMap(route => {
      const selected = rows.filter((_, i) => entries[i].route === route)
      return selected.length ? ['## ' + names[route] + ' · ' + selected.length, ...selected] : []
    })].join('\n\n') + '\n'
}

// 离线检索页不依赖网站构建。来源文字在 HTML 中始终作为文本处理。
function escape(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
}

export function privateReader(s: Archive, originals: Originals, history: History, names: Record<string, string>) {
  const receipts = new Map<string, string[]>()
  for (const page of Object.values(history)) for (const key of page.keys) {
    const links = receipts.get(key) ?? []
    links.push(page.link)
    receipts.set(key, links)
  }
  const link = (url: string, title: string) => '<a rel="noreferrer" target="_blank" href="' + escape(url) + '">' + title + '</a>'
  const entries = Object.entries(s.entries)
  const rows = entries.map(([key, e]) => {
    const a = originals[key]
    const label = topic(e)
    const where = names[e.route]
    const gaps: string[] = []
    if (!a) gaps.push('待核原文')
    else {
      if (!a.text && !a.mediaNote) gaps.push('来源无文字')
      if (e.route === 'replies' && !a.context) gaps.push(a.contextMedia ? '上文只有图片' : '上文未采到')
    }
    const gap = gaps.join(' · ')
    const context = a?.context ? '<aside><b>上文' + (a.contextMedia ? ' · 含图' : '') + '</b><div>' +
      escape(displayText(a.context)) + '</div></aside>' : ''
    const urls = receipts.get(key) ?? receipts.get(e.duplicateOf ?? '') ?? []
    return '<article data-route="' + escape(where) + '" data-topic="' + escape(label) + '" data-gap="' + gap + '">' +
      '<header><b>' + escape(where) + '</b>　' + escape(label) + '　' + escape(a?.date ?? e.label) + '</header>' +
      (a?.video ? '<p>' + escape(displayText(a.video)) + '</p>' : '') +
      context + (gap ? '<p>〔' + gap + '〕</p>' : '') +
      (a?.text ? '<b>' + (a.author === 'VVbot' ? '社区整理 · VVbot' : '导师原话') +
        (a.media ? ' · 含媒体' : '') + '</b><div>' + escape(displayText(a.text)) + '</div>' : '') +
      (a?.mediaNote ? '<p>媒体说明（整理者）　' + escape(displayText(a.mediaNote)) + '</p>' : '') +
      (e.summary && e.topic !== '-' ? '<p>整理要点　' + escape(e.summary) + '</p>' : '') +
      '<footer>' + link(e.url, '原始出处') + '　' + urls.map((u, i) => link(u, 'Discord' +
        (urls.length > 1 ? ' · ' + (i + 1) : ''))).join('　') + '</footer></article>'
  })
  const options = (items: string[]) => [...new Set(items)].map(t => '<option>' + escape(t) + '</option>').join('')
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>交易心得 · 私密原文库</title><style>
body{margin:auto;padding:1rem;max-width:820px;background:#161512;color:#eee9df;font:16px/1.75 system-ui}
h1{font:32px Georgia,serif}nav{position:sticky;top:0;background:#161512;padding:.6rem 0;border-bottom:1px solid #564e40}
input,select,button{background:#26231f;color:inherit;font:inherit;padding:.35rem;border:1px solid #554d40;border-radius:5px;margin:3px}
input{width:95%}article{padding:1.3rem .2rem;border-bottom:1px solid #49433c}
a,b,output{color:#e3c393}p,header,footer{font-size:14px;color:#bbb5ac}header,footer{margin:.6rem 0}
aside{border-left:2px solid #847052;padding:0 1rem;margin:1rem 0;color:#d2cbbc}div{white-space:pre-wrap;overflow-wrap:anywhere}
</style><h1>交易心得 · 私密原文库</h1>
<p>本机阅读　·　按空格组合关键词。原话与整理分列，账号和额外外链已处理。点击出处查看原图与视频。</p>
<nav><input type="search" aria-label="搜索原话、问题与要点" placeholder="搜索原话、问题与要点，例如 外汇 欧盘">
<select aria-label="来源" id="route"><option value="">全部来源</option>${options(entries.map(([, e]) => names[e.route]))}</select>
<select aria-label="主题" id="topic"><option value="">全部主题</option>${options(entries.map(([, e]) => topic(e)))}</select>
<select aria-label="缺口" id="gap"><option value="">全部状态</option>${options(['上文只有图片', '上文未采到', '来源无文字', '待核原文'])}</select>
<button>重置</button>　<output aria-live="polite"></output></nav>
<main>${rows.join('\n')}</main><script>
const field = document.querySelector('input'), filters = Array.from(document.querySelectorAll('select'))
const cards = Array.from(document.querySelectorAll('article'), el => [el, el.textContent.toLowerCase()])
function refresh() {
  const terms = field.value.trim().toLowerCase().split(/\\s+/)
  let total = 0
  for (const [el,text] of cards) {
    el.hidden = !terms.every(t => text.includes(t)) || filters.some(f => f.value && !(f.id === 'gap' ? el.dataset.gap.split(' · ') : [el.dataset[f.id]]).includes(f.value))
    if (!el.hidden) total++
  }
  document.querySelector('output').textContent = total + ' / ' + cards.length + ' 条'
  window.scrollTo(0,0)
}
document.querySelector('button').onclick = () => { for (const f of [field,...filters]) f.value = ''; refresh() }
document.querySelector('nav').oninput = refresh
refresh()
</script></html>`
}
