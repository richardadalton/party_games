// Takeover client. The hub calls renderBoard() for shared screens and renderSeat() for a player's device.
import { esc } from '/lib/net.js';
import { money as fmtMoney } from '/lib/format.js';
import { boardHead, hero, isBot, nameOf, onActions, playAgain, thinking, who, winnersTitle } from '/lib/game-ui.js';

const LETTERS = 'ABCDEFGHI';
const money = (n) => (n == null ? '?' : fmtMoney(n)); // null: another player's hidden cash
const co = (v, id) => v.companies.find((c) => c.id === id);
const tileLabel = (v, t) => `${(t % v.cols) + 1}${LETTERS[Math.floor(t / v.cols)]}`;
const chip = (c, text = c.name) => `<span class="tk-chip" style="--c:${c.color}">${esc(text)}</span>`;
const tierDots = (c) => `<span class="tk-tier" title="Tier ${c.tier + 1}">${'●'.repeat(c.tier + 1)}</span>`;

let draft = null; // the seat's buy or sell/trade choices: { key, ... }

// ---------- shared pieces ----------

function gridHtml(v, { hand = [], mini = false } = {}) {
  const mine = new Map(hand.map((h) => [h.tile, h]));
  const cells = v.board
    .map((val, t) => {
      const c = val && val !== '*' ? co(v, val) : null;
      const h = mine.get(t);
      const cls = ['tk-cell', val === '*' && 'loose', c && 'owned', t === v.last && 'last', h && 'mine', h && !h.ok && 'bad'].filter(Boolean).join(' ');
      const style = c ? ` style="--c:${c.color}"` : '';
      return `<div class="${cls}"${style}><span>${tileLabel(v, t)}</span></div>`;
    })
    .join('');
  return `<div class="tk-grid ${mini ? 'mini' : ''}" style="--cols:${v.cols};--rows:${v.rows}">${cells}</div>`;
}

function companiesHtml(v) {
  const rows = v.companies
    .map((c) => {
      const safe = c.safe ? '<span class="tk-safe" title="Safe: 11+ tiles, can’t be taken over">SAFE</span>' : '';
      return `<tr class="${c.active ? '' : 'off'}">
        <td>${chip(c)} ${tierDots(c)}</td>
        <td class="n">${c.active ? c.size : '–'} ${safe}</td>
        <td class="n">${c.active ? money(c.price) : '–'}</td>
        <td class="n">${c.bank}</td>
      </tr>`;
    })
    .join('');
  return `<table class="tk-table"><thead><tr><th>Company</th><th class="n">Tiles</th><th class="n">Price</th><th class="n">Bank</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function holdingsHtml(v, shares) {
  if (!shares) return '<span class="muted">hidden</span>';
  const held = v.companies.filter((c) => shares[c.id] > 0);
  return held.length ? held.map((c) => chip(c, `${c.name.slice(0, 3)} ${shares[c.id]}`)).join('') : '<span class="muted">no shares</span>';
}

function playersHtml(v, ctx, viewerId) {
  return `<ul class="tk-players">${v.players
    .map((p) => {
      const cls = [p.id === v.current && 'cur', p.id === v.actor && p.id !== v.current && 'acting'].filter(Boolean).join(' ');
      return `<li class="${cls}">
        <div class="row"><b class="grow">${isBot(ctx, p.id) ? '🤖 ' : ''}${p.id === viewerId ? 'You' : esc(p.name)}</b>
          <span class="tk-cash">${money(p.cash)}</span></div>
        <div class="tk-holdings">${holdingsHtml(v, p.shares)}</div>
        ${p.worth != null ? `<div class="muted g-small">Worth about ${money(p.worth)} at today’s prices</div>` : ''}
      </li>`;
    })
    .join('')}</ul>`;
}

function disposeHeadline(v, viewerId) {
  const d = v.dispose;
  const def = co(v, d.defunct);
  const pay = d.payouts.length
    ? `Bonuses: ${d.payouts.map((b) => `${who(v, b.id, viewerId)} ${money(b.amount)}`).join(', ')}.`
    : 'No one held shares, so no bonuses.';
  return `${chip(co(v, d.survivor))} takes over ${chip(def)} (${d.size} tiles, ${money(d.price)} a share). ${pay}`;
}

function status(v, ctx, viewerId) {
  if (v.phase === 'over') return '';
  const a = who(v, v.actor, viewerId);
  const you = v.actor === viewerId;
  const dots = isBot(ctx, v.actor) ? thinking() : '';
  switch (v.phase) {
    case 'place':
      return `${a} ${you ? 'place' : 'is placing'} a tile.${dots}`;
    case 'found':
      return `${a} ${you ? 'found' : 'is founding'} a company at ${tileLabel(v, v.pending.tile)}.${dots}`;
    case 'survivor':
      return `Takeover! ${a} ${you ? 'choose' : 'chooses'} which company survives: ${v.pending.options.map((id) => chip(co(v, id))).join(' or ')}.${dots}`;
    case 'dispose':
      return `<div>${disposeHeadline(v, viewerId)}</div><div>${a} ${you ? 'decide' : 'is deciding'} what to do with ${you ? 'your' : 'their'} ${esc(co(v, v.dispose.defunct).name)} shares.${dots}</div>`;
    case 'buy':
      return `${a} ${you ? 'buy' : 'is buying'} shares.${dots}${v.canEnd ? ' <span class="tk-tag">The game can be ended now</span>' : ''}`;
  }
  return '';
}

function logHtml(v) {
  return `<ol class="tk-log">${[...v.log].reverse().map((l) => `<li>${esc(l)}</li>`).join('')}</ol>`;
}

function finalHtml(v, viewerId) {
  const rows = v.final
    .map((f, i) => `<li class="${f.winner ? 'win' : ''}"><span class="rank">${i + 1}</span><span class="grow">${who(v, f.id, viewerId)}</span><b>${money(f.cash)}</b></li>`)
    .join('');
  const winners = v.final.filter((f) => f.winner);
  const title = winners.some((w) => w.id === viewerId) ? 'You win!' : winnersTitle(winners.map((w) => nameOf(v, w.id)));
  return hero({ title, sub: 'Final bonuses paid and all shares sold.', extra: `<ol class="tk-final">${rows}</ol>` });
}

// ---------- board (shared screen) ----------

export function renderBoard(el, ctx) {
  const v = ctx.view;
  el.className = 'g-board tk-board';
  onActions(el, ctx);
  const head = boardHead(ctx, 'Takeover', `<b>${v.pile}</b> tiles left to draw`);
  const skip = ctx.isOwner && v.phase !== 'over' && !isBot(ctx, v.actor) ? `<button class="tk-skip" data-act="skip">Skip ${esc(nameOf(v, v.actor))}</button>` : '';
  const again = v.phase === 'over' ? playAgain(ctx) : '';

  el.innerHTML = `${head}
    ${v.phase === 'over' ? finalHtml(v, null) : ''}
    <div class="tk-layout">
      <section class="tk-main">
        ${gridHtml(v)}
        <div class="tk-status panel"><div class="grow">${status(v, ctx, null)}</div>${skip}${again}</div>
      </section>
      <aside class="tk-side">
        <section class="panel">${companiesHtml(v)}</section>
        <section class="panel">${playersHtml(v, ctx, null)}</section>
        <section class="panel"><h3>What happened</h3>${logHtml(v)}</section>
      </aside>
    </div>`;
}

// ---------- seat (a player's device) ----------


export function renderSeat(el, ctx) {
  const v = ctx.view;
  const me = v.me;
  el.className = 'g-seat tk-seat';
  const acting = me.myAction;
  const key = `${v.phase}:${v.actor}:${v.log.length}:${v.log.at(-1)}`;
  onActions(el, ctx, {
    tile: (b) => ctx.act({ type: 'place', tile: Number(b.dataset.tile) }),
    pick: (b) => ctx.act({ type: b.dataset.pick, company: b.dataset.company }),
    // The +/- buttons: a share count to buy (data-buy) or a number to sell or trade (data-field).
    step: (b) => {
      const { buy, field, step } = b.dataset;
      if (buy) draft.buys[buy] = Math.max(0, (draft.buys[buy] || 0) + Number(step));
      else draft[field] = Math.max(0, draft[field] + Number(step));
      ctx.redraw();
    },
    buy: () => ctx.act({ type: 'buy', buys: draft.buys }),
    end: () => ctx.act({ type: 'buy', buys: draft.buys, end: true }),
    dispose: () => ctx.act({ type: 'dispose', sell: draft.sell, trade: draft.trade }),
    sellall: () => ctx.act({ type: 'dispose', sell: me.shares[v.dispose.defunct], trade: 0 }),
  });

  let controls = '';
  if (v.phase === 'over') controls = finalHtml(v, ctx.playerId) + playAgain(ctx);
  else if (acting && v.phase === 'found') controls = pickCompany(v, 'found', 'Which company will you found?', 'You get one free share.');
  else if (acting && v.phase === 'survivor') controls = pickCompany(v, 'survivor', 'They’re the same size. Which survives?', 'The other is taken over.');
  else if (acting && v.phase === 'dispose') controls = disposeControls(v, me, key);
  else if (acting && v.phase === 'buy') controls = buyControls(v, me, key);

  const turnLine = v.phase === 'over' ? '' : `<div class="tk-status panel ${acting ? 'mine' : ''}"><div>${status(v, ctx, ctx.playerId)}</div></div>`;
  const placing = acting && v.phase === 'place';
  const hand = `<section class="panel"><h3>${placing ? 'Pick a tile to place' : 'Your tiles'}</h3><div class="tk-hand">${me.hand
    .map(
      (h) => `<button class="tk-tile ${h.ok ? '' : 'bad'} kind-${h.kind}" data-act="tile" data-tile="${h.tile}" ${placing && h.ok ? '' : 'disabled'}>
        <b>${h.label}</b><small>${esc(h.hint)}</small></button>`,
    )
    .join('') || '<span class="muted">No tiles</span>'}</div></section>`;

  const wallet = `<section class="panel tk-wallet"><div class="row"><b class="grow">Cash</b><span class="tk-cash">${money(me.cash)}</span></div>
    <div class="tk-holdings">${holdingsHtml(v, me.shares)}</div></section>`;

  // Always on the phone, even beside a TV: the TV can't show where your tiles go without giving away your hand.
  const grid = `<section class="panel">${gridHtml(v, { hand: me.hand, mini: true })}</section>`;

  // Without a shared screen nearby, the phone shows the market and the rest of the table too.
  const extra = ctx.withBoard
    ? ''
    : `<section class="panel">${companiesHtml(v)}</section>
       <details class="panel" data-keep="players"><summary>Players</summary>${playersHtml(v, ctx, ctx.playerId)}</details>
       <details class="panel" data-keep="log"><summary>What happened</summary>${logHtml(v)}</details>`;

  el.innerHTML = `${turnLine}${controls ? `<section class="panel tk-controls">${controls}</section>` : ''}${v.phase === 'over' ? '' : hand}${grid}${wallet}${extra}`;
}

function pickCompany(v, type, title, note) {
  const buttons = v.pending.options
    .map((id) => {
      const c = co(v, id);
      return `<button class="tk-pick" style="--c:${c.color}" data-act="pick" data-pick="${type}" data-company="${id}"><b>${esc(c.name)}</b>${tierDots(c)}</button>`;
    })
    .join('');
  return `<h3>${title}</h3><p class="muted g-small">${note}</p><div class="tk-picks">${buttons}</div>`;
}

function stepper(field, value, { canLess, canMore, step = 1, extra = '' }) {
  return `<div class="tk-stepper">
    <button data-act="step" ${extra}data-${field} data-step="${-step}" ${canLess ? '' : 'disabled'} aria-label="Less">−</button>
    <b>${value}</b>
    <button data-act="step" ${extra}data-${field} data-step="${step}" ${canMore ? '' : 'disabled'} aria-label="More">+</button></div>`;
}

function disposeControls(v, me, key) {
  const d = v.dispose;
  const def = co(v, d.defunct);
  const surv = co(v, d.survivor);
  const have = me.shares[d.defunct];
  if (!draft || draft.key !== key) draft = { key, sell: have, trade: 0 };
  const maxTrade = Math.min(have - (have % 2), d.survivorBank * 2);
  draft.trade = Math.min(draft.trade, maxTrade);
  draft.sell = Math.min(draft.sell, have - draft.trade);
  const keep = have - draft.sell - draft.trade;
  return `<h3>Your ${chip(def)} shares: ${have}</h3>
    <p class="muted g-small">${esc(def.name)} is being taken over by ${esc(surv.name)}. Sell at ${money(d.price)} each, trade 2 for 1 ${esc(surv.name)} share (${d.survivorBank} left), or keep them in case ${esc(def.name)} is founded again.</p>
    <div class="tk-dispose">
      <div><span>Sell</span>${stepper('field="sell"', draft.sell, { canLess: draft.sell > 0, canMore: draft.sell + draft.trade < have })}<small>${money(draft.sell * d.price)}</small></div>
      <div><span>Trade</span>${stepper('field="trade"', draft.trade, { canLess: draft.trade > 0, canMore: draft.trade + 2 <= maxTrade, step: 2 })}<small>→ ${draft.trade / 2} ${esc(surv.name)}</small></div>
      <div><span>Keep</span><div class="tk-stepper"><b>${keep}</b></div><small>&nbsp;</small></div>
    </div>
    <div class="row"><button class="primary big grow" data-act="dispose">Confirm</button>
      ${draft.sell !== have ? '<button class="big" data-act="sellall">Sell all</button>' : ''}</div>`;
}

function buyControls(v, me, key) {
  if (!draft || draft.key !== key) draft = { key, buys: {} };
  const total = Object.values(draft.buys).reduce((t, n) => t + n, 0);
  const cost = v.companies.reduce((t, c) => t + (draft.buys[c.id] || 0) * c.price, 0);
  const left = me.cash - cost;
  const rows = v.companies
    .filter((c) => c.active)
    .map((c) => {
      const n = draft.buys[c.id] || 0;
      return `<div class="tk-buyrow">${chip(c)}<span class="muted g-small grow">${money(c.price)} · ${c.bank} left</span>
        ${stepper('buy="' + c.id + '"', n, { canLess: n > 0, canMore: total < 3 && n < c.bank && c.price <= left })}</div>`;
    })
    .join('');
  const label = total ? `Buy ${total} for ${money(cost)}` : 'Buy nothing';
  return `<h3>Buy up to 3 shares</h3>
    ${rows || '<p class="muted">No companies on the board yet.</p>'}
    <p class="muted g-small">You’ll have ${money(left)} left.</p>
    <div class="row"><button class="primary big grow" data-act="buy">${label} & end turn</button>
      ${v.canEnd ? `<button class="big tk-end" data-act="end">${total ? 'Buy & end' : 'End'} the game</button>` : ''}</div>`;
}
