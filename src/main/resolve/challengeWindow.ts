import { join } from 'node:path'
import { app, BrowserWindow, Notification } from 'electron'
import i18n from '../../shared/i18n'
import type { Presenter } from '../core/interactive'

export function challengePresenter(): Presenter {
  let active: BrowserWindow | undefined
  return {
    show(c, act) {
      const win = new BrowserWindow({
        width: 448,
        height: 456,
        minWidth: 360,
        minHeight: 360,
        title: i18n.t('challenge.title'),
        autoHideMenuBar: true,
        show: false,
        webPreferences: {
          preload: join(__dirname, '../preload/challenge.cjs'),
          sandbox: true,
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
          labels: {
            title: i18n.t('challenge.title'),
            response: i18n.t('challenge.response'),
            cancel: i18n.t('common.cancel'),
            verify: i18n.t('common.confirm'),
            error: i18n.t('challenge.failed')
          }
        }
      })
      wc.ipc.handle('challenge:answer', async (event, answer: unknown) => {
        if (
          active !== win ||
          event.senderFrame !== wc.mainFrame ||
          typeof answer !== 'string' ||
          !answer ||
          Buffer.byteLength(answer) > 512 ||
          /[\r\n]/.test(answer) ||
          answer.includes(String.fromCharCode(0))
        )
          return false
        return act(answer)
      })
      win.once('closed', () => {
        if (active === win) {
          active = undefined
          void act()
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
    close(state) {
      const win = active
      active = undefined
      if (win && !win.isDestroyed()) win.destroy()
      if ((state === 'rejected' || state === 'expired') && Notification.isSupported()) {
        new Notification({
          title: i18n.t('challenge.title'),
          body: i18n.t(state === 'expired' ? 'challenge.expired' : 'challenge.failed')
        }).show()
      }
    }
  }
}
