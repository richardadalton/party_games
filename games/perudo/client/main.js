// Perudo client. The hub calls renderBoard() for shared screens and renderSeat() for a player's device.
import { esc } from '/lib/net.js';
import { boardHead, die as gameDie, freshRoll, hero, isBot, nameOf, onActions, playAgain, player, thinking, who } from '/lib/game-ui.js';

const FACES = [1, 2, 3, 4, 5, 6];
const NAMES = ['aces', 'twos', 'threes', 'fours', 'fives', 'sixes'];
const NAME1 = ['ace', 'two', 'three', 'four', 'five', 'six'];

let draft = null; // the seat's bid being built: { key, f, q }
let peek = { rollId: null, open: false }; // cup lifted on the seat?

const faceName = (f, q) => (q === 1 ? NAME1 : NAMES)[f - 1];

// A die, or (hidden) the back of a cup where it would be.
const die = (n, { cls = '', hidden = false, attrs = '' } = {}) => gameDie(hidden ? 0 : n, `${hidden ? 'cup' : ''} ${cls}`, attrs);

const bidHtml = (b, cls = '') => `<span class="pd-bid ${cls}"><b>${b.q}</b><span class="x">×</span>${die(b.f, { cls: 'sm' })}</span>`;

// A player's dice once the cups are up; the ones that counted light up.
function handHtml(p) {
  return `<div class="pd-hand">${p.dice.map((d, i) => die(d, { cls: `sm ${p.matches ? (p.matches[i] ? 'match' : 'dim') : ''}` })).join('')}</div>`;
}

function rulesNote(v) {
  if (v.palificoRound) return '<span class="pd-tag hot">Palifico! Ones aren’t wild, and the face can’t change.</span>';
  return '<span class="pd-tag">Ones are wild</span>';
}

// What happened when the cups came up.
function revealText(v, viewerId) {
  const r = v.reveal;
  if (!r) return '';
  const caller = who(v, r.by, viewerId);
  const bidder = who(v, r.bid.by, viewerId);
  const bid = `${r.bid.q} ${faceName(r.bid.f, r.bid.q)}`;
  const there = `There ${r.actual === 1 ? 'was' : 'were'} <b>${r.actual}</b>.`;
  const skipped = r.skipped ? ' <span class="muted">(skipped)</span>' : '';
  let line;
  if (r.type === 'dudo') {
    line = `${caller} called <b>Dudo</b> on ${r.bid.by === viewerId ? 'your' : `${bidder}’s`} ${bid}.${skipped} ${there}`;
  } else {
    line = `${caller} called <b>Calza</b> on ${bid}.${skipped} ${there} ${r.right ? 'Exactly right!' : 'Not exact.'}`;
  }
  let result = '';
  if (r.loser) {
    const l = who(v, r.loser, viewerId);
    const verb = r.loser === viewerId ? 'lose' : 'loses';
    result = r.eliminated ? `${l} ${verb} ${r.loser === viewerId ? 'your' : 'their'} last die and ${r.loser === viewerId ? 'are' : 'is'} out!` : `${l} ${verb} a die.`;
  } else if (r.gained) {
    result = `${caller} ${r.by === viewerId ? 'win' : 'wins'} a die back.`;
  } else {
    result = `${caller} already ${r.by === viewerId ? 'have' : 'has'} all ${v.start} dice.`;
  }
  const pal = r.nextPalifico && v.phase !== 'over' ? `<div class="pd-tag hot">Palifico next round: ${who(v, r.loser, viewerId)} ${r.loser === viewerId ? 'are' : 'is'} down to one die.</div>` : '';
  return `<div class="pd-reveal-text"><div>${line}</div><div class="result">${result}</div>${pal}</div>`;
}

function status(v, ctx, viewerId) {
  if (v.phase === 'over') return '';
  if (v.phase === 'reveal') return revealText(v, viewerId);
  const cur = who(v, v.current, viewerId);
  const dots = isBot(ctx, v.current) ? thinking() : '';
  if (!v.bid) return `${cur} ${v.current === viewerId ? 'open' : 'opens'} the bidding.${dots}`;
  return v.current === viewerId ? 'Your turn: raise or call.' : `${cur} to raise or call.${dots}`;
}

function bidPanel(v, ctx, viewerId) {
  const b = v.bid ?? v.reveal?.bid;
  const by = b ? `<div class="muted">bid by ${who(v, b.by, viewerId)}</div>` : '';
  return `<div class="pd-current">${b ? bidHtml(b, 'big') : '<span class="muted pd-nobid">No bid yet</span>'}${by}</div>
    <div class="pd-status">${status(v, ctx, viewerId)}</div>`;
}

function historyHtml(v, viewerId) {
  if (!v.history.length) return '';
  return `<ol class="pd-history">${v.history
    .map((h) => `<li><span class="grow">${who(v, h.by, viewerId)}${h.skipped ? ' <span class="muted">(skipped)</span>' : ''}</span>${bidHtml(h)}</li>`)
    .join('')}</ol>`;
}

// A cup over a player's dice. The number on it only shows when dice counts are public.
function cupHtml(p, shake) {
  return `<div class="pd-cup ${shake ? 'shake' : ''}">${p.count != null ? `<b>${p.count}</b>` : ''}</div>`;
}

// Players sit around an oval table in turn order, starting at the bottom and going clockwise.
function ovalHtml(v, ctx, el) {
  const n = v.players.length;
  const fresh = freshRoll(el, v.rollId) && v.phase === 'bid';
  const spots = v.players
    .map((p, i) => {
      const a = Math.PI / 2 + (i * 2 * Math.PI) / n;
      // Close enough to the middle that a whole spot stays inside the room (see .pd-room in style.css).
      const x = 50 + 40 * Math.cos(a);
      const y = 50 + 38 * Math.sin(a);
      const cls = [p.id === v.current && 'cur', p.out && 'out', v.winner === p.id && 'win', v.reveal?.loser === p.id && 'lost'].filter(Boolean).join(' ');
      const dice = p.out ? '<span class="muted">out</span>' : p.dice ? handHtml(p) : cupHtml(p, fresh);
      const last = v.phase === 'bid' && p.lastBid ? `<div class="pd-said">${bidHtml(p.lastBid)}</div>` : '';
      return `<div class="pd-spot ${cls}" style="left:${x.toFixed(1)}%;top:${y.toFixed(1)}%">
        <div class="name">${isBot(ctx, p.id) ? '🤖 ' : ''}${esc(p.name)}</div>
        <div class="pd-spot-dice">${dice}</div>
        ${last}
      </div>`;
    })
    .join('');
  return spots;
}

function overHtml(v) {
  return hero({ title: `${esc(nameOf(v, v.winner))} wins!`, sub: 'Last player with dice.' });
}

function nextButton(v, ctx, label = 'Next round') {
  if (v.phase === 'over') return playAgain(ctx);
  if (v.phase !== 'reveal') return '';
  return `<button class="primary big" data-act="next">${label}</button>`;
}

// ---------- board (shared screen) ----------

export function renderBoard(el, ctx) {
  const v = ctx.view;
  el.className = 'g-board pd-board';
  onActions(el, ctx, { next: () => ctx.hostAct({ type: 'skip' }) });
  const head = boardHead(ctx, 'Perudo', `Round <b>${v.round}</b> · <b>${v.total}</b> dice in play`);
  const next = ctx.isOwner ? nextButton(v, ctx) : ''; // players also have their own Next round button
  const skip = ctx.isOwner && v.phase === 'bid' && !isBot(ctx, v.current) ? `<button class="pd-skip" data-act="skip">Skip ${esc(nameOf(v, v.current))}</button>` : '';

  el.innerHTML = `${head}
    ${v.phase === 'over' ? overHtml(v) : ''}
    <div class="g-grid">
      <section class="pd-roomwrap"><div class="pd-room">
        <div class="pd-oval ${v.palificoRound ? 'palifico' : ''}"></div>
        <div class="pd-centre">
          ${rulesNote(v)}
          ${bidPanel(v, ctx, null)}
          <div class="row pd-actions">${next}${skip}</div>
        </div>
        ${ovalHtml(v, ctx, el)}
      </div></section>
      ${v.history.length ? `<aside class="panel pd-side"><h3>Bids this round</h3>${historyHtml(v, null)}</aside>` : ''}
    </div>`;
}

// ---------- seat (a player's device) ----------

export function renderSeat(el, ctx) {
  const v = ctx.view;
  const me = player(v, ctx.playerId);
  const info = v.me;
  el.className = 'g-seat pd-seat';

  // On a shared screen your dice stay under the cup until you lift it; on your own phone they're face up.
  if (peek.rollId !== v.rollId || peek.playerId !== me.id) peek = { rollId: v.rollId, playerId: me.id, open: !ctx.withBoard };
  const showDice = peek.open || v.phase !== 'bid';
  const myDice = me.dice ?? [];
  const fresh = freshRoll(el, v.rollId);

  // The phone shows only what's private to this player: their dice and, on their turn, the bid controls.
  // Everything public (current bid, other players, history, results) is on the shared screen.
  const cup = info.out
    ? `<section class="panel pd-felt small"><div class="muted">You’re out of dice.</div></section>`
    : `<section class="panel pd-felt small ${v.palificoRound ? 'palifico' : ''}">
        <div class="pd-hand mine">${myDice
          .map((d, i) =>
            die(d, {
              hidden: !showDice,
              cls: `${fresh && v.phase === 'bid' ? 'rolling' : ''} ${me.matches ? (me.matches[i] ? 'match' : 'dim') : ''}`,
              attrs: `style="--d:${i}"`,
            }),
          )
          .join('')}</div>
        ${v.phase === 'bid' ? `<button class="pd-peek" data-act="peek">${showDice ? 'Hide dice' : 'Lift cup to see your dice'}</button>` : ''}
      </section>`;

  let controls = '';
  if (info.myTurn) controls = bidControls(v, info);
  else if (v.phase === 'reveal' || v.phase === 'over') controls = nextButton(v, ctx);

  el.innerHTML = `${cup}<div class="g-controls">${controls}</div>`;

  const { redraw } = ctx;
  onActions(el, ctx, {
    peek: () => {
      peek.open = !showDice;
      redraw();
    },
    face: (b) => {
      const f = Number(b.dataset.face);
      draft.f = f;
      draft.q = Math.max(info.min[f], Math.min(draft.q, v.total));
      redraw();
    },
    less: () => {
      draft.q -= 1;
      redraw();
    },
    more: () => {
      draft.q += 1;
      redraw();
    },
    bid: () => ctx.act({ type: 'bid', q: draft.q, f: draft.f }),
    dudo: () => ctx.act({ type: 'dudo' }),
    calza: () => ctx.act({ type: 'calza' }),
    next: () => ctx.act({ type: 'next' }),
  });
}

function bidControls(v, info) {
  // Start the draft at the smallest raise on the current face (or the best-looking face when opening).
  const key = `${v.rollId}:${v.history.length}`;
  if (!draft || draft.key !== key || info.min[draft.f] === null) {
    const faces = FACES.filter((f) => info.min[f] !== null);
    const f = v.bid && info.min[v.bid.f] !== null ? v.bid.f : faces.sort((a, b) => info.expect[b] - info.expect[a])[0];
    draft = f ? { key, f, q: info.min[f] } : { key, f: null, q: 0 };
  }
  const canBid = draft.f !== null;
  const min = canBid ? info.min[draft.f] : 0;
  const faces = FACES.map((f) => {
    const ok = info.min[f] !== null;
    return `<button class="pd-face ${draft.f === f ? 'on' : ''}" data-act="face" data-face="${f}" ${ok ? '' : 'disabled'} aria-label="${NAMES[f - 1]}">${die(f, { cls: 'sm' })}</button>`;
  }).join('');
  const exp = canBid ? `<div class="pd-expect muted">You’d expect about ${info.expect[draft.f]} ${faceName(draft.f, 2)} on the table.</div>` : '';
  return `<div class="pd-bidder">
      <div class="pd-faces">${faces}</div>
      ${canBid ? `<div class="row pd-qty">
        <button data-act="less" ${draft.q <= min ? 'disabled' : ''} aria-label="Fewer">−</button>
        <span class="grow">${bidHtml({ q: draft.q, f: draft.f }, 'big')}</span>
        <button data-act="more" ${draft.q >= v.total ? 'disabled' : ''} aria-label="More">+</button>
      </div>${exp}` : '<div class="muted">No higher bid is possible. Call Dudo or Calza.</div>'}
      <div class="row">
        <button class="primary big grow" data-act="bid" ${canBid ? '' : 'disabled'}>Bid ${canBid ? `${draft.q} ${faceName(draft.f, draft.q)}` : ''}</button>
        ${v.bid ? '<button class="big pd-dudo" data-act="dudo">Dudo!</button>' : ''}
        ${v.bid && v.calza ? '<button class="big" data-act="calza">Calza</button>' : ''}
      </div>
    </div>`;
}
