// @ts-check
// Takeover: startups spread across a city grid, and the big ones swallow the small ones.
//
// The board is 12 columns (1-12) by 9 rows (A-I). Each of the 108 plots has one tile. You hold six tiles.
// On your turn:
//   1. Place a tile.
//      - Next to nothing: it just sits there.
//      - Next to loose tiles only: you found a company of your choice there and get one free share.
//        (Not allowed when all seven companies are already on the board.)
//      - Next to one company: that company grows, taking in every loose tile it now touches.
//      - Next to two or more companies: a takeover. The biggest survives (the placer breaks ties) and the rest
//        are taken over, biggest first. For each one taken over, its two largest shareholders get bonuses
//        (10× and 5× its share price), then every shareholder, placer first, sells shares, trades them 2-for-1
//        for shares in the survivor, or keeps them (in case the company comes back).
//        Companies with 11 or more tiles are safe: they can't be taken over, so a tile that would join two safe
//        companies can never be played. It's discarded and replaced.
//   2. Buy up to three shares in companies on the board, at the current price.
//   3. Draw back up to six tiles.
// When a company reaches 41 tiles, or every company on the board is safe, the player whose turn it is may end the
// game. It also ends when nobody can place a tile. Bonuses are paid for every company still on the board, all
// shares are sold, and the richest player wins.

import { assertTurn, readOptions, shuffle, winnersBy } from '../../server/kit.js';
import { money } from '../../public/lib/format.js';
import { decide } from './bot.js';

export { bot } from './bot.js';

/** @type {import('../../server/contract.js').Meta} */
export const meta = {
  id: 'takeover',
  color: '#14b8a6',
  name: 'Takeover',
  tagline: 'Grow startups, force mergers, cash in.',
  description:
    'Place tiles on a city grid to found tech startups and grow them. When two companies touch, the big one takes over the small one and its top shareholders cash in. Buy shares, stay ahead of the takeovers, and finish with the most money. Play against friends, computer players, or both.',
  minPlayers: 2,
  maxPlayers: 6,
  options: [
    {
      key: 'holdings',
      label: 'Holdings',
      default: 'open',
      choices: [
        { value: 'open', label: 'Open: everyone sees everyone’s cash and shares' },
        // Not airtight: the log and the bank's share counts still show every trade, so a careful player can keep track.
        { value: 'hidden', label: 'Hidden: only your own are shown until the end (the log still shows trades)' },
      ],
    },
  ],
};

export const COLS = 12;
export const ROWS = 9;
const LETTERS = 'ABCDEFGHI';
export const SAFE = 11;
export const END_SIZE = 41;
export const SHARES = 25;
export const START_CASH = 6000;
export const HAND = 6;
export const MAX_BUY = 3;

export const COMPANIES = [
  { id: 'pixel', name: 'Pixel', tier: 0, color: '#ec4899' },
  { id: 'sprout', name: 'Sprout', tier: 0, color: '#22c55e' },
  { id: 'nimbus', name: 'Nimbus', tier: 1, color: '#0ea5e9' },
  { id: 'quanta', name: 'Quanta', tier: 1, color: '#8b5cf6' },
  { id: 'ember', name: 'Ember', tier: 1, color: '#f97316' },
  { id: 'helix', name: 'Helix', tier: 2, color: '#eab308' },
  { id: 'zenith', name: 'Zenith', tier: 2, color: '#ef4444' },
];
export const CO = Object.fromEntries(COMPANIES.map((c) => [c.id, c]));
const LOOSE = '*';

export const label = (t) => `${(t % COLS) + 1}${LETTERS[Math.floor(t / COLS)]}`;

function neighbours(t) {
  const r = Math.floor(t / COLS);
  const c = t % COLS;
  const out = [];
  if (r > 0) out.push(t - COLS);
  if (r < ROWS - 1) out.push(t + COLS);
  if (c > 0) out.push(t - 1);
  if (c < COLS - 1) out.push(t + 1);
  return out;
}

// Share price for a company of `size` tiles. Pricier tiers cost $100 more at every size.
export function price(id, size) {
  if (size < 2) return 0;
  const base = size <= 5 ? size * 100 : size <= 10 ? 600 : size <= 40 ? 700 + Math.floor((size - 11) / 10) * 100 : 1000;
  return base + CO[id].tier * 100;
}

export const sizeOf = (s, id) => s.board.reduce((n, v) => n + (v === id), 0);
export const priceNow = (s, id) => price(id, sizeOf(s, id));
export const active = (s) => COMPANIES.map((c) => c.id).filter((id) => sizeOf(s, id) > 0);

// What placing tile `t` would do.
export function classify(s, t) {
  const adj = neighbours(t).filter((n) => s.board[n] !== null);
  const chains = [...new Set(adj.map((n) => s.board[n]).filter((v) => v !== LOOSE))];
  if (!chains.length) {
    if (!adj.length) return { kind: 'single' };
    return active(s).length < COMPANIES.length ? { kind: 'found' } : { kind: 'blocked' };
  }
  if (chains.length === 1) return { kind: 'grow', chain: chains[0] };
  if (chains.filter((c) => sizeOf(s, c) >= SAFE).length >= 2) return { kind: 'dead', chains };
  return { kind: 'merge', chains };
}
export const playable = (s, t) => !['dead', 'blocked'].includes(classify(s, t).kind);

export function setup(players, options = {}) {
  const s = {
    hidden: readOptions(meta.options, options).holdings === 'hidden',
    board: Array(COLS * ROWS).fill(null),
    pile: shuffle([...Array(COLS * ROWS).keys()]),
    bank: Object.fromEntries(COMPANIES.map((c) => [c.id, SHARES])),
    players: players.map((p) => ({
      id: p.id,
      name: p.name,
      cash: START_CASH,
      shares: Object.fromEntries(COMPANIES.map((c) => [c.id, 0])),
      hand: [],
    })),
    turn: 0,
    phase: 'place', // place | found | survivor | dispose | buy | over
    pending: null, // found/survivor: { tile, options }
    merger: null, // { tile, survivor, defunct, sizes, step, queue, payouts }
    last: null, // the tile placed most recently
    log: [],
    final: null,
  };
  // Each player drops one tile on the board to start; the one nearest the top-left corner goes first.
  const opening = s.players.map(() => s.pile.pop());
  for (const t of opening) s.board[t] = LOOSE;
  s.turn = opening.indexOf(Math.min(...opening));
  for (const p of s.players) refill(s, p);
  note(s, `Opening tiles: ${s.players.map((p, i) => `${p.name} ${label(opening[i])}`).join(', ')}. ${s.players[s.turn].name} starts.`);
  startTurn(s);
  return s;
}

function note(s, text) {
  s.log.push(text);
  if (s.log.length > 40) s.log.shift();
}

// Discard tiles that can never be played and draw back up to a full hand.
function refill(s, p) {
  for (;;) {
    const dead = p.hand.filter((t) => classify(s, t).kind === 'dead');
    if (dead.length) {
      p.hand = p.hand.filter((t) => !dead.includes(t));
      note(s, `${p.name} discards ${dead.map(label).join(', ')} (can never be played).`);
    }
    if (p.hand.length >= HAND || !s.pile.length) return;
    while (p.hand.length < HAND && s.pile.length) p.hand.push(s.pile.pop());
  }
}

function startTurn(s) {
  const p = s.players[s.turn];
  s.phase = 'place';
  refill(s, p);
  // If nobody can place a tile, the board can never change again (hands are already full), so the game is over.
  if (s.players.every((q) => !q.hand.some((t) => playable(s, t)))) {
    note(s, 'No one can place a tile.');
    return finish(s);
  }
  if (!p.hand.some((t) => playable(s, t))) {
    note(s, `${p.name} has no tile that can be played.`);
    toBuy(s);
  }
}

// Fill the region connected to `t` with company `id` (takes in loose tiles and companies taken over).
function absorb(s, t, id) {
  const stack = [t];
  while (stack.length) {
    const x = stack.pop();
    if (s.board[x] === null || s.board[x] === id) continue;
    s.board[x] = id;
    stack.push(...neighbours(x));
  }
}

// Majority and minority bonuses for company `id` at `size` tiles. Ties share (rounded up to $100).
export function bonuses(s, id, size) {
  const holders = s.players.filter((p) => p.shares[id] > 0).sort((a, b) => b.shares[id] - a.shares[id]);
  if (!holders.length) return [];
  const p = price(id, size);
  const major = 10 * p;
  const minor = 5 * p;
  const split = (total, n) => Math.ceil(total / n / 100) * 100;
  const top = holders.filter((h) => h.shares[id] === holders[0].shares[id]);
  if (top.length > 1) return top.map((h) => ({ id: h.id, amount: split(major + minor, top.length) }));
  const rest = holders.slice(1);
  if (!rest.length) return [{ id: top[0].id, amount: major + minor }];
  const second = rest.filter((h) => h.shares[id] === rest[0].shares[id]);
  return [{ id: top[0].id, amount: major }, ...second.map((h) => ({ id: h.id, amount: split(minor, second.length) }))];
}

function pay(s, id, size) {
  const list = bonuses(s, id, size);
  for (const b of list) s.players.find((p) => p.id === b.id).cash += b.amount;
  if (list.length) note(s, `${CO[id].name} bonuses: ${list.map((b) => `${s.players.find((p) => p.id === b.id).name} ${money(b.amount)}`).join(', ')}.`);
  return list;
}

function startMerger(s, tile, chains, survivor) {
  const sizes = Object.fromEntries(chains.map((c) => [c, sizeOf(s, c)]));
  const order = COMPANIES.map((c) => c.id);
  const defunct = chains.filter((c) => c !== survivor).sort((a, b) => sizes[b] - sizes[a] || order.indexOf(a) - order.indexOf(b));
  note(s, `Takeover! ${CO[survivor].name} takes over ${defunct.map((d) => `${CO[d].name} (${sizes[d]})`).join(' and ')}.`);
  s.pending = null;
  s.merger = { tile, survivor, defunct, sizes, step: -1, queue: [], payouts: [] };
  nextDefunct(s);
}

function nextDefunct(s) {
  const m = s.merger;
  m.step += 1;
  if (m.step >= m.defunct.length) {
    absorb(s, m.tile, m.survivor);
    s.merger = null;
    return toBuy(s);
  }
  const d = m.defunct[m.step];
  m.payouts = pay(s, d, m.sizes[d]);
  const n = s.players.length;
  m.queue = [...Array(n).keys()].map((k) => (s.turn + k) % n).filter((i) => s.players[i].shares[d] > 0);
  if (!m.queue.length) return nextDefunct(s);
  s.phase = 'dispose';
}

export const canEnd = (s) => {
  const a = active(s);
  return a.length > 0 && (a.some((id) => sizeOf(s, id) >= END_SIZE) || a.every((id) => sizeOf(s, id) >= SAFE));
};

function canBuyAny(s, p) {
  return active(s).some((id) => s.bank[id] > 0 && priceNow(s, id) <= p.cash);
}

function toBuy(s) {
  s.pending = null;
  s.phase = 'buy';
  if (!canBuyAny(s, s.players[s.turn]) && !canEnd(s)) endTurn(s);
}

function endTurn(s) {
  refill(s, s.players[s.turn]);
  s.turn = (s.turn + 1) % s.players.length;
  startTurn(s);
}

function finish(s) {
  for (const id of active(s)) pay(s, id, sizeOf(s, id));
  for (const id of active(s)) {
    const pr = priceNow(s, id);
    for (const p of s.players) {
      p.cash += p.shares[id] * pr;
      s.bank[id] += p.shares[id];
      p.shares[id] = 0;
    }
  }
  const winners = winnersBy(s.players, (p) => p.cash);
  s.final = s.players.map((p) => ({ id: p.id, cash: p.cash, winner: winners.includes(p.id) })).sort((a, b) => b.cash - a.cash);
  s.phase = 'over';
  s.pending = null;
  s.merger = null;
}

// Who must act now (during a takeover, shareholders take turns deciding what to do with their shares).
export function actorIndex(s) {
  if (s.phase === 'over') return -1;
  if (s.phase === 'dispose') return s.merger.queue[0];
  return s.turn;
}

export function action(s, playerId, a) {
  if (s.phase === 'over') throw new Error('The game is over.');
  const ai = actorIndex(s);
  const me = s.players[ai];
  if (me.id !== playerId && s.phase === 'dispose') {
    throw new Error(`Waiting for ${me.name} to decide on their ${CO[s.merger.defunct[s.merger.step]].name} shares.`);
  }
  assertTurn(me, playerId);

  switch (s.phase) {
    case 'place': {
      if (a.type !== 'place') throw new Error('Place a tile first.');
      const t = Number(a.tile);
      if (!me.hand.includes(t)) throw new Error('That tile isn’t in your hand.');
      const c = classify(s, t);
      if (c.kind === 'dead') throw new Error(`${label(t)} would join two safe companies, so it can’t be played.`);
      if (c.kind === 'blocked') throw new Error(`${label(t)} would found a company, but all seven are on the board.`);
      me.hand = me.hand.filter((x) => x !== t);
      s.board[t] = LOOSE;
      s.last = t;
      note(s, `${me.name} places ${label(t)}.`);
      if (c.kind === 'single') return toBuy(s);
      if (c.kind === 'grow') {
        absorb(s, t, c.chain);
        return toBuy(s);
      }
      if (c.kind === 'found') {
        s.pending = { tile: t, options: COMPANIES.map((x) => x.id).filter((id) => sizeOf(s, id) === 0) };
        s.phase = 'found';
        return;
      }
      const big = Math.max(...c.chains.map((id) => sizeOf(s, id)));
      const tied = c.chains.filter((id) => sizeOf(s, id) === big);
      if (tied.length > 1) {
        s.pending = { tile: t, options: tied, chains: c.chains };
        s.phase = 'survivor';
        return;
      }
      return startMerger(s, t, c.chains, tied[0]);
    }
    case 'found': {
      if (a.type !== 'found') throw new Error('Choose a company to found.');
      if (!s.pending.options.includes(a.company)) throw new Error('That company is already on the board.');
      absorb(s, s.pending.tile, a.company);
      let free = '';
      if (s.bank[a.company] > 0) {
        s.bank[a.company] -= 1;
        me.shares[a.company] += 1;
        free = ' and gets a free share';
      }
      note(s, `${me.name} founds ${CO[a.company].name}${free}.`);
      return toBuy(s);
    }
    case 'survivor': {
      if (a.type !== 'survivor') throw new Error('Choose which company survives.');
      if (!s.pending.options.includes(a.company)) throw new Error('Pick one of the largest companies.');
      return startMerger(s, s.pending.tile, s.pending.chains, a.company);
    }
    case 'dispose': {
      if (a.type !== 'dispose') throw new Error('Decide what to do with your shares.');
      const m = s.merger;
      const d = m.defunct[m.step];
      const sell = Math.floor(Number(a.sell) || 0);
      const trade = Math.floor(Number(a.trade) || 0);
      if (sell < 0 || trade < 0) throw new Error('Those numbers can’t be negative.');
      if (trade % 2) throw new Error('Trade in pairs: 2 old shares for 1 new one.');
      if (sell + trade > me.shares[d]) throw new Error(`You only have ${me.shares[d]} ${CO[d].name} shares.`);
      if (trade / 2 > s.bank[m.survivor]) throw new Error(`Only ${s.bank[m.survivor]} ${CO[m.survivor].name} shares are left to trade for.`);
      const pr = price(d, m.sizes[d]);
      me.cash += sell * pr;
      me.shares[d] -= sell + trade;
      s.bank[d] += sell + trade;
      me.shares[m.survivor] += trade / 2;
      s.bank[m.survivor] -= trade / 2;
      const parts = [];
      if (sell) parts.push(`sells ${sell} for ${money(sell * pr)}`);
      if (trade) parts.push(`trades ${trade} for ${trade / 2} ${CO[m.survivor].name}`);
      if (me.shares[d]) parts.push(`keeps ${me.shares[d]}`);
      note(s, `${me.name} ${parts.join(', ')} (${CO[d].name}).`);
      m.queue.shift();
      if (!m.queue.length) nextDefunct(s);
      return;
    }
    case 'buy': {
      if (a.type !== 'buy') throw new Error('Buy shares or finish your turn.');
      const buys = Object.entries(a.buys || {})
        .map(([id, n]) => /** @type {[string, number]} */ ([id, Math.floor(Number(n) || 0)]))
        .filter(([, n]) => n);
      const total = buys.reduce((t, [, n]) => t + n, 0);
      if (total > MAX_BUY) throw new Error(`You can buy at most ${MAX_BUY} shares a turn.`);
      let cost = 0;
      for (const [id, n] of buys) {
        if (!Object.hasOwn(CO, id) || sizeOf(s, id) === 0) throw new Error('You can only buy shares in companies on the board.');
        if (n < 0) throw new Error('You can’t buy a negative number of shares.');
        if (n > s.bank[id]) throw new Error(`Only ${s.bank[id]} ${CO[id].name} shares are left.`);
        cost += n * priceNow(s, id);
      }
      if (cost > me.cash) throw new Error(`That costs ${money(cost)}, but you have ${money(me.cash)}.`);
      if (a.end && !canEnd(s)) throw new Error('The game can’t end yet.');
      for (const [id, n] of buys) {
        me.cash -= n * priceNow(s, id);
        me.shares[id] += n;
        s.bank[id] -= n;
      }
      if (buys.length) note(s, `${me.name} buys ${buys.map(([id, n]) => `${n} ${CO[id].name}`).join(', ')}.`);
      if (a.end) {
        note(s, `${me.name} ends the game.`);
        return finish(s);
      }
      return endTurn(s);
    }
  }
  throw new Error('Unknown move.');
}

// Rough value of everything a player owns, counting the bonuses they'd get if the game ended now.
export function worth(s, p, withBonuses = true) {
  let w = p.cash;
  for (const id of active(s)) {
    w += p.shares[id] * priceNow(s, id);
    if (withBonuses) w += bonuses(s, id, sizeOf(s, id)).find((b) => b.id === p.id)?.amount ?? 0;
  }
  return w;
}

// ---------- computer player: see bot.js ----------

// Host control: move a stalled game on by making a computer move for whoever has to act.
export function hostAction(s, a) {
  if (a.type !== 'skip' || s.phase === 'over') return;
  const i = actorIndex(s);
  const p = s.players[i];
  note(s, `(${p.name} was skipped; the computer moves for them.)`);
  action(s, p.id, decide(s, i));
}

// ---------- views ----------

const HINT = {
  single: () => 'Stands alone',
  found: () => 'Founds a company',
  grow: (c) => `Grows ${CO[c.chain].name}`,
  merge: (c) => `Takeover: ${c.chains.map((id) => CO[id].name).join(' + ')}`,
  dead: () => 'Can never be played',
  blocked: () => 'No company free to found',
};

export function view(s, playerId = null) {
  const idx = s.players.findIndex((p) => p.id === playerId);
  const over = s.phase === 'over';
  const ai = actorIndex(s);
  const m = s.merger;
  const showAll = !s.hidden || over;

  const companies = COMPANIES.map((c) => {
    const size = sizeOf(s, c.id);
    return { ...c, size, price: price(c.id, size), bank: s.bank[c.id], safe: size >= SAFE, active: size > 0 };
  });

  let dispose = null;
  if (s.phase === 'dispose') {
    const d = m.defunct[m.step];
    dispose = {
      defunct: d,
      survivor: m.survivor,
      size: m.sizes[d],
      price: price(d, m.sizes[d]),
      survivorBank: s.bank[m.survivor],
      payouts: m.payouts,
      waiting: m.queue.map((i) => s.players[i].id),
      later: m.defunct.slice(m.step + 1),
    };
  }

  const me = idx >= 0 ? s.players[idx] : null;
  return {
    phase: s.phase,
    cols: COLS,
    rows: ROWS,
    board: s.board,
    last: s.last,
    current: over ? null : s.players[s.turn].id,
    actor: ai >= 0 ? s.players[ai].id : null,
    pile: s.pile.length,
    companies,
    hidden: s.hidden,
    players: s.players.map((p) => {
      const open = showAll || p.id === playerId;
      return {
        id: p.id,
        name: p.name,
        tiles: p.hand.length,
        cash: open ? p.cash : null,
        shares: open ? p.shares : null,
        worth: open && !over ? worth(s, p, false) : null,
      };
    }),
    pending: s.pending && { tile: s.pending.tile, options: s.pending.options },
    dispose,
    canEnd: !over && canEnd(s),
    log: s.log.slice(-14),
    final: s.final,
    me: me && {
      cash: me.cash,
      shares: me.shares,
      myAction: ai === idx,
      hand: me.hand
        .map((t) => {
          const c = classify(s, t);
          return { tile: t, label: label(t), kind: c.kind, hint: HINT[c.kind](c), ok: !['dead', 'blocked'].includes(c.kind) };
        })
        .sort((a, b) => a.tile - b.tile),
    },
  };
}
