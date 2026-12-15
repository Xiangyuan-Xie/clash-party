import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createHash, randomBytes } from 'node:crypto'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const key = randomBytes(32)
const name = 'mihomo-auth-' + createHash('sha256').update(key).digest('hex').slice(0, 32)
const windows = process.platform === 'win32'
const socketPath = windows ? '\\\\.\\pipe\\' + name : '/tmp/' + name + '/socket'
const dir = await mkdtemp(join(tmpdir(), 'auth-smoke-'))
const config = Buffer.from('mode: rule\nrules:\n  - MATCH,DIRECT\n').toString('base64')
const child = spawn(
  resolve('.ci-core', windows ? 'core-check.exe' : 'core-check'),
  ['-d', dir, '-config', config],
  {
    env: { ...process.env, MIHOMO_INTERACTIVE_AUTH: '1' },
    stdio: ['pipe', 'ignore', 'ignore']
  }
)
const exited = once(child, 'exit')
function probe(authorized, path = 'challenges', body) {
  return new Promise((ok, fail) => {
    const req = request(
      {
        socketPath,
        method: body ? 'POST' : 'GET',
        path: '/auth/' + path,
        agent: false,
        headers: authorized
          ? { Authorization: 'Bearer ' + key.toString('hex'), 'X-Interactive-Auth': '2' }
          : {}
      },
      (res) => {
        if (path === 'events' && res.statusCode === 200) {
          ok(res)
          return
        }
        if (!body || res.statusCode !== 200) {
          ok(res.statusCode)
          res.destroy()
          return
        }
        let data = ''
        res.on('data', (chunk) => {
          data += chunk
        })
        res.on('error', fail)
        res.on('end', () => ok(data))
      }
    )
    req.on('error', fail)
    req.setTimeout(2000, () => req.destroy())
    req.end(body && JSON.stringify(body))
  })
}
async function waitFor(status) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (child.exitCode !== null) throw new Error('core exited before probe')
    const code = await probe(false).catch(() => 0)
    if (code === status) return
    await delay(100)
  }
  throw new Error('unexpected private API availability')
}
try {
  child.stdin.write(key)
  await waitFor(401)
  if (!windows) assert.equal((await stat(socketPath)).mode & 0o777, 0o600)
  assert.equal(await probe(true, 'capabilities'), 200)
  assert.equal(await probe(true, 'sessions'), 404)
  assert.equal(await probe(true), 200)
  const events = await probe(true, 'events')
  assert.equal(events.statusCode, 200)
  const target = { group: 'unselected', node: 'fixture' }
  assert.equal(await probe(false, 'prepare-test', target), 401)
  assert.deepEqual(JSON.parse(await probe(true, 'prepare-test', target)), { result: 'skipped' })
  events.destroy()
  child.stdin.end()
  await waitFor(0)
} finally {
  child.kill()
  await exited
  await rm(dir, { recursive: true, force: true })
}
