// 每个 worker 持有一个 Demo 会话，退出时一并释放 SDK 的定时器、连接和 Cookie。
import { readFile } from 'node:fs/promises'
import { parseEnv } from 'node:util'
import { parentPort } from 'node:worker_threads'
import { loadSdk } from './transport.mjs'

class FeedError extends Error {}

async function credentials() {
  const file = new URL('../../.env.local', import.meta.url)
  const content = await readFile(file, 'utf8').catch(e => {
    if (e.code === 'ENOENT') return ''
    throw new FeedError('读取 .env.local 失败')
  })
  const lines = content.split(/\r?\n/).filter(line => /^\s*(?:export\s+)?FXCM_DEMO_(USERNAME|PASSWORD)\s*=/.test(line))
  const { FXCM_DEMO_USERNAME, FXCM_DEMO_PASSWORD } = parseEnv(lines.join('\n'))
  if (!FXCM_DEMO_USERNAME || !FXCM_DEMO_PASSWORD) throw new FeedError('请在 .env.local 配置 FXCM_DEMO_USERNAME 和 FXCM_DEMO_PASSWORD')
  return [FXCM_DEMO_USERNAME, FXCM_DEMO_PASSWORD]
}

function refresh(manager) {
  if (manager.getState().isLoaded()) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const listener = { onStateChange(state) {
      if (!state.isLoaded() && !state.hasError()) return
      manager.unsubscribeStateChange(listener)
      if (state.isLoaded()) resolve()
      else reject(new FeedError('FXCM 行情管理器载入失败'))
    } }
    manager.subscribeStateChange(listener)
    manager.refresh()
  })
}

async function start() {
  const [user, password] = await credentials()
  const sdk = await loadSdk().catch(e => {
    throw new FeedError(e.message.startsWith('缺少 FXCM SDK') || e.message.startsWith('FXCM SDK 校验失败') ? e.message : 'FXCM SDK 载入失败')
  })
  const session = sdk.FXConnectLiteSessionFactory.create('TradingJournalMarketWatch')
  let connected = false
  await new Promise((resolve, reject) => {
    session.subscribeConnectionStatusChange({ onConnectionStatusChange(state) {
      if (state.isConnected()) { connected = true; resolve() }
      else if (state.isDisconnected()) {
        if (connected) parentPort.postMessage({ fatal: 'FXCM Demo 已断开' })
        else if (state.hasError()) reject(new FeedError('FXCM Demo 连接失败'))
      }
    } })
    session.login(user, password, 'https://www.fxcorporate.com/Hosts.jsp', 'Demo', {
      onLoginError() { reject(new FeedError('FXCM Demo 登录失败，请检查本机配置')) },
    })
  })
  const instruments = session.getInstrumentsManager()
  const offers = session.getOffersManager()
  await refresh(instruments)
  await refresh(offers)

  async function bars(symbol, minutes, from, to, count = -1) {
    if (!instruments.getInstrumentDescriptorBySymbol(symbol)) throw new FeedError(`FXCM Demo 没有品种 ${symbol}`)
    const timeframe = sdk.Timeframe.create(sdk.TimeframeUnit.Minute, minutes)
    const data = await new Promise((resolve, reject) => {
      session.getPriceHistoryManager().getPrices(symbol, timeframe, new Date(from), new Date(to), count, {
        onSuccess: resolve,
        onError() { reject(new FeedError(`${symbol} 的 FXCM 历史行情请求失败`)) },
        onCancel() { reject(new FeedError('FXCM 历史行情请求已取消')) },
      })
    })
    const rows = new Map()
    for (let i = 0; i < data.getCount(); i++) {
      const t = data.getDate(i).getTime()
      if (t < from || t > to) continue
      const row = { t, open: data.getBidOpen(i), high: data.getBidHigh(i), low: data.getBidLow(i), close: data.getBidClose(i) }
      if (!Object.values(row).every(Number.isFinite)) throw new FeedError(`${symbol} 的 FXCM K 线数值无效`)
      rows.set(t, row)
    }
    return [...rows.values()].sort((a, b) => a.t - b.t)
  }

  async function quote(symbol) {
    const descriptor = instruments.getInstrumentDescriptorBySymbol(symbol)
    const offer = descriptor && offers.getOfferById(descriptor.getOfferId())
    let price = offer?.getBid()
    let at = offer?.getTime()?.getTime()
    let basis = 'Bid'
    if (!Number.isFinite(price) || price === 0 || !Number.isFinite(at)) {
      const end = Math.floor(Date.now() / 60000) * 60000 - 1
      const last = (await bars(symbol, 1, end - 7 * 864e5, end, 1)).at(-1)
      if (!last) throw new FeedError(`${symbol} 近七天没有 FXCM 报价`)
      price = last.close
      at = last.t
      basis = '1m Bid'
    }
    const digits = instruments.getInstrumentBySymbol(symbol)?.getDigits()
    return { price, at, basis, digits }
  }

  parentPort.on('message', async ({ id, action, symbol, from, to }) => {
    try {
      let value
      if (action === 'bars') value = await bars(symbol, 15, from, to)
      else if (action === 'quote') value = await quote(symbol)
      else if (action === 'logout') session.logout()
      else if (action !== 'ready') throw new FeedError('未知行情请求')
      parentPort.postMessage({ id, value })
    } catch (e) {
      parentPort.postMessage({ id, error: e instanceof FeedError ? e.message : 'FXCM 行情请求失败' })
    }
  })
}

start().catch(e => parentPort.postMessage({ fatal: e instanceof FeedError ? e.message : 'FXCM 初始化失败' }))
