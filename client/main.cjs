'use strict';

const { app, BrowserWindow, dialog, ipcMain, Menu, screen, session, Tray } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const joinFile = path.join(__dirname, 'join.html');
const joinUrl = pathToFileURL(joinFile).href;
const eyeFile = path.join(__dirname, '..', 'public', 'eye.html');
const modes = new Set(['follow', 'stare', 'wander']);
let control;
let overlay;
let tray;
let roomUrl;
let permittedCameraUntil = 0;
let quit = false;
let overlayReady = false;
let state = { type: 'scene', visible: false, mode: 'follow', blink: false };

function parseInvite(value) {
  if (typeof value !== 'string' || value.length > 1024) return null;
  try {
    const url = new URL(value.trim());
    const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
    if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) return null;
    if (url.username || url.password || !['/player', '/desktop'].includes(url.pathname)
        || url.search || !/^#[\w-]{24}\.[\w-]{24}$/.test(url.hash)) return null;
    url.pathname = '/desktop';
    return url;
  } catch { return null; }
}

function trusted(event, url) {
  return event.sender === control?.webContents && event.senderFrame
    && event.senderFrame === control.webContents.mainFrame && event.senderFrame.url === url;
}

function fromRoom(event) {
  return roomUrl && trusted(event, roomUrl.href);
}

function showOverlay() {
  if (!overlayReady) return;
  if (!state.visible) {
    overlay.webContents.send('effect', state);
    overlay.hide();
    return;
  }
  if (!overlay.isVisible()) {
    const { workArea } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const width = Math.round(workArea.width * 0.79);
    const height = Math.round(workArea.height * 0.66);
    overlay.setBounds({
      x: workArea.x + Math.round((workArea.width - width) / 2),
      y: workArea.y + Math.round((workArea.height - height) / 2),
      width, height,
    });
    overlay.setAlwaysOnTop(true, 'floating');
    overlay.showInactive();
  }
  overlay.webContents.send('effect', state);
}

function resetOverlay() {
  state = { type: 'scene', visible: false, mode: 'follow', blink: false };
  permittedCameraUntil = 0;
  showOverlay();
}

function preventNavigation(contents) {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', event => event.preventDefault());
  contents.on('will-redirect', event => event.preventDefault());
}

function isRoomPage(contents, details) {
  if (!roomUrl || contents !== control?.webContents || !details.isMainFrame) return false;
  try {
    const frame = new URL(details.requestingUrl);
    return frame.origin === roomUrl.origin && frame.pathname === roomUrl.pathname;
  } catch { return false; }
}

function createWindows() {
  const account = session.fromPartition('tuman-player');
  account.setPermissionCheckHandler((contents, permission, _origin, details) =>
    permission === 'media' && isRoomPage(contents, details) && details.mediaType === 'video'
    && Date.now() <= permittedCameraUntil);
  account.setPermissionRequestHandler((contents, permission, grant, details) => {
    const types = details.mediaTypes ?? [];
    const allowed = isRoomPage(contents, details) && permission === 'media' && types.length === 1 && types[0] === 'video'
      && Date.now() <= permittedCameraUntil;
    grant(Boolean(allowed));
  });
  control = new BrowserWindow({
    width: 650, height: 660, minWidth: 430, minHeight: 450, autoHideMenuBar: true,
    backgroundColor: '#171313',
    webPreferences: {
      preload: path.join(__dirname, 'control-preload.cjs'),
      session: account, contextIsolation: true, sandbox: true, nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  overlay = new BrowserWindow({
    width: 800, height: 460, show: false, frame: false, focusable: false, skipTaskbar: true,
    backgroundColor: '#000000', resizable: false, hasShadow: false,
    webPreferences: {
      preload: path.join(__dirname, 'overlay-preload.cjs'),
      contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false,
    },
  });
  overlay.setIgnoreMouseEvents(true);
  overlay.webContents.on('did-finish-load', () => { overlayReady = true; showOverlay(); });
  preventNavigation(control.webContents);
  preventNavigation(overlay.webContents);
  control.on('close', event => {
    if (quit) return;
    event.preventDefault();
    control.hide();
  });
  control.on('minimize', () => control.hide());
  control.webContents.on('render-process-gone', () => {
    resetOverlay();
    roomUrl = null;
    if (!quit) control.loadFile(joinFile).catch(() => {});
  });
  const showControl = () => {
    if (control.isMinimized()) control.restore();
    control.show();
    control.focus();
  };
  tray = new Tray(path.join(__dirname, 'icon.png'));
  tray.setToolTip('Туман Войны');
  tray.on('click', showControl);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Открыть клиент', click: showControl },
    { label: 'Скрыть текущий эффект', click: () => {
      resetOverlay();
      control.webContents.send('dismiss-effect');
    } },
    { label: 'Выйти из приложения', click: () => { quit = true; app.quit(); } },
  ]));
  overlay.loadFile(eyeFile, { query: { campaign: '1' } }).catch(console.error);
  control.loadFile(joinFile).catch(console.error);
}

ipcMain.handle('join', async (event, text) => {
  if (!trusted(event, joinUrl)) return 'Команда недоступна.';
  const invitation = parseInvite(text);
  if (!invitation) return 'Вставьте HTTPS-ссылку на комнату, которую прислал мастер.';
  roomUrl = invitation;
  try {
    await control.loadURL(roomUrl.href);
    return '';
  } catch {
    roomUrl = null;
    await control.loadFile(joinFile);
    dialog.showErrorBox('Туман Войны', 'Сервер недоступен. Проверьте ссылку и подключение к интернету.');
    return 'Сервер недоступен.';
  }
});
ipcMain.on('leave', event => {
  if (!fromRoom(event)) return;
  roomUrl = null;
  resetOverlay();
  control.loadFile(joinFile).catch(console.error);
});
ipcMain.on('minimize-client', event => {
  if (fromRoom(event)) control.hide();
});
ipcMain.handle('confirm-camera', async event => {
  if (!fromRoom(event) || !control.isVisible()) return false;
  const consent = await dialog.showMessageBox(control, {
    type: 'question', buttons: ['Включить камеру', 'Отмена'], defaultId: 1, cancelId: 1,
    title: 'Камера для мастера', message: 'Передать мастеру живое видео с вашей камеры?',
    detail: 'Микрофон останется выключенным. Остановить передачу можно в клиенте или выйти из приложения.',
  });
  if (consent.response !== 0 || !fromRoom(event)) return false;
  permittedCameraUntil = Date.now() + 45000;
  return true;
});
ipcMain.on('effect', (event, message) => {
  if (!fromRoom(event) || !message) return;
  if (message.type === 'scene' && typeof message.visible === 'boolean' && modes.has(message.mode)) {
    state = {
      type: 'scene', visible: message.visible, mode: message.mode, blink: message.blink === true,
      effect: ['heart', 'lungs'].includes(message.effect) ? message.effect : 'eye',
      pulse: typeof message.pulse === 'string' ? message.pulse : undefined,
      heartSince: Number.isFinite(message.heartSince) ? message.heartSince : undefined,
      breath: typeof message.breath === 'string' ? message.breath : undefined,
      breathSince: Number.isFinite(message.breathSince) ? message.breathSince : undefined,
    };
    showOverlay();
  } else if (message.type === 'point' && overlayReady && state.visible
      && Number.isFinite(message.x) && Number.isFinite(message.y)) {
    overlay.webContents.send('effect', { type: 'point', x: Math.max(-1, Math.min(1, message.x)), y: Math.max(-1, Math.min(1, message.y)) });
  }
});
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    if (!control) return;
    if (control.isMinimized()) control.restore();
    control.show();
    control.focus();
  });
  app.on('before-quit', () => { quit = true; });
  app.whenReady().then(createWindows);
}
