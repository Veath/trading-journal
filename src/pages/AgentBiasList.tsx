import { agentBias } from '../lib/load'
import { href } from '../lib/router'
import { BIAS_LABEL, BIAS_CLASS, STATUS_CLASS, STATUS_LABEL } from './AgentBiasDetail'

export default function AgentBiasList() {
  if (agentBias.length === 0) {
    return (
      <section className="card empty-panel">
        <p className="eyebrow"><b>Agent Bias</b></p>
        <h2>还没有 Agent偏见</h2>
        <p className="sub">运行 <code>pnpm new:bias</code> 新建今天的一份市场观察。</p>
      </section>
    )
  }

  return (
    <div className="stack">
      <header className="page-head">
        <div>
          <p className="eyebrow"><b>Agent Bias</b> / {agentBias.length} days</p>
          <h1 className="display">
            客观观察，<em>不代决策。</em>
          </h1>
        </div>
        <p className="sub">Agent 基于行情数据的看法和建议，不是你的交易计划，也不进入统计。</p>
      </header>

      <section className="card">
        <ul className="bias-days">
          {[...agentBias].reverse().map((d) => (
            <li key={d.id}>
              <a href={href('bias', d.id)}>
                <span className="bias-day-left">
                  <span className="day-date">{d.date}</span>
                  {d.time && <span className="muted num-v">{d.time}</span>}
                </span>
                <span className="bias-symbols">
                  {d.watch.map((w) => (
                    <span key={w.symbol} className="bias-symbol">
                      <span className="symbol">{w.symbol}</span>
                      <span className={`dir ${BIAS_CLASS[w.bias]}`}>{BIAS_LABEL[w.bias]}</span>
                      <span className={`status ${STATUS_CLASS[w.status]}`}>{STATUS_LABEL[w.status]}</span>
                    </span>
                  ))}
                </span>
                <span className="row-arrow" aria-hidden="true">→</span>
              </a>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
