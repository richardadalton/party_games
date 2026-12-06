// Shut The Box client. The hub calls renderBoard() for shared screens and renderSeat() for a player's device.
import { esc } from '/lib/net.js';
import { boardHead, die, freshRoll, hero, nameOf, onActions, placeOf, playAgain, player, plural, who, winnersTitle } from '/lib/game-ui.js';

const sum = (a) => a.reduce((t, n) => t + n, 0);
const standing = (a, b) => (b.out || Infinity) - (a.out || Infinity) || a.total - b.total;

function diceHtml(v, el) {
  if (!v.dice) return `<div class="stb-dice">${die(0, 'blank')}${die(0, 'blank')}</div>`;
  const rolling = freshRoll(el, v.rollId) && !v.stale;
  const dice = v.dice.map((n, i) => die(n, rolling ? 'rolling' : '', `style="--d:${i * 2}"`)).join('');
  return `<div class="stb-dice ${rolling ? 'rolling' : ''} ${v.stale ? 'stale' : ''}">${dice}<span class="stb-total">${v.target}</span></div>`;
}

function tilesHtml(v, open, { interactive = false, selected = [] } = {}) {
  return `<div class="stb-tiles t${v.tiles}">${Array.from({ length: v.tiles }, (_, i) => {
    const n = i + 1;
    const down = !open.includes(n);
    const can = interactive && !down && v.phase === 'shut';
    return `<button class="stb-tile ${down ? 'down' : ''} ${selected.includes(n) ? 'sel' : ''}" ${can ? `data-act="tile" data-tile="${n}"` : 'tabindex="-1"'}>${n}</button>`;
  }).join('')}</div>`;
}

// A tiny strip of someone's box, for the scoreboard.
function miniBox(v, p) {
  return `<span class="stb-mini">${Array.from({ length: v.tiles }, (_, i) => `<i class="${p.open.includes(i + 1) ? '' : 'down'}"></i>`).join('')}</span>`;
}

// What the previous move did, e.g. "Ann shut 3 + 4."
function lastMove(v, viewerId) {
  const l = v.last;
  if (!l) return '';
  const you = l.playerId === viewerId;
  const name = who(v, l.playerId, viewerId);
  if (l.type === 'shut') return `${name} shut ${l.tiles.join(' + ')}.`;
  if (l.type === 'box') return `🎉 ${name} shut the box!`;
  if (l.type === 'stuck') return `${name} couldn't make ${l.target}: <b class="stb-bad">+${l.score}</b>.`;
  if (l.type === 'skipped') return `${name} ${you ? 'were' : 'was'} skipped: <b class="stb-bad">+${l.score}</b>.`;
  return '';
}

// One line saying what's happening right now.
function status(v, viewerId) {
  const mine = v.current === viewerId;
  const name = who(v, v.current, viewerId);
  if (v.phase === 'roll') {
    if (v.stale && v.last) return `${lastMove(v, viewerId)} ${mine ? 'Your roll.' : `${name} to roll.`}`;
    if (v.dice) return `${name} ${mine ? 'have' : 'has'} <b>${sum(v.open)}</b> left open. Roll again.`;
    return `Round ${v.round}. ${mine ? 'Your roll.' : `${name} to roll.`}`;
  }
  if (v.phase === 'shut') {
    const picked = sum(v.selected);
    return `${name} rolled <b>${v.target}</b>. ${mine ? `Shut tiles adding up to ${v.target}` : 'Choosing tiles'}${picked ? ` <span class="muted">(${picked} so far)</span>` : ''}.`;
  }
  if (v.phase === 'done') {
    return v.result.shut
      ? `🎉 ${name} shut the box!`
      : `No way to make <b>${v.target}</b>. ${name} ${mine ? 'are' : 'is'} stuck on <b class="stb-bad">${v.result.score}</b>.`;
  }
  return '';
}

// Everyone's running total, with a bar filling up towards the limit, and their box this round.
function scoreTable(v) {
  const rows = [...v.players]
    .sort(standing)
    .map((p) => {
      const isCur = p.id === v.current;
      const pct = Math.min(100, (p.total / v.limit) * 100);
      const danger = pct >= 100 ? 'over' : pct >= 70 ? 'hot' : '';
      const fin = p.finished;
      const note = p.out
        ? `<span class="stb-tag">out · round ${p.out}</span>`
        : v.phase === 'over'
          ? ''
          : fin
            ? `<span class="g-small ${fin.shut ? 'stb-gold' : 'stb-bad'}">${fin.shut ? '★ shut' : `stuck +${fin.score}`}</span>`
            : miniBox(v, p);
      return `<li class="${isCur ? 'cur' : ''} ${p.out ? 'out' : ''} ${v.winners.includes(p.id) ? 'win' : ''}">
        <div class="row"><span class="grow nm">${isCur ? '▶ ' : ''}${esc(p.name)}</span>${note}<b class="tot">${p.total}</b></div>
        <div class="bar ${danger}"><i style="width:${pct}%"></i></div></li>`;
    })
    .join('');
  return `<ul class="stb-scores">${rows}</ul>
    <div class="muted g-small">Stuck? Your open tiles are added to your total. Reach <b>${v.limit}</b> and you're out at the end of the round.</div>`;
}

function finalHtml(v, ctx) {
  const solo = v.players.length === 1;
  const shuts = (p) => p.scores.filter((n) => n === 0).length;
  const banner = solo
    ? hero({ icon: '🎲', title: `${esc(v.players[0].name)} lasted ${plural(v.round, 'round')}`, sub: `${plural(shuts(v.players[0]), 'shut box', 'shut boxes')} along the way` })
    : hero({ title: winnersTitle(v.winners.map((id) => nameOf(v, id))), sub: `last one standing after ${plural(v.round, 'round')}` });
  return `${banner}<section class="panel stack"><h3>Final scores</h3>${scoreTable(v)}</section>${playAgain(ctx)}`;
}

const boxClass = (v) => (v.phase === 'done' ? (v.result.shut ? 'shut' : 'stuck') : '');

// ---------- board (shared screen) ----------

export function renderBoard(el, ctx) {
  const v = ctx.view;
  el.className = 'g-board stb-board';
  onActions(el, ctx);
  const head = boardHead(ctx, 'Shut The Box', `${v.phase === 'over' ? 'Game over' : `Round <b>${v.round}</b>`} · out at ${v.limit}`);

  if (v.phase === 'over') {
    el.innerHTML = `${head}<div class="g-final stack">${finalHtml(v, ctx)}</div>`;
  } else {
    el.innerHTML = `${head}<div class="g-grid">
      <section class="panel stb-box ${boxClass(v)}">
        <div class="stb-turn">${esc(nameOf(v, v.current))}'s ${v.turns === 'roll' ? 'roll' : 'turn'}</div>
        ${tilesHtml(v, v.open, { selected: v.selected })}
        ${diceHtml(v, el)}
        <div class="stb-status">${status(v, null)}</div>
      </section>
      <aside class="stack">
        <div class="panel stack"><h3>Scores</h3>${scoreTable(v)}</div>
        ${ctx.isOwner ? `<button data-act="skip">${v.phase === 'done' ? 'Next player' : `Skip ${esc(nameOf(v, v.current))}`}</button>` : ''}
      </aside></div>`;
  }
}

// ---------- seat (a player's device) ----------

export function renderSeat(el, ctx) {
  const v = ctx.view;
  const me = player(v, ctx.playerId);
  const mine = v.current === me.id;
  el.className = 'g-seat stb-seat';
  onActions(el, ctx, {
    tile: (b) => ctx.act({ type: 'select', tile: Number(b.dataset.tile) }),
    roll2: () => ctx.act({ type: 'roll', dice: 2 }),
    roll1: () => ctx.act({ type: 'roll', dice: 1 }),
    clear: () => ctx.act({ type: 'clear' }),
    shut: () => ctx.act({ type: 'shut' }),
    next: () => ctx.act({ type: 'next' }),
  });

  if (v.phase === 'over') {
    const rank = placeOf(v, me.id, standing);
    const title = v.players.length === 1 ? `You lasted ${plural(v.round, 'round')}` : v.winners.includes(me.id) ? '🏆 You win!' : `You finished #${rank}`;
    el.innerHTML = ctx.withBoard
      ? `<div class="panel stack"><h2>${title}</h2><div class="stb-big">${me.total} points</div></div>${playAgain(ctx)}`
      : `<div class="stack">${finalHtml(v, ctx)}</div>`;
    return;
  }

  const header = `<div class="panel row"><h2 class="grow">${mine ? `Your ${v.turns === 'roll' ? 'roll' : 'turn'}, ` : ''}${esc(me.name)}</h2>
    <span class="muted">Round ${v.round} · ${me.total}/${v.limit}</span></div>`;

  if (!mine) {
    const note = me.finished
      ? me.finished.shut
        ? '🎉 You shut the box this round!'
        : `You're stuck this round on <b class="stb-bad">${me.finished.score}</b>.`
      : 'Your box this round';
    el.innerHTML = `${header}
      ${me.out ? `<div class="panel muted">You're out (round ${me.out}).</div>` : `<section class="panel stb-box small-box"><div>${note}</div>${tilesHtml(v, me.open)}</section>`}
      <div class="panel stb-wait">${status(v, me.id)}</div>
      ${ctx.withBoard ? '' : `<div class="panel stack"><h3>Scores</h3>${scoreTable(v)}</div>`}`;
    return;
  }

  const picked = sum(v.selected);
  let controls = '';
  if (v.phase === 'roll') {
    controls = `<button class="primary big grow" data-act="roll2">🎲 Roll${v.oneDie ? ' two' : ''}</button>
      ${v.oneDie ? '<button class="big grow" data-act="roll1">🎲 Roll one</button>' : ''}`;
  } else if (v.phase === 'shut') {
    controls = `<button class="big" data-act="clear" ${v.selected.length ? '' : 'disabled'}>Clear</button>
      <button class="primary big grow" data-act="shut" ${picked === v.target ? '' : 'disabled'}>Shut ${v.selected.length ? v.selected.join(' + ') : 'tiles'}</button>`;
  } else if (v.phase === 'done') {
    controls = `<button class="primary big grow" data-act="next">${v.endsGame ? 'See final scores' : 'OK'}</button>`;
  }

  el.innerHTML = `${header}
    <section class="panel stb-box ${boxClass(v)}">
      ${tilesHtml(v, v.open, { interactive: true, selected: v.selected })}${diceHtml(v, el)}<div class="stb-status">${status(v, me.id)}</div>
    </section>
    ${ctx.withBoard ? '' : `<div class="panel stack"><h3>Scores</h3>${scoreTable(v)}</div>`}
    <div class="g-controls">${controls}</div>`;
}
