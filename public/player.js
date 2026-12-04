'use strict';

const updateSound = configureEffectSound(document.querySelector('#effect-sound'));
const eye = document.querySelector('#eye');
const settings = document.querySelector('#settings');
const connection = document.querySelector('#connection');
const cameraButton = document.querySelector('#camera');
const cameraStatus = document.querySelector('#camera-status');
const fullscreen = document.querySelector('#fullscreen');
const floating = document.querySelector('#floating');
const windowStatus = document.querySelector('#window-status');
const video = document.createElement('video');
video.muted = true;
video.playsInline = true;

let state = { visible: false, mode: 'follow', blink: 0 };
let lastBlink = null;
let stream = null;
let detector = null;
let cameraClock = null;
let foundFace = false;
let pointer = null;
let floatingEye = null;

function sendToEye(message) {
  eye.contentWindow?.dispatchEvent(new CustomEvent('campaign-eye', { detail: message }));
  floatingEye?.contentWindow?.dispatchEvent(new CustomEvent('campaign-eye', { detail: message }));
}

function applyState(flash = false) {
  updateSound(state);
  sendToEye({
    type: 'scene', visible: state.visible, mode: state.mode, blink: flash,
    effect: state.effect, pulse: state.pulse, heartSince: state.heartSince, breath: state.breath, breathSince: state.breathSince,
  });
  if (state.visible && (state.effect ?? 'eye') === 'eye' && state.mode === 'follow' && pointer && !foundFace) sendPointer(pointer);
}
eye.addEventListener('load', () => applyState());

const room = location.hash.slice(1).match(/^([\w-]{24})\.([\w-]{24})$/);
if (room) {
  const events = new EventSource('/api/rooms/' + room[1] + '/events?key=' + room[2]);
  events.addEventListener('message', event => {
    state = JSON.parse(event.data);
    const flash = lastBlink !== null && state.blink > lastBlink;
    lastBlink = state.blink;
    connection.textContent = 'На связи с мастером';
    applyState(flash);
  });
  events.addEventListener('error', () => {
    state.visible = false;
    lastBlink = null;
    applyState();
    settings.classList.add('notice');
    connection.textContent = events.readyState === EventSource.CLOSED
      ? 'Комната недоступна. Запросите новую ссылку.'
      : 'Связь прервалась. Переподключение…';
  });
  events.addEventListener('open', () => settings.classList.remove('notice'));
} else {
  settings.open = true;
  connection.textContent = 'Откройте ссылку, которую прислал мастер.';
}

function sendPointer(point) {
  sendToEye({ type: 'point', x: point.x, y: point.y });
}

function movePointer(event) {
  pointer = {
    x: event.clientX / this.innerWidth * 2 - 1,
    y: event.clientY / this.innerHeight * 2 - 1,
  };
  if (state.visible && (state.effect ?? 'eye') === 'eye' && state.mode === 'follow' && !foundFace) sendPointer(pointer);
}
window.addEventListener('pointermove', movePointer);

function followFace() {
  const point = state.visible && (state.effect ?? 'eye') === 'eye' && state.mode === 'follow' ? detector() : null;
  if (point) sendPointer(point);
  else if (foundFace && pointer) sendPointer(pointer);
  foundFace = Boolean(point);
}

function stopCamera(message = 'Глаз следует за курсором.') {
  clearInterval(cameraClock);
  stream?.getTracks().forEach(track => track.stop());
  video.srcObject = null;
  stream = null;
  foundFace = false;
  if (pointer && state.visible && (state.effect ?? 'eye') === 'eye' && state.mode === 'follow') sendPointer(pointer);
  cameraButton.setAttribute('aria-pressed', 'false');
  cameraButton.textContent = 'Включить слежение камерой';
  cameraStatus.textContent = message;
}

cameraButton.addEventListener('click', async () => {
  if (stream) {
    stopCamera();
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    cameraStatus.textContent = 'Для камеры откройте страницу через HTTPS или localhost.';
    return;
  }
  cameraButton.disabled = true;
  cameraStatus.textContent = 'Подключение камеры…';
  try {
    detector ??= await makeFaceTracker(video);
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false, video: { width: { ideal: 640 }, height: { ideal: 480 } },
    });
    stream.getVideoTracks()[0].addEventListener('ended', () => stopCamera('Камера отключилась. Доступен курсор.'));
    video.srcObject = stream;
    await video.play();
    cameraClock = setInterval(followFace, 125);
    cameraButton.setAttribute('aria-pressed', 'true');
    cameraButton.textContent = 'Выключить камеру';
    cameraStatus.textContent = 'Камера включена. Если лицо пропадёт из кадра, доступен курсор.';
  } catch {
    stopCamera('Не удалось включить камеру. Проверьте разрешение и доступность устройства.');
  } finally {
    cameraButton.disabled = false;
  }
});

window.addEventListener('pagehide', () => { if (stream) stopCamera(); });
if (!document.fullscreenEnabled) fullscreen.hidden = true;
fullscreen.addEventListener('click', async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
    settings.open = false;
  } catch {
    fullscreen.textContent = 'Полноэкранный режим недоступен';
  }
});
document.addEventListener('fullscreenchange', () => {
  fullscreen.textContent = document.fullscreenElement ? 'Выйти из полного экрана' : 'Во весь экран';
});

if ('documentPictureInPicture' in window) {
  floating.hidden = false;
  floating.addEventListener('click', async () => {
    try {
      if (window.documentPictureInPicture.window) {
        window.documentPictureInPicture.window.close();
        return;
      }
      const overlay = await window.documentPictureInPicture.requestWindow({ width: 640, height: 360 });
      overlay.document.title = document.title;
      Object.assign(overlay.document.body.style, { margin: '0', background: '#000' });
      floatingEye = eye.cloneNode();
      Object.assign(floatingEye.style, {
        display: 'block', width: '100vw', height: '100vh', border: '0', pointerEvents: 'none',
      });
      floatingEye.addEventListener('load', () => applyState());
      overlay.document.body.append(floatingEye);
      overlay.addEventListener('pointermove', movePointer);
      overlay.addEventListener('pagehide', () => {
        floatingEye = null;
        floating.textContent = 'Окно поверх игры';
      }, { once: true });
      windowStatus.textContent = '';
      floating.textContent = 'Закрыть окно поверх игры';
      settings.open = false;
    } catch {
      windowStatus.textContent = 'Не удалось открыть окно поверх игры.';
    }
  });
}
