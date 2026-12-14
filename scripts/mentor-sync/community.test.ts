import { expect, it } from 'vitest'
import { communitySources, duplicateHints, fingerprint, hash, normalize, type Candidate } from './community.ts'
import { confirm, mergeSources, prepare, type Archive } from './discord.ts'

const config = {
  server: '100',
  channels: { ideas: '10', kit: '11', about: '12', musings: '13', faq: '14', chat: '15' },
  versions: {}, pairs: [], answers: [], chatThrough: '1000',
}
const archive = (): Archive => ({
  server: '200', threads: { posts: '41', replies: '42', bilibili: '43', youtube: '44', discussion: '45', faq: '46' },
  entries: {}, community: config,
})
const text = '先核对关键位置，再看清扫之后能否延续。'
const chat: Candidate = {
  route: 'discussion', author: 'Keyshotvv', url: 'https://discord.com/channels/100/15/101',
  label: '2026-12-15', fingerprint: hash(normalize(text)), size: normalize(text).length,
}
const draft = { topic: 'B', summary: '观察清扫后的延续性。' }

it('拒绝异服、商业频道、非导师聊天和伪造的引用标签', () => {
  for (const changes of [{ url: chat.url.replace('/100/', '/300/') }, { url: chat.url.replace('/15/', '/16/') },
    { author: 'VVbot' as const }, { label: '@everyone' }, { route: 'posts' }]) {
    expect(() => communitySources(config, [{ ...chat, ...changes } as Candidate])).toThrow()
  }
})

it('跨平台同文先拦下，只有经核实的新增语境才能发送；新回答不因问题楼相同而漏掉', () => {
  const s = archive()
  mergeSources(s, [{ route: 'replies', url: 'https://x.com/Keyshotvv/status/123', label: '2026-12-14',
    ...fingerprint(text.replace('，', '！')) }])
  const [x] = prepare(s, { 'x:123': draft })
  confirm(s, x.id, 'https://discord.com/channels/200/42/501')
  mergeSources(s, communitySources(config, [chat, chat]))
  expect(duplicateHints(s.entries)['discord:101']).toEqual(['x:123（已发布）'])
  expect(prepare(s, { 'discord:101': draft })).toEqual([])
  const [batch] = prepare(s, { 'discord:101': { ...draft, summary: '这次还说明了适用周期。', addsContext: true } })
  expect(batch.thread).toBe('45')
  expect(batch.body).not.toContain(text)
  expect(prepare(JSON.parse(JSON.stringify(s)), {})).toEqual([batch])
  confirm(s, batch.id, 'https://discord.com/channels/200/45/502')
  mergeSources(s, communitySources(config, [chat]))
  expect(prepare(s, {})).toEqual([])
  expect(() => mergeSources(s, communitySources(config, [{ ...chat, fingerprint: 'new' }]))).toThrow(/修订/)
})

it('同一合集更换顺序，已处理的问答不重发，插入的新追问独立入队', () => {
  const s = archive()
  const make = (q: string, a: string): Candidate => ({
    ...chat, url: 'https://discord.com/channels/100/14/301', route: 'faq', author: 'VVbot',
    part: hash(normalize(q) + '|' + normalize(a)), fingerprint: hash(normalize(a)), size: normalize(a).length,
  })
  const old = make('原问题', '原答')
  const next = make('补充问题', '补充说明')
  mergeSources(s, communitySources(config, [old]))
  prepare(s, { ['discord:301:' + old.part]: { topic: '-', summary: '已归档' } })
  mergeSources(s, communitySources(config, [next, old]))
  const key = 'discord:301:' + next.part
  expect(prepare(s, { [key]: draft }).map(b => b.keys)).toEqual([[key]])
})

it('同一段开头或既有社区问答只提示复核，不自动合并不同结论', () => {
  const shared = '测试一条超过二十六个字符的共同开头，用于检查更新文章是否只复用了原有背景。'
  const entries = {
    old: { route: 'posts', topic: 'A', ...fingerprint(shared + '此前按原规则') },
    next: { route: 'reflections', ...fingerprint(shared + '后来修改规则') },
    qa: { route: 'faq', part: 'abc', ...fingerprint('短答') },
  }
  const hints = duplicateHints(entries, { ...config, pairs: ['abc'] })
  expect(hints.next).toHaveLength(1)
  expect(hints.qa).toEqual(['社区问答已核对'])
})
