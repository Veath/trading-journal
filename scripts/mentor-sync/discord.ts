// Keyshot 导师更新的本地队列。发送和回读由导师 skill 通过已登录的 Discord 完成。
import { acceptGuides, books, planGuides, type Receipt } from './guides.ts'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { acceptPages, loadOriginals, planOriginals, readingCopy, privateReader, labels as topics, type History, type Page } from './originals.ts'
import { dataDir, loadStore, ROOT } from './store.ts'
import {
  communityKey, communityRoutes, communitySources, duplicateHints, fingerprint,
  type CommunityConfig, type CommunityRoute, type Evidence,
} from './community.ts'

const core = { posts: 'X 帖子', replies: 'X 回复', bilibili: 'B 站答疑', youtube: 'YouTube 答疑' }
const routes = { ...core, ...communityRoutes }
type Route = keyof typeof routes
export interface Source extends Evidence { route: Route; url: string; label: string }
interface Review { tag?: string; duplicateOf?: string; topic: string; summary: string; addsContext?: boolean }
type Entry = Source & Partial<Review> & { captureDate?: string; batch?: string; message?: string; relatedThreads?: CommunityRoute[] }
export interface Archive {
  server: string
  threads: Record<keyof typeof core, string> & Partial<Record<CommunityRoute, string>>
  community?: CommunityConfig
  originalPages?: number
  guidePages?: number
  entries: Record<string, Entry>
  // 正文发布后若目录更新中断，下轮只补目录。
  directories?: Partial<Record<Route, string>>
}
const dir = join(ROOT, 'data/discord/mentors/keyshotvv')
const stateFile = join(dir, 'state.json')
const reviewFile = join(dir, 'review.json')
const target = (s: Archive, route: Route) => 'https://discord.com/channels/' + s.server + '/' + s.threads[route]

function sourceKey({ route, url, part }: Source, config?: CommunityConfig): string {
  if (Object.hasOwn(communityRoutes, route)) return communityKey(config, url, part)
  const u = new URL(url)
  if (u.protocol !== 'https:' || u.username || u.password || /[<>\s]/.test(url)) throw Error('无效的来源链接')
  if (route === 'posts' || route === 'replies') {
    const id = /^\/keyshotvv\/status\/(\d+)\/?$/i.exec(u.pathname)?.[1]
    if (id && u.host === 'x.com') return 'x:' + id
  } else if (route === 'bilibili' && u.host === 'www.bilibili.com' && /^\/video\/BV\w+\/?$/.test(u.pathname)) {
    const id = /^#reply(\d+)$/.exec(u.hash)?.[1]
    if (id && (!u.searchParams.has('comment_secondary_id') || u.searchParams.get('comment_secondary_id') === id))
      return 'bilibili:' + id
  } else if (route === 'youtube' && u.host === 'www.youtube.com' && u.pathname === '/watch') {
    const id = u.searchParams.get('lc')
    if (u.searchParams.get('v') && id && /^[\w.-]+$/.test(id)) return 'youtube:' + id
  }
  throw Error('无法核对' + routes[route] + '来源')
}

export function mergeSources(s: Archive, sources: Source[]) {
  for (const source of sources) {
    const key = sourceKey(source, s.community)
    const old = s.entries[key]
    if (key.startsWith('discord:') && old?.fingerprint && source.fingerprint !== old.fingerprint) {
      throw Error('社区消息有修订，核对变化后使用新片段指纹，不能直接覆盖：' + source.url)
    }
    if (!old || (!old.topic && source.route === 'posts' && old.route === 'replies')) s.entries[key] = source
    else if (!old.fingerprint && source.fingerprint) {
      old.fingerprint = source.fingerprint
      old.size = source.size
      old.prefix = source.prefix
    }
  }
}

interface Snapshot {
  videos: { pairs: { answer: { id: string; url: string; text?: string; time?: string; author_uid?: string; author_channel_id?: string } }[] }[]
}
export function collectSources(base = dataDir('Keyshotvv'), posts = loadStore('Keyshotvv').posts): Source[] {
  const result: Source[] = []
  for (const p of posts) {
    if (p.truncated || !p.source) continue
    const label = new Date(Date.parse(p.date) + 8 * 3600000).toISOString().slice(0, 16).replace('T', ' ')
    const source = { route: p.source, url: p.url, label, ...fingerprint(p.text) }
    if (sourceKey(source) !== 'x:' + p.id) throw Error('X 链接与帖子 ID 不一致')
    result.push(source)
  }
  for (const route of ['bilibili', 'youtube'] as const) {
    const folder = join(base, route)
    if (!existsSync(folder)) continue
    for (const file of readdirSync(folder).filter(f => /^视频评论问答-.*\.json$/.test(f)).sort().reverse()) {
      const snapshot: Snapshot = JSON.parse(readFileSync(join(folder, file), 'utf8'))
      for (const video of snapshot.videos) for (const { answer } of video.pairs) {
        const owner = route === 'bilibili' ? answer.author_uid === '21408445' : answer.author_channel_id === 'UC5jsmhad3HEXb0T7FQQn4SQ'
        const source = { route, url: answer.url, label: answer.time?.slice(0, 10) || '原评论',
          ...fingerprint((answer.text ?? '').replace(/^回复\s*@.*?[:：]/, '')) }
        if (!owner || sourceKey(source) !== route + ':' + answer.id) throw Error(file + ' 的导师身份或回复链接不匹配')
        result.push(source)
      }
    }
  }
  return result
}

function line(e: Entry) {
  return e.summary + ' [' + e.label + '](<' + e.url + '>)'
}

// 只核对已选用的社区原楼，不把个人服务器的发送回执当成笔记来源。
export function communityNoteGaps(s: Archive, markdown: string): string[] {
  const indexed = new Set(Array.from(markdown.matchAll(/\]\((https:\/\/discord\.com\/channels\/\d+\/\d+\/\d+)\)/g), m => m[1]))
  const missing = new Set<string>()
  for (const e of Object.values(s.entries)) {
    if (Object.hasOwn(communityRoutes, e.route) && e.topic && e.topic !== '-' && !indexed.has(e.url)) {
      missing.add(e.url)
    }
  }
  return [...missing]
}

// 批次一经生成就冻结。即使下一轮同一主题又有新增，也不会改变尚未确认的正文或标记。
export function prepare(s: Archive, review: Record<string, Review>, hints = duplicateHints(s.entries, s.community), legacy = true) {
  const pending = new Map<string, string[]>()
  const groups = new Map<string, string[]>()
  for (const [key, e] of Object.entries(s.entries)) {
    if (e.message || e.topic === '-' || (e.topic && !e.batch)) continue
    if (e.batch) {
      if (!pending.has(e.batch)) pending.set(e.batch, [])
      pending.get(e.batch)!.push(key)
      continue
    }
    const r = review[key]
    if (!r?.topic && !r?.summary) continue
    if (hints[key] && r.topic !== '-' && r.addsContext !== true) continue
    if (!/^[A-F-]$/.test(r.topic) || !r.summary?.trim() || /[@＠<>\r\n]|https?:|discord\.gg|\]\(/i.test(r.summary))
      throw Error(key + ' 需要主题 A–F 或 -，以及一行不含账号、链接的转述')
    if (r.tag) {
      if (r.tag.length > 30 || /[@＠<>\r\n`]|https?:|discord\.gg/i.test(r.tag)) throw Error('标签仅限简短文字')
      e.tag = r.tag
    }
    if (r.duplicateOf) {
      if (r.topic !== '-' || !Object.hasOwn(s.entries, r.duplicateOf) || r.duplicateOf === key || s.entries[r.duplicateOf].duplicateOf)
        throw Error('重复项需指向其他已核来源 ' + key)
      e.duplicateOf = r.duplicateOf
    }
    e.topic = r.topic
    e.summary = r.summary.trim()
    if (r.addsContext === true) e.addsContext = true
    if (!legacy || e.topic === '-') continue
    const group = e.route + ':' + e.topic
    if (!groups.has(group)) groups.set(group, [])
    groups.get(group)!.push(key)
  }
  function stage(keys: string[]) {
    const id = 'KS' + createHash('sha256').update(keys.join('\n')).digest('hex').slice(0, 16)
    for (const key of keys) s.entries[key].batch = id
    pending.set(id, keys)
  }
  for (const keys of groups.values()) {
    let part: string[] = []
    let size = 0
    for (const key of keys) {
      const length = line(s.entries[key]).length + 2
      if (length > 1800) throw Error(key + ' 转述过长')
      if (size + length > 1800) {
        stage(part)
        part = []
        size = 0
      }
      part.push(key)
      size += length
    }
    if (part.length) stage(part)
  }
  return Array.from(pending, ([id, keys]) => {
    const { route, topic } = s.entries[keys[0]]
    if (!s.threads[route]) throw Error('未配置目标帖：' + route)
    const title = topics['ABCDEF'.indexOf(topic!)]
    const body = '`' + title + '`　·　新增 ' + keys.length + ' 条\n' +
      keys.map(key => line(s.entries[key])).join('\n\n') + '\n-# ' + id
    return { id, thread: s.threads[route], threadUrl: target(s, route), route, keys, body }
  })
}

export function confirm(s: Archive, id: string, link: string) {
  const entries = Object.values(s.entries)
  const batch = entries.filter(e => e.batch === id && !e.message)
  if (!batch.length || !/^\d+$/.test(link.split('/').at(-1)!) ||
      !link.startsWith(target(s, batch[0].route) + '/') || link.split('/').length !== 7 ||
      link.endsWith('/' + s.threads[batch[0].route]) || entries.some(e => e.message === link))
    throw Error('批次不存在、已确认或消息链接与目标帖不符')
  for (const entry of batch) entry.message = link
  s.directories ??= {}
  s.directories[batch[0].route] = link
}

function write(file: string, value: unknown) {
  const tmp = file + '.' + process.pid + '.tmp'
  writeFileSync(tmp, typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n', { mode: 0o600 })
  renameSync(tmp, file)
}

export function syncDiscord(args: string[] = []) {
  if (!existsSync(stateFile)) throw Error('缺少本地 Discord 归档基线，先恢复并核对历史记录，禁止全量重发')
  const lock = join(dir, 'sync.lock')
  writeFileSync(lock, String(process.pid), { flag: 'wx' })
  try {
    const s: Archive = JSON.parse(readFileSync(stateFile, 'utf8'))
    const keys = Object.keys(s.community ? routes : core) as Route[]
    if (!/^\d+$/.test(s.server) || s.server === s.community?.server || Object.keys(s.entries).length < 2237 ||
        keys.some(r => !/^\d+$/.test(s.threads[r] ?? '')) || new Set(Object.values(s.threads)).size !== keys.length)
      throw Error('归档基线或目标帖不完整，先核对再同步')
    for (const [key, e] of Object.entries(s.entries)) {
      if (sourceKey(e, s.community) !== key) throw Error('归档来源不匹配：' + key)
    }
    const before = Object.keys(s.entries).length
    mergeSources(s, collectSources())
    const inbox = join(dir, 'community-inbox.json')
    if (existsSync(inbox)) {
      if (!s.community) throw Error('缺少社区基线，禁止重发')
      mergeSources(s, communitySources(s.community, JSON.parse(readFileSync(inbox, 'utf8'))))
    }
    const originalFile = join(dir, 'originals-pending.json')
    const historyFile = join(dir, 'originals-history.json')
    const communityFile = join(dir, 'community-originals.json')
    let history: History = existsSync(historyFile) ? JSON.parse(readFileSync(historyFile, 'utf8')) : {}
    const pages: Page[] = existsSync(originalFile) ? JSON.parse(readFileSync(originalFile, 'utf8')).batches : []
    const oldCount = Object.keys(history).length
    if (s.originalPages && oldCount < s.originalPages) throw Error('原话回执缺失，请先恢复本机备份，禁止批量重发')
    if (args[0] === '--originals' && args.length === 2) {
      const receipts = JSON.parse(readFileSync(args[1], 'utf8'))
      history = acceptPages(s, pages, history, receipts)
    } else if (args[0] === '--directory' && args.length === 3) {
      const route = args[1] as Route
      if (s.directories?.[route] !== args[2]) throw Error('目录版本已变更，请重新核对该帖')
      delete s.directories[route]
    } else if (args.length && !(args[0] === '--guides' && args.length === 2)) {
      if (args[0] !== '--confirm' || args.length !== 3) throw Error('用法：pnpm mentor:discord [--originals 回执文件 | --guides 专题回执文件 | --confirm 批次 消息链接 | --directory 来源 最新消息链接]')
      confirm(s, args[1], args[2])
    }
    const review = existsSync(reviewFile) ? JSON.parse(readFileSync(reviewFile, 'utf8')) : {}
    const hints = duplicateHints(s.entries, s.community)
    // 保留历史摘要回执，迁移后仅向原文队列投递。已生成但尚未发送的旧摘要仍可核对。
    const batches = prepare(s, review, hints, false)
    const originals = loadOriginals(s, dataDir('Keyshotvv'), loadStore('Keyshotvv').posts,
      existsSync(communityFile) ? JSON.parse(readFileSync(communityFile, 'utf8')) : [])
    const remaining = pages.filter(b => !history[b.id])
    const plan = planOriginals(s, originals, history, remaining)
    const seen = new Set(Object.values(history).flatMap(h => h.keys))
    const queued = new Set(plan.batches.flatMap(b => b.keys))
    for (const h of Object.values(history).slice(s.originalPages ?? oldCount)) {
      s.directories ??= {}
      s.directories[h.route] = h.link
    }
    s.originalPages = Object.keys(history).length
    for (const h of Object.values(history)) for (const key of h.keys) {
      const e = s.entries[key]
      if (e && !e.message && e.topic !== '-' && !queued.has(key)) e.message = h.link
    }
    const configFile = join(dir, 'guides.json')
    const guideFile = join(dir, 'guides-history.json')
    if (existsSync(configFile)) {
      const config = JSON.parse(readFileSync(configFile, 'utf8'))
      let records: Receipt[] = JSON.parse(readFileSync(guideFile, 'utf8'))
      if (records.length < (s.guidePages ?? 0)) throw Error('请先恢复专题回执，禁止重发')
      const note = (file: string) => readFileSync(join(ROOT, 'notes/mentors/keyshotvv', file), 'utf8')
      const docs = { profile: note(books.profile.file), mindset: note(books.mindset.file), rules: note(books.rules.file) }
      const queue = () => planGuides(s, config, docs, originals, records)
      let guides = queue()
      if (args[0] === '--guides') {
        records = acceptGuides(records, guides.batches, JSON.parse(readFileSync(args[1], 'utf8')))
        guides = queue()
        write(guideFile, records)
      }
      s.guidePages = records.length
      write(join(dir, 'guides-pending.json'), guides)
      console.log('专题回执 ' + records.length + ' 条，待发布或编辑 ' + guides.batches.length + ' 页，旧页待核 ' + guides.review.length + ' 条')
    } else if (s.guidePages || args[0] === '--guides') throw Error('请恢复本机专题配置')
    else console.warn('未绑定专题，请核对私密主帖和回执，禁止重复建帖')
    write(historyFile, history)
    write(stateFile, s)
    write(originalFile, plan)
    write(join(dir, 'originals.md'), readingCopy(s, originals, history, routes))
    write(join(dir, 'originals.html'), privateReader(s, originals, history, routes))
    const noText = Object.values(originals).filter(a => !a.text)
    const missingContext = Object.entries(originals).filter(([key, a]) => s.entries[key].route === 'replies' && !a.context)
    const mediaOnly = missingContext.filter(([, a]) => a.contextMedia).length
    console.log(`无正文文字 ${noText.length} 条（已补媒体说明 ${noText.filter(a => a.mediaNote).length} 条）`)
    console.log(`X 回复缺上文文字 ${missingContext.length} 条（仅媒体 ${mediaOnly} 条，未取得上文 ${missingContext.length - mediaOnly} 条）`)
    console.log('私密原文库 ' + Object.keys(originals).length + ' 条，缺原文或待分类 ' + plan.gaps.length +
      ' 条，原话待回读 ' + plan.batches.length + ' 页，有回执的来源 ' + seen.size + ' 条')
    const entries = Object.entries(s.entries)
    const waiting = entries.filter(([, e]) => !e.topic)
    const drafts = Object.fromEntries(waiting.map(([key, e]) => [key, {
      ...e, topic: review[key]?.topic ?? '', summary: review[key]?.summary ?? '', matches: hints[key],
    }]))
    const totals = keys.map(key => {
      const route = key as Route
      // 一条社区消息可在模型和观点中交叉引用，帖子各自统计，总数按唯一来源计。
      const published = entries.map(([, e]) => e).filter(e =>
        e.message && (e.route === route || e.relatedThreads?.some(r => r === route)))
      const counts = topics.map((_, i) => published.filter(e => e.topic === 'ABCDEF'[i]).length)
      return { route, threadUrl: target(s, route), published: published.length, counts, updateDirectory: s.directories?.[route] }
    })
    const sourcesFile = join(ROOT, 'notes/mentors/keyshotvv/sources.md')
    const noteGaps = communityNoteGaps(s, existsSync(sourcesFile) ? readFileSync(sourcesFile, 'utf8') : '')
    write(reviewFile, drafts)
    write(join(dir, 'pending.json'), { totals, batches, noteGaps })
    write(join(dir, 'index.md'), ['# Keyshotvv · 全部出处', '', ...entries.map(([, e]) =>
      '- ' + routes[e.route] + ' · ' + (e.topic === '-' ? '补充归档' : e.topic ? topics['ABCDEF'.indexOf(e.topic)] : '待整理') + ' · ' +
      (e.summary || '') + ' [' + e.label + '](' + e.url + ')')].join('\n') + '\n')
    console.log('Keyshotvv Discord：新增 ' + (entries.length - before) + '，待转述 ' + waiting.length +
      '，待回读确认 ' + batches.length + ' 批，含主题摘要 ' + entries.filter(([, e]) => e.message).length +
      '，未选作摘要 ' + entries.filter(([, e]) => e.topic === '-').length)
    const updates = totals.filter(t => t.updateDirectory).length
    if (updates) console.log('待更新目录 ' + updates + ' 篇')
    if (noteGaps.length) console.log('导师笔记待核对的社区来源 ' + noteGaps.length + ' 条，见 pending.json 的 noteGaps')
    if (waiting.length || batches.length || plan.batches.length || plan.gaps.length || updates || noteGaps.length) console.log('按导师 skill 处理 ' + dir + ' 下的 review.json、originals-pending.json 与 pending.json')
  } finally {
    unlinkSync(lock)
  }
}

if (import.meta.main) syncDiscord(process.argv.slice(2))
