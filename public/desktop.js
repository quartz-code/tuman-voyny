'use strict';

const updateSound = configureEffectSound(document.querySelector('#effect-sound'));
const joinForm = document.querySelector('#join');
const controls = document.querySelector('#controls');
const connection = document.querySelector('#connection');
const cameraButton = document.querySelector('#camera');
const cameraStatus = document.querySelector('#camera-status');
const preview = document.querySelector('#preview');
const hide = document.querySelector('#hide');
const leave = document.querySelector('#leave');
const suspend = document.querySelector('#suspend');
const browserEye = document.querySelector('#browser-eye');
const native = window.tumanDesktop;
const invite = location.hash.slice(1).match(/^([\w-]{24})\.([\w-]{24})$/);
const base = invite ? '/api/rooms/' + invite[1] : '';
let entry;
let events;
let cameraStream;
let tracker;
let cameraTimer;
let cameraNotice = Promise.resolve();
let sendingFrame = false;
const videoFrame = document.createElement('canvas');
videoFrame.width = 480;
const frameContext = videoFrame.getContext('2d');
let scene = { visible: false, mode: 'follow', blink: 0 };
let lastBlink = null;
let frame = { type: 'scene', visible: false, mode: 'follow', blink: false };
let paused = false;
let dismissed = false;

function output(message) {
  if (native) {
    native.frame(message);
  } else {
    if (message.type === 'scene') browserEye.hidden = !message.visible;
    browserEye.contentWindow?.dispatchEvent(new CustomEvent('campaign-eye', { detail: message }));
  }
}
browserEye.addEventListener('load', () => { if (!native) output(frame); });

function updateOverlay(blink = false) {
  const heart = scene.effect === 'heart';
  const clientNeedsUpdate = native && (
    (heart && native.asciiVersion !== 1) || (scene.effect === 'lungs' && native.lungsVersion !== 1)
  );
  frame = {
    type: 'scene', visible: scene.visible && !paused && !dismissed && !clientNeedsUpdate,
    mode: scene.mode, blink, effect: scene.effect, pulse: scene.pulse, heartSince: scene.heartSince, breath: scene.breath, breathSince: scene.breathSince,
  };
  if (scene.visible && clientNeedsUpdate) connection.textContent = 'Для этого эффекта обновите клиент.';
  else if (events?.readyState === EventSource.OPEN) connection.textContent = 'Вы в комнате.';
  updateSound(frame);
  output(frame);
}

function playerRequest(path, body) {
  return fetch(base + '/players/' + entry.id + '/' + path, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + entry.key, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    keepalive: true,
    signal: AbortSignal.timeout(6000),
  });
}

function notifyCamera() {
  const update = cameraNotice.catch(() => {}).then(async () => {
    if (!entry || events?.readyState !== EventSource.OPEN) return;
    const response = await playerRequest('camera', { enabled: Boolean(cameraStream) });
    if (!response.ok) throw new Error('Не удалось передать состояние камеры.');
  });
  cameraNotice = update;
  return update;
}

function stopCamera() {
  cameraStream?.getTracks().forEach(track => track.stop());
  cameraStream = null;
  preview.srcObject = null;
  preview.hidden = true;
  clearInterval(cameraTimer);
  cameraButton.setAttribute('aria-pressed', 'false');
  cameraButton.textContent = 'Включить камеру для мастера';
  cameraStatus.textContent = '';
  notifyCamera().catch(() => {});
}

async function startCamera() {
  cameraButton.disabled = true;
  try {
    if (native && !await native.confirmCamera()) return;
    cameraStream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { width: { ideal: 640 }, height: { ideal: 480 } } });
    cameraStream.getVideoTracks()[0].addEventListener('ended', stopCamera, { once: true });
    preview.srcObject = cameraStream;
    preview.hidden = false;
    await preview.play();
    cameraButton.setAttribute('aria-pressed', 'true');
    cameraButton.textContent = 'Выключить камеру';
    cameraStatus.textContent = 'Камера включена для мастера.';
    await notifyCamera();
    try {
      tracker ??= await makeFaceTracker(preview);
    } catch {
      cameraStatus.textContent = 'Камера включена для мастера. Определение положения лица недоступно.';
    }
    if (!cameraStream) return;
    cameraTimer = setInterval(() => {
      if (tracker && frame.visible && (frame.effect ?? 'eye') === 'eye' && frame.mode === 'follow') {
        const point = tracker();
        if (point) output({ type: 'point', ...point });
      }
      uploadFrame();
    }, 150);
  } catch {
    stopCamera();
    cameraStatus.textContent = 'Камера недоступна. Проверьте разрешение и подключение.';
  } finally { cameraButton.disabled = false; }
}

function uploadFrame() {
  if (!cameraStream || preview.readyState < 2 || sendingFrame
      || events?.readyState !== EventSource.OPEN) return;
  sendingFrame = true;
  const source = cameraStream;
  videoFrame.height = Math.round(videoFrame.width * preview.videoHeight / preview.videoWidth);
  frameContext.drawImage(preview, 0, 0, videoFrame.width, videoFrame.height);
  videoFrame.toBlob(async image => {
    try {
      if (!image || source !== cameraStream) return;
      await fetch(base + '/players/' + entry.id + '/frame', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + entry.key, 'Content-Type': 'image/jpeg' },
        body: image,
        signal: AbortSignal.timeout(2000),
      });
    } catch { /* The next frame will retry. */ }
    finally { sendingFrame = false; }
  }, 'image/jpeg', 0.6);
}

function connectionLost(closed) {
  scene.visible = false;
  lastBlink = null;
  updateOverlay();
  connection.textContent = closed ? 'Комната закрыта. Выйдите и запросите новую ссылку.' : 'Связь прервалась. Переподключение…';
  if (closed) stopCamera();
}

function connectEvents() {
  events = openRoomEvents(base + '/players/' + entry.id + '/events?key=' + entry.key, {
    opened() {
      connection.textContent = 'Вы в комнате.';
      notifyCamera().catch(() => { cameraStatus.textContent = 'Не удалось сообщить мастеру о камере.'; });
    },
    lost: connectionLost,
    messages: {
      scene(next) {
        const blink = lastBlink !== null && next.blink > lastBlink;
        lastBlink = next.blink;
        scene = next;
        dismissed = false;
        updateOverlay(blink);
      },
    },
  });
}

joinForm.addEventListener('submit', async event => {
  event.preventDefault();
  const submit = joinForm.querySelector('button');
  submit.disabled = true;
  try {
    if (!invite) throw new Error('Откройте ссылку из пульта мастера.');
    const response = await fetch(base + '/join', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ invite: invite[2], name: document.querySelector('#name').value }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error ?? 'Не удалось войти в комнату.');
    entry = data;
    joinForm.hidden = true;
    controls.hidden = false;
    connectEvents();
  } catch (error) {
    connection.textContent = error.message;
  } finally { submit.disabled = false; }
});

cameraButton.addEventListener('click', () => cameraStream ? stopCamera() : startCamera());
suspend.addEventListener('click', () => {
  paused = !paused;
  suspend.textContent = paused ? 'Включить эффекты' : 'Отключить эффекты';
  updateOverlay();
});
if (native) {
  native.onDismiss?.(() => { dismissed = true; updateOverlay(); });
  hide.hidden = false;
  leave.hidden = false;
  hide.addEventListener('click', () => native.hide());
  leave.addEventListener('click', () => { stopCamera(); events?.close(); native.leave(); });
}
window.addEventListener('pagehide', () => { stopCamera(); events?.close(); });
