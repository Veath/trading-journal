import { useEffect, useState } from 'react'

const scrollMemory = new Map<string, number>()

const readHash = () => window.location.hash.replace(/^#\/?/, '')
const parseRoute = (raw: string) => raw.split('/').filter(Boolean).map(decodeURIComponent)

/** 极简 hash 路由：#/trades/xxx → ['trades', 'xxx']；从详情返回列表时自动恢复滚动位置 */
export function useRoute(): string[] {
  const [route, setRoute] = useState(() => parseRoute(readHash()))

  useEffect(() => {
    let currentKey = readHash()
    let raf = 0
    const recordScroll = () => {
      raf = 0
      scrollMemory.set(currentKey, window.scrollY)
    }
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(recordScroll)
    }
    const onChange = () => {
      scrollMemory.set(currentKey, window.scrollY)
      const prevParts = parseRoute(currentKey)
      const nextKey = readHash()
      const nextParts = parseRoute(nextKey)
      currentKey = nextKey
      setRoute(nextParts)

      // 从子页面回到对应列表页时恢复之前的阅读位置，避免从第 40 笔交易返回后滚回顶部
      const returningToList =
        prevParts.length >= 2 && nextParts.length === 1 && prevParts[0] === nextParts[0]
      const savedY = returningToList ? scrollMemory.get(nextKey) : undefined
      requestAnimationFrame(() => {
        window.scrollTo(0, savedY ?? 0)
      })
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('hashchange', onChange)
    return () => {
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('hashchange', onChange)
      if (raf) cancelAnimationFrame(raf)
    }
  }, [])

  return route
}

export const href = (...parts: string[]) => `#/${parts.map(encodeURIComponent).join('/')}`
