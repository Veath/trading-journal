import { parseHTML } from 'linkedom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { extractFullText, extractTimeline, navigateTimeline, pageStatus, pickNew, restoreOriginalText } from './posts.ts'

// 只保留页面结构，不使用真实帖子、账号或登录数据。
function render(html: string) {
  const { document, Node, window } = parseHTML(`<html><body><main>${html}</main></body></html>`)
  vi.stubGlobal('document', document)
  vi.stubGlobal('Node', Node)
  vi.stubGlobal('window', window)
  return document
}

const id = '1990000000000000000'
const date = '2025-11-16T10:12:27.069Z'
const row = (handle: string, body: string, postId = id) => `
  <div role="article" data-href="/${handle}/status/${postId}">
    <a aria-hidden="true" href="/${handle}/status/${postId}"></a>
    <article role="none">
      <div data-post-avatar="true"></div>
      <a href="/${handle}"><img alt="@${handle}"></a>
      <a href="/${handle}"><div dir="auto">${handle} 昵称</div></a>
      <a href="/${handle}/status/${postId}">7h</a>
      ${body}
    </article>
  </div>`
const quote = `<div data-slot="embedded-tweet-frame" role="link" data-href="/Bob/status/1910000000000000000">
  <article><div lang="zh">引用内容</div><img src="https://pbs.twimg.com/media/quote"><video></video></article>
</div>`

afterEach(() => vi.unstubAllGlobals())

describe('X 时间线', () => {
  it('新版只识别当前页面的主帖，独立提取正文、引用、图片和时间', () => {
    render(`<li>${row('Alice', `<div lang="zh">请稍候<br><span>正文</span><img alt="🌟"></div>
      <a data-engagement-action="media"><img src="https://pbs.twimg.com/media/pic?name=small"></a>${quote}`)}</li>
      <li>${row('Bob', '<div lang="en">other</div>', '1910000000000000000')}</li>
      <div role="article" data-xw-old data-href="/Alice/status/1990000000000000001"><article></article></div>`)
    expect(pageStatus('alice')).toEqual({ fresh: 2, challenge: false, protected: false })
    const items = extractTimeline('alice')
    expect(items).toEqual([{
      handle: 'Alice', name: 'Alice 昵称', id, date, text: '请稍候\n正文🌟', quote: '引用内容',
      photos: ['https://pbs.twimg.com/media/pic?name=small'], parent: null, replyTo: '', card: '',
      hasVideo: false, truncated: false,
    }])
    expect(pickNew({ k: [] }, 'k', items, Date.parse('2025-11-17T10:13:00Z'))).toEqual([])
  })

  it('新版仅将同一列表项中的相邻帖子作为回复上文，单独的引用不当作正文', () => {
    render(`<ul><li><div>${row('Bob', '<div lang="en">question</div>', '1980000000000000000')}
      ${row('Alice', '<div lang="zh">回答</div>')}</div></li>
      <li><div>${row('Alice', quote, '1990000000000000001')}</div></li></ul>`)
    const items = extractTimeline('Alice')
    expect(items).toHaveLength(2)
    expect(items[0].parent).toEqual({ handle: 'Bob', name: 'Bob 昵称', text: 'question' })
    expect(items[1]).toMatchObject({ parent: null, text: '', quote: '引用内容' })
  })

  it('新版能切回原文，识别长帖并在详情页取完整正文', async () => {
    const doc = render(row('Alice', '<div lang="en"><span>译文</span> <button lang="en">Show more</button></div><button>Show original</button>'))
    const original = doc.querySelector<HTMLButtonElement>('button:not([lang])')!
    original.onclick = () => {
      doc.querySelector('[lang] span')!.textContent = '正文开头'
      original.remove()
    }
    expect(await restoreOriginalText()).toBe(true)
    expect(extractTimeline('Alice')[0]).toMatchObject({ text: '正文开头', truncated: true })
    expect(extractFullText('正文开头')).toBe('')
    render(`<div data-navigation-stop><article><div lang="zh">正文开头及后续</div>
      <a href="/Alice/status/${id}" data-base-ui-tooltip-trigger>日期</a></article></div>`)
    expect(pageStatus('Alice').fresh).toBe(1)
    expect(extractFullText('正文开头')).toBe('正文开头及后续')
  })

  it('新版切到回复标签时忽略上一页的帖子', () => {
    const doc = render(`<a role="tab" href="/Alice/with_replies">回复</a>${row('Alice', '<div lang="zh">上一页</div>')}`)
    vi.stubGlobal('location', new URL('https://x.com/Alice'))
    const tab = doc.querySelector('a')!
    tab.onclick = () => { tab.setAttribute('aria-selected', 'true') }
    expect(navigateTimeline({ path: '/Alice/with_replies', hard: false })).toBe(true)
    expect(tab.getAttribute('aria-selected')).toBe('true')
    expect(pageStatus('Alice').fresh).toBe(0)
    expect(extractTimeline('Alice')).toEqual([])
  })

  it('新版只取主帖的链接卡片，跳过正文内的外链和引用里的卡片', () => {
    render(row('Alice', `<div lang="zh">正文<a href="https://t.co/abc">内联</a></div>
      <a href="https://t.co/card"><div>卡片标题</div></a>
      <div data-slot="embedded-tweet-frame"><a href="https://t.co/other">引用卡片</a></div>`))
    expect(extractTimeline('Alice')[0]).toMatchObject({ text: '正文内联', card: '卡片标题' })
  })

  it('旧版仍优先使用 time 的精确时间和 tweetText 正文', () => {
    render(`<div id="react-root"><article data-testid="tweet">
      <div data-testid="User-Name"><a>Alice</a></div>
      <a href="/Alice/status/123"><time datetime="${date}"></time></a>
      <div data-testid="tweetText">旧版正文</div>
    </article></div>`)
    expect(pageStatus('Alice').fresh).toBe(1)
    expect(extractTimeline('Alice')[0]).toMatchObject({ id: '123', date, text: '旧版正文', name: 'Alice' })
    expect(extractFullText('旧版')).toBe('旧版正文')
  })

  it('无时间线的安全验证页仍暂停采集', () => {
    render('<h1>正在进行安全验证</h1>')
    expect(pageStatus('Alice')).toMatchObject({ challenge: true, fresh: 0 })
  })
})
