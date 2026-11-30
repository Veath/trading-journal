export interface WatchSymbol {
  symbol: string
  note: string
  fxcm?: string // FXCM Demo API 的原始代码
  digits?: number // 行情表显示的小数位数
}

// 行情源、分类和标的均按这里的顺序展示。
export const WATCH_GROUPS: Record<'FXCM Demo' | 'Binance USDT 永续' | 'TradingView', Record<string, WatchSymbol[]>> = {
  'FXCM Demo': {
    股指: [
      { symbol: 'FX:NAS100', fxcm: 'NAS100', note: '纳指' },
      { symbol: 'FX:SPX500', fxcm: 'SPX500', note: '标普' },
      { symbol: 'FX:JPN225', fxcm: 'JPN225', note: '日经' },
      { symbol: 'FX:GER30', fxcm: 'GER30', note: '德指' },
    ],
    贵金属: [{ symbol: 'FX:XAUUSD', fxcm: 'XAU/USD', note: '现货金' }],
    能源: [{ symbol: 'FX:USOIL', fxcm: 'USOil', note: 'WTI' }],
    美元直盘: [
      { symbol: 'FX:EURUSD', fxcm: 'EUR/USD', note: '欧美' },
      { symbol: 'FX:GBPUSD', fxcm: 'GBP/USD', note: '镑美' },
      { symbol: 'FX:AUDUSD', fxcm: 'AUD/USD', note: '澳美' },
      { symbol: 'FX:NZDUSD', fxcm: 'NZD/USD', note: '纽美' },
      { symbol: 'FX:USDCAD', fxcm: 'USD/CAD', note: '美加' },
      { symbol: 'FX:USDCHF', fxcm: 'USD/CHF', note: '美瑞' },
      { symbol: 'FX:USDJPY', fxcm: 'USD/JPY', note: '美日' },
    ],
    交叉盘: [
      { symbol: 'FX:AUDJPY', fxcm: 'AUD/JPY', note: '澳日' },
      { symbol: 'FX:GBPJPY', fxcm: 'GBP/JPY', note: '镑日' },
    ],
  },
  'Binance USDT 永续': {
    'ETF': [
      { symbol: 'QQQUSDT', note: '≈NQ' },
      { symbol: 'SPYUSDT', note: '≈ES' },
      { symbol: 'EWJUSDT', note: '≈日经·量小' },
    ],
    贵金属: [
      { symbol: 'XAUUSDT', note: '黄金' },
      { symbol: 'XAGUSDT', note: '白银' },
    ],
    能源: [{ symbol: 'CLUSDT', note: '原油' }],
    加密货币: [{ symbol: 'BTCUSDT', note: '比特币' }],
  },
  TradingView: {
    货币指数: [{ symbol: 'TVC:DXY', note: '美元指数', digits: 3 }],
    波动率: [{ symbol: 'CBOE:VIX', note: '恐慌指数·延迟15分', digits: 2 }],
  },
}

export const WATCHLIST = Object.values(WATCH_GROUPS).flatMap(categories => Object.values(categories).flat())

/** Agent偏见可以写 TradingView 代码、简写或 FXCM 的原始代码。 */
export function resolveSymbol(input: string): WatchSymbol {
  const symbol = input.trim().toUpperCase()
  const bare = symbol.replace(/^(?:FX|FXCM):/, '').replace('/', '')
  const found = WATCHLIST.find(w =>
    w.symbol === symbol || w.symbol.endsWith(':' + symbol) || (w.fxcm && w.symbol === 'FX:' + bare))
  if (found) return found
  return { symbol, note: '' }
}
