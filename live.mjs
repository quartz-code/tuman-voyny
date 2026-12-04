import { randomBytes } from 'node:crypto';

const mint = () => randomBytes(18).toString('base64url');
const effects = new Set(['eye', 'heart', 'lungs']);
const breaths = new Set(['steady', 'panic', 'weak', 'irregular', 'last', 'stopped']);
const pulses = new Set(['steady', 'rising', 'panic', 'weak', 'irregular', 'last', 'stopped']);
const modes = new Set(['follow', 'stare', 'wander']);
const hostPassphrase = process.env.HOST_PASSPHRASE;

function send(stream, event, body) {
  if (!stream.write('event: ' + event + '\ndata: ' + JSON.stringify(body) + '\n\n')) stream.destroy();
}

function publish(streams, event, body) {
  for (const stream of streams) send(stream, event, body);
}

function list(room) {
  return [...room.players.values()].map(({ id, name, state, online, camera }) => ({ id, name, state, online, camera }));
}

function updateMaster(room) {
  publish(room.hosts, 'players', { state: room.state, players: list(room) });
}

function patch(state, command, cueTime) {
  if (typeof command?.visible === 'boolean') {
    if ('effect' in command && !effects.has(command.effect)) return false;
    const effect = command.effect ?? state.effect;
    if (command.visible && (!state.visible || state.effect !== effect)) {
      if (effect === 'heart') state.heartSince = cueTime;
      if (effect === 'lungs') state.breathSince = cueTime;
    }
    state.visible = command.visible;
    state.effect = effect;
  } else if (breaths.has(command?.breath)) {
    state.breath = command.breath;
    state.breathSince = cueTime;
  } else if (pulses.has(command?.pulse)) {
    state.pulse = command.pulse;
    state.heartSince = cueTime;
  } else if (modes.has(command?.mode)) state.mode = command.mode;
  else if (command?.blink === true && state.visible && state.effect === 'eye') state.blink++;
  else return false;
  return true;
}

function updateScene(room, command, target) {
  const cueTime = Date.now();
  if (target) {
    if (!patch(target.state, command, cueTime)) return false;
    publish(target.streams, 'scene', target.state);
  } else {
    if (!patch(room.state, command, cueTime)) return false;
    for (const player of room.players.values()) {
      if (patch(player.state, command, cueTime)) publish(player.streams, 'scene', player.state);
    }
    const message = 'data: ' + JSON.stringify(room.state) + '\n\n';
    for (const stream of room.streams) if (!stream.write(message)) stream.destroy();
  }
  updateMaster(room);
  return true;
}

function openStream(response, streams, onClose) {
  response.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'X-Accel-Buffering': 'no',
  });
  response.flushHeaders();
  streams.add(response);
  response.on('close', () => {
    streams.delete(response);
    onClose?.();
  });
}

async function readFrame(request) {
  const capacity = 96 * 1024;
  if (Number(request.headers['content-length']) > capacity) return null;
  let length = 0;
  const parts = [];
  try {
    for await (const part of request) {
      length += part.length;
      if (length > capacity) return null;
      parts.push(part);
    }
  } catch { return null; }
  const image = Buffer.concat(parts);
  if (image[0] !== 255 || image[1] !== 216 || image.at(-2) !== 255 || image.at(-1) !== 217) return null;
  return image;
}

export function makeRoom() {
  const state = { visible: false, effect: 'eye', mode: 'follow', blink: 0, pulse: 'steady', heartSince: 0, breath: 'steady', breathSince: 0 };
  return { masterKey: mint(), viewerKey: mint(), state, streams: new Set(), hosts: new Set(), players: new Map(), touched: Date.now() };
}

export { hostPassphrase, mint };

export async function live({ request, response, searchParams, room, route, json, bodyOf, authorized }) {
  const { method } = request;
  const [action, playerId, playerAction] = route;
  if (action === 'host-events' && method === 'GET') {
    if (searchParams.get('key') !== room.masterKey) return json(response, 403, {});
    openStream(response, room.hosts);
    send(response, 'players', { state: room.state, players: list(room) });
    return;
  }
  if (action === 'join' && method === 'POST') {
    const body = await bodyOf(request);
    if (body?.invite !== room.viewerKey) return json(response, 403, {});
    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 40) : '';
    if (!name) return json(response, 400, { error: 'Введите имя.' });
    if (room.players.size >= 24) {
      const oldest = [...room.players.values()].find(player => !player.online);
      if (!oldest) return json(response, 503, { error: 'В комнате нет свободных мест.' });
      room.players.delete(oldest.id);
    }
    const player = { id: mint(), key: mint(), name, online: false, camera: false, frame: null, frameNumber: 0, lastFrameAt: 0, lastUploadAt: 0, state: { ...room.state }, streams: new Set() };
    room.players.set(player.id, player);
    return json(response, 201, { id: player.id, key: player.key });
  }
  const player = action === 'players' && room.players.get(playerId);
  if (!player) return json(response, 404, {});
  const playerAuthorized = request.headers.authorization === 'Bearer ' + player.key;
  if (playerAction === 'events' && method === 'GET') {
    if (searchParams.get('key') !== player.key) return json(response, 403, {});
    openStream(response, player.streams, () => {
      if (player.streams.size) return;
      player.online = false;
      player.camera = false;
      player.frame = null;
      player.lastFrameAt = 0;
      player.lastUploadAt = 0;
      updateMaster(room);
    });
    player.online = true;
    send(response, 'scene', player.state);
    updateMaster(room);
    return;
  }
  if (playerAction === 'scene' && method === 'PATCH' && authorized) {
    const command = await bodyOf(request);
    if (!updateScene(room, command, player)) return json(response, 400, {});
    room.touched = Date.now();
    return json(response, 200, player.state);
  }
  if (playerAction === 'camera' && method === 'POST' && playerAuthorized) {
    const body = await bodyOf(request);
    if (typeof body?.enabled !== 'boolean') return json(response, 400, {});
    const enabled = body.enabled && player.online;
    if (player.camera !== enabled) {
      player.camera = enabled;
      player.frame = null;
      player.lastFrameAt = 0;
      player.lastUploadAt = 0;
      updateMaster(room);
    }
    return json(response, 200, {});
  }
  if (playerAction === 'frame' && method === 'POST' && playerAuthorized) {
    if (!player.online || !player.camera) return json(response, 409, {});
    if (request.headers['content-type'] !== 'image/jpeg') return json(response, 415, {});
    const now = Date.now();
    if (now - player.lastUploadAt < 100) return json(response, 429, {});
    player.lastUploadAt = now;
    const image = await readFrame(request);
    if (!image) return json(response, 400, {});
    if (player.camera && player.online && player.lastUploadAt === now) {
      player.frame = image;
      player.lastFrameAt = now;
      player.frameNumber++;
    }
    response.writeHead(204).end();
    return;
  }
  if (playerAction === 'frame' && method === 'GET' && authorized) {
    if (!player.camera || !player.frame || Date.now() - player.lastFrameAt > 4000
        || searchParams.get('after') === String(player.frameNumber)) {
      response.writeHead(204).end();
      return;
    }
    response.writeHead(200, {
      'Content-Type': 'image/jpeg', 'Content-Length': player.frame.length,
      'X-Frame-Number': player.frameNumber,
    });
    response.end(player.frame);
    return;
  }
  return json(response, 403, {});
}

export function heartbeat(room) {
  let active = false;
  for (const streams of [room.streams, room.hosts, ...[...room.players.values()].map(player => player.streams)]) {
    if (streams.size) active = true;
    publish(streams, 'ping', null);
  }
  return active;
}

export { updateScene };
