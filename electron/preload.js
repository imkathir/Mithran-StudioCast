const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktopAPI', {
  isElectron: true,
  platform: process.platform,
  getSources: () => ipcRenderer.invoke('desktop:get-sources'),
  checkPermissions: () => ipcRenderer.invoke('desktop:check-permissions'),
  requestMediaPermissions: () => ipcRenderer.invoke('desktop:request-permissions'),
  openScreenPermissionsSettings: () =>
    ipcRenderer.invoke('desktop:open-screen-settings'),
});
