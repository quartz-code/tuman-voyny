'use strict';

function connectLiveHost(room, request, onState, onClosed) {
  const cards = document.querySelector('#player-cards');
  const status = document.querySelector('#players-status');
  const channels = new Map();

  function stop(channel) {
    channel.camera = false;
    channel.generation++;
    if (channel.url) URL.revokeObjectURL(channel.url);
    channel.url = null;
    channel.image.removeAttribute('src');
    channel.image.hidden = true;
    channel.detail.textContent = 'Камера выключена';
  }

  function makeCard(player) {
    const card = document.createElement('article');
    const name = document.createElement('strong');
    const image = document.createElement('img');
    const detail = document.createElement('p');
    name.textContent = player.name;
    image.alt = 'Камера игрока ' + player.name;
    image.hidden = true;
    detail.textContent = 'Камера выключена';
    card.append(name, image, detail);
    cards.append(card);
    return { card, image, detail, camera: false, generation: 0 };
  }

  async function watch(id, channel) {
    const generation = ++channel.generation;
    channel.detail.textContent = 'Ожидание видео…';
    let after = '';
    let seen = Date.now();
    while (channel.camera && channel.generation === generation) {
      try {
        const response = await request('GET', undefined, '/players/' + id + '/frame?after=' + after);
        if (!response.ok) throw new Error();
        if (response.status === 200) {
          const image = await response.blob();
          if (!channel.camera || channel.generation !== generation) return;
          const previous = channel.url;
          channel.url = URL.createObjectURL(image);
          channel.image.src = channel.url;
          channel.image.hidden = false;
          if (previous) URL.revokeObjectURL(previous);
          after = response.headers.get('X-Frame-Number') ?? '';
          seen = Date.now();
          channel.detail.textContent = 'Камера в эфире';
        } else if (Date.now() - seen > 4000) {
          channel.detail.textContent = 'Ожидание видео…';
          channel.image.hidden = true;
        }
      } catch {
        if (channel.generation !== generation) return;
        channel.detail.textContent = 'Связь с камерой прервалась.';
        channel.image.hidden = true;
      }
      await new Promise(resolve => setTimeout(resolve, 155));
    }
  }

  function updatePlayers(snapshot) {
    onState(snapshot);
    const online = new Set(snapshot.players.filter(player => player.online).map(player => player.id));
    for (const [id, channel] of channels) {
      if (online.has(id)) continue;
      stop(channel);
      channel.card.remove();
      channels.delete(id);
    }
    for (const player of snapshot.players) {
      if (!player.online) continue;
      let channel = channels.get(player.id);
      if (!channel) {
        channel = makeCard(player);
        channels.set(player.id, channel);
      }
      if (channel.camera === player.camera) continue;
      if (player.camera) {
        channel.camera = true;
        watch(player.id, channel);
      } else stop(channel);
    }
    status.textContent = online.size ? '' : 'Игроки появятся здесь после подключения.';
  }

  function clear() {
    for (const channel of channels.values()) stop(channel);
    channels.clear();
    cards.replaceChildren();
  }

  const events = openRoomEvents('/api/rooms/' + room.id + '/host-events?key=' + room.masterKey, {
    messages: { players: updatePlayers },
    lost(closed) {
      clear();
      if (closed) {
        status.textContent = 'Комната закрыта.';
        onClosed();
      } else status.textContent = 'Связь со списком игроков прервалась. Переподключение…';
    },
  });

  return () => {
    events.close();
    clear();
  };
}
