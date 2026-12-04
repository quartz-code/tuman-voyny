'use strict';

const visibility = document.querySelector('#visibility');
const toggle = document.querySelector('#toggle');
const blink = document.querySelector('#blink');
const hideAll = document.querySelector('#hide-all');
const effects = document.querySelector('#effects');
const lungControls = document.querySelector('#lung-controls');
const breath = document.querySelector('#breath');
const restartBreath = document.querySelector('#restart-breath');
const effectNames = { eye: 'глаз', heart: 'сердце', lungs: 'лёгкие' };
const effectStatuses = { eye: 'Виден глаз', heart: 'Видно сердце', lungs: 'Видны лёгкие' };
const heartControls = document.querySelector('#heart-controls');
const pulse = document.querySelector('#pulse');
const restartPulse = document.querySelector('#restart-pulse');
const modes = document.querySelector('#modes');
const viewer = document.querySelector('#viewer');
const copy = document.querySelector('#copy');
const open = document.querySelector('#open');
const status = document.querySelector('#status');
const newRoom = document.querySelector('#new-room');
const target = document.querySelector('#target');
const hostAuth = document.querySelector('#host-auth');
const passphrase = document.querySelector('#passphrase');
const storageKey = 'tuman-voyny-room';

let room;
let state;
let players = [];
let sending = false;
let stopLive;
let effect = 'eye';

function roomRequest(method, command, suffix = '') {
  return fetch('/api/rooms/' + room.id + suffix, {
    method,
    headers: {
      Authorization: 'Bearer ' + room.masterKey,
      'Content-Type': 'application/json',
    },
    body: command && JSON.stringify(command),
    signal: AbortSignal.timeout(7000),
  });
}

function syncControls(pending = sending) {
  const view = players.find(player => player.id === target.value)?.state ?? state;
  toggle.disabled = pending;
  const currentEffect = view.effect ?? 'eye';
  const showingSelected = view.visible && currentEffect === effect;
  toggle.textContent = (showingSelected ? 'Скрыть ' : 'Показать ') + effectNames[effect];
  visibility.textContent = view.visible ? effectStatuses[currentEffect] : 'Скрыт';
  visibility.classList.toggle('active', view.visible);
  blink.hidden = effect !== 'eye';
  blink.disabled = pending || !showingSelected;
  effects.disabled = pending;
  modes.hidden = effect !== 'eye';
  heartControls.hidden = effect !== 'heart';
  heartControls.disabled = pending;
  lungControls.hidden = effect !== 'lungs';
  lungControls.disabled = pending;
  if (!pending) breath.value = view.breath ?? 'steady';
  if (!pending) pulse.value = view.pulse ?? 'steady';
  hideAll.disabled = pending;
  hideAll.hidden = !players.some(player => player.online && player.state.visible)
    || (!target.value && view.visible);
  modes.disabled = pending;
  if (!pending) modes.querySelector('input[value="' + view.mode + '"]').checked = true;
}

async function connect(code = '') {
  newRoom.hidden = true;
  hostAuth.hidden = true;
  status.textContent = 'Подключение…';
  try {
    const saved = sessionStorage.getItem(storageKey);
    if (saved) {
      room = JSON.parse(saved);
      const response = await roomRequest('GET');
      if (!response.ok) throw new Error('Комната закрыта. Создайте новую и обновите ссылку у игроков.');
      state = await response.json();
    } else {
      const response = await fetch('/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passphrase: code }),
      });
      if (response.status === 401) {
        hostAuth.hidden = false;
        status.textContent = code ? 'Неверный код мастера.' : '';
        return;
      }
      if (!response.ok) throw new Error('Не удалось создать комнату.');
      room = await response.json();
      state = room.state;
      sessionStorage.setItem(storageKey, JSON.stringify(room));
    }
    const url = new URL('/player', location.origin);
    url.hash = room.id + '.' + room.viewerKey;
    viewer.value = open.href = url.href;
    open.hidden = false;
    copy.disabled = false;
    status.textContent = '';
    syncControls();
    stopLive?.();
    stopLive = connectLiveHost(room, roomRequest, snapshot => {
      state = snapshot.state;
      players = snapshot.players;
      const selected = target.value;
      target.replaceChildren(new Option('Вся группа', ''), ...players.filter(p => p.online).map(p => new Option(p.name, p.id)));
      if ([...target.options].some(option => option.value === selected)) target.value = selected;
      syncControls();
    }, () => {
      players = [];
      target.replaceChildren(new Option('Вся группа', ''));
      syncControls(true);
      open.hidden = true;
      copy.disabled = true;
      newRoom.hidden = false;
    });
  } catch (error) {
    status.textContent = error.message;
    newRoom.hidden = false;
  }
}

async function send(command, destination = target.value) {
  if (sending) return;
  sending = true;
  syncControls();
  try {
    const response = await roomRequest('PATCH', command, destination ? '/players/' + destination + '/scene' : '');
    if (!response.ok) {
      if (response.status === 404) newRoom.hidden = false;
      throw new Error('Команда не дошла. Проверьте соединение.');
    }
    const updated = await response.json();
    if (destination) {
      const player = players.find(person => person.id === destination);
      if (player) player.state = updated;
    } else state = updated;
    status.textContent = '';
  } catch (error) {
    status.textContent = error.message;
  } finally {
    sending = false;
    syncControls();
  }
}

target.addEventListener('change', () => syncControls());
toggle.addEventListener('click', () => {
  const view = players.find(player => player.id === target.value)?.state ?? state;
  const showingSelected = view.visible && (view.effect ?? 'eye') === effect;
  send(showingSelected ? { visible: false } : { visible: true, effect });
});
hostAuth.addEventListener('submit', event => {
  event.preventDefault();
  connect(passphrase.value);
  passphrase.value = '';
});
blink.addEventListener('click', () => send({ blink: true }));
hideAll.addEventListener('click', () => send({ visible: false }, ''));
effects.addEventListener('change', event => {
  effect = event.target.value;
  syncControls();
});
breath.addEventListener('change', () => send({ breath: breath.value }));
restartBreath.addEventListener('click', () => send({ breath: breath.value }));
pulse.addEventListener('change', () => send({ pulse: pulse.value }));
restartPulse.addEventListener('click', () => send({ pulse: pulse.value }));
modes.addEventListener('change', event => send({ mode: event.target.value }));
copy.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(viewer.value);
    status.textContent = 'Ссылка скопирована.';
  } catch {
    viewer.focus();
    viewer.select();
    status.textContent = 'Скопируйте выделенную ссылку.';
  }
});
newRoom.addEventListener('click', () => {
  sessionStorage.removeItem(storageKey);
  connect();
});
connect();
