import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('challenge', {
  read: () => ipcRenderer.invoke('challenge:read'),
  onChange: (callback: () => void) => ipcRenderer.on('challenge:change', () => callback()),
  answer: (id: string, response: string, username?: string) =>
    ipcRenderer.invoke('challenge:answer', id, response, username)
})
