'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('tumanOverlay', {
  listen: callback => ipcRenderer.on('effect', (_event, frame) => callback(frame)),
});
