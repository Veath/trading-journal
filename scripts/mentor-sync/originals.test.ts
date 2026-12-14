import { expect, it } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { prepare, type Archive } from './discord.ts'
import { acceptPages, displayText, loadOriginals, planOriginals, readingCopy, privateReader, type Originals } from './originals.ts'
import { fingerprint } from './community.ts'

const state = (): Archive => ({
  server: '12', threads: { posts: '31', replies: '32', bilibili: '33', youtube: '34' },
  entries: { 'x:1': { route: 'replies', label: '日期', url: 'https://x.com/Keyshotvv/status/1',
    topic: 'B', message: 'https://discord.com/channels/12/32', summary: '整理者概括' } },
})
const raw = (): Originals => ({
  'x:1': { author: 'Keyshotvv', text: '回复 @reader :第一行\n第二行。', date: '2026-12-12', context: '问题 @everyone' },
})
const receipt = (id: string, n = 1) => ({ id, link: 'https://discord.com/channels/12/32/8' + n })

it('摘要已发布的原帖仍补一次原话，上文、署名和概括分开，原始快照不变', () => {
  const s = state(), data = raw()
  const [page] = planOriginals(s, data).batches
  expect(page.body).toContain('`入场与执行`')
  expect(page.body).toContain('**上文**\n> 问题 〔账号已隐去〕\n**回复**\n> 第一行\n> 第二行。')
  expect(page.body).not.toMatch(/@|整理者概括/)
  expect(data['x:1'].context).toContain('@everyone')
  const history = acceptPages(s, [page], {}, [receipt(page.id)])
  expect(planOriginals(s, data, history).batches).toEqual([])
  expect(acceptPages(s, [], history, [receipt(page.id)])).toEqual(history)
  expect(readingCopy(s, data, history, { replies: '答疑' })).toContain('整理者概括')
  expect(displayText('a@demo.invalid @guest https://demo.invalid/')).not.toMatch(/@|demo/)
})

it('仅索引、无文字、缺上文和补采提问单独处理，重复快照不重发', () => {
  const s = state(), data = raw()
  s.entries['x:1'].topic = '-'
  data['x:1'] = { ...data['x:1'], context: undefined, text: '', media: true }
  const [page] = planOriginals(s, data).batches
  expect(page.body).toMatch(/补充归档[\s\S]*含媒体[\s\S]*上文缺失[\s\S]*未采到文字/)
  const history = acceptPages(s, [page], {}, [receipt(page.id)])
  data['x:1'].context = '新补到的上文'
  const changes = planOriginals(s, data, history)
  expect(changes.batches[0].body).toContain('补充或修订')
  expect(planOriginals(s, data, history, changes.batches)).toEqual(changes)
  expect(planOriginals(s, {}).gaps).toEqual(['x:1'])
})

it('分段不丢尾页，拒绝跨帖、颠倒缺页和复用回执', () => {
  const s = state(), data = raw()
  data['x:1'].text = '内容🌳'.repeat(1800)
  const { batches } = planOriginals(s, data)
  expect(batches.length).toBeGreaterThan(2)
  expect(batches.every(p => p.body.length <= 1995)).toBe(true)
  expect(batches.flatMap(p => p.body.match(/🌳/gu) ?? [])).toHaveLength(1800)
  expect(() => acceptPages(s, batches, {}, [receipt(batches[1].id)])).toThrow()
  expect(() => acceptPages(s, batches, {}, [{ id: batches[0].id, link: 'https://discord.com/channels/12/33/87' }])).toThrow()
  expect(() => acceptPages(s, batches, {}, batches.map(p => receipt(p.id)))).toThrow()
  const h = acceptPages(s, batches, {}, batches.map((p, i) => receipt(p.id, i)).reverse())
  expect(planOriginals(s, data, h).batches).toHaveLength(0)
  s.threads.replies = '99'
  expect(() => planOriginals(s, data, {}, batches)).toThrow()
})

it('社区署名按来源保留，不将机器人内容归为本人，不接受正文与指纹不符', () => {
  const s = state()
  s.community = { server: '90', channels: { ideas: '91', musings: '92', about: '93', chat: '94', faq: '95', kit: '96' },
    versions: {}, pairs: [], answers: [], chatThrough: '' }
  s.threads.faq = '35'
  const c = { url: 'https://discord.com/channels/90/95/100', author: 'VVbot' as const, text: '问题甲', visible: '问题甲' }
  s.entries['discord:100'] = { route: 'faq', label: '日期', topic: 'A', url: c.url, ...fingerprint(c.text) }
  const text = loadOriginals(s, '/no-snapshots', [], [c])
  expect(planOriginals(s, text).batches[0].body).toContain('社区整理')
  expect(() => loadOriginals(s, '/no-snapshots', [], [{ ...c, text: '问题乙' }])).toThrow()
})

it('跨平台重复必须保留语境，审核后只排原话，不再把摘要排入旧队列', () => {
  const s = state(), data = raw()
  const [first] = planOriginals(s, data).batches
  const h = acceptPages(s, [first], {}, [receipt(first.id)])
  s.entries['x:2'] = { route: 'replies', label: '日期', url: 'https://x.com/Keyshotvv/status/2' }
  data['x:2'] = { ...data['x:1'] }
  expect(prepare(s, { 'x:2': { topic: '-', summary: '重复', duplicateOf: 'x:1' } }, {}, false)).toEqual([])
  expect(planOriginals(s, data, h).batches).toEqual([])
  data['x:2'].context = '新问题'
  expect(planOriginals(s, data, h).batches[0].body).toContain('新问题')
})

it('相同视频评论的后续快照不改变日期，回答作者不同则拒绝', () => {
  const s = state(), base = mkdtempSync(join(tmpdir(), 'quotes-'))
  const url = 'https://www.youtube.com/watch?v=demo&lc=reply1'
  s.entries['youtube:reply1'] = { url, route: 'youtube', topic: 'C', label: '视频' }
  mkdirSync(join(base, 'youtube'))
  const save = (day: string, owner = 'UC5jsmhad3HEXb0T7FQQn4SQ') =>
    writeFileSync(join(base, 'youtube', '视频评论问答-2026-12-' + day + '.json'), JSON.stringify({ videos: [
      { title: '演示', pairs: [{ question: { text: '问题' }, answer: { id: 'reply1', text: '回答', url, author_channel_id: owner } }] },
    ] }))
  try {
    save('14')
    const first = loadOriginals(s, base, [], [])
    save('15')
    expect(loadOriginals(s, base, [], [])).toEqual(first)
    save('16', 'other')
    expect(() => loadOriginals(s, base, [], [])).toThrow()
  } finally { rmSync(base, { recursive: true, force: true }) }
})

it('离线阅读页转义来源标记，区分纯图上文和未采到上文', () => {
  const data = raw()
  data['x:1'] = { ...data['x:1'], text: '<script>danger</script>', context: '', contextMedia: true }
  const html = privateReader(state(), data, {}, { replies: '回复' })
  expect(html).not.toContain('<script>danger')
  expect(html).toContain('&lt;script&gt;danger')
  expect(html).toContain('data-gap="上文只有图片"')
  expect(html).not.toContain('data-gap="上文未采到"')
  data['x:1'] = { ...data['x:1'], text: '', contextMedia: false }
  expect(privateReader(state(), data, {}, { replies: '回复' })).toContain('data-gap="来源无文字 · 上文未采到"')
})

it('区分纯媒体上文和未取得的上文，读图说明不当作导师原话', () => {
  const s = state(), data = raw()
  data['x:1'] = { ...data['x:1'], text: '', context: '', contextMedia: true, media: true }
  const [first] = planOriginals(s, data).batches
  expect(first.body).toContain('上文仅含媒体')
  expect(first.body).not.toContain('上文缺失')
  const history = acceptPages(s, [first], {}, [receipt(first.id)])
  data['x:1'].mediaNote = '读图 @reader <script> https://example.com/'
  const [page] = planOriginals(s, data, history).batches
  expect(page.body).toContain('媒体说明（整理者）')
  expect(page.body).not.toMatch(/导师原话|@reader|example\.com/)
  const html = privateReader(s, data, history, { replies: '答疑' })
  expect(html).toContain('媒体说明（整理者）')
  expect(html).toContain('&lt;script&gt;')
  expect(html).not.toContain('@reader')
  expect(planOriginals(s, data, acceptPages(s, [page], history, [receipt(page.id, 2)])).batches).toEqual([])
})

it('脱敏跨行的 X 引用卡片和独立的原帖路径', () => {
  for (const link of ['https://\nx.com/reader12/status/123', '/reader12/status/123']) {
    expect(displayText('见 ' + link + ' 更多')).toBe('见 〔外链见出处〕 更多')
  }
})

it('标记为仅本机的第三方上文不进 Discord，保留原答及本地证据', () => {
  const s = state(), data = raw()
  data['x:1'].localContextOnly = true
  const [page] = planOriginals(s, data).batches
  expect(page.body).toContain('第三方上文仅存本机')
  expect(page.body).not.toContain('问题')
  expect(page.body).toContain('第二行')
  expect(readingCopy(s, data, {}, { replies: '答疑' })).toContain('问题')
})
