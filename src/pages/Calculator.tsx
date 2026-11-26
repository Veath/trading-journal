import { useEffect, useMemo, useRef, useState } from 'react'
import {
  calculatePosition,
  CONTRACT_SIZE_PRESETS,
  formatLot,
  formatPrice,
  inferPriceDecimals,
  type QuoteMode,
  type RiskMode,
  type StopMode,
} from '../lib/calc'
import Segmented from '../components/Segmented'
import Collapse from '../components/Collapse'
import { showToast } from '../components/Toast'

const STORAGE_KEY = 'tj-calc-v2'
const SESSION_PRICES_KEY = 'tj-calc-prices-v1'

const QUICK_RISK_USD = [25, 50, 100, 200, 500]
const QUICK_RISK_PCT = [0.5, 1, 1.5, 2]
const QUICK_LEVERAGE = [100, 200, 500, 1000, 2000]

const QUOTE_MODE_LABELS: Record<QuoteMode, string> = {
  USD: 'USD 计价',
  USD_BASE: 'USD 基础货币（如 USDJPY）',
  QUOTE_FX: '非 USD 计价（如日元/欧元）',
}

interface PersistedState {
  contractSize: string
  minLot: string
  lotStep: string
  quoteMode: QuoteMode
  quotePerUsd: string
  centAccount: boolean
  riskMode: RiskMode
  riskUsd: string
  balanceUsd: string
  riskPct: string
  stopMode: StopMode
  leverage: string
}

interface SessionPrices {
  entryStr: string
  stopStr: string
  targetStr: string
  distStr: string
}

const DEFAULT_STATE: PersistedState = {
  contractSize: '100',
  minLot: '0.01',
  lotStep: '0.01',
  quoteMode: 'USD',
  quotePerUsd: '155',
  centAccount: false,
  riskMode: 'usd',
  riskUsd: '100',
  balanceUsd: '5000',
  riskPct: '1',
  stopMode: 'price',
  leverage: '200',
}

function loadState(): PersistedState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_STATE
    const parsed = JSON.parse(raw) as Partial<PersistedState>
    return { ...DEFAULT_STATE, ...parsed }
  } catch {
    return DEFAULT_STATE
  }
}

function loadSessionPrices(): SessionPrices {
  try {
    const raw = window.sessionStorage.getItem(SESSION_PRICES_KEY)
    if (!raw) return { entryStr: '', stopStr: '', targetStr: '', distStr: '' }
    const parsed = JSON.parse(raw) as Partial<SessionPrices>
    return {
      entryStr: parsed.entryStr ?? '',
      stopStr: parsed.stopStr ?? '',
      targetStr: parsed.targetStr ?? '',
      distStr: parsed.distStr ?? '',
    }
  } catch {
    return { entryStr: '', stopStr: '', targetStr: '', distStr: '' }
  }
}

function parseNum(s: string): number | null {
  const cleaned = s.replace(/,/g, '').trim()
  if (!cleaned) return null
  const n = Number(cleaned)
  return Number.isFinite(n) ? n : null
}

function fmtUsd(x: number | null | undefined, signed = false): string {
  if (x == null || !Number.isFinite(x)) return '—'
  const abs = Math.abs(x).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  if (!signed) return `$${abs}`
  if (x > 0) return `+$${abs}`
  if (x < 0) return `-$${abs}`
  return `$${abs}`
}

function fmtCompactQty(qty: number | null | undefined): string {
  if (qty == null || !Number.isFinite(qty)) return '—'
  if (qty === 0) return '0'
  if (Math.abs(qty) >= 100) return qty.toLocaleString('en-US', { maximumFractionDigits: 2 })
  if (Math.abs(qty) >= 1) return qty.toLocaleString('en-US', { maximumFractionDigits: 3 })
  return qty.toLocaleString('en-US', { maximumFractionDigits: 4 })
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // 局域网 HTTP 等环境下退回 execCommand
  }
  try {
    const el = document.createElement('textarea')
    el.value = text
    el.setAttribute('readonly', '')
    el.style.position = 'fixed'
    el.style.opacity = '0'
    document.body.appendChild(el)
    el.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(el)
    return ok
  } catch {
    return false
  }
}

export default function Calculator() {
  const [saved, setSaved] = useState<PersistedState>(loadState)
  const initialPrices = useMemo(loadSessionPrices, [])
  const [entryStr, setEntryStr] = useState(initialPrices.entryStr)
  const [stopStr, setStopStr] = useState(initialPrices.stopStr)
  const [targetStr, setTargetStr] = useState(initialPrices.targetStr)
  const [distStr, setDistStr] = useState(initialPrices.distStr)
  const [showAdvanced, setShowAdvanced] = useState(false)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const [swapSpin, setSwapSpin] = useState(0)
  const [lotPulse, setLotPulse] = useState(false)
  const prevLotRef = useRef<string | null>(null)
  const copyTimerRef = useRef<number | undefined>(undefined)

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(saved))
    } catch {
      // 隐私模式或空间满时静默忽略
    }
  }, [saved])

  // 切去查笔记或行情图再回来，价位不丢失（不打断人手上的事）
  useEffect(() => {
    try {
      window.sessionStorage.setItem(
        SESSION_PRICES_KEY,
        JSON.stringify({ entryStr, stopStr, targetStr, distStr }),
      )
    } catch {
      // ignore
    }
  }, [entryStr, stopStr, targetStr, distStr])

  useEffect(() => () => window.clearTimeout(copyTimerRef.current), [])

  const patch = (next: Partial<PersistedState>) => setSaved((prev) => ({ ...prev, ...next }))

  const contractSizeNum = parseNum(saved.contractSize) ?? 0
  const minLotNum = parseNum(saved.minLot) ?? 0.01
  const lotStepNum = parseNum(saved.lotStep) ?? 0.01
  const entryNum = parseNum(entryStr)
  const stopNum = parseNum(stopStr)
  const targetNum = parseNum(targetStr)
  const distNum = parseNum(distStr)

  const priceDecimals = useMemo(
    () => inferPriceDecimals(entryStr, stopStr, targetStr, distStr),
    [entryStr, stopStr, targetStr, distStr],
  )

  const result = useMemo(
    () =>
      calculatePosition({
        contractSize: contractSizeNum,
        minLot: minLotNum,
        lotStep: lotStepNum,
        quoteMode: saved.quoteMode,
        centAccount: saved.centAccount,
        riskMode: saved.riskMode,
        riskUsd: parseNum(saved.riskUsd),
        balanceUsd: parseNum(saved.balanceUsd),
        riskPct: parseNum(saved.riskPct),
        stopMode: saved.stopMode,
        entry: entryNum,
        stop: stopNum,
        stopDistanceInput: distNum,
        target: targetNum,
        leverage: parseNum(saved.leverage),
        quotePerUsd: parseNum(saved.quotePerUsd),
      }),
    [contractSizeNum, minLotNum, lotStepNum, saved, entryNum, stopNum, distNum, targetNum],
  )

  const recLotText = result.valid && !result.belowMinLot ? formatLot(result.recommendedLot, lotStepNum) : null
  const ceilLotText = result.valid ? formatLot(result.lotCeil, lotStepNum) : null
  const lotUnit = saved.centAccount ? '美分手' : 'Lot'

  // 主手数变化时轻微高亮回应，帮助视线快速捕捉变化
  useEffect(() => {
    if (recLotText && prevLotRef.current != null && prevLotRef.current !== recLotText) {
      setLotPulse(true)
      const t = window.setTimeout(() => setLotPulse(false), 260)
      prevLotRef.current = recLotText
      return () => window.clearTimeout(t)
    }
    prevLotRef.current = recLotText
  }, [recLotText])

  const triggerCopy = async (key: string, value: string, toastLabel?: string) => {
    const ok = await copyText(value)
    if (!ok) return
    setCopiedKey(key)
    window.clearTimeout(copyTimerRef.current)
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedKey((curr) => (curr === key ? null : curr))
    }, 1500)
    if (toastLabel) {
      showToast({ message: `已复制 ${toastLabel}：${value}`, tone: 'pos' })
    }
  }

  const fillTargetByR = (r: number) => {
    if (entryNum == null || stopNum == null || entryNum === stopNum) return
    const dist = Math.abs(entryNum - stopNum)
    const sign = entryNum > stopNum ? 1 : -1
    const price = entryNum + sign * dist * r
    if (price > 0) setTargetStr(formatPrice(price, priceDecimals))
  }

  const swapEntryStop = () => {
    setSwapSpin((n) => n + 1)
    setEntryStr(stopStr)
    setStopStr(entryStr)
  }

  // 会丢东西的难误碰 / 再按能收回：清空价位后立刻提供 5 秒内一键撤销
  const clearPrices = () => {
    const backup = { entryStr, stopStr, targetStr, distStr }
    setEntryStr('')
    setStopStr('')
    setTargetStr('')
    setDistStr('')
    showToast({
      message: '已清空当前价位',
      actionLabel: '撤销',
      onAction: () => {
        setEntryStr(backup.entryStr)
        setStopStr(backup.stopStr)
        setTargetStr(backup.targetStr)
        setDistStr(backup.distStr)
      },
      durationMs: 5000,
    })
  }

  const needsQuoteRate =
    saved.quoteMode === 'QUOTE_FX' || (saved.quoteMode === 'USD_BASE' && saved.stopMode === 'distance')

  const effectiveBalance = parseNum(saved.balanceUsd)
  const effectiveRiskPct = parseNum(saved.riskPct)
  const pctRiskPreview =
    saved.riskMode === 'pct' && effectiveBalance != null && effectiveRiskPct != null
      ? (effectiveBalance * effectiveRiskPct) / 100
      : null

  const hasNonDefaultAdvanced =
    saved.centAccount || saved.quoteMode !== 'USD' || saved.minLot !== '0.01' || saved.lotStep !== '0.01'

  return (
    <div className="stack">
      <header className="page-head">
        <div>
          <p className="eyebrow">
            <b>Position Sizing</b> / Exness · MT5 · 以损定仓
          </p>
          <h1 className="display">
            以损定仓，<em>快算手数。</em>
          </h1>
        </div>
        <p className="sub">不限品种：按最大亏损、止损价位与 MT5「合约大小」直接算出下单 Lot，并换算为币安视角的数量与名义仓位。</p>
      </header>

      <div className="calc-grid">
        {/* 左侧：输入区 */}
        <section className="card calc-inputs">
          {/* 01 风险预算 */}
          <div className="calc-section">
            <div className="calc-section-head">
              <p className="eyebrow">
                <b>01</b> / 风险预算 (1R)
              </p>
              <Segmented
                label="风险输入方式"
                variant="pill"
                value={saved.riskMode}
                options={[
                  { value: 'usd', label: '固定金额 $' },
                  { value: 'pct', label: '账户比例 %' },
                ]}
                onChange={(riskMode) => patch({ riskMode })}
              />
            </div>

            <div key={saved.riskMode} className="calc-fields-stack mode-swap">
              {saved.riskMode === 'usd' ? (
                <>
                  <div className="calc-inline-2">
                    <label className="calc-field">
                      <span className="calc-field-label">单笔最大亏损 ($)</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        placeholder="例如 100"
                        value={saved.riskUsd}
                        onChange={(e) => patch({ riskUsd: e.target.value })}
                      />
                    </label>
                    <label className="calc-field">
                      <span className="calc-field-label">账户余额 ($, 可选)</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        placeholder="用于算风控占比"
                        value={saved.balanceUsd}
                        onChange={(e) => patch({ balanceUsd: e.target.value })}
                      />
                    </label>
                  </div>
                  <div className="calc-chips">
                    {QUICK_RISK_USD.map((v) => (
                      <button
                        key={v}
                        type="button"
                        className={`calc-chip ${saved.riskUsd === String(v) ? 'on' : ''}`}
                        onClick={() => patch({ riskUsd: String(v) })}
                      >
                        ${v}
                      </button>
                    ))}
                  </div>
                </>
              ) : (
                <>
                  <div className="calc-inline-2">
                    <label className="calc-field">
                      <span className="calc-field-label">账户余额 ($)</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        placeholder="例如 5000"
                        value={saved.balanceUsd}
                        onChange={(e) => patch({ balanceUsd: e.target.value })}
                      />
                    </label>
                    <label className="calc-field">
                      <div className="calc-field-top">
                        <span className="calc-field-label">单笔风险 (%)</span>
                        {pctRiskPreview != null && <span className="calc-inline-hint">= {fmtUsd(pctRiskPreview)}</span>}
                      </div>
                      <input
                        type="text"
                        inputMode="decimal"
                        placeholder="例如 1"
                        value={saved.riskPct}
                        onChange={(e) => patch({ riskPct: e.target.value })}
                      />
                    </label>
                  </div>
                  <div className="calc-chips">
                    {QUICK_RISK_PCT.map((v) => (
                      <button
                        key={v}
                        type="button"
                        className={`calc-chip ${saved.riskPct === String(v) ? 'on' : ''}`}
                        onClick={() => patch({ riskPct: String(v) })}
                      >
                        {v}%
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>

          {/* 02 价位与止损 */}
          <div className="calc-section">
            <div className="calc-section-head">
              <p className="eyebrow">
                <b>02</b> / 价位与止损
              </p>
              <Segmented
                label="止损输入方式"
                variant="pill"
                value={saved.stopMode}
                options={[
                  { value: 'price', label: '入场 / 止损价' },
                  { value: 'distance', label: '按止损价差' },
                ]}
                onChange={(stopMode) => patch({ stopMode })}
              />
            </div>

            <div key={saved.stopMode} className="calc-fields-stack mode-swap">
              {saved.stopMode === 'price' ? (
                <>
                  <div className="calc-inline-2">
                    <label className="calc-field">
                      <div className="calc-field-top">
                        <span className="calc-field-label">入场价 Entry</span>
                        {(entryStr || stopStr || targetStr) && (
                          <button type="button" className="calc-link-btn" onClick={clearPrices}>
                            清空
                          </button>
                        )}
                      </div>
                      <input
                        type="text"
                        inputMode="decimal"
                        placeholder="MT5 入场价"
                        value={entryStr}
                        onChange={(e) => setEntryStr(e.target.value)}
                      />
                    </label>

                    <label className="calc-field">
                      <div className="calc-field-top">
                        <span className="calc-field-label">止损价 Stop Loss</span>
                        {(entryStr || stopStr) && (
                          <button type="button" className="calc-link-btn swap-btn" onClick={swapEntryStop} title="互换入场价与止损价">
                            <span
                              className="swap-icon"
                              aria-hidden="true"
                              style={{ transform: `rotate(${swapSpin * 180}deg)` }}
                            >
                              ⇅
                            </span>
                            互换
                          </button>
                        )}
                      </div>
                      <input
                        type="text"
                        inputMode="decimal"
                        placeholder="止损价位"
                        value={stopStr}
                        onChange={(e) => setStopStr(e.target.value)}
                      />
                    </label>
                  </div>

                  <div className="calc-field">
                    <div className="calc-field-top">
                      <span className="calc-field-label">目标价 Target（可选）</span>
                      <div className="calc-r-quick">
                        {[1.5, 2, 3].map((r) => {
                          const isCurrent = result.plannedRR != null && Math.abs(result.plannedRR - r) < 0.02
                          return (
                            <button
                              key={r}
                              type="button"
                              className={`calc-chip sm ${isCurrent ? 'on' : ''}`}
                              disabled={entryNum == null || stopNum == null || entryNum === stopNum}
                              onClick={() => fillTargetByR(r)}
                            >
                              +{r}R
                            </button>
                          )
                        })}
                      </div>
                    </div>
                    <input
                      type="text"
                      inputMode="decimal"
                      placeholder="选填，计算计划 R:R 与预期盈利"
                      value={targetStr}
                      onChange={(e) => setTargetStr(e.target.value)}
                    />
                    {result.targetInvalid && (
                      <p className="calc-field-err">
                        目标价方向与当前{result.direction === 'long' ? '做多' : '做空'}相反，请检查价格
                      </p>
                    )}
                  </div>
                </>
              ) : (
                <div className="calc-inline-2">
                  <label className="calc-field">
                    <div className="calc-field-top">
                      <span className="calc-field-label">止损价差（价格单位）</span>
                      {(distStr || entryStr) && (
                        <button type="button" className="calc-link-btn" onClick={clearPrices}>
                          清空
                        </button>
                      )}
                    </div>
                    <input
                      type="text"
                      inputMode="decimal"
                      placeholder="如黄金 15 / 外汇 0.0020"
                      value={distStr}
                      onChange={(e) => setDistStr(e.target.value)}
                    />
                  </label>
                  <label className="calc-field">
                    <span className="calc-field-label">参考入场价（可选）</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      placeholder="用于算仓位价值与保证金"
                      value={entryStr}
                      onChange={(e) => setEntryStr(e.target.value)}
                    />
                  </label>
                </div>
              )}
            </div>
          </div>

          {/* 03 MT5 合约参数 */}
          <div className="calc-section">
            <div className="calc-section-head">
              <p className="eyebrow">
                <b>03</b> / MT5 合约大小
              </p>
              <button
                type="button"
                className={`calc-link-btn disclosure-btn ${showAdvanced ? 'is-open' : ''}`}
                aria-expanded={showAdvanced}
                onClick={() => setShowAdvanced((v) => !v)}
              >
                <span>{showAdvanced ? '收起进阶参数' : '进阶参数'}</span>
                <svg className="disclosure-chevron" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                  <path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            </div>

            <div className="calc-fields-stack">
              <label className="calc-field">
                <div className="calc-field-top">
                  <span className="calc-field-label">合约大小 Contract Size（1 标准手 = ?）</span>
                  <span className="muted num-v">
                    1 {lotUnit} = {fmtCompactQty(result.effectiveContractSize)}
                  </span>
                </div>
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder="看 MT5 品种详情 → 合约大小"
                  value={saved.contractSize}
                  onChange={(e) => patch({ contractSize: e.target.value })}
                />
              </label>

              <div className="calc-size-grid" role="group" aria-label="常见合约大小快捷填入">
                {CONTRACT_SIZE_PRESETS.map((p) => (
                  <button
                    key={p.size}
                    type="button"
                    className={`calc-sym-btn ${contractSizeNum === p.size ? 'on' : ''}`}
                    onClick={() => patch({ contractSize: String(p.size) })}
                  >
                    <span className="calc-sym-code">{p.label}</span>
                    <span className="calc-sym-name">{p.hint}</span>
                  </button>
                ))}
              </div>

              <p className="calc-note">
                在 MT5 iOS 行情页点击任意品种 →「详情 / 规格」即可看到<b>合约大小</b>（Contract size），填到上方即可适用于 Exness 所有品种。
              </p>

              <Collapse open={needsQuoteRate}>
                <label className="calc-field">
                  <span className="calc-field-label">折算汇率（1 USD = ? 计价货币，如 USDJPY 填 155）</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    placeholder="例如 155"
                    value={saved.quotePerUsd}
                    onChange={(e) => patch({ quotePerUsd: e.target.value })}
                  />
                </label>
              </Collapse>

              {hasNonDefaultAdvanced && !showAdvanced && (
                <button
                  type="button"
                  className="calc-spec-bar"
                  onClick={() => setShowAdvanced(true)}
                  title="点击展开修改进阶参数"
                >
                  <div className="calc-spec-meta">
                    <span>最小 {minLotNum}</span>
                    <span>步长 {lotStepNum}</span>
                    {saved.quoteMode !== 'USD' && <span className="calc-badge-gold">{QUOTE_MODE_LABELS[saved.quoteMode]}</span>}
                    {saved.centAccount && <span className="calc-badge-gold">美分 ÷100</span>}
                  </div>
                  <span className="muted">修改 ▾</span>
                </button>
              )}

              <Collapse open={showAdvanced}>
                <div className="calc-spec-drawer">
                  <div className="calc-spec-row">
                    <span className="calc-field-label">账户类型</span>
                    <Segmented
                      label="Exness 账户类型"
                      variant="pill"
                      value={saved.centAccount ? 'cent' : 'std'}
                      options={[
                        { value: 'std', label: '标准 / Pro / Raw' },
                        { value: 'cent', label: '美分 Cent (÷100)' },
                      ]}
                      onChange={(v) => patch({ centAccount: v === 'cent' })}
                    />
                  </div>

                  <div className="calc-inline-2">
                    <label className="calc-field">
                      <span className="calc-field-label">最小手数 Min Lot</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={saved.minLot}
                        onChange={(e) => patch({ minLot: e.target.value })}
                      />
                    </label>
                    <label className="calc-field">
                      <span className="calc-field-label">手数步长 Lot Step</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={saved.lotStep}
                        onChange={(e) => patch({ lotStep: e.target.value })}
                      />
                    </label>
                  </div>

                  <div className="calc-field">
                    <span className="calc-field-label">计价方式（默认 USD 计价，非美元结汇品种才需切换）</span>
                    <Segmented
                      label="计价方式"
                      variant="pill"
                      value={saved.quoteMode}
                      options={[
                        { value: 'USD', label: 'USD 计价' },
                        { value: 'USD_BASE', label: 'USD 基础货币' },
                        { value: 'QUOTE_FX', label: '非 USD 计价' },
                      ]}
                      onChange={(quoteMode) => patch({ quoteMode })}
                    />
                  </div>

                  <div className="calc-field">
                    <div className="calc-field-top">
                      <span className="calc-field-label">杠杆（仅用于估算保证金）</span>
                      <span className="muted num-v">1:{saved.leverage || '—'}</span>
                    </div>
                    <div className="calc-chips">
                      {QUICK_LEVERAGE.map((lv) => (
                        <button
                          key={lv}
                          type="button"
                          className={`calc-chip ${saved.leverage === String(lv) ? 'on' : ''}`}
                          onClick={() => patch({ leverage: String(lv) })}
                        >
                          1:{lv}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </Collapse>
            </div>
          </div>
        </section>

        {/* 右侧：计算结果区 */}
        <section className="card calc-result" aria-live="polite">
          <div className="calc-res-head">
            <div>
              <p className="eyebrow">
                <b>MT5 Order</b> / 1 {lotUnit} = {fmtCompactQty(result.effectiveContractSize)}
              </p>
              <div className="calc-res-tags">
                {result.direction && (
                  <span className={`dir ${result.direction}`}>{result.direction === 'long' ? '多 LONG' : '空 SHORT'}</span>
                )}
                {result.valid && result.stopDistance != null && (
                  <span className="calc-dist-pill">
                    止损价差 {formatPrice(result.stopDistance, priceDecimals)}
                    {result.stopDistancePct != null ? ` (${result.stopDistancePct.toFixed(2)}%)` : ''}
                  </span>
                )}
              </div>
            </div>
            {result.valid && result.rawLot != null && (
              <span className="calc-raw-lot" title="未按步长取整的精确理论手数">
                理论 {result.rawLot.toFixed(4)}
              </span>
            )}
          </div>

          {!result.valid ? (
            <div className="calc-placeholder">
              <div className="calc-big-lot muted">—</div>
              <p className="sub">{result.error ?? '输入风险预算、止损价位与合约大小即可实时算出 MT5 手数'}</p>
            </div>
          ) : (
            <div className="calc-ready">
              {/* 主手数显示 + 一键复制 */}
              <div className="calc-hero">
                <div className="calc-hero-num">
                  <span className={`calc-big-lot ${result.belowMinLot ? 'neg' : ''} ${lotPulse ? 'is-pulse' : ''}`}>
                    {result.belowMinLot ? formatLot(0, lotStepNum) : recLotText}
                  </span>
                  <span className="calc-big-unit">{lotUnit}</span>
                </div>
                {recLotText && (
                  <button
                    type="button"
                    className={`calc-copy-btn ${copiedKey === 'main' ? 'copied' : ''}`}
                    onClick={() => triggerCopy('main', recLotText)}
                  >
                    <span className="copy-icon-wrap" aria-hidden="true">
                      {copiedKey === 'main' ? (
                        <svg className="copy-check-svg" width="14" height="14" viewBox="0 0 14 14">
                          <path d="M2.5 7.4 5.6 10.4 11.5 3.8" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      ) : (
                        <svg width="14" height="14" viewBox="0 0 16 16">
                          <rect x="5" y="5" width="8" height="9" rx="1.2" fill="none" stroke="currentColor" strokeWidth="1.4" />
                          <path d="M11 5V3.2A1.2 1.2 0 0 0 9.8 2H3.2A1.2 1.2 0 0 0 2 3.2v6.6A1.2 1.2 0 0 0 3.2 11H5" fill="none" stroke="currentColor" strokeWidth="1.4" />
                        </svg>
                      )}
                    </span>
                    <span>{copiedKey === 'main' ? '已复制' : `复制 ${recLotText}`}</span>
                  </button>
                )}
              </div>

              {/* 低于最小手数警告 */}
              {result.belowMinLot && (
                <div className="calc-warn">
                  <b>低于最小下单量（{minLotNum} 手）</b>
                  <p>
                    按当前止损，理论仅需 <code>{result.rawLot?.toFixed(4)}</code> 手。若强行下最小手数{' '}
                    <code>{minLotNum}</code>，触发止损将亏损 <b className="neg">{fmtUsd(-(result.minLotRiskUsd ?? 0), true)}</b>
                    （超出目标风险{' '}
                    <b className="neg">
                      +{(((result.minLotRiskUsd ?? 0) - (result.targetRiskUsd ?? 1)) / (result.targetRiskUsd ?? 1) * 100).toFixed(0)}%
                    </b>
                    ）。建议收窄止损、提高风险预算，或改用美分账户。
                  </p>
                </div>
              )}

              {/* 保守（向下取整）vs 进取（向上取整）对照 */}
              <div className="calc-compare">
                <button
                  type="button"
                  className={`calc-cmp-box ${!result.belowMinLot ? 'primary' : ''} ${copiedKey === 'floor' ? 'is-copied' : ''}`}
                  disabled={!recLotText}
                  onClick={() => recLotText && triggerCopy('floor', recLotText, '保守手数')}
                >
                  <span className="calc-cmp-label">
                    向下取整 · 严控风险 {copiedKey === 'floor' && <em className="pos">已复制 ✓</em>}
                  </span>
                  <span className="calc-cmp-lot">
                    {formatLot(result.lotFloor, lotStepNum)} <small>{lotUnit}</small>
                  </span>
                  <span className="calc-cmp-risk">
                    实亏 <b className="neg">{fmtUsd(-(result.actualRiskFloorUsd ?? 0), true)}</b>
                    {result.riskDiffFloorPct != null && (
                      <span className="muted">
                        {' '}
                        ({result.riskDiffFloorPct >= 0 ? '+' : ''}
                        {result.riskDiffFloorPct.toFixed(1)}%)
                      </span>
                    )}
                  </span>
                </button>

                <button
                  type="button"
                  className={`calc-cmp-box ${copiedKey === 'ceil' ? 'is-copied' : ''}`}
                  disabled={!ceilLotText}
                  onClick={() => ceilLotText && triggerCopy('ceil', ceilLotText, '进取手数')}
                >
                  <span className="calc-cmp-label">
                    {result.belowMinLot ? '最小手数参考' : '向上取整 · 进取对照'}{' '}
                    {copiedKey === 'ceil' && <em className="pos">已复制 ✓</em>}
                  </span>
                  <span className="calc-cmp-lot">
                    {ceilLotText} <small>{lotUnit}</small>
                  </span>
                  <span className="calc-cmp-risk">
                    实亏 <b className="neg">{fmtUsd(-(result.actualRiskCeilUsd ?? 0), true)}</b>
                    {result.riskDiffCeilPct != null && (
                      <span className="muted">
                        {' '}
                        ({result.riskDiffCeilPct >= 0 ? '+' : ''}
                        {result.riskDiffCeilPct.toFixed(1)}%)
                      </span>
                    )}
                  </span>
                </button>
              </div>

              {/* 币安视角对照 KPI */}
              <div className="calc-bridge">
                <p className="eyebrow">
                  <b>Binance View</b> / 币安合约视角换算
                </p>
                <div className="kpis compact">
                  <div className="kpi">
                    <div className="kpi-label">等价持仓数量</div>
                    <div className="kpi-value">{fmtCompactQty(result.qtyFloor)}</div>
                    <div className="kpi-hint">= 手数 × 合约大小 {fmtCompactQty(result.effectiveContractSize)}</div>
                  </div>
                  <div className="kpi">
                    <div className="kpi-label">实际止损金额</div>
                    <div className="kpi-value neg">
                      {result.belowMinLot ? '—' : fmtUsd(-(result.actualRiskFloorUsd ?? 0), true)}
                    </div>
                    <div className="kpi-hint">
                      {result.actualRiskFloorPct != null
                        ? `占账户 ${result.actualRiskFloorPct.toFixed(2)}%`
                        : `目标 ${fmtUsd(-(result.targetRiskUsd ?? 0), true)}`}
                    </div>
                  </div>
                  <div className="kpi">
                    <div className="kpi-label">名义仓位价值</div>
                    <div className="kpi-value">{result.notionalUsd != null ? fmtUsd(result.notionalUsd) : '—'}</div>
                    <div className="kpi-hint">{result.notionalUsd != null ? '等价币安开仓价值' : '填入入场价后显示'}</div>
                  </div>
                  <div className="kpi">
                    <div className="kpi-label">预估保证金</div>
                    <div className="kpi-value">{result.estMarginUsd != null ? fmtUsd(result.estMarginUsd) : '—'}</div>
                    <div className="kpi-hint">
                      {result.estMarginUsd != null ? `按 1:${saved.leverage} 静态估算` : 'Exness 实盘为阶梯杠杆'}
                    </div>
                  </div>
                  <div className="kpi">
                    <div className="kpi-label">每动 {result.valueStepLabel}</div>
                    <div className="kpi-value">{fmtUsd(result.valuePerStepUsd)}</div>
                    <div className="kpi-hint">每 1 手止损 {fmtUsd(result.lossPerLotUsd)}</div>
                  </div>
                  <div
                    className={`kpi ${result.splitHalf ? 'kpi-clickable' : ''}`}
                    role={result.splitHalf ? 'button' : undefined}
                    tabIndex={result.splitHalf ? 0 : undefined}
                    onClick={() =>
                      result.splitHalf &&
                      triggerCopy('split', formatLot(result.splitHalf[0], lotStepNum), '半仓平仓手数')
                    }
                    onKeyDown={(e) => {
                      if (result.splitHalf && (e.key === 'Enter' || e.key === ' ')) {
                        e.preventDefault()
                        triggerCopy('split', formatLot(result.splitHalf[0], lotStepNum), '半仓平仓手数')
                      }
                    }}
                  >
                    <div className="kpi-label">
                      分批止盈拆分 {copiedKey === 'split' && <span className="pos">· 已复制</span>}
                    </div>
                    <div className="kpi-value">
                      {result.splitHalf
                        ? `${formatLot(result.splitHalf[0], lotStepNum)} + ${formatLot(result.splitHalf[1], lotStepNum)}`
                        : '不可拆'}
                    </div>
                    <div className="kpi-hint">
                      {result.splitHalf ? '点击复制首笔半仓手数' : `需 ≥ ${formatLot(minLotNum * 2, lotStepNum)} 手`}
                    </div>
                  </div>
                </div>
              </div>

              {/* 风险回报梯（填了有效目标价时） */}
              {result.plannedRR != null && entryNum != null && stopNum != null && targetNum != null && (
                <div className="calc-ladder-wrap">
                  <div className="calc-ladder-head">
                    <span className="eyebrow">
                      <b>Planned R:R</b> / +{result.plannedRR.toFixed(2)}R
                    </span>
                    <span className="pos num-v">预计盈利 {fmtUsd(result.targetProfitUsd, true)}</span>
                  </div>
                  <div className="ladder">
                    <div className="ladder-bar" aria-hidden="true">
                      <i className="risk" style={{ flex: 1 }} />
                      <i className="reward" style={{ flex: result.plannedRR }} />
                      <span
                        className="ladder-entry-tick"
                        style={{ left: `${(1 / (1 + result.plannedRR)) * 100}%` }}
                      />
                    </div>
                    <div className="ladder-labels">
                      <span style={{ flex: 1 }}>止损 {formatPrice(stopNum, priceDecimals)}</span>
                      <span style={{ flex: result.plannedRR }}>
                        入场 {formatPrice(entryNum, priceDecimals)}
                        <span>目标 {formatPrice(targetNum, priceDecimals)}</span>
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* 多 R 目标速查（点击价格直接复制进 MT5 止盈栏） */}
              {result.rLevels.length > 0 && (
                <div className="calc-r-table">
                  <p className="eyebrow">
                    <b>Take Profit</b> / 多 R 目标价（点击任意行复制）
                  </p>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>盈亏比</th>
                          <th className="num">目标价 TP</th>
                          <th className="num">预计盈利</th>
                        </tr>
                      </thead>
                      <tbody>
                        {result.rLevels.map((lv) => {
                          const priceText = formatPrice(lv.price, priceDecimals)
                          const key = `tp-${lv.label}`
                          return (
                            <tr
                              key={lv.label}
                              tabIndex={0}
                              className={`clickable ${lv.isCustom ? 'calc-custom-row' : ''}`}
                              onClick={() => triggerCopy(key, priceText, `${lv.label} 目标价`)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault()
                                  triggerCopy(key, priceText, `${lv.label} 目标价`)
                                }
                              }}
                            >
                              <td>
                                <span className="num-v">{lv.label}</span>
                                {copiedKey === key && <span className="calc-copied-inline">已复制 ✓</span>}
                              </td>
                              <td className="num">{priceText}</td>
                              <td className="num pos">{fmtUsd(lv.profitUsd, true)}</td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
