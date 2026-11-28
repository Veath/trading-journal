// 固定已验证的官方 JS 构建；缓存位于 gitignore 的 data/ 下。
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'

export const cacheDir = new URL('../../data/fxcm/', import.meta.url)
export const sdkFile = new URL('forex-connect-lite.js', cacheDir)

export function checkSdk(bytes) {
  const hash = createHash('sha256').update(bytes).digest('hex')
  if (hash !== 'f23f60a8c883d2048b6d232f4381a4e05dcce88fc909f80e31fea95351e81eb0') {
    throw new Error('FXCM SDK 校验失败，请核对官方版本')
  }
  return bytes.toString('utf8')
}

export async function readSdk() {
  try {
    return checkSdk(await readFile(sdkFile))
  } catch (e) {
    if (e.code === 'ENOENT') throw new Error('缺少 FXCM SDK，请运行 pnpm fxcm:setup')
    throw e
  }
}
