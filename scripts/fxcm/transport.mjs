// FCLite 的独立 JS 构建使用 XMLHttpRequest。Node 以 fetch 和仅在本会话内有效的 Cookie 实现它。
import vm from 'node:vm'
import { readSdk } from './sdk-file.mjs'

export async function loadSdk() {
  const source = await readSdk()
  const jar = new Map()
  class NodeXHR {
    open(method, url) {
      this.method = method
      this.url = new URL(url)
      if (!/(^|\.)(fxcorporate\.com|fxcm\.com)$/.test(this.url.hostname)) throw new Error('未知 FXCM 服务域名')
      this.url.protocol = 'https:'
      this.headers = new Headers()
      this.controller = new AbortController()
    }
    setRequestHeader(name, value) { this.headers.set(name, value) }
    abort() { this.controller.abort() }
    async send(body) {
      try {
        const host = this.url.host
        if (!jar.has(host)) jar.set(host, new Map())
        const cookies = jar.get(host)
        if (cookies.size) this.headers.set('cookie', [...cookies].map(([k, v]) => k + '=' + v).join('; '))
        const res = await fetch(this.url, {
          method: this.method, headers: this.headers, body: body ?? undefined, redirect: 'error',
          signal: AbortSignal.any([this.controller.signal, AbortSignal.timeout(20000)]),
        })
        for (const line of res.headers.getSetCookie()) {
          const item = line.split(';')[0]
          const sep = item.indexOf('=')
          if (sep > 0) cookies.set(item.slice(0, sep), item.slice(sep + 1))
        }
        this.responseText = await res.text()
        this.status = res.status
        this.statusText = res.statusText
        this.readyState = 4
      } catch {
        if (this.controller.signal.aborted) return
        this.status = 0
        this.statusText = 'Transport error'
        this.onerror?.()
        return
      }
      this.onreadystatechange?.()
    }
  }

  const context = vm.createContext({
    console: new Proxy({}, { get: () => () => {} }), XMLHttpRequest: NodeXHR, WebSocket,
    Date, crypto: globalThis.crypto, btoa, atob, setTimeout, clearTimeout, setInterval, clearInterval,
    Uint8Array, ArrayBuffer, DataView, TextDecoder, TextEncoder, URL, URLSearchParams,
  })
  // 只调整最后的导出目标，保留 SDK 在无浏览器环境下使用内置 XML 解析器的分支。
  vm.runInContext(source.replace('window.FXConnectLite=r})()', 'globalThis.FXConnectLite=r})()'), context)
  return context.FXConnectLite
}
