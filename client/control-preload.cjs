'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('tumanDesktop', {
  sceneVersion: 2,
  join: link => ipcRenderer.invoke('join', link),
  confirmCamera: () => ipcRenderer.invoke('confirm-camera'),
  frame: message => ipcRenderer.send('effect', message),
  hide: () => ipcRenderer.send('minimize-client'),
  leave: () => ipcRenderer.send('leave'),
});
