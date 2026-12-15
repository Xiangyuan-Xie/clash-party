import { join } from 'node:path'
import { app, BrowserWindow, shell } from 'electron'
import i18n from '../../shared/i18n'
import type { Challenge } from '../../shared/challenge'
import type { Action, Presenter } from '../core/interactive'
import { showNotification } from '../utils/notification'

export function notifyAuth(
  result: 'approved' | 'authentication' | 'connection' | 'deadline' | 'tunnel'
): void {
  const keys = {
    approved: 'challenge.approved',
    authentication: 'challenge.failed',
    connection: 'challenge.connection',
    deadline: 'challenge.expired',
    tunnel: 'challenge.tunnel'
  } as const
  try {
    showNotification({ title: i18n.t('challenge.title'), body: i18n.t(keys[result]) })
  } catch {
    // An unavailable OS notification service must not interrupt the auth stream.
  }
}

export function challengePresenter(): Presenter {
  let active: BrowserWindow | undefined
  let c: Challenge
  let act: Action
  return {
    show(next, action) {
      c = next
      act = action
      if (active && !active.isDestroyed()) {
        active.webContents.send('challenge:change')
        active.focus()
        return
      }
      const win = new BrowserWindow({
        width: 448,
        height: 480,
        minWidth: 360,
        minHeight: 360,
        title: i18n.t('challenge.title'),
        autoHideMenuBar: true,
        show: false,
        webPreferences: {
          preload: join(__dirname, '../preload/challenge.cjs'),
          sandbox: true,
          partition: 'interactive-auth',
          contextIsolation: true,
          nodeIntegration: false,
          devTools: false,
          spellcheck: false
        }
      })
      active = win
      const wc = win.webContents
      wc.setWindowOpenHandler(() => ({ action: 'deny' }))
      wc.on('will-navigate', (event) => event.preventDefault())
      wc.on('will-attach-webview', (event) => event.preventDefault())
      wc.ipc.handle('challenge:read', (event) => {
        if (active !== win || event.senderFrame !== wc.mainFrame) return
        return {
          ...c,
          url:
            c.kind === 'browser' && c.url && URL.canParse(c.url)
              ? new URL(c.url).origin
              : undefined,
          labels: {
            title: i18n.t('challenge.title'),
            response: i18n.t('challenge.response'),
            username: i18n.t('challenge.username'),
            password: i18n.t('challenge.password'),
            login: i18n.t('challenge.login'),
            browser: i18n.t('challenge.browser'),
            cancel: i18n.t('common.cancel'),
            verify: i18n.t('common.confirm'),
            waiting: i18n.t('challenge.waiting'),
            error:
              c.state === 'expired'
                ? i18n.t(
                    c.reason === 'response'
                      ? 'challenge.responseTimeout'
                      : c.reason === 'input'
                        ? 'challenge.inputTimeout'
                        : 'challenge.expired'
                  )
                : i18n.t(c.reason === 'connection' ? 'challenge.connection' : 'challenge.failed')
          }
        }
      })
      wc.ipc.handle(
        'challenge:answer',
        async (event, id: unknown, answer: unknown, username: unknown) => {
          if (
            active !== win ||
            event.senderFrame !== wc.mainFrame ||
            id !== c.id ||
            c.state !== 'pending' ||
            Date.now() >= c.expires ||
            typeof answer !== 'string' ||
            !answer ||
            Buffer.byteLength(answer) > 512 ||
            /[\r\n]/.test(answer) ||
            answer.includes(String.fromCharCode(0))
          )
            return false
          if (c.kind === 'credentials') {
            if (
              typeof username !== 'string' ||
              !username.trim() ||
              Buffer.byteLength(username) > 512 ||
              /[\r\n]/.test(username) ||
              username.includes(String.fromCharCode(0))
            )
              return false
            return act(answer, username)
          }
          if (c.kind === 'browser') {
            if (!c.url || !URL.canParse(c.url) || answer !== 'yes') return false
            const url = new URL(c.url)
            if (
              url.protocol !== 'https:' ||
              url.username ||
              url.password ||
              url.hash ||
              url.searchParams.has('code') ||
              url.searchParams.has('access_token')
            )
              return false
            const submit = act
            try {
              await shell.openExternal(url.href)
            } catch {
              return false
            }
            return submit(answer)
          }
          return act(answer)
        }
      )
      win.once('closed', () => {
        if (active === win) {
          active = undefined
          if (c.state === 'pending') void act()
        }
      })
      wc.once('render-process-gone', () => {
        if (!win.isDestroyed()) win.destroy()
      })
      win.once('ready-to-show', () => {
        if (active === win) win.show()
      })
      const load =
        !app.isPackaged && process.env.ELECTRON_RENDERER_URL
          ? win.loadURL(process.env.ELECTRON_RENDERER_URL + '/challenge.html')
          : win.loadFile(join(__dirname, '../renderer/challenge.html'))
      void load.catch(() => {
        if (!win.isDestroyed()) win.destroy()
      })
    },
    close(state, reason) {
      if (state === 'approved') notifyAuth('approved')
      const win = active
      if (win && !win.isDestroyed() && (state === 'rejected' || state === 'expired')) {
        c = { ...c, state, reason, username: undefined, prompt: '' }
        win.webContents.send('challenge:change')
        return
      }
      active = undefined
      if (win && !win.isDestroyed()) win.destroy()
    }
  }
}
