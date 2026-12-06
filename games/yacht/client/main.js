// Yacht client. The hub calls renderBoard() for shared screens and renderSeat() for a player's device.
import { esc } from '/lib/net.js';
import { boardHead, byScore, die, freshRoll, hero, nameOf, onActions, placeOf, playAgain, player, plural, who, winnersTitle } from '/lib/game-ui.js';

const UPPER = ['ones', 'twos', 'threes', 'fours', 'fives', 'sixes'];
const LOWER = ['threeKind', 'fourKind', 'fullHouse', 'smallStraight', 'largeStraight', 'yacht', 'chance'];
const LABEL = {
  ones: 'Ones', twos: 'Twos', threes: 'Threes', fours: 'Fours', fives: 'Fives', sixes: 'Sixes',
  threeKind: '3 of a kind', fourKind: '4 of a kind', fullHouse: 'Full house', smallStraight: 'Small straight',
  largeStraight: 'Large straight', yacht: 'Yacht', chance: 'Chance',
};
const HINT = {
  ones: 'add 1s', twos: 'add 2s', threes: 'add 3s', fours: 'add 4s', fives: 'add 5s', sixes: 'add 6s',
  threeKind: 'add all', fourKind: 'add all', fullHouse: '25', smallStraight: '30', largeStraight: '40', yacht: '50',
  chance: 'add all',
};

let pick = null; // the seat's chosen box before confirming: { rollId, playerId, cat }

const byTotal = byScore((p) => p.total);
const canScore = (v, cat) => !!v.options && Object.hasOwn(v.options, cat);

function slot(n, i, { held, rolling, idle, clickable }) {
  const cls = [held && 'held', rolling && 'rolling', idle && 'idle'].filter(Boolean).join(' ');
  const attrs = `style="--d:${i}" ${clickable ? `data-act="die" data-die="${i}" role="button" aria-pressed="${held}"` : ''}`;
  return `<div class="yt-slot">${die(n, cls, attrs)}<span class="yt-held">${held ? 'HELD' : ''}</span></div>`;
}

function diceHtml(v, el, { interactive = false } = {}) {
  const fresh = freshRoll(el, v.rollId);
  const canHold = interactive && v.rolled && v.rollsLeft > 0;
  return `<div class="yt-dice ${canHold ? 'can-hold' : ''}">${v.dice
    .map((n, i) =>
      slot(n, i, {
        held: v.rolled && v.held[i],
        rolling: fresh && v.rolled && v.rerolled.includes(i),
        idle: !v.rolled,
        clickable: canHold,
      }),
    )
    .join('')}</div>`;
}

function rollPips(v) {
  return `<span class="yt-rolls" title="Rolls left">${[0, 1, 2].map((i) => `<i class="${i < v.rollsLeft ? 'on' : ''}"></i>`).join('')}</span>`;
}

// What the previous turn did, e.g. "Ann scored 25 for Full house."
function lastMove(v, viewerId) {
  const l = v.last;
  if (!l) return '';
  const name = who(v, l.playerId, viewerId);
  if (l.cat === 'yacht' && l.score === 50) return `🎉 ${name} rolled a Yacht!`;
  const bonus = l.bonus ? ` <b class="yt-gold">+100 yacht bonus!</b>` : '';
  const skipped = l.skipped ? ` <span class="muted">(skipped)</span>` : '';
  return `${name} scored <b>${l.score}</b> for ${LABEL[l.cat]}.${bonus}${skipped}`;
}

// One line saying what's happening right now.
function status(v, viewerId) {
  const mine = v.current === viewerId;
  const name = who(v, v.current, viewerId);
  if (!v.rolled) {
    const prev = lastMove(v, viewerId);
    return `${prev ? `${prev} ` : ''}${mine ? 'Your roll.' : `${name} to roll.`}`;
  }
  if (v.joker) {
    const me = player(v, v.current);
    return `Yacht again!${me.card.yacht === 50 ? ' <b class="yt-gold">+100 bonus.</b>' : ''} Joker rules: ${mine ? 'pick' : 'picking'} a box.`;
  }
  if (v.rollsLeft === 0) return mine ? 'Last roll done. Pick a box.' : `${name} is picking a box.`;
  return mine ? 'Tap dice to hold them, roll again, or pick a box.' : `${name} has ${plural(v.rollsLeft, 'roll')} left.`;
}

// The scorecard: one column per player. The current player's open boxes show what this roll would score.
function cardTable(v, players, { pickable = false, chosen = null } = {}) {
  const head = players
    .map((p) => `<th class="${p.id === v.current ? 'cur' : ''} ${v.winners.includes(p.id) ? 'win' : ''}">${esc(p.name)}</th>`)
    .join('');
  const cell = (p, cat) => {
    const val = p.card[cat];
    if (val !== null) return `<td class="g-num ${val === 0 ? 'zero' : ''}">${val}</td>`;
    const opt = p.id === v.current && v.options ? v.options[cat] : undefined;
    if (opt === undefined) return `<td class="g-num ${p.id === v.current ? 'cur' : ''}"></td>`;
    const cls = ['g-num', 'opt', 'cur', opt === 0 && 'zero', chosen === cat && 'chosen'].filter(Boolean).join(' ');
    return `<td class="${cls}">${opt}</td>`;
  };
  const row = (cat) => {
    const can = pickable && canScore(v, cat);
    return `<tr class="${can ? 'pick' : ''} ${chosen === cat ? 'chosen' : ''}" ${can ? `data-act="cat" data-cat="${cat}"` : ''}>
      <th><span>${LABEL[cat]}</span><small>${HINT[cat]}</small></th>${players.map((p) => cell(p, cat)).join('')}</tr>`;
  };
  const sumRow = (label, fn, cls = '') =>
    `<tr class="sum ${cls}"><th>${label}</th>${players.map((p) => `<td class="g-num ${p.id === v.current ? 'cur' : ''}">${fn(p)}</td>`).join('')}</tr>`;
  return `<table class="yt-card">
    <thead><tr><th></th>${head}</tr></thead>
    <tbody>${UPPER.map(row).join('')}
      ${sumRow('Upper <small>63+ = 35 bonus</small>', (p) => `${p.upper}${p.bonus ? '' : `<small>/63</small>`}`)}
      ${sumRow('Bonus', (p) => (p.bonus ? `<b class="yt-gold">${p.bonus}</b>` : ''))}
    </tbody>
    <tbody>${LOWER.map(row).join('')}
      ${v.extras === 'bonus' ? sumRow('Yacht bonus <small>+100 each</small>', (p) => (p.yachtBonus ? `<b class="yt-gold">${p.yachtBonus}</b>` : '')) : ''}
    </tbody>
    <tfoot>${sumRow('Total', (p) => `<b>${p.total}</b>`, 'total')}</tfoot>
  </table>`;
}

function standings(v) {
  return `<ul class="yt-standings">${[...v.players]
    .sort(byTotal)
    .map((p) => `<li class="${p.id === v.current ? 'cur' : ''} ${v.winners.includes(p.id) ? 'win' : ''}">
      <span class="grow">${p.id === v.current ? '▶ ' : ''}${esc(p.name)}</span><b>${p.total}</b></li>`)
    .join('')}</ul>`;
}

function finalHtml(v, ctx) {
  const top = Math.max(...v.players.map((p) => p.total));
  const banner =
    v.players.length === 1
      ? hero({ icon: '🎲', title: `${esc(v.players[0].name)} scored ${top}`, sub: 'Can you beat it?' })
      : hero({ title: winnersTitle(v.winners.map((id) => nameOf(v, id))), sub: `with ${top} points` });
  return `${banner}<section class="panel yt-cardwrap">${cardTable(v, [...v.players].sort(byTotal))}</section>${playAgain(ctx)}`;
}

// ---------- board (shared screen) ----------

export function renderBoard(el, ctx) {
  const v = ctx.view;
  el.className = 'g-board yt-board';
  onActions(el, ctx);
  const head = boardHead(ctx, 'Yacht', v.phase === 'over' ? 'Game over' : `Round <b>${v.round}</b> of ${v.rounds}`);

  if (v.phase === 'over') {
    el.innerHTML = `${head}<div class="g-final yt-final stack">${finalHtml(v, ctx)}</div>`;
  } else {
    el.innerHTML = `${head}<div class="g-grid">
      <section class="panel yt-tray ${v.joker ? 'joker' : ''}">
        <div class="row yt-turn"><span class="grow">${esc(nameOf(v, v.current))}'s turn</span>${rollPips(v)}</div>
        ${diceHtml(v, el)}
        <div class="yt-status">${status(v, null)}</div>
        ${ctx.isOwner ? `<button class="yt-skip" data-act="skip">Skip ${esc(nameOf(v, v.current))}</button>` : ''}
      </section>
      <section class="panel yt-cardwrap">${cardTable(v, v.players)}</section>
    </div>`;
  }
}

// ---------- seat (a player's device) ----------

export function renderSeat(el, ctx) {
  const v = ctx.view;
  const me = player(v, ctx.playerId);
  const mine = v.current === me.id;
  el.className = 'g-seat yt-seat';
  const chosen = pick && mine && pick.rollId === v.rollId && pick.playerId === me.id && canScore(v, pick.cat) ? pick.cat : null;
  onActions(el, ctx, {
    die: (d) => ctx.act({ type: 'hold', die: Number(d.dataset.die) }),
    cat: (row) => {
      pick = chosen === row.dataset.cat ? null : { rollId: v.rollId, playerId: me.id, cat: row.dataset.cat };
      ctx.redraw();
    },
    roll: () => ctx.act({ type: 'roll' }),
    unpick: () => {
      pick = null;
      ctx.redraw();
    },
    score: () => {
      pick = null;
      ctx.act({ type: 'score', cat: chosen });
    },
  });

  if (v.phase === 'over') {
    const rank = placeOf(v, me.id, byTotal);
    const title = v.players.length === 1 ? 'Final score' : v.winners.includes(me.id) ? '🏆 You win!' : `You finished #${rank}`;
    el.innerHTML = ctx.withBoard
      ? `<div class="panel stack"><h2>${title}</h2><div class="yt-big">${me.total} points</div></div>${playAgain(ctx)}`
      : `<div class="stack">${finalHtml(v, ctx)}</div>`;
    return;
  }

  const header = `<div class="panel row"><h2 class="grow">${mine ? 'Your turn, ' : ''}${esc(me.name)}</h2>
    <span class="muted">Round ${v.round}/${v.rounds} · <b>${me.total}</b></span></div>`;
  const others = ctx.withBoard || v.players.length === 1 ? '' : `<div class="panel stack"><h3>Scores</h3>${standings(v)}</div>`;

  if (!mine) {
    el.innerHTML = `${header}
      <section class="panel yt-tray small">${diceHtml(v, el)}<div class="yt-status">${status(v, me.id)}</div></section>
      ${others}
      <section class="panel yt-cardwrap">${cardTable(v, [me])}</section>`;
    return;
  }

  let controls = '';
  if (chosen) {
    controls = `<button class="big" data-act="unpick">Back</button>
      <button class="primary big grow" data-act="score">Score ${v.options[chosen]} · ${LABEL[chosen]}</button>`;
  } else {
    const allHeld = v.rolled && v.held.every(Boolean);
    const can = v.rollsLeft > 0 && !allHeld;
    controls = `<button class="primary big grow" data-act="roll" ${can ? '' : 'disabled'}>🎲 ${v.rolled ? 'Roll again' : 'Roll'} ${rollPips(v)}</button>`;
  }

  el.innerHTML = `${header}
    <section class="panel yt-tray ${v.joker ? 'joker' : ''}">${diceHtml(v, el, { interactive: true })}<div class="yt-status">${status(v, me.id)}</div></section>
    <section class="panel yt-cardwrap">${cardTable(v, [me], { pickable: true, chosen })}</section>
    ${others}
    <div class="g-controls">${controls}</div>`;
}
