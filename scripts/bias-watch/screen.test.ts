import { expect, it } from 'vitest'
import { watchPage } from './screen.ts'

it('窗口能容纳整张表时只输出本轮内容', () => {
  expect(watchPage(['行情', 'USOIL'], 5, 20, 2)).toEqual({ top: 0, lines: ['行情', 'USOIL'] })
})

it('窄窗口按中文显示宽度折行，滚动后能看到最后一行', () => {
  const frame = ['行情', '\x1b[1mAB纳指\x1b[0m', 'BTC']
  const first = watchPage(frame, 0, 4, 3)
  expect(first.lines.slice(0, 2)).toEqual(['行情', '\x1b[1mAB纳\x1b[0m'])
  const last = watchPage(frame, 99, 4, 3)
  expect(last.top).toBe(2)
  expect(last.lines.slice(0, 2)).toEqual(['\x1b[1m指\x1b[0m', 'BTC'])
})
