// Goofspiel client. The hub calls renderBoard() for shared screens and renderSeat() for a player's device.
import { esc } from '/lib/net.js';
import { boardHead, byScore, hero, nameOf, onActions, placeOf, playAgain, player, winnersTitle } from '/lib/game-ui.js';

const RANK = { 1: 'A', 11: 'J', 12: 'Q', 13: 'K' };
const rank = (n) => RANK[n] ?? String(n);
const COLORS = ['#60a5fa', '#f472b6', '#facc15', '#a78bfa', '#34d399', '#fb923c', '#f87171', '#22d3ee'];
const sum = (a) => a.reduce((t, n) => t + n, 0);
const colorOf = (v, id) => COLORS[v.players.findIndex((p) => p.id === id) % COLORS.length];

// A playing card. Prizes are diamonds; each player's bids are spades in their own colour.
function card(n, { kind = 'bid', color = '', cls = '', attrs = '' } = {}) {
  if (kind === 'back') return `<div class="gs-card back ${cls}" style="--pc:${color}"></div>`;
  if (kind === 'slot') return `<div class="gs-card slot ${cls}"></div>`;
  const suit = kind === 'prize' ? '♦' : '♠';
  const tag = attrs.includes('data-card') ? 'button' : 'div';
  return `<${tag} class="gs-card face ${kind} ${cls}" style="--pc:${color}" ${attrs}>
    <span class="corner">${rank(n)}<i>${suit}</i></span><span class="pip">${suit}</span><span class="corner b">${rank(n)}<i>${suit}</i></span></${tag}>`;
}

// The prize up for grabs, with anything carried over from tied rounds tucked behind it.
function prizeHtml(v) {
  if (v.phase === 'bid') {
    const carried = v.pot.length
      ? `<div class="gs-worth">Worth <b>${v.potValue}</b> <span class="muted">(${v.prize} + ${sum(v.pot)} carried over)</span></div>`
      : `<div class="gs-worth">Worth <b>${v.prize}</b></div>`;
    return `<div class="gs-prize">${v.pot.map((n) => card(n, { kind: 'prize', cls: 'under' })).join('')}${card(v.prize, { kind: 'prize', cls: 'big' })}</div>${carried}`;
  }
  const l = v.last;
  return `<div class="gs-prize">${l.prizes.map((n, i) => card(n, { kind: 'prize', cls: i < l.prizes.length - 1 ? 'under' : 'big' })).join('')}</div>
    <div class="gs-worth">Worth <b>${l.value}</b></div>`;
}

function outcomeText(v, viewerId) {
  const l = v.last;
  if (l.outcome === 'won') {
    const you = l.winner === viewerId;
    return `${you ? '🎉 You win' : `<b style="color:${colorOf(v, l.winner)}">${esc(nameOf(v, l.winner))}</b> wins`} ${l.value} with ${you ? 'your' : 'a'} ${rank(l.top)}!`;
  }
  const who = l.tied.map((id) => esc(nameOf(v, id))).join(' & ');
  return `${who} tied on ${rank(l.top)}. ${l.outcome === 'carried' ? 'The prize rolls over to the next card!' : 'The prize is thrown away.'}`;
}

// Each player's bid this round: face down once placed, face up on the reveal.
function bidsRow(v) {
  return `<div class="gs-bids">${v.players
    .map((p) => {
      const c = colorOf(v, p.id);
      let slot;
      if (v.phase === 'reveal') {
        const won = v.last.winner === p.id;
        const tied = !v.last.winner && v.last.tied.includes(p.id);
        slot = card(v.last.bids[p.id], { color: c, cls: `flip ${won ? 'won' : ''} ${tied ? 'tied' : ''}` });
      } else {
        slot = p.bid ? card(0, { kind: 'back', color: c, cls: 'drop' }) : card(0, { kind: 'slot' });
      }
      return `<div class="gs-player"><div class="nm" style="color:${c}">${esc(p.name)}</div>${slot}<div class="pts">${p.score}</div></div>`;
    })
    .join('')}</div>`;
}

// The cards a player has left, as a strip from A to K: everyone can see what's been spent.
function handStrip(v, p) {
  return `<span class="gs-strip">${Array.from({ length: v.size }, (_, i) => `<i class="${p.hand.includes(i + 1) ? '' : 'used'}">${rank(i + 1)}</i>`).join('')}</span>`;
}

function scoreList(v, { strips = true } = {}) {
  const gain = v.phase === 'reveal' && v.last.winner ? v.last.winner : null;
  return `<ol class="gs-scores">${[...v.players]
    .sort(byScore())
    .map((p) => `<li class="${v.winners.includes(p.id) ? 'win' : ''}">
      <div class="row"><span class="dot" style="background:${colorOf(v, p.id)}"></span><span class="grow nm">${esc(p.name)}</span>
        ${gain === p.id ? `<span class="gain">+${v.last.value}</span>` : ''}<b>${p.score}</b></div>
      ${strips && v.phase !== 'over' ? handStrip(v, p) : ''}</li>`)
    .join('')}</ol>`;
}

function upcomingHtml(v) {
  if (!v.upcoming.length) return '<div class="muted g-small">This is the last prize.</div>';
  return `<div class="gs-upcoming">${v.upcoming.map((n) => `<span>${rank(n)}</span>`).join('')}</div>`;
}

function finalHero(v) {
  const best = Math.max(...v.players.map((p) => p.score));
  return hero({ title: winnersTitle(v.winners.map((id) => nameOf(v, id))), sub: `with ${best} points` });
}

const status = (v) => {
  const waiting = v.players.filter((p) => !p.bid).length;
  return waiting ? `${v.players.length - waiting} of ${v.players.length} have bid` : 'Revealing…';
};

// ---------- board (shared screen) ----------

export function renderBoard(el, ctx) {
  const v = ctx.view;
  el.className = 'g-board gs-board';
  onActions(el, ctx);
  const head = boardHead(ctx, '♦ Goofspiel', v.phase === 'over' ? 'Game over' : `Prize <b>${v.round}</b> of ${v.size}`);

  if (v.phase === 'over') {
    el.innerHTML = `${head}<div class="g-final stack">${finalHero(v)}
      <section class="panel stack"><h3>Final scores</h3>${scoreList(v)}</section>${playAgain(ctx)}</div>`;
    return;
  }

  const line = v.phase === 'reveal' ? outcomeText(v, null) : `Bid a card on your phone. <span class="muted">${status(v)}</span>`;
  el.innerHTML = `${head}<div class="g-grid">
    <section class="panel gs-table ${v.phase}">${prizeHtml(v)}<div class="gs-line">${line}</div>${bidsRow(v)}</section>
    <aside class="stack">
      <div class="panel stack"><h3>Scores</h3>${scoreList(v)}</div>
      <div class="panel stack"><h3>Prizes still to come</h3>${upcomingHtml(v)}</div>
      ${ctx.isOwner ? `<button data-act="skip" class="${v.phase === 'reveal' ? 'primary big' : ''}">${v.phase === 'reveal' ? (v.prizesLeft ? 'Next prize' : 'Final scores') : 'Play lowest card for anyone missing'}</button>` : ''}
    </aside></div>`;
}

// ---------- seat (a player's device) ----------

export function renderSeat(el, ctx) {
  const v = ctx.view;
  const me = player(v, ctx.playerId);
  const color = colorOf(v, me.id);
  el.className = 'g-seat gs-seat';
  onActions(el, ctx, {
    card: (b) => ctx.act({ type: 'bid', card: Number(b.dataset.card) }),
    next: () => ctx.act({ type: 'next' }),
  });
  const header = `<div class="panel row"><h2 class="grow" style="color:${color}">${esc(me.name)}</h2>
    <span class="muted">${v.phase === 'over' ? 'Game over' : `Prize ${v.round}/${v.size}`} · <b>${me.score}</b> pts</span></div>`;

  if (v.phase === 'over') {
    const place = placeOf(v, me.id);
    el.innerHTML = `${header}${
      ctx.withBoard
        ? `<div class="panel stack"><h2>${v.winners.includes(me.id) ? '🏆 You win!' : `You finished #${place}`}</h2><div class="gs-big">${me.score} points</div></div>${playAgain(ctx)}`
        : `${finalHero(v)}<div class="panel stack"><h3>Final scores</h3>${scoreList(v)}</div>${playAgain(ctx)}`
    }`;
    return;
  }

  let middle;
  let controls = '';
  if (v.phase === 'bid') {
    const note = v.myBid
      ? `You bid <b>${rank(v.myBid)}</b>. Tap another card to change it. <span class="muted">${status(v)}</span>`
      : `Pick a card to bid for the prize. <span class="muted">${status(v)}</span>`;
    middle = `<div class="panel gs-table small">${prizeHtml(v)}</div>
      <div class="panel stack"><div class="gs-note">${note}</div>
        <div class="gs-hand">${[...me.hand]
          .sort((a, b) => a - b)
          .map((n) => card(n, { color, cls: v.myBid === n ? 'chosen' : '', attrs: `data-act="card" data-card="${n}"` }))
          .join('')}</div></div>`;
  } else {
    const l = v.last;
    const mine = l.bids[me.id];
    const res = l.winner === me.id ? 'win' : l.tied.includes(me.id) && !l.winner ? 'tie' : 'lose';
    middle = `<div class="panel gs-table small reveal">${prizeHtml(v)}
        <div class="gs-line">${outcomeText(v, me.id)}</div>
        <div class="gs-mine ${res}">You played ${card(mine, { color })}${res === 'win' ? `<b>+${l.value}</b>` : ''}</div></div>
      ${ctx.withBoard ? '' : `<div class="panel">${bidsRow(v)}</div>`}`;
    controls = `<button class="primary big grow" data-act="next">${v.prizesLeft ? 'Next prize' : 'Final scores'}</button>`;
  }

  el.innerHTML = `${header}${middle}
    ${ctx.withBoard ? '' : `<div class="panel stack"><h3>Scores</h3>${scoreList(v)}</div><div class="panel stack"><h3>Prizes still to come</h3>${upcomingHtml(v)}</div>`}
    <div class="g-controls">${controls}</div>`;
}
