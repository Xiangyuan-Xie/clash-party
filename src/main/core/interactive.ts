import { randomBytes, createHash } from 'node:crypto'
import { request, type IncomingMessage } from 'node:http'
import type { ChildProcess } from 'node:child_process'
import { createInterface } from 'node:readline'
import type { Challenge } from '../../shared/challenge'

export function supportsInteractive(version: string): boolean {
  return version.split(/\r?\n/).includes('Interactive-Auth: 2')
}

export function endpoint(key: Buffer, platform: NodeJS.Platform = process.platform): string {
  const name = 'mihomo-auth-' + createHash('sha256').update(key).digest('hex').slice(0, 32)
  return platform === 'win32' ? '\\\\.\\pipe\\' + name : '/tmp/' + name + '/socket'
}

export type Action = (response?: string, username?: string) => Promise<boolean>
export interface Presenter {
  show: (challenge: Challenge, act: Action) => void
  close: (state?: Challenge['state'], reason?: Challenge['reason']) => void
}

export class ChallengeQueue {
  private items = new Map<string, Challenge>()
  private current?: string
  private submitting = false
  constructor(
    private ui: Presenter,
    private send: (id: string, response?: string, username?: string) => Promise<boolean>
  ) {}
  reset(): void {
    this.items.clear()
    this.current = undefined
    this.submitting = false
    this.ui.close()
  }
  accept(c: Challenge): void {
    if (!/^[0-9a-f]{32}$/.test(c.id)) return
    if (c.state === 'pending') {
      if (this.items.has(c.id) || c.expires <= Date.now()) return
      if (!c.sessionId || !c.kind) return
      for (const [id, prev] of this.items) {
        if (prev.sessionId !== c.sessionId) continue
        this.items.delete(id)
        if (this.current === id) {
          this.current = undefined
          this.submitting = false
          this.items = new Map([[c.id, c], ...this.items])
        }
      }
      this.items.set(c.id, c)
    } else if (c.state !== 'submitted') {
      this.items.delete(c.id)
      if (this.current === c.id) {
        this.current = undefined
        this.submitting = false
        if (c.reason) this.ui.close(c.state, c.reason)
        else this.ui.close(c.state)
      }
    }
    this.next()
  }
  private next(): void {
    if (this.current) return
    for (const [id, c] of this.items) {
      if (c.expires <= Date.now()) {
        this.items.delete(id)
        continue
      }
      this.current = id
      this.ui.show(c, async (response, username) => {
        if (
          this.current !== id ||
          (response !== undefined && (this.submitting || c.expires <= Date.now()))
        )
          return false
        this.submitting = true
        const ok = await (
          username === undefined ? this.send(id, response) : this.send(id, response, username)
        ).catch(() => false)
        if (!ok && this.current === id) this.submitting = false
        return ok
      })
      return
    }
  }
}

type Failure = 'authentication' | 'deadline' | 'connection' | 'tunnel'
type Preparation = {
  result: 'ready' | 'cancelled' | 'skipped' | 'failed'
  reason?: Failure
  dialog?: boolean
}
type Target = { group: string; node: string; provider?: string }
let prepare: ((target: Target) => Promise<Preparation>) | undefined

export function supportsManualTest(): boolean {
  return prepare !== undefined
}

// Keep the long-running handshake separate from the short HTTP delay test.
export async function prepareManualTest(target: Target): Promise<Preparation> {
  if (!prepare) return { result: 'ready' }
  return prepare(target).catch(() => ({ result: 'failed' as const, reason: 'connection' as const }))
}

// A preparation failure is not a latency sample.
export async function measurePrepared(
  status: Preparation,
  measure: () => Promise<IMihomoDelay>,
  notify: (reason: Failure) => void
): Promise<IMihomoDelay> {
  if (status.result !== 'ready') {
    if (status.result === 'failed' && !status.dialog) notify(status.reason ?? 'connection')
    return { skipped: true }
  }
  return measure().catch(() => ({ delay: 0 }))
}

export function attachInteractive(proc: ChildProcess, ui: Presenter): void {
  const stdin = proc.stdin
  if (!stdin) return
  const key = randomBytes(32)
  const socketPath = endpoint(key)
  const lifetime = new AbortController()
  let retry: ReturnType<typeof setTimeout> | undefined
  const call = (
    path: string,
    method = 'GET',
    answer?: Record<string, string | undefined>
  ): Promise<IncomingMessage> =>
    new Promise((resolve, reject) => {
      const req = request(
        {
          socketPath,
          method,
          path: '/auth/' + path,
          agent: false,
          signal: lifetime.signal,
          headers: {
            'X-Interactive-Auth': '2',
            Authorization: 'Bearer ' + key.toString('hex'),
            'Content-Type': 'application/json'
          }
        },
        (res) => {
          if (res.statusCode === 200 || res.statusCode === 204) resolve(res)
          else {
            res.resume()
            reject(new Error('Authentication request refused'))
          }
        }
      )
      req.on('error', reject)
      req.setTimeout(path === 'events' ? 25000 : path === 'prepare-test' ? 310000 : 5000, () =>
        req.destroy()
      )
      req.end(answer === undefined ? undefined : JSON.stringify(answer))
    })
  const queue = new ChallengeQueue(ui, async (id, answer, username) => {
    const res =
      answer === undefined
        ? await call('challenges/' + id, 'DELETE')
        : await call('challenges/' + id + '/response', 'POST', { response: answer, username })
    res.resume()
    return res.statusCode === 204
  })
  async function read<T>(path: string, bodyData?: Target): Promise<T> {
    const res = await call(path, bodyData ? 'POST' : 'GET', bodyData)
    let body = ''
    for await (const chunk of res) body += chunk
    return JSON.parse(body) as T
  }
  const prepareTest = (target: Target): Promise<Preparation> =>
    read<Preparation>('prepare-test', target)
  async function subscribe(): Promise<void> {
    let stream: IncomingMessage | undefined
    try {
      const cap = await read<{ version: number; manualTest?: boolean }>('capabilities')
      if (cap.version !== 2) {
        stop()
        return
      }
      stream = await call('events')
      // Subscribe before the snapshot: events arriving during it stay buffered.
      stream.on('error', () => stream?.destroy())
      const list = await read<Challenge[]>('challenges')
      if (lifetime.signal.aborted || stream.destroyed) return
      if (cap.manualTest) prepare = prepareTest
      for (const c of list) queue.accept(c)
      const lines = createInterface({ input: stream })
      stream.once('close', () => lines.close())
      for await (const line of lines) {
        if (lifetime.signal.aborted) break
        queue.accept(JSON.parse(line) as Challenge)
      }
    } catch {
      // Do not log HTTP error objects: they may carry request headers.
    } finally {
      stream?.destroy()
      if (prepare === prepareTest) prepare = undefined
      if (!lifetime.signal.aborted) {
        queue.reset()
        retry = setTimeout(() => void subscribe(), 400)
      }
    }
  }
  const stop = (): void => {
    if (lifetime.signal.aborted) return
    if (prepare === prepareTest) prepare = undefined
    lifetime.abort()
    clearTimeout(retry)
    queue.reset()
    key.fill(0)
    stdin.destroy()
  }
  proc.once('exit', stop)
  proc.once('error', stop)
  stdin.once('error', stop)
  stdin.once('close', stop)
  stdin.write(key, () => void subscribe())
}
