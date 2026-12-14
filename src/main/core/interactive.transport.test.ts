import { ChildProcess } from 'node:child_process'
import { PassThrough } from 'node:stream'
import { createServer, type ServerResponse } from 'node:http'
import { mkdirSync, rmdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { expect, it, vi } from 'vitest'
import { attachInteractive, endpoint, prepareManualTest, loginSessions } from './interactive'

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
  const requests: unknown[] = []
  const server = createServer((req, res) => {
    if (req.headers.authorization !== 'Bearer ' + token) {
      res.writeHead(401).end()
      return
    }
    if (req.url === '/auth/events') {
      events = res
      res.write('{}\n')
    } else if (req.url === '/auth/capabilities') {
      res.end(JSON.stringify({ version: 2, manualTest: true }))
    } else if (req.url === '/auth/sessions') {
      res.end(JSON.stringify([{ node: 'sample', state: 'idle', protocol: 'openvpn' }]))
    } else if (req.url === '/auth/prepare-test' && req.method === 'POST') {
      let body = ''
      req.on('data', (chunk) => {
        body += chunk
      })
      req.on('end', () => {
        requests.push(JSON.parse(body))
        res.end(JSON.stringify({ result: 'cancelled' }))
      })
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
    await vi.waitFor(async () => expect(await loginSessions()).toHaveLength(1))
    expect(requests).toHaveLength(0)
    const target = { node: 'sample', group: 'campus', provider: 'fixture' }
    expect(await prepareManualTest(target)).toBe('cancelled')
    expect(requests).toEqual([target])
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
