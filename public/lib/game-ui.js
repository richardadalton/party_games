// Shared pieces of the game clients: player lookups, the board header, the winner banner, dice and click handling.
// The matching styles are in game-ui.css, loaded on every room page. Each game sets its colour with --g-accent.
import { esc } from './net.js';

// ---------- players ----------

export const player = (v, id) => v.players.find((p) => p.id === id);
export const nameOf = (v, id) => player(v, id)?.name ?? '?';
// "You" for the viewer, else the player's name (HTML-escaped).
export const who = (v, id, viewerId) => (id === viewerId ? 'You' : esc(nameOf(v, id)));
export const isBot = (ctx, id) => !!ctx.room.players.find((p) => p.id === id)?.bot;
export const plural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
// A sort comparator, highest first: [...players].sort(byScore()) or byScore((p) => p.total).
export const byScore = (score = (p) => p.score) => (a, b) => score(b) - score(a);
// 1-based place of `id` when players are sorted by `compare`.
export const placeOf = (v, id, compare = byScore()) => [...v.players].sort(compare).findIndex((p) => p.id === id) + 1;

// Animated "thinking…" for a computer player's turn.
export const thinking = () => ' <span class="g-thinking">thinking<i>.</i><i>.</i><i>.</i></span>';

// ---------- board layout ----------

// The board's top line: game title, where the game is up to, anything `extra` (HTML), and the room code.
export function boardHead(ctx, title, status = '', extra = '') {
  return `<header class="g-head"><h1>${title}</h1>${status ? `<span class="round">${status}</span>` : ''}${extra}
    <span class="pill code">${esc(ctx.room.code)}</span></header>`;
}

// "Ann wins!" or "Ann & Bo tie!" (names are escaped here).
export const winnersTitle = (names) => `${esc(names.join(' & '))} ${names.length > 1 ? 'tie' : 'wins'}!`;

// The end-of-game banner. `title` and `sub` are HTML; `extra` goes under them (a results list, say).
export function hero({ title, sub = '', icon = '🏆', extra = '' }) {
  return `<section class="panel g-hero"><div class="trophy">${icon}</div><div class="grow">
    <div class="who">${title}</div>${sub ? `<div class="muted">${sub}</div>` : ''}${extra}</div></section>`;
}

// The host's button back to the lobby; nothing for everyone else.
// The end-of-game vote. Each person picks Play again or Back to hub (which takes their player out of the
// room). When everyone still here wants to play again, the room goes back to the lobby. The board shows the
// tally, and the host can go to the lobby without waiting for anyone who hasn't decided.
export function playAgain(ctx) {
  const again = ctx.room.again ?? [];
  const people = ctx.room.players.filter((p) => !p.bot);
  const waiting = people.filter((p) => !again.includes(p.id));
  const tally = `<div class="g-tally">${again.length} of ${people.length} want to play again${
    waiting.length ? `<span class="muted"> · waiting for ${waiting.map((p) => (p.id === ctx.playerId ? 'you' : esc(p.name))).join(', ')}</span>` : ''
  }</div>`;
  const dontWait = ctx.isOwner && waiting.some((p) => p.id !== ctx.playerId) && (!ctx.playerId || !ctx.withBoard);
  const mine = ctx.playerId
    ? again.includes(ctx.playerId)
      ? '<button class="primary big" disabled>✓ Playing again</button>'
      : '<button class="primary big" data-act="again">Play again</button>'
    : '';
  const now = dontWait ? `<button class="big" data-act="lobby">${ctx.playerId ? 'Don’t wait' : 'Play again now'}</button>` : '';
  return `<div class="g-vote">${people.length ? tally : ''}<div class="g-end">${mine}${now}<button class="big" data-act="exit">Back to hub</button></div></div>`;
}

// ---------- dice ----------

const PIPS = { 1: [5], 2: [1, 9], 3: [1, 5, 9], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] };

// A die showing `n` (no pips for 0 or null: a blank or hidden die). `cls` adds classes such as 'rolling'.
export function die(n, cls = '', attrs = '') {
  const on = PIPS[n] || [];
  const pips = Array.from({ length: 9 }, (_, k) => `<i class="${on.includes(k + 1) ? 'on' : ''}"></i>`).join('');
  return `<div class="g-die f${n || 0} ${cls}" ${attrs}>${pips}</div>`;
}

// Has `el` not yet shown roll `rollId`? True once per new roll, so dice tumble only when they were just rolled and
// not on every re-render.
const seenRoll = new WeakMap();
export function freshRoll(el, rollId) {
  const fresh = seenRoll.get(el) !== rollId;
  seenRoll.set(el, rollId);
  return fresh;
}

// ---------- clicks ----------

// One click handler for a board or seat: a click on (or inside) an enabled [data-act] element calls
// handlers[act](element, event). 'lobby' and 'skip' work without a handler: back to the lobby, and the host's Skip.
// Back to hub: a player leaves the room first (so the others needn't wait for them), then this device goes
// to the hub, unless it still runs other players (pass-and-play), whose screens carry on.
function leave(ctx) {
  if (ctx.playerId) ctx.vote('leave');
  if (ctx.playerId && ctx.room.players.some((p) => p.mine && p.id !== ctx.playerId)) return;
  setTimeout(() => (location.href = '/'), ctx.playerId ? 200 : 0); // let the leave message go first
}

export function onActions(el, ctx, handlers = {}) {
  el.onclick = (e) => {
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled || !el.contains(b)) return;
    const act = b.dataset.act;
    if (handlers[act]) return handlers[act](b, e);
    if (act === 'lobby') return ctx.backToLobby();
    if (act === 'skip') return ctx.hostAct({ type: 'skip' });
    if (act === 'again') return ctx.vote('again');
    if (act === 'exit') return leave(ctx);
  };
}

// Clients redraw with innerHTML on every update, which would close an open <details>, clear a half-typed
// input and lose focus and scroll. Mark such an element with data-keep="<key>": keep() saves its state,
// runs draw(), and restores it onto the new element with the same key. Change the key to start afresh
// (e.g. include the round in it). The hub wraps every render and ctx.redraw() in this.
export function keep(el, draw) {
  const saved = new Map();
  for (const n of el.querySelectorAll('[data-keep]')) {
    const s = { open: n.open, scroll: n.scrollTop, focused: n === document.activeElement };
    if (n.matches('input[type=checkbox], input[type=radio]')) s.checked = n.checked;
    else if (n.matches('input, textarea, select')) s.value = n.value;
    if (s.focused && n.matches('input, textarea')) [s.start, s.end] = [n.selectionStart, n.selectionEnd];
    saved.set(n.dataset.keep, s);
  }
  draw();
  if (!saved.size) return;
  for (const n of el.querySelectorAll('[data-keep]')) {
    const s = saved.get(n.dataset.keep);
    if (!s) continue;
    if (n instanceof HTMLDetailsElement) n.open = s.open;
    if (s.checked !== undefined) n.checked = s.checked;
    if (s.value !== undefined) n.value = s.value;
    if (s.scroll) n.scrollTop = s.scroll;
    if (s.focused) {
      n.focus({ preventScroll: true });
      if (s.start != null) n.setSelectionRange(s.start, s.end);
    }
  }
}
