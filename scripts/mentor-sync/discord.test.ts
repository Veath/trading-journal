import { expect, it } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { collectSources, mergeSources, prepare, confirm, communityNoteGaps, type Archive, type Source } from './discord.ts'

const source = (id: number, route: Source['route'] = 'posts'): Source => ({
  route, url: 'https://x.com/Keyshotvv/status/' + id, label: '2026-12-15',
})
const fresh = (): Archive => ({
  server: '101', threads: { posts: '201', replies: '202', bilibili: '203', youtube: '204' }, entries: {},
})
const draft = { topic: 'A', summary: '关注清扫后是否出现跟随。' }

it('正文用中文主题标签，分类字母只用于内部归档', () => {
  const names = ['流动性与结构', '入场与执行', '风险与出场', '方向、周期与品种', '复盘与心理', '工具与交流']
  const s = fresh()
  mergeSources(s, names.map((_, i) => source(i + 1)))
  const review = Object.fromEntries(names.map((_, i) => ['x:' + (i + 1), { ...draft, topic: 'ABCDEF'[i] }]))
  const batches = prepare(s, review)
  expect(batches.map(b => b.body.split('\n')[0])).toEqual(names.map(name => '`' + name + '`　·　新增 1 条'))
  expect(batches.map(b => b.body.endsWith(b.id))).toEqual(names.map(() => true))
})

it('社区笔记独立核对原消息，汇总同楼追问，排除私密回执和未选用的内容', () => {
  const state = fresh()
  const url = 'https://discord.com/channels/100/14/301'
  const message = 'https://discord.com/channels/101/204/501'
  const entry = { route: 'faq' as const, url, label: '2026-12-14', ...draft }
  state.entries = {
    'discord:301:a': { ...entry, message },
    'discord:301:b': { ...entry, batch: 'KS1' },
    'discord:302': { ...entry, url: url + '2', topic: '-' },
    'discord:303': { ...entry, url: url + '3', topic: undefined },
    'x:1': { ...source(1), ...draft },
  }
  expect(communityNoteGaps(state, '[目标帖](' + message + ') [另一条](' + url + '2)')).toEqual([url])
  expect(communityNoteGaps(state, '[原楼](' + url + ')')).toEqual([])
})

it('X 两页同一 ID 只进帖子，重复导入和补采提问不重发，迟到内容仍可补入', () => {
  const s = fresh()
  mergeSources(s, [source(2, 'replies'), source(2), source(1, 'replies')])
  expect(s.entries['x:2'].route).toBe('posts')
  const [batch] = prepare(s, { 'x:2': draft, 'x:1': { topic: '-', summary: '简短互动' } })
  confirm(s, batch.id, 'https://discord.com/channels/101/201/301')
  mergeSources(s, [source(2, 'replies'), source(1), source(3)])
  expect(prepare(s, { 'x:2': draft, 'x:1': draft })).toEqual([])
  expect(s.entries['x:3'].topic).toBeUndefined()
})

it('视频按平台和导师回复 ID 去重，同楼的不同回答分开保留', () => {
  const s = fresh()
  const b = (id: string) => ({ ...source(1, 'bilibili'), url: 'https://www.bilibili.com/video/BV123/?comment_root_id=99#reply' + id })
  const y = { ...source(1, 'youtube'), url: 'https://www.youtube.com/watch?v=test&lc=11' }
  mergeSources(s, [b('11'), b('12'), b('11'), y, { ...y, url: y.url + '&t=1' }])
  expect(Object.keys(s.entries)).toEqual(['bilibili:11', 'bilibili:12', 'youtube:11'])
  expect(prepare(s, { 'bilibili:11': draft, 'bilibili:12': draft, 'youtube:11': draft }).map(b => b.thread)).toEqual(['203', '204'])
})

it('分段发送，重跑保持未确认批次不变，拒绝跨帖和重复回执', () => {
  const s = fresh()
  mergeSources(s, Array.from({ length: 40 }, (_, i) => source(i + 1)))
  const review = Object.fromEntries(Object.keys(s.entries).map(key => [key, draft]))
  const batches = prepare(s, review)
  expect(batches.length).toBeGreaterThan(1)
  expect(batches.every(b => b.body.length <= 1900)).toBe(true)
  const url = 'https://discord.com/channels/101/201/301'
  expect(() => confirm(s, batches[0].id, url.replace('/201/', '/202/'))).toThrow()
  confirm(s, batches[0].id, url)
  expect(s.directories).toEqual({ posts: url })
  expect(() => confirm(s, batches[0].id, url)).toThrow()
  expect(() => confirm(s, batches[1].id, url)).toThrow()
  mergeSources(s, [source(41)])
  expect(prepare(s, { 'x:41': draft }).slice(0, batches.length - 1)).toEqual(batches.slice(1))
})

it('不把未经转述、错误来源或包含账号的文字排入待发正文', () => {
  const s = fresh()
  expect(() => mergeSources(s, [{ ...source(1), url: 'https://x.com/other/status/1' }])).toThrow()
  mergeSources(s, [source(1)])
  expect(prepare(s, {})).toEqual([])
  expect(() => prepare(s, { 'x:1': { ...draft, summary: '@someone' } })).toThrow()
})

it('旧视频下的新回复可以独立入队，跳过截断的 X 帖、重复快照和提问者原文', () => {
  const base = mkdtempSync(join(tmpdir(), 'mentor-sync-'))
  try {
    const folder = join(base, 'youtube')
    mkdirSync(folder)
    const snapshot = (day: number, ids: string[]) => {
      const pairs = ids.map(id => ({
        question: { text: '提问原文', author_channel_id: 'other' },
        answer: {
          id, text: '导师原文', author_channel_id: 'UC5jsmhad3HEXb0T7FQQn4SQ',
          url: 'https://www.youtube.com/watch?v=old&lc=' + id,
        },
      }))
      writeFileSync(join(folder, '视频评论问答-2026-12-' + day + '.json'), JSON.stringify({ videos: [{ pairs }] }))
    }
    snapshot(14, ['old.a'])
    const state = fresh()
    mergeSources(state, collectSources(base, []))
    prepare(state, { 'youtube:old.a': draft })
    const [first] = prepare(state, {})
    confirm(state, first.id, 'https://discord.com/channels/101/204/501')
    snapshot(15, ['old.a', 'old.b'])
    const truncated = {
      id: '1', date: '2026-12-15T00:00:00Z', text: '截断', source: 'posts' as const,
      hasMedia: false, url: source(1).url, truncated: true,
    }
    mergeSources(state, collectSources(base, [truncated]))
    const batches = prepare(state, { 'youtube:old.b': draft })
    expect(batches.map(b => b.keys)).toEqual([['youtube:old.b']])
    expect(JSON.stringify(state)).not.toMatch(/原文|x:1|other/)
    expect(prepare(JSON.parse(JSON.stringify(state)), {})).toEqual(batches)
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})
