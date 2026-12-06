// Shared browser helpers for the hub and every game client.

// A stable id for this browser. (crypto.randomUUID is unavailable on plain-http LAN pages.)
export function getClientId() {
  let id = localStorage.getItem('hub.clientId');
  if (!id) {
    id = Array.from({ length: 4 }, () => Math.random().toString(36).slice(2, 10)).join('');
    localStorage.setItem('hub.clientId', id);
  }
  return id;
}

// Connect to a room. Reconnects automatically (phones sleep, Wi-Fi drops) until the server says the room is gone;
// then the wake-up listener and keep-alive ping are removed, so nothing is left running for a dead room.
export function connect(code, onMessage, onStatus = () => {}) {
  const clientId = getClientId();
  let ws = null;
  let retry = 0;
  let timer = null;
  let closedForGood = false;

  function open() {
    if (closedForGood) return;
    clearTimeout(timer);
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(`${proto}://${location.host}/ws`);
    ws.onopen = () => {
      retry = 0;
      onStatus('online');
      ws.send(JSON.stringify({ t: 'hello', clientId, code }));
    };
    ws.onmessage = (e) => {
      const msg = JSON.parse(e.data);
      if (msg.t === 'gone') stop();
      onMessage(msg);
    };
    ws.onclose = () => {
      if (closedForGood) return;
      onStatus('offline');
      timer = setTimeout(open, Math.min(500 * 2 ** retry++, 5000));
    };
  }

  const onVisible = () => {
    if (document.visibilityState === 'visible' && ws && ws.readyState > 1) open();
  };
  const ping = setInterval(() => ws?.readyState === 1 && ws.send('{"t":"ping"}'), 25000);
  function stop() {
    closedForGood = true;
    clearTimeout(timer);
    clearInterval(ping);
    document.removeEventListener('visibilitychange', onVisible);
  }
  document.addEventListener('visibilitychange', onVisible);
  open();

  return {
    clientId,
    send(msg) {
      if (ws?.readyState === 1) ws.send(JSON.stringify(msg));
      else toast('Reconnecting… try again in a moment.');
    },
  };
}

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

let toastTimer;
export function toast(text) {
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    document.body.append(el);
  }
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3000);
}
