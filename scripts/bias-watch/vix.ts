const historyUrl = 'https://cdn.cboe.com/api/global/us_indices/daily_prices/VIX_History.csv'
const tradingDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' })

function previousWeekday(session: string) {
  const day = new Date(session + 'T00:00:00Z')
  do { day.setUTCDate(day.getUTCDate() - 1) } while (day.getUTCDay() === 0 || day.getUTCDay() === 6)
  return day.toISOString().slice(0, 10)
}

export class VixDailyCloses {
  private cached?: { time: number; close?: number; expires: number }

  async previousClose(time: number, now: number): Promise<number | undefined> {
    if (!Number.isFinite(time)) return
    const cached = this.cached
    if (cached?.time === time && now < cached.expires) return cached.close

    const session = tradingDate.format(time * 1000)
    const res = await fetch(historyUrl, { signal: AbortSignal.timeout(8000) })
    if (!res.ok) return
    const lines = (await res.text()).trim().split(/\r?\n/)
    if (lines[0] !== 'DATE,OPEN,HIGH,LOW,CLOSE') return

    // 官方文件按交易日升序。休市时忽略报价当天的收盘，开市后也能使用尚未包含当天的文件。
    for (let i = lines.length - 1; i > 0; i--) {
      const [date, , , , value] = lines[i].split(',')
      if (!/^\d{2}\/\d{2}\/\d{4}$/.test(date)) return
      const [month, day, year] = date.split('/')
      const iso = `${year}-${month}-${day}`
      if (iso >= session) continue
      const close = Number(value)
      if (!Number.isFinite(close) || close <= 0) return
      // 文件尚无报价日且中间缺工作日时，无法区分假期和漏报，稍后再查。
      if (i === lines.length - 1 && iso !== previousWeekday(session)) {
        this.cached = { time, expires: now + 60_000 }
        return
      }
      this.cached = { time, close, expires: now + 15 * 60_000 }
      return close
    }
  }
}
