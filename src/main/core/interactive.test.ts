import { describe, it, expect, vi } from 'vitest'
import type { Challenge } from '../../shared/challenge'
import {
  ChallengeQueue,
  endpoint,
  measurePrepared,
  supportsInteractive,
  type Action
} from './interactive'
const c: Challenge = {
  id: 'a'.repeat(32),
  sessionId: 'session-a',
  kind: 'text',
  node: 'demo',
  server: 'example.invalid',
  protocol: 'openvpn',
  method: 'CR_TEXT',
  prompt: 'Code',
  state: 'pending',
  expires: Date.now() + 60000
}
describe('interactive auth', () => {
  it('only records a delay after tunnel preparation, without repeating dialog errors', async () => {
    const measure = vi.fn().mockRejectedValue(new Error('offline'))
    const notify = vi.fn()
    for (const result of ['cancelled', 'skipped'] as const) {
      expect(await measurePrepared({ result }, measure, notify)).toEqual({ skipped: true })
    }
    expect(
      await measurePrepared(
        { result: 'failed', reason: 'authentication', dialog: true },
        measure,
        notify
      )
    ).toEqual({ skipped: true })
    expect(notify).not.toHaveBeenCalled()
    for (const reason of ['tunnel', 'connection', 'deadline', 'authentication'] as const) {
      expect(await measurePrepared({ result: 'failed', reason }, measure, notify)).toEqual({
        skipped: true
      })
      expect(notify).toHaveBeenLastCalledWith(reason)
    }
    expect(measure).not.toHaveBeenCalled()
    expect(await measurePrepared({ result: 'ready' }, measure, notify)).toEqual({ delay: 0 })
    measure.mockResolvedValue({ delay: 42 })
    expect(await measurePrepared({ result: 'ready' }, measure, notify)).toEqual({ delay: 42 })
    expect(notify).toHaveBeenCalledTimes(4)
  })
  it('waits past the accepted input deadline and permits cancellation without resubmitting', async () => {
    vi.useFakeTimers()
    try {
      const ui = { show: vi.fn<(_c: Challenge, _a: Action) => void>(), close: vi.fn() }
      const send = vi.fn().mockResolvedValue(true)
      const queue = new ChallengeQueue(ui, send)
      queue.accept({ ...c, expires: Date.now() + 100 })
      const submit = ui.show.mock.calls[0][1]
      expect(await submit('fixture')).toBe(true)
      vi.advanceTimersByTime(29000)
      expect(ui.close).not.toHaveBeenCalled()
      expect(await submit('duplicate')).toBe(false)
      expect(await submit()).toBe(true)
      expect(send).toHaveBeenCalledTimes(2)
      queue.accept({ ...c, state: 'expired', reason: 'response' })
      expect(ui.close).toHaveBeenCalledWith('expired', 'response')
    } finally {
      vi.useRealTimers()
    }
  })
  it('announces approval only once after a delayed response', async () => {
    vi.useFakeTimers()
    try {
      const ui = { show: vi.fn<(_c: Challenge, _a: Action) => void>(), close: vi.fn() }
      const queue = new ChallengeQueue(ui, vi.fn().mockResolvedValue(true))
      queue.accept({ ...c, expires: Date.now() + 300000 })
      await ui.show.mock.calls[0][1]('fixture')
      vi.advanceTimersByTime(120000)
      expect(ui.close).not.toHaveBeenCalled()
      queue.accept({ ...c, state: 'approved' })
      queue.accept({ ...c, state: 'approved' })
      expect(ui.close).toHaveBeenCalledExactlyOnceWith('approved')
    } finally {
      vi.useRealTimers()
    }
  })
  it('reuses the visible session, isolates its answers and rejects retired actions', async () => {
    const ui = { show: vi.fn<(_c: Challenge, _a: Action) => void>(), close: vi.fn() }
    const send = vi.fn().mockResolvedValue(true)
    const queue = new ChallengeQueue(ui, send)
    queue.accept({ ...c, kind: 'credentials', sessionId: 'first' })
    queue.accept({ ...c, id: 'b'.repeat(32), sessionId: 'second' })
    const old = ui.show.mock.calls[0][1]
    expect(await old('fixture', 'name')).toBe(true)
    expect(send).toHaveBeenCalledWith(c.id, 'fixture', 'name')
    const second = { ...c, id: 'd'.repeat(32), sessionId: 'first' }
    queue.accept(second)
    expect(await old()).toBe(false)
    expect(ui.show.mock.calls[1][0]).toEqual(second)
    expect(ui.close).not.toHaveBeenCalled()
    queue.accept({ ...second, state: 'approved' })
    expect(ui.show.mock.calls[2][0].sessionId).toBe('second')
  })
  it('does not opt in a legacy core or expose key material in paths', () => {
    expect(supportsInteractive('Mihomo Meta')).toBe(false)
    expect(supportsInteractive('Mihomo Meta\nInteractive-Auth: 1\r\n')).toBe(false)
    expect(supportsInteractive('Mihomo Meta\nInteractive-Auth: 2\r\n')).toBe(true)
    const key = Buffer.alloc(32)
    expect(endpoint(key, 'darwin')).toBe('/tmp/mihomo-auth-66687aadf862bd776c8fc18b8e9f8e20/socket')
    expect(endpoint(key, 'win32')).toContain('pipe')
  })
  it('queues once per id, ignores stale callbacks and resets on disconnect', async () => {
    const ui = { show: vi.fn<(_c: Challenge, _a: Action) => void>(), close: vi.fn() }
    const send = vi.fn().mockResolvedValue(true)
    const queue = new ChallengeQueue(ui, send)
    queue.accept({ ...c, kind: undefined, sessionId: undefined })
    queue.accept({ ...c, expires: 0 })
    expect(ui.show).not.toHaveBeenCalled()
    queue.accept(c)
    queue.accept(c)
    queue.accept({ ...c, id: 'b'.repeat(32), sessionId: 'session-b' })
    expect(ui.show).toHaveBeenCalledTimes(1)
    const submit = ui.show.mock.calls[0][1]
    await submit('example')
    expect(await submit('duplicate')).toBe(false)
    queue.accept({ ...c, state: 'approved' })
    expect(ui.show).toHaveBeenCalledTimes(2)
    expect(await submit()).toBe(false)
    await ui.show.mock.calls[1][1]()
    expect(send).toHaveBeenLastCalledWith('b'.repeat(32), undefined)
    queue.reset()
    expect(await ui.show.mock.calls[1][1]('stale')).toBe(false)
  })
})
