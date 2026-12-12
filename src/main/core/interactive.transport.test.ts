import { ChildProcess } from 'node:child_process'
import { PassThrough } from 'node:stream'
import { createServer, type ServerResponse } from 'node:http'
import { mkdirSync, rmdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { expect, it, vi } from 'vitest'
import { attachInteractive, endpoint } from './interactive'

it('authenticates its private stream, reconciles the snapshot and clears on exit', async () => {
  const child = new ChildProcess()
  const input = new PassThrough()
  Object.defineProperty(child, 'stdin', { value: input })
  const challenge = {
    id: 'd'.repeat(32),
    protocol: 'openvpn',
    node: 'sample',
    server: 'test.invalid',
    method: 'CR_TEXT',
    expires: Date.now() + 15000,
    prompt: 'test',
    state: 'pending'
  }
  const close = vi.fn()
  const show = vi.fn()
  let socket = '',
    submitted = false
  let events: ServerResponse | undefined
  let token = ''
  const server = createServer((req, res) => {
    if (req.headers.authorization !== 'Bearer ' + token) {
      res.writeHead(401).end()
      return
    }
    if (req.url === '/auth/events') {
      events = res
      res.write('{}\n')
    } else if (req.url === '/auth/challenges') {
      res.end(JSON.stringify([challenge]))
      events?.write(JSON.stringify(challenge) + '\n')
    } else if (
      req.url === '/auth/challenges/' + challenge.id + '/response' &&
      req.method === 'POST'
    ) {
      let data = ''
      req.on('data', (chunk) => {
        data += chunk
      })
      req.on('end', () => {
        submitted = JSON.parse(data).response === 'example'
        res.writeHead(204).end()
        events?.write(JSON.stringify({ ...challenge, state: 'approved' }) + '\n')
      })
    } else res.writeHead(404).end()
  })
  input.once('data', (key: Buffer) => {
    token = key.toString('hex')
    socket = endpoint(key)
    if (process.platform !== 'win32') mkdirSync(dirname(socket), { mode: 0o700 })
    server.listen(socket)
  })
  try {
    attachInteractive(child, { show, close })
    await vi.waitFor(() => expect(show).toHaveBeenCalledTimes(1), { timeout: 5000 })
    expect(await show.mock.calls[0][1]('example')).toBe(true)
    await vi.waitFor(() => expect(close).toHaveBeenCalledWith('approved'))
    expect(submitted).toBe(true)
    expect(show).toHaveBeenCalledTimes(1)
  } finally {
    child.emit('exit', 0, null)
    events?.end()
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
    if (socket && process.platform !== 'win32') rmdirSync(dirname(socket))
  }
}, 10000)
