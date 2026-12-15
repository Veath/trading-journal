import { expect, it } from 'vitest'
import { acceptGuides, planGuides, type GuidePage, type Receipt } from './guides.ts'
import type { Archive } from './discord.ts'

const url = 'https://x.com/Keyshotvv/status/100'
const archive: Archive = {
  server: '1', threads: { posts: '2', replies: '3', bilibili: '4', youtube: '5' },
  entries: { example: { url, route: 'posts', label: '示例' } },
}
const config = {
  rules: { thread: '10', intro: '规则导读', quotes: { 步骤: 'example' } },
  mindset: { thread: '11', intro: '学习导读', quotes: {} },
  profile: { thread: '12', intro: '画像导读', quotes: {} },
}
const docs = {
  rules: '# 规则\n说明\n## 步骤\n1. 甲\n2. 乙\n[出处](' + url + ')\n## 示例\n正文',
  mindset: '# 心态\n## 复盘\n| 时间 | 要点 |\n|---|---|\n| 收盘 | 记录 |',
  profile: '# 画像\n## 时间线\n[规则](./01-rules.md)',
}
const originals = { example: { author: 'Keyshotvv' as const, text: '测试引文', date: '2026-01-01' } }
function plan(history: Receipt[] = [], notes = docs) {
  return planGuides(archive, config, notes, originals, history)
}
const receipts = (pages: GuidePage[]) => pages.map(({ key, version, threadUrl, edit }, i) =>
  ({ key, version, link: edit ?? threadUrl + '/' + (100 + i) }))
function publish() {
  const pages = plan().batches
  const h = acceptGuides([], pages, receipts(pages))
  const dirs = plan(h).batches
  expect(dirs).toHaveLength(3)
  expect(dirs.every(p => p.edit && p.key.endsWith('/目录'))).toBe(true)
  return acceptGuides(h, dirs, receipts(dirs))
}

it('保留原文引述、链接、表格列值，按回执生成跳转并避免重复', () => {
  const pages = plan().batches
  expect(pages).toHaveLength(4)
  expect(pages[0].body).toContain('[规则](<https://discord.com/channels/1/10/10>)')
  expect(pages[1].body).toContain('**收盘**\n`要点` 记录')
  expect(pages[2].body).toContain('> 测试引文\n\n**笔记整理**')
  expect(pages[2].body).toContain('①　甲\n②　乙')
  expect(pages[2].body).toContain('[出处](<' + url + '>)')
  const partial = plan(receipts(pages).slice(0, 3)).batches
  expect(partial.some(p => p.key === 'rules/目录')).toBe(false)
  expect(plan(publish())).toEqual({ batches: [], review: [] })
})

it('单页修订只编辑原消息，目录无变动时不重发，缩页单列待核', () => {
  const h = publish()
  const revision = { ...docs, rules: docs.rules + '修订' }
  const changed = plan(h, revision)
  expect(changed.review).toEqual([])
  expect(changed.batches).toHaveLength(1)
  expect(changed.batches[0].edit).toBe(h[3].link)
  const next = acceptGuides(h, changed.batches, receipts(changed.batches))
  expect(plan(next, revision).batches).toEqual([])
  expect(plan(next, { ...docs, rules: docs.rules.split('## 示例')[0] }).review).toEqual([next[3]])
})

it('新增页不与旧章节相邻时，先更新续读直链再更新目录', () => {
  const h = publish()
  const notes = { ...docs, rules: docs.rules.replace('## 示例', '补'.repeat(1700) + '\n## 示例') }
  const changed = plan(h, notes).batches
  expect(changed).toHaveLength(2)
  expect(changed[1].edit).toBeUndefined()
  const rr = receipts(changed)
  rr[1].link = changed[1].threadUrl + '/200'
  const extended = acceptGuides(h, changed, rr)
  const fix = plan(extended, notes).batches
  expect(fix).toHaveLength(1)
  expect(fix[0].body).toContain('[续读](<' + rr[1].link + '>)')
  const dirs = plan(acceptGuides(extended, fix, receipts(fix)), notes).batches
  expect(dirs.map(d => d.key)).toEqual(['rules/目录'])
  expect(dirs[0].body).toContain('2 章 · 3 页')
})

it('阻止串帖、重复、回执版本不符和错误编辑地址', () => {
  const pages = plan().batches
  const rr = receipts(pages)
  for (const link of [rr[1].link, pages[0].threadUrl + '/12', rr[0].link + '/123']) {
    expect(() => acceptGuides([], pages, [{ ...rr[0], link }])).toThrow()
  }
  expect(() => acceptGuides([], pages, [rr[0], rr[0]])).toThrow()
  expect(() => acceptGuides([], pages, [{ ...rr[0], version: '旧' }])).toThrow()
  const h = publish()
  const changed = plan(h, { ...docs, mindset: docs.mindset + '\n补充' }).batches
  expect(() => acceptGuides(h, changed, [{ ...receipts(changed)[0], link: changed[0].threadUrl + '/777' }])).toThrow()
})

it('未知出处、社区代述、通知、超长段落及目标重叠时停止投递', () => {
  expect(() => plan([], { ...docs, profile: docs.profile + '[链接](https://example.com)' })).toThrow()
  expect(() => planGuides(archive, config, docs, { example: { ...originals.example, author: 'VVbot' } }, [])).toThrow()
  expect(() => plan([], { ...docs, profile: docs.profile + '@everyone' })).toThrow()
  expect(() => plan([], { ...docs, mindset: docs.mindset + '\n' + '文'.repeat(2000) })).toThrow()
  expect(() => planGuides(archive, { ...config, profile: config.mindset }, docs, originals, [])).toThrow()
})
