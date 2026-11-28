import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cacheDir, checkSdk, sdkFile } from './sdk-file.mjs'

const source = 'https://docs.gehtsoftusa.com/fclite/html/samples/js/price_history.zip'
await mkdir(cacheDir, { recursive: true })
const tmp = await mkdtemp(join(fileURLToPath(cacheDir), 'setup-'))
try {
  const res = await fetch(source, { signal: AbortSignal.timeout(30000) })
  if (!res.ok) throw new Error(`官方 SDK 示例下载失败（HTTP ${res.status}）`)
  const zip = join(tmp, 'sample.zip')
  await writeFile(zip, new Uint8Array(await res.arrayBuffer()))
  const bytes = execFileSync('unzip', ['-p', zip, 'fclite/forex-connect-lite.js'], { maxBuffer: 2 * 1024 * 1024 })
  checkSdk(bytes)
  const staged = join(tmp, 'sdk.js')
  await writeFile(staged, bytes)
  await rename(staged, sdkFile)
  console.log('FXCM SDK 已校验并安装到 data/fxcm/')
} finally {
  await rm(tmp, { recursive: true, force: true })
}
