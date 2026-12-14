// 只使用社区可见消息的链接与文本指纹。浏览器按导师 skill 核对作者，不保存原文、用户名或登录信息。
export const communityRoutes = {
  principles: '交易理念', reflections: '交易随想', evolution: '交易体系演变',
  faq: '常见问题答疑', discussion: '社区精选答疑',
  concepts: '基础概念与定义', execution: '入场模型', risk: '风险与持仓管理', sessions: '品种与交易时段',
}
export type CommunityRoute = keyof typeof communityRoutes
type Channel = 'ideas' | 'musings' | 'about' | 'faq' | 'chat' | 'kit'
export interface CommunityConfig {
  server: string
  channels: Record<Channel, string>
  // 已核对的整条消息版本；大合集另按每组问答的指纹比较，避免重新排序导致重发。
  versions: Record<string, string>
  pairs: string[]
  answers: string[]
  chatThrough: string
}
export interface Evidence {
  fingerprint?: string
  part?: string
  size?: number
  prefix?: string
}
export interface Candidate extends Evidence {
  route: CommunityRoute
  author: 'Keyshotvv' | 'VVbot'
  url: string
  label: string
  fingerprint: string
  size: number
}

export function normalize(text: string) {
  return text.replace(/\(已编辑\)[\s\S]*/g, '').replace(/https?:\S+/g, '')
    .replace(/[^a-zA-Z0-9\u4e00-\u9fff]/g, '').toLowerCase()
}

// 与浏览器端一致。短指纹仅用于筛选可能重复的材料，不能单凭相似度断定是同一观点。
export function hash(text: string) {
  return [...text].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261).toString(36)
}

export function fingerprint(text: string): Evidence {
  const s = normalize(text)
  return { fingerprint: hash(s), size: s.length, prefix: s.length >= 26 ? hash(s.slice(0, 26)) : undefined }
}

export function communityKey(config: CommunityConfig | undefined, url: string, part?: string) {
  const m = /^https:\/\/discord\.com\/channels\/(\d+)\/(\d+)\/(\d+)$/.exec(url)
  if (!config || !m || m[1] !== config.server || !Object.values(config.channels).includes(m[2]) ||
      (part !== undefined && !/^[a-z0-9]{1,10}$/.test(part))) throw Error('仅接受已核对的六个导师社区频道的消息链接')
  return 'discord:' + m[3] + (part ? ':' + part : '')
}

export function communitySources(config: CommunityConfig, input: Candidate[]) {
  return input.map(({ route, author, url, label, fingerprint, size, prefix, part }) => {
    communityKey(config, url, part)
    const channel = url.split('/')[5]
    if (!Object.hasOwn(communityRoutes, route) || !['Keyshotvv', 'VVbot'].includes(author) ||
        (channel === config.channels.chat && author !== 'Keyshotvv') ||
        (channel === config.channels.faq && !part) ||
        typeof fingerprint !== 'string' || !/^[a-z0-9]{1,10}$/.test(fingerprint) ||
        (prefix !== undefined && !/^[a-z0-9]{1,10}$/.test(prefix)) ||
        !Number.isSafeInteger(size) || size < 1 || !/^\d{4}-\d{2}-\d{2}$/.test(label)) {
      throw Error('请核对社区作者、主题、日期及指纹：' + url)
    }
    return { route, url, label, fingerprint, size, prefix, part }
  })
}

type MatchEntry = Evidence & { route: string; topic?: string; message?: string; batch?: string }
export function duplicateHints(entries: Record<string, MatchEntry>, config?: CommunityConfig) {
  const exact = new Map<string, string[]>()
  const starts = new Map<string, string[]>()
  const hints: Record<string, string[]> = {}
  function add(map: Map<string, string[]>, value: string, key: string) {
    if (!map.has(value)) map.set(value, [])
    map.get(value)!.push(key)
  }
  for (const [key, e] of Object.entries(entries)) {
    if (e.fingerprint && ((e.size ?? 0) >= 10 || key.startsWith('discord:'))) add(exact, e.fingerprint, key)
    if (e.prefix) add(starts, e.prefix, key)
  }
  for (const [key, e] of Object.entries(entries)) {
    if (e.topic || !e.fingerprint) continue
    const hits = new Set([...(exact.get(e.fingerprint) ?? []), ...(starts.get(e.prefix ?? '') ?? [])])
    hits.delete(key)
    const matches = [...hits].map(k => k + (entries[k].topic === '-' ? '（仅索引）' :
      entries[k].message ? '（已发布）' : '（待核对）'))
    if (e.part && config?.pairs.includes(e.part)) matches.push('社区问答已核对')
    if (key.startsWith('discord:') && e.part && config?.versions[key.split(':')[1]]) {
      matches.push('已有社区消息，核对新增片段或修订内容')
    }
    if ((e.size ?? 0) >= 10 && config?.answers.includes(e.fingerprint)) matches.push('社区周末答疑存在同文')
    if (matches.length) hints[key] = matches
  }
  return hints
}
