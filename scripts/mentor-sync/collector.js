// X 时间线采集器：在已登录的浏览器中分别打开 https://x.com/__HANDLE__ （帖子）和
// https://x.com/__HANDLE__/with_replies （回复），把整段脚本粘贴到开发者工具控制台运行。
// 两个页面的内容不重叠：「回复」页只有回复，原创推文只在「帖子」页。
// 「回复」页会同时记下他回复的那条推文（replyTo：提问者、文字、链接），时间线上没显示的到原帖页补。
// 补采模式（`pnpm mentor:collect --questions ...` 生成，BACKFILL 非空）：不滚动时间线，只逐条打开原帖补 replyTo。
// 由 `pnpm mentor:collect` 生成，请勿直接修改占位符。
(async () => {
  const HANDLE = '__HANDLE__'
  const SINCE = '__SINCE__' // 只收集该时间（ISO）之后的内容
  const DOWNLOAD = __DOWNLOAD__
  const BACKFILL = __BACKFILL__ // [{ id, date }]：需要补 replyTo 的已有回复
  const SOURCE = BACKFILL.length ? 'questions' : /\/with_replies\/?$/.test(location.pathname) ? 'replies' : 'posts'
  const MAX_IDLE = 12 // 连续多少轮没有新增范围内内容就停止（时间线不严格按时间排序）
  const posts = {}

  const statusOf = (art) => {
    const href = art.querySelector('time')?.closest('a')?.getAttribute('href') ?? ''
    return href.match(/^\/([^/]+)\/status\/(\d+)/)
  }
  const authorOf = (art) => (art.querySelector('[data-testid="User-Name"] a')?.getAttribute('href') ?? '').slice(1)
  const textOf = (art) => art.querySelector('[data-testid="tweetText"]')?.innerText ?? ''
  // 对话串里，被回复的推文在紧挨着的上一个 cell；中间隔了分隔 cell 就说明上面没有显示被回复的推文
  const parentOf = (art, detail = false) => {
    const prev = art.closest('[data-testid="cellInnerDiv"]')?.previousElementSibling
    const pa = prev?.querySelector('article[data-testid="tweet"]')
    const m = pa && statusOf(pa)
    if (!m || pa.querySelector('[data-testid="tweet-text-show-more-link"]')) return null
    // X 可能先显示更上层的原帖，再插入已删除或停用的提示。时间线上疑似自引要进详情核对。
    const self = m[1].toLowerCase() === HANDLE.toLowerCase()
    if (self && !detail) return null
    const parentDate = pa.querySelector('time')?.getAttribute('datetime')
    const replyDate = art.querySelector('time')?.getAttribute('datetime')
    if (!parentDate || !replyDate || parentDate >= replyDate) return null
    if (detail) {
      const mentions = (document.title || '').match(/["“]((?:\s*@[\w]+)+)/)?.[1]?.toLowerCase().split(/\s+/)
      if (mentions && !mentions.includes('@' + m[1].toLowerCase())) return null
    }
    return {
      handle: m[1],
      text: textOf(pa),
      hasMedia: !!pa.querySelector('[data-testid="tweetPhoto"], video'),
      url: `https://x.com/${m[1]}/status/${m[2]}`,
    }
  }

  const collect = () => {
    for (const art of document.querySelectorAll('article[data-testid="tweet"]')) {
      const m = statusOf(art)
      if (!m || m[1].toLowerCase() !== HANDLE.toLowerCase()) continue
      const date = art.querySelector('time').getAttribute('datetime')
      if (date <= SINCE) continue
      const ctx = art.querySelector('[data-testid="socialContext"]')?.innerText ?? ''
      if (/pinned|置顶/i.test(ctx)) continue
      const old = posts[m[2]]
      posts[m[2]] = {
        id: m[2],
        date,
        text: art.querySelector('[data-testid="tweetText"]')?.innerText ?? '',
        hasMedia: !!art.querySelector('[data-testid="tweetPhoto"], video'),
        // 长帖在时间线上只显示前半段，需要打开原帖补全
        truncated: !!art.querySelector('[data-testid="tweet-text-show-more-link"]'),
        source: SOURCE,
        url: `https://x.com/${HANDLE}/status/${m[2]}`,
      }
      if (SOURCE === 'replies') posts[m[2]].replyTo = parentOf(art) ?? old?.replyTo ?? null
    }
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  // 页面之前滚动过时高度不会再增长，只有到底了高度还不变才算加载不出新内容
  const atBottom = () => window.innerHeight + window.scrollY >= document.body.scrollHeight - 200

  let paused = false
  const limited = () => /rate limit exceeded|you are rate limited|超出请求限制|超过了请求限制|超出频率限制|达到速率限制/i.test(
    [document.querySelector('[role="alert"]')?.innerText, document.querySelector('main')?.innerText].join('\n'),
  )

  if (!BACKFILL.length) {
    window.scrollTo(0, 0)
    let idle = 0
    let lastCount = 0
    let lastHeight = 0
    let stuck = 0
    while (idle < MAX_IDLE && stuck < 6) {
      if (limited()) { paused = true; break }
      collect()
      window.scrollBy(0, 2500)
      await sleep(1800)
      const count = Object.keys(posts).length
      idle = count === lastCount ? idle + 1 : 0
      stuck = atBottom() && document.body.scrollHeight === lastHeight ? stuck + 1 : 0
      lastCount = count
      lastHeight = document.body.scrollHeight
      console.log(`[mentor-sync] 已收集 ${count} 条`)
    }
    collect()
  } else {
    for (const { id, date } of BACKFILL) posts[id] = { id, date, replyTo: null, needsParent: true }
  }

  // 站内跳到原帖页（不刷新页面，脚本继续运行）：补全长帖的全文、补回复的 replyTo，最后回到时间线。
  // 相同短答、纯图和卡片无法按文字唯一定位。详情页用时间链接的 ID 和发帖时间核实。
  const go = (path) => {
    history.pushState({}, '', path)
    dispatchEvent(new PopStateEvent('popstate', { state: {} }))
  }
  const startPath = location.pathname
  for (const p of Object.values(posts)) {
    if (SOURCE === 'replies' && !p.replyTo) p.needsParent = true
  }
  const pending = Object.values(posts).filter((p) => (p.truncated && p.text) || p.needsParent)
  let failedPages = 0
  for (const [i, p] of pending.entries()) {
    if (paused) break
    if (i) await sleep(9000)
    if (limited()) { paused = true; break }
    go(`/${HANDLE}/status/${p.id}`)
    let loaded = false
    for (let t = 0; t < 20; t++) {
      await sleep(500)
      if (limited()) { paused = true; break }
      const locate = () => [...document.querySelectorAll('article[data-testid="tweet"]')].find(
        (a) => authorOf(a).toLowerCase() === HANDLE.toLowerCase() && statusOf(a)?.[2] === p.id &&
          a.querySelector('time')?.getAttribute('datetime') === p.date,
      )
      const art = locate()
      if (!art || art.querySelector('[data-testid="tweet-text-show-more-link"]')) continue
      loaded = true
      if (p.truncated) {
        const text = textOf(art)
        if (text.length > p.text.length) Object.assign(p, { text, truncated: false })
      }
      if (p.needsParent) {
        const first = parentOf(art, true)
        await sleep(1500)
        if (limited()) { paused = true; break }
        const current = locate()
        const second = current && parentOf(current, true)
        if (!first || !second || first.url !== second.url || first.text !== second.text) {
          // 不把加载过程中的空白或发生变化的上文固化成已核实结果。
          delete p.replyTo
        } else p.replyTo = second
      }
      break
    }
    if (loaded) delete p.needsParent
    failedPages = loaded ? 0 : failedPages + 1
    if (paused || failedPages >= 2) { paused = true; break }
    console.log(`[mentor-sync] 打开原帖 ${i + 1}/${pending.length}${p.truncated ? '（长帖补全失败）' : ''}`)
  }
  if (paused) console.warn('[mentor-sync] 访问受限或页面连续未加载，暂停并导出已采集的内容。未完成的上文留待补采。')
  else if (pending.length) go(startPath)
  for (const p of pending) {
    if (p.needsParent && !p.replyTo) delete p.replyTo
    delete p.needsParent
  }

  const result = {
    handle: HANDLE,
    source: SOURCE,
    since: SINCE,
    collectedAt: new Date().toISOString(),
    posts: Object.values(posts)
      .filter((p) => SOURCE !== 'questions' || p.replyTo)
      .sort((a, b) => (a.date ?? a.id).localeCompare(b.date ?? b.id)),
  }
  window.__mentorSync = result
  const truncated = result.posts.filter((p) => p.truncated).length
  const noParent = SOURCE === 'replies' ? result.posts.filter((p) => !p.replyTo).length : 0
  console.log(
    `[mentor-sync] 完成（${SOURCE}）：${result.posts.length} 条` +
      (truncated ? `，${truncated} 条长帖未能补全，需要手动打开原帖` : '') +
      (noParent ? `，${noParent} 条回复没找到被回复的推文` : ''),
  )
  if (DOWNLOAD && result.posts.length) {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' }))
    a.download = `${HANDLE.toLowerCase()}-${SOURCE}-${result.collectedAt.slice(0, 10)}.json`
    a.click()
  }
  return result.posts.length
})()
