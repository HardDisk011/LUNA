const { contextBridge, ipcRenderer } = require('electron')

const config = ipcRenderer.sendSync('luna:config') || {}

contextBridge.exposeInMainWorld('luna', {
  ...config,
  isDesktop: true,
  openExternal: (url) => ipcRenderer.invoke('luna:open-external', url),
  revealData: () => ipcRenderer.invoke('luna:reveal-data'),
})
