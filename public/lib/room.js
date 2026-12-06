// The room page: lobby (generic) and then the game's own client, loaded from
// /games/<id>/client/main.js which exports renderBoard(el, ctx) and renderSeat(el, ctx).
import { connect, esc, toast } from './net.js';
import { keep } from './game-ui.js';

// The deploy's build id, from room.html's script tag; used to cache-bust the game client.
const BUILD = new URL(import.meta.url).searchParams.get('v') || '';

const code = location.pathname.split('/').filter(Boolean).pop().toUpperCase();
const app = document.getElementById('app');
const netstatus = document.getElementById('netstatus');

let latest = null;
let mode = null; // 'lobby' | 'game' — which skeleton is currently mounted
let gameClient = null;
let gameClientLoading = null;
let activeSeat = localStorage.getItem(`hub.seat.${code}`);
let showCode = false; // a phone that isn't the host shows the join code and QR only when asked to

const conn = connect(
  code,
  (msg) => {
    if (msg.t === 'state') {
      latest = msg;
      render();
    } else if (msg.t === 'error') {
      toast(msg.message);
    } else if (msg.t === 'gone') {
      app.innerHTML = `<main class="wrap stack"><h1>Room ${esc(code)} not found</h1>
        <p class="muted">It may have finished or the server restarted.</p><p><a href="/">Back to the hub</a></p></main>`;
    }
  },
  (status) => {
    netstatus.innerHTML = status === 'online' ? '' : '<span class="pill">⚠ reconnecting…</span>';
  },
);

function render() {
  const { room } = latest;
  document.title = `${room.game.name} · ${room.code}`;
  try {
    if (room.phase === 'lobby') renderLobby(room);
    else renderGame().catch(showBroken);
  } catch (err) {
    showBroken(err);
  }
}

// A game client that fails to load or draw would otherwise leave the page frozen with no clue why.
function showBroken(err) {
  console.error('Game screen failed:', err);
  gameClientLoading = gameClient ? gameClientLoading : null; // let a reload of the client be tried next time
  mode = 'broken';
  app.innerHTML = `<section class="panel stack"><h2>Something went wrong</h2>
    <p class="muted">This screen couldn’t be drawn. The game itself is safe on the server.</p>
    <button class="primary" onclick="location.reload()">Reload</button></section>`;
}

// ---------- lobby ----------

function renderLobby(room) {
  if (mode !== 'lobby') {
    mode = 'lobby';
    app.innerHTML = `
      <main class="wrap stack">
        <header class="row"><h1 class="grow">${esc(room.game.name)}</h1><a href="/" class="muted">Hub</a></header>
        <div class="lobby">
          <section class="panel join-box stack" id="joinbox"></section>
          <section class="stack">
            <div class="panel stack"><h2>Players</h2>
              <div id="botbox" class="row bots"></div>
              <ul class="players" id="players"></ul>
              <form id="joinform" class="row">
                <input id="name" class="grow" maxlength="16" placeholder="Your name" autocomplete="off">
                <button class="primary" id="joinbtn">Join</button>
              </form>
              <div id="joinhint" class="muted"></div>
              <button id="codebtn" type="button" class="link-btn"></button>
            </div>
            <div class="panel stack" id="optionsbox"><h2>Options</h2><div class="options" id="options"></div></div>
            <div class="panel stack" id="startbox"></div>
          </section>
        </div>
      </main>`;
    app.querySelector('#joinform').addEventListener('submit', (e) => {
      e.preventDefault();
      const input = app.querySelector('#name');
      if (!input.value.trim()) return input.focus();
      conn.send({ t: 'join', name: input.value });
      input.value = '';
    });
  }

  const mine = room.players.filter((p) => p.mine);
  const full = room.players.length >= room.game.maxPlayers;

  // The code and QR are for the TV (or the host's phone when there's no TV). A phone that came here to join
  // doesn't need them, but can show them on request so friends can join from it.
  const alwaysCode = room.isDisplay || room.isOwner;
  const showJoin = alwaysCode || showCode;
  const codebtn = app.querySelector('#codebtn');
  codebtn.style.display = alwaysCode ? 'none' : '';
  codebtn.textContent = showCode ? 'Hide the code' : 'Invite others: show the code';
  app.querySelector('.lobby').classList.toggle('no-join', !showJoin);
  const joinbox = app.querySelector('#joinbox');
  joinbox.style.display = showJoin ? '' : 'none';
  if (showJoin && !joinbox.childElementCount) {
    joinbox.innerHTML = `
      <div class="muted">Join at <b>${esc(room.joinUrl.replace(/\/room\/.*/, ''))}</b> with code</div>
      <div class="code">${esc(room.code)}</div>
      <img src="/qr.svg?text=${encodeURIComponent(room.joinUrl)}" alt="QR code to join">
      <div class="muted">or scan to join</div>`;
  }

  app.querySelector('#players').innerHTML =
    room.players
      .map(
        (p) => `<li><span class="dot ${p.connected ? '' : 'off'}"></span>
          <span class="grow">${p.bot ? '🤖 ' : ''}${esc(p.name)}${p.mine ? ' <span class="pill">this device</span>' : ''}${p.bot ? ' <span class="pill">computer</span>' : ''}</span>
          ${p.mine || room.isOwner ? `<button data-leave="${p.id}" title="Remove">✕</button>` : ''}</li>`,
      )
      .join('') || '<li class="muted">No one yet.</li>';

  app.querySelector('#joinbtn').textContent = mine.length ? 'Add player' : 'Join';
  app.querySelector('#name').placeholder = mine.length ? 'Another player on this device' : 'Your name';
  app.querySelector('#joinform').style.display = full ? 'none' : '';
  app.querySelector('#joinhint').textContent = full
    ? 'The room is full.'
    : room.isDisplay && !mine.length
      ? 'Players join on their phones — or add players here to share this screen.'
      : mine.length
        ? 'Sharing one device? Add more players and take turns.'
        : '';

  // Computer players: the host picks how many, up to the free seats. Above the list, so the buttons stay put as it grows.
  const botbox = app.querySelector('#botbox');
  const bots = room.players.filter((p) => p.bot).length;
  const maxBots = room.game.maxPlayers - (room.players.length - bots);
  botbox.style.display = room.bots && room.isOwner ? '' : 'none';
  if (room.bots && room.isOwner) {
    botbox.innerHTML = `<span class="grow muted">Computer players</span>
      <button data-bots="${bots - 1}" ${bots <= 0 ? 'disabled' : ''} aria-label="Fewer computer players">−</button>
      <b class="botcount">${bots}</b>
      <button data-bots="${bots + 1}" ${bots >= maxBots ? 'disabled' : ''} aria-label="More computer players">+</button>`;
  }

  const opts = room.game.options || [];
  app.querySelector('#optionsbox').style.display = opts.length ? '' : 'none';
  const optsEl = app.querySelector('#options');
  if (!optsEl.contains(document.activeElement)) {
    optsEl.innerHTML = opts
      .map((o) => {
        const current = room.options[o.key];
        if (!room.isOwner) {
          const c = o.choices.find((c) => c.value === current);
          return `<span class="muted">${esc(o.label)}</span><span>${esc(c?.label ?? current)}</span>`;
        }
        return `<label for="opt-${o.key}" class="muted">${esc(o.label)}</label>
          <select id="opt-${o.key}" data-option="${esc(o.key)}">${o.choices
            .map((c) => `<option value="${esc(JSON.stringify(c.value))}" ${c.value === current ? 'selected' : ''}>${esc(c.label)}</option>`)
            .join('')}</select>`;
      })
      .join('');
  }

  const n = room.players.length;
  const { minPlayers: min } = room.game;
  app.querySelector('#startbox').innerHTML = room.isOwner
    ? `<button class="primary big" data-start ${n < min ? 'disabled' : ''}>Start game</button>
       <div class="muted">${n < min ? `Waiting for at least ${min} player${min > 1 ? 's' : ''}.` : `${n} player${n > 1 ? 's' : ''} ready to go.`}</div>`
    : `<div class="muted">${room.ownerConnected ? 'Waiting for the host to start the game…' : 'The host is disconnected.'}</div>`;
}

app.addEventListener('click', (e) => {
  if (mode !== 'lobby') return;
  const leave = e.target.closest('[data-leave]')?.dataset.leave;
  if (leave) conn.send({ t: 'leave', playerId: leave });
  const bots = e.target.closest('[data-bots]:not(:disabled)')?.dataset.bots;
  if (bots !== undefined) conn.send({ t: 'bots', count: Number(bots) });
  if (e.target.closest('[data-start]')) conn.send({ t: 'start' });
  if (e.target.closest('#codebtn')) {
    showCode = !showCode;
    render();
    if (showCode) app.querySelector('#joinbox').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
});
app.addEventListener('change', (e) => {
  const key = mode === 'lobby' && e.target.dataset?.option;
  if (key) conn.send({ t: 'options', options: { [key]: JSON.parse(e.target.value) } });
});

// ---------- game ----------

async function renderGame() {
  const { room, board, seats } = latest;
  if (!gameClient) {
    if (!gameClientLoading) {
      const base = `/games/${room.game.id}/client`;
      document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: `${base}/style.css?v=${BUILD}` }));
      gameClientLoading = import(`${base}/main.js?v=${BUILD}`).then((m) => (gameClient = m));
    }
    await gameClientLoading;
    return render(); // re-render with whatever state is latest now
  }

  const mine = room.players.filter((p) => p.mine);
  const showBoard = room.isDisplay || mine.length === 0;
  const showSeat = mine.length > 0;
  const layoutKey = `${showBoard}-${showSeat}-${mine.map((p) => p.id).join(',')}`;

  if (mode !== 'game' || app.dataset.layout !== layoutKey) {
    mode = 'game';
    app.dataset.layout = layoutKey;
    app.innerHTML = `<div class="layout ${showBoard && showSeat ? 'both' : ''}">
      ${showBoard ? '<section id="board"></section>' : ''}
      ${showSeat ? '<section><div class="seat-tabs" id="seattabs"></div><div id="seat"></div></section>' : ''}
    </div>`;
    app.querySelector('#seattabs')?.addEventListener('click', (e) => {
      const id = e.target.closest('[data-seat]')?.dataset.seat;
      if (!id) return;
      activeSeat = id;
      localStorage.setItem(`hub.seat.${code}`, id);
      renderGame();
    });
  }

  const ctx = (playerId, view) => ({
    view,
    room,
    playerId,
    isOwner: room.isOwner,
    withBoard: showBoard, // the board is on the same screen, so a seat can skip what the board already shows
    act: (action) => conn.send({ t: 'action', playerId, action }),
    hostAct: (action) => conn.send({ t: 'hostAction', action }),
    backToLobby: () => conn.send({ t: 'lobby' }),
    vote: (choice) => conn.send({ t: 'endVote', playerId, choice }), // after a game: 'again' or 'leave'
    toast,
  });

  // Draw one view, keeping the state of its data-keep elements; ctx.redraw() lets the game redraw it itself.
  const draw = (el, render, c) => {
    c.redraw = () => keep(el, () => render(el, c));
    c.redraw();
  };
  if (showBoard) draw(app.querySelector('#board'), gameClient.renderBoard, ctx(null, board));
  if (showSeat) {
    if (!mine.some((p) => p.id === activeSeat)) activeSeat = mine[0].id;
    const tabs = app.querySelector('#seattabs');
    tabs.style.display = mine.length > 1 ? '' : 'none';
    tabs.innerHTML = mine
      .map((p) => `<button data-seat="${p.id}" class="${p.id === activeSeat ? 'on' : ''}">${esc(p.name)}</button>`)
      .join('');
    draw(app.querySelector('#seat'), gameClient.renderSeat, ctx(activeSeat, seats[activeSeat]));
  }
}
