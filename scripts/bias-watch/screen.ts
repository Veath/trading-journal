import { writeSync } from 'node:fs'
import { emitKeypressEvents, type Key } from 'node:readline'

const charWidth = (ch: string) => ch.charCodeAt(0) > 0x2e80 ? 2 : 1
export const displayWidth = (s: string) => [...s].reduce((width, ch) => width + charWidth(ch), 0)

export function watchPage(frame: string[], offset: number, columns: number, rows: number) {
  const wrapped: string[] = []
  for (const line of frame) {
    let part = '', style = '', width = 0
    for (const token of line.match(/\x1b\[\d+m|./gu) ?? []) {
      if (token.startsWith('\x1b[')) {
        style = token === '\x1b[0m' ? '' : token
      } else {
        if (width && width + charWidth(token) > columns) {
          wrapped.push(part + (style ? '\x1b[0m' : ''))
          part = style
          width = 0
        }
        width += charWidth(token)
      }
      part += token
    }
    wrapped.push(part)
  }
  if (wrapped.length <= rows) return { top: 0, lines: wrapped }
  const height = Math.max(1, rows - 1)
  const top = Math.max(0, Math.min(offset, wrapped.length - height))
  const lines = wrapped.slice(top, top + height)
  if (rows > 1) lines.push(columns >= 7 ? '↑↓ 滚动' : '↕')
  return { top, lines }
}

export function openWatchScreen() {
  const { stdin, stdout } = process
  if (!stdin.isTTY || !stdout.isTTY || process.env.TERM === 'dumb') return
  const wasRaw = stdin.isRaw
  let frame = ['正在读取行情…']
  let offset = 0
  function draw() {
    const page = watchPage(frame, offset, stdout.columns || 80, stdout.rows || 24)
    offset = page.top
    stdout.write('\x1b[H\x1b[2J' + page.lines.join('\r\n'))
  }
  function onKey(_text: string, key: Key) {
    if (key.ctrl && key.name === 'c') return interrupt()
    if (key.name === 'up') offset--
    else if (key.name === 'down') offset++
    else if (key.name === 'pageup') offset -= Math.max(1, stdout.rows - 1)
    else if (key.name === 'pagedown') offset += Math.max(1, stdout.rows - 1)
    else return
    draw()
  }
  function close() {
    stdin.off('keypress', onKey)
    stdout.off('resize', draw)
    process.off('exit', close)
    process.off('SIGINT', interrupt)
    process.off('SIGTERM', terminate)
    stdin.setRawMode(wasRaw)
    stdin.pause()
    writeSync(stdout.fd, '\x1b[?1049l')
  }
  function interrupt() { process.exit(130) }
  function terminate() { process.exit(143) }
  emitKeypressEvents(stdin)
  stdin.setRawMode(true)
  stdin.on('keypress', onKey)
  stdout.on('resize', draw)
  process.once('exit', close)
  process.once('SIGINT', interrupt)
  process.once('SIGTERM', terminate)
  stdout.write('\x1b[?1049h')
  draw()
  return { render(lines: string[]) { frame = lines; draw() }, close }
}
