import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync, chmodSync, renameSync } from 'node:fs'
import { join } from 'node:path'

export function preparePersonalCore(arch) {
  const source = process.env.PERSONAL_CORE_DIR
  if (!source) throw new Error('Set PERSONAL_CORE_DIR to the reviewed build artifact')
  const pin = JSON.parse(readFileSync(new URL('../personal-core.json', import.meta.url), 'utf8'))
  const revision = readFileSync(join(source, 'revision'), 'utf8').trim()
  if (revision !== pin.commit) throw new Error('Unexpected core revision')
  const data = readFileSync(join(source, 'mihomo'))
  const hash = createHash('sha256').update(data).digest('hex')
  if (
    process.env.PERSONAL_CORE_SHA256 !== hash ||
    readFileSync(join(source, 'SHA256SUMS'), 'utf8').trim() !== hash + '  mihomo'
  )
    throw new Error('Core checksum mismatch')
  if (
    process.platform !== 'darwin' ||
    arch !== 'arm64' ||
    process.arch !== arch ||
    data.readUInt32LE(0) !== 0xfeedfacf ||
    data.readUInt32LE(4) !== 0x0100000c
  )
    throw new Error('Expected a native macOS arm64 core')
  const dir = join(process.cwd(), 'extra', 'sidecar')
  mkdirSync(dir, { recursive: true })
  const dest = join(dir, 'mihomo')
  const stage = dest + '.verified-' + process.pid
  writeFileSync(stage, data, { flag: 'wx', mode: 0o755 })
  chmodSync(stage, 0o755)
  const version = execFileSync(stage, ['-v'], { encoding: 'utf8', timeout: 10000 })
  if (
    !version.startsWith('Mihomo Meta ' + pin.version + ' darwin arm64 ') ||
    !version.split(/\r?\n/).includes('Interactive-Auth: 2')
  )
    throw new Error('Core version or interface mismatch')
  renameSync(stage, dest)
  console.log('Verified personal core', revision, hash)
}
