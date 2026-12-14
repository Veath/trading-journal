import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { expect, it } from 'vitest'

// 只在本地的虚构页面中运行模板，不连接 X。
async function collect(limitAt: number, hiddenParent = false, title = '') {
  const path = '/mentor/with_replies'
  const urls: string[] = []
  const date = '2026-01-01T10:00:00.000Z'
  const window = { __mentorSync: { posts: [] } }
  let reads = 0
  const article = (user: string, id: string, parent?: unknown) => ({
    closest: () => ({ previousElementSibling: { querySelector: () => parent } }),
    querySelector(selector: string) {
      if (selector === 'time') return {
        getAttribute: () => user === 'reader' ? '2026-01-01T09:59:00.000Z' : date,
        closest: () => ({ getAttribute: () => '/' + user + '/status/' + id }),
      }
      if (selector.includes('User-Name')) return { getAttribute: () => '/' + user }
      if (selector.includes('tweetText') && user === 'reader') return { innerText: '提问' + id }
      return null
    },
  })
  const source = readFileSync(new URL('./collector.js', import.meta.url), 'utf8')
    .replaceAll('__HANDLE__', 'mentor').replaceAll('__DOWNLOAD__', 'false')
    .replaceAll('__BACKFILL__', JSON.stringify(['10', '11', '12', '13'].map(id => ({ id, date }))))
  await runInNewContext(source, {
    location: { pathname: path }, window,
    history: { pushState: (_: unknown, _title: string, url: string) => urls.push(url) },
    PopStateEvent: class {}, dispatchEvent: () => {}, setTimeout: (fn: () => void) => fn(),
    document: {
      title,
      querySelector: () => ({ innerText: urls.length >= limitAt ? 'Rate limit exceeded' : '' }),
      querySelectorAll: () => urls.length === 1 ? [
        article('mentor', '9', article('reader', '1')),
        article('mentor', '10', hiddenParent && ++reads > 1 ? undefined : article('reader', '2')),
      ] : [],
    },
  })
  return { urls, posts: window.__mentorSync.posts }
}

it('补采用 ID 对齐纯图回复，遇到限流中止并保留已采数据', async () => {
  const { urls, posts } = await collect(2)
  expect(urls).toEqual(['/mentor/status/10', '/mentor/status/11'])
  expect(posts).toMatchObject([{ id: '10', replyTo: { text: '提问2' } }])
})

it('占位符晚于原帖出现，或者被回复账号与上层帖子不符时，不保存这条配对', async () => {
  expect((await collect(2, true)).posts).toEqual([])
  expect((await collect(2, false, 'mentor on X: "@other 同意"')).posts).toEqual([])
  expect((await collect(2, false, 'mentor on X: "@reader 同意"')).posts).toHaveLength(1)
})

it('连续两个详情页未加载就暂停，未加载的页面不当作查无上文', async () => {
  const { urls, posts } = await collect(Infinity)
  expect(urls).toHaveLength(3)
  expect(posts).toHaveLength(1)
})
