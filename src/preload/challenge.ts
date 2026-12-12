import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('challenge', {
  read: () => ipcRenderer.invoke('challenge:read'),
  answer: (response: string) => ipcRenderer.invoke('challenge:answer', response)
})
