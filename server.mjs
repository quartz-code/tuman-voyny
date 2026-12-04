import http from 'node:http';
import { heartbeat, hostPassphrase, live, makeRoom, mint, updateScene } from './live.mjs';
import { readFile } from 'node:fs/promises';

const port = Number(process.env.PORT ?? 8787);
const host = process.env.HOST ?? '127.0.0.1';
const rooms = new Map();
const roomLifetime = 6 * 60 * 60 * 1000;
const staticFiles = new Map([
  ['/', ['master.html', 'text/html']],
  ['/player', ['player.html', 'text/html']],
  ['/desktop', ['desktop.html', 'text/html']],
  ['/desktop.js', ['desktop.js', 'text/javascript']],
  ['/room-events.js', ['room-events.js', 'text/javascript']],
  ['/host-live.js', ['host-live.js', 'text/javascript']],
  ['/face.js', ['face.js', 'text/javascript']],
  ['/ascii-style.js', ['ascii-style.js', 'text/javascript']],
  ['/heart-pulse.js', ['heart-pulse.js', 'text/javascript']],
  ['/heart-audio.js', ['heart-audio.js', 'text/javascript']],
  ['/heart.js', ['heart.js', 'text/javascript']],
  ['/heart.webp', ['heart.webp', 'image/webp']],
  ['/lung-breath.js', ['lung-breath.js', 'text/javascript']],
  ['/lungs.js', ['lungs.js', 'text/javascript']],
  ['/lungs.webp', ['lungs.webp', 'image/webp']],
  ['/eye.html', ['eye.html', 'text/html']],
  ['/master.js', ['master.js', 'text/javascript']],
  ['/player.js', ['player.js', 'text/javascript']],
  ['/style.css', ['style.css', 'text/css']],
  ['/vendor/pico.js', ['vendor/pico.js', 'text/javascript']],
  ['/vendor/facefinder', ['vendor/facefinder', 'application/octet-stream']],
]);

function json(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(body));
}

async function bodyOf(request, limit = 1024) {
  let body = '';
  try {
    for await (const chunk of request) {
      body += chunk;
      if (body.length > limit) return null;
    }
    return JSON.parse(body);
  } catch {
    return null;
  }
}

const server = http.createServer(async (request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('Referrer-Policy', 'no-referrer');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  if (!request.url.startsWith('/') || request.url.startsWith('//')) {
    return json(response, 400, { error: 'Некорректный адрес' });
  }
  const { pathname, searchParams } = new URL('http://localhost' + request.url);

  if (request.method === 'POST' && pathname === '/api/rooms') {
    if (rooms.size >= 100) return json(response, 503, { error: 'Нет свободных комнат' });
    if (hostPassphrase && (await bodyOf(request))?.passphrase !== hostPassphrase) {
      return json(response, 401, { error: 'Введите код мастера.' });
    }
    const id = mint();
    const room = makeRoom();
    rooms.set(id, room);
    return json(response, 201, { id, masterKey: room.masterKey, viewerKey: room.viewerKey, state: room.state });
  }

  const match = pathname.match(/^\/api\/rooms\/([\w-]{24})(?:\/(.*))?$/);
  if (match) {
    const room = rooms.get(match[1]);
    if (!room) {
      // EventSource treats 204 as a terminal end, including after server restarts.
      if (request.method === 'GET' && /\/(?:events|host-events)$/.test(pathname)) {
        response.writeHead(204).end();
        return;
      }
      return json(response, 404, { error: 'Комната не найдена' });
    }
    const rest = match[2] ?? '';
    const authorized = request.headers.authorization === 'Bearer ' + room.masterKey;
    if (rest === 'events' && request.method === 'GET') {
      if (searchParams.get('key') !== room.viewerKey) return json(response, 403, {});
      if (room.streams.size >= 24) return json(response, 503, {});
      response.writeHead(200, { 'Content-Type': 'text/event-stream', 'X-Accel-Buffering': 'no' });
      response.write('data: ' + JSON.stringify(room.state) + '\n\n');
      room.streams.add(response);
      response.on('close', () => room.streams.delete(response));
      return;
    }
    if (rest) return live({ request, response, searchParams, room, route: rest.split('/'), json, bodyOf, authorized });
    if (authorized && request.method === 'GET') return json(response, 200, room.state);
    if (authorized && request.method === 'PATCH') {
      if (!updateScene(room, await bodyOf(request))) return json(response, 400, { error: 'Команда недоступна' });
      room.touched = Date.now();
      return json(response, 200, room.state);
    }
    return json(response, 403, {});
  }

  const file = staticFiles.get(pathname);
  if (request.method === 'GET' && file) {
    try {
      const content = await readFile(new URL('./public/' + file[0], import.meta.url));
      if (file[1] === 'text/html') {
        const inlineEye = pathname === '/eye.html' ? " 'unsafe-inline'" : '';
        response.setHeader('Content-Security-Policy',
          "default-src 'self'; script-src 'self'" + inlineEye + "; style-src 'self'" + inlineEye
          + "; img-src 'self' blob:; frame-ancestors 'self'; base-uri 'none'; object-src 'none'; form-action 'self'");
      }
      response.writeHead(200, { 'Content-Type': file[1] + (file[1].startsWith('text/') ? '; charset=utf-8' : '') });
      response.end(content);
      return;
    } catch (error) {
      console.error(error.message);
      return json(response, 500, { error: 'Ошибка чтения файла' });
    }
  }
  json(response, 404, { error: 'Страница не найдена' });
});

setInterval(() => {
  const now = Date.now();
  for (const [id, room] of rooms) {
    if (!heartbeat(room) && now - room.touched > roomLifetime) rooms.delete(id);
  }
}, 10000).unref();

server.listen(port, host, () => console.log('Пульт мастера: http://' + host + ':' + port + '/'));
