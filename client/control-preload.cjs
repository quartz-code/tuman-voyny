'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('tumanDesktop', {
  sceneVersion: 2,
  heartVersion: 2,
  asciiVersion: 1,
  lungsVersion: 1,
  join: link => ipcRenderer.invoke('join', link),
  confirmCamera: () => ipcRenderer.invoke('confirm-camera'),
  frame: message => ipcRenderer.send('effect', message),
  onDismiss: callback => ipcRenderer.on('dismiss-effect', () => callback()),
  hide: () => ipcRenderer.send('minimize-client'),
  leave: () => ipcRenderer.send('leave'),
});
