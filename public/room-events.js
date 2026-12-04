'use strict';

function openRoomEvents(url, { opened, lost, messages }) {
  let stream;
  let timer;

  function connect() {
    stream = new EventSource(url);
    function expectHeartbeat() {
      clearTimeout(timer);
      timer = setTimeout(() => {
        stream.close();
        lost(false);
        connect();
      }, 25000);
    }

    stream.addEventListener('open', () => {
      expectHeartbeat();
      opened?.();
    });
    stream.addEventListener('ping', expectHeartbeat);
    for (const [type, handle] of Object.entries(messages)) {
      stream.addEventListener(type, event => {
        expectHeartbeat();
        handle(JSON.parse(event.data));
      });
    }
    stream.addEventListener('error', () => {
      clearTimeout(timer);
      lost(stream.readyState === EventSource.CLOSED);
    });
  }

  connect();
  return {
    get readyState() { return stream.readyState; },
    close() {
      clearTimeout(timer);
      stream.close();
    },
  };
}
