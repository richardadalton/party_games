// @ts-check
// Perudo: the South American liar's dice game. Everyone rolls their dice under a cup and keeps them secret. Taking
// turns, players bid on how many dice of one face are on the table altogether ("five fours"). Each bid must raise the
// last one. Instead of raising you can call Dudo ("I doubt it"). Then every cup is lifted and the dice are counted. If
// there are fewer than the bid, the bidder loses a die; otherwise the doubter does. Lose all your dice and you're out.
// The last player with dice wins.
//
// Ones (aces / pacos) are wild: they count as every face. Bidding on aces: you may halve the quantity (rounding up),
// e.g. 5 fours → 3 aces. Leaving aces: you must double it and add one, e.g. 3 aces → 7 of anything. No one may open on
// aces.
//
// Optional rules (both on by default):
//   calza: instead of raising, say the current bid is exactly right. Right: win a die back (up to the starting
//          number). Wrong: lose one.
//   palifico: the first time a player drops to one die, the next round is special. Aces aren't wild, and the opener
//          (that player) picks a face that no one may change, only the quantity. Players down to one die are exempt
//          and may change the face. Not played once only two players remain.

import { assertTurn, nextSeat, pick, randomInt, readOptions, rollDice } from '../../server/kit.js';

/** @type {import('../../server/contract.js').Meta} */
export const meta = {
  id: 'perudo',
  color: '#ef4444',
  name: 'Perudo',
  tagline: 'Liar’s dice: bid, bluff, and call Dudo.',
  description:
    'Everyone rolls their dice in secret, then takes turns bidding how many of a face are on the whole table. Raise the bid, or call Dudo when you think it’s a lie. Lose the challenge and you lose a die. Ones are wild. Play against friends, computer players, or both.',
  minPlayers: 2,
  maxPlayers: 6,
  options: [
    {
      key: 'dice',
      label: 'Starting dice',
      default: 5,
      choices: [
        { value: 5, label: '5 each (classic)' },
        { value: 4, label: '4 each' },
        { value: 3, label: '3 each (quick game)' },
      ],
    },
    {
      key: 'calza',
      label: 'Calza',
      default: 'on',
      choices: [
        { value: 'on', label: 'On: call “exactly right” to win a die back' },
        { value: 'off', label: 'Off' },
      ],
    },
    {
      key: 'palifico',
      label: 'Palifico',
      default: 'on',
      choices: [
        { value: 'on', label: 'On: special round when someone drops to one die' },
        { value: 'off', label: 'Off' },
      ],
    },
    {
      key: 'counts',
      label: 'Dice counts',
      default: 'hidden',
      choices: [
        { value: 'hidden', label: 'Hidden: you only see a cup until the reveal' },
        { value: 'shown', label: 'Shown: everyone sees how many dice each player has' },
      ],
    },
  ],
};

const FACES = [1, 2, 3, 4, 5, 6];

const alive = (s) => s.players.filter((p) => p.count > 0);
const byId = (s, id) => s.players.find((p) => p.id === id);
export const totalDice = (s) => s.players.reduce((t, p) => t + p.count, 0);
export const wild = (s) => !s.palificoRound;

// Does die `d` count towards a bid on `f`?
const counts = (s, d, f) => d === f || (wild(s) && f !== 1 && d === 1);

function nextAlive(s, i) {
  const j = nextSeat(s.players, i, (p) => p.count > 0);
  return j < 0 ? i : j;
}

export function setup(players, options = {}) {
  const o = readOptions(meta.options, options);
  const start = o.dice;
  const s = {
    start,
    calza: o.calza === 'on',
    palifico: o.palifico === 'on',
    hideCounts: o.counts === 'hidden',
    players: players.map((p) => ({ id: p.id, name: p.name, count: start, dice: [], palificoDone: false })),
    round: 0,
    phase: 'bid', // bid | reveal | over
    turn: 0,
    bid: null, // { q, f, by }
    history: [], // this round's bids, oldest first
    palificoRound: false,
    reveal: null,
    rollId: 0,
    winner: null,
  };
  newRound(s, randomInt(players.length), false);
  return s;
}

function newRound(s, starter, palifico) {
  s.round += 1;
  s.rollId += 1;
  for (const p of s.players) p.dice = rollDice(p.count).sort((a, b) => a - b);
  s.turn = starter;
  s.bid = null;
  s.history = [];
  s.palificoRound = palifico;
  s.reveal = null;
  s.phase = 'bid';
}

// How many dice on the table count towards a bid on `f` this round.
export function countFace(s, f) {
  return s.players.reduce((t, p) => t + p.dice.filter((d) => counts(s, d, f)).length, 0);
}

// The smallest legal bid on face `f` for the player at index `idx`, or null if they can't bid that face.
export function minQty(s, idx, f) {
  const b = s.bid;
  let m;
  if (!b) {
    if (f === 1 && wild(s)) return null; // no opening on aces (except in a palifico round)
    m = 1;
  } else if (!wild(s)) {
    if (f === b.f) m = b.q + 1;
    else if (s.players[idx].count === 1) m = f > b.f ? b.q : b.q + 1;
    else return null; // palifico: the face is locked
  } else if (b.f === 1) {
    m = f === 1 ? b.q + 1 : 2 * b.q + 1;
  } else {
    m = f === 1 ? Math.ceil(b.q / 2) : f > b.f ? b.q : b.q + 1;
  }
  return m <= totalDice(s) ? m : null;
}

const faceName = (f, q = 2) => (q === 1 ? ['ace', 'two', 'three', 'four', 'five', 'six'] : ['aces', 'twos', 'threes', 'fours', 'fives', 'sixes'])[f - 1];

export function action(s, playerId, a) {
  if (a.type === 'next') {
    if (s.phase !== 'reveal') throw new Error('There’s nothing to continue.');
    newRound(s, s.reveal.nextStarter, s.reveal.nextPalifico);
    return;
  }
  if (s.phase === 'over') throw new Error('The game is over.');
  if (s.phase === 'reveal') throw new Error('Waiting for the next round.');
  const me = s.players[s.turn];
  if (me.id !== playerId && byId(s, playerId)?.count === 0) throw new Error('You’re out of dice.');
  assertTurn(me, playerId);

  switch (a.type) {
    case 'bid': {
      const q = Math.floor(Number(a.q));
      const f = Math.floor(Number(a.f));
      if (!FACES.includes(f)) throw new Error('Pick a face from 1 to 6.');
      const m = minQty(s, s.turn, f);
      if (m === null) {
        if (!s.bid) throw new Error('You can’t open on aces.');
        if (!wild(s)) throw new Error(`Palifico: the face stays ${faceName(s.bid.f)}. Raise the quantity.`);
        throw new Error(`There aren’t enough dice for a higher bid on ${faceName(f)}.`);
      }
      if (!(q >= m)) throw new Error(`Bid at least ${m} ${faceName(f, m)}.`);
      if (q > totalDice(s)) throw new Error(`There are only ${totalDice(s)} dice on the table.`);
      s.bid = { q, f, by: me.id };
      s.history.push({ ...s.bid });
      s.turn = nextAlive(s, s.turn);
      return;
    }
    case 'dudo':
      if (!s.bid) throw new Error('There’s no bid to doubt yet.');
      resolve(s, 'dudo');
      return;
    case 'calza':
      if (!s.calza) throw new Error('Calza isn’t being played.');
      if (!s.bid) throw new Error('There’s no bid yet.');
      resolve(s, 'calza');
      return;
    default:
      throw new Error('Unknown move.');
  }
}

// Lift the cups: settle a Dudo or Calza.
function resolve(s, type) {
  const callerIdx = s.turn;
  const caller = s.players[callerIdx];
  const bidder = byId(s, s.bid.by);
  const actual = countFace(s, s.bid.f);
  let loser = null;
  let gained = false;
  let right;
  if (type === 'dudo') {
    right = actual < s.bid.q;
    loser = right ? bidder : caller;
  } else {
    right = actual === s.bid.q;
    if (!right) loser = caller;
    else if (caller.count < s.start) {
      caller.count += 1;
      gained = true;
    }
  }

  let nextPalifico = false;
  let nextStarter = callerIdx;
  if (loser) {
    loser.count -= 1;
    const li = s.players.indexOf(loser);
    nextStarter = loser.count > 0 ? li : nextAlive(s, li);
    if (s.palifico && loser.count === 1 && !loser.palificoDone && alive(s).length > 2) {
      loser.palificoDone = true;
      nextPalifico = true;
    }
  }

  s.reveal = {
    type,
    by: caller.id,
    bid: { ...s.bid },
    actual,
    right,
    loser: loser?.id ?? null,
    eliminated: !!loser && loser.count === 0,
    gained,
    nextStarter,
    nextPalifico,
  };
  const left = alive(s);
  if (left.length === 1) {
    s.winner = left[0].id;
    s.phase = 'over';
  } else {
    s.phase = 'reveal';
  }
}

// ---------- odds (used by the bot and the seat's helper line) ----------

function binomAtLeast(n, p, k) {
  if (k <= 0) return 1;
  if (k > n) return 0;
  let term = (1 - p) ** n; // P(X = 0)
  let below = 0;
  for (let i = 0; i < k; i++) {
    below += term;
    term *= ((n - i) / (i + 1)) * (p / (1 - p));
  }
  return Math.max(0, 1 - below);
}

function binomExactly(n, p, k) {
  if (k < 0 || k > n) return 0;
  let c = 1;
  for (let i = 0; i < k; i++) c = (c * (n - i)) / (i + 1);
  return c * p ** k * (1 - p) ** (n - k);
}

// What the player at `idx` knows about face `f`: dice of theirs that count, and how many other dice are hidden.
// With `reads`, each opponent's latest bid this round is taken as a sign they hold one of that face.
function knowledge(s, idx, f, reads) {
  const me = s.players[idx];
  let known = me.dice.filter((d) => counts(s, d, f)).length;
  let hidden = totalDice(s) - me.count;
  if (reads) {
    const latest = new Map();
    for (const h of s.history) if (h.by !== me.id) latest.set(h.by, h.f);
    for (const [id, hf] of latest) {
      if (byId(s, id).count === 0 || hidden === 0) continue;
      hidden -= 1;
      if (counts(s, hf, f)) known += 1;
    }
  }
  return { known, hidden, p: wild(s) && f !== 1 ? 1 / 3 : 1 / 6 };
}

export function expected(s, idx, f) {
  const { known, hidden, p } = knowledge(s, idx, f, false);
  return known + hidden * p;
}

const chance = (s, idx, q, f) => {
  const { known, hidden, p } = knowledge(s, idx, f, true);
  return binomAtLeast(hidden, p, q - known);
};
const chanceExact = (s, idx, q, f) => {
  const { known, hidden, p } = knowledge(s, idx, f, true);
  return binomExactly(hidden, p, q - known);
};

// ---------- computer player ----------

function decide(s, idx) {
  const me = s.players[idx];
  const total = totalDice(s);
  const jitter = () => (Math.random() - 0.5) * 0.12;

  if (!s.bid) {
    // Open on the face we hold most of (wilds included), a little below what we expect on the table.
    let faces = FACES.filter((f) => minQty(s, idx, f) !== null);
    if (Math.random() < 0.15) faces = [pick(faces)]; // the occasional bluff
    const f = faces
      .map((f) => ({ f, e: expected(s, idx, f) + Math.random() * 0.5 }))
      .sort((a, b) => b.e - a.e)[0].f;
    const q = Math.max(1, Math.min(total, Math.floor(expected(s, idx, f) * (0.7 + Math.random() * 0.3))));
    return { type: 'bid', q, f };
  }

  const { q, f } = s.bid;
  const pTrue = chance(s, idx, q, f);

  const raises = [];
  for (const face of FACES) {
    const m = minQty(s, idx, face);
    if (m === null) continue;
    for (const qq of [m, m + 1]) if (qq <= total) raises.push({ q: qq, f: face, p: chance(s, idx, qq, face) + jitter() });
  }
  raises.sort((a, b) => b.p - a.p || a.q - b.q);
  const best = raises[0];

  if (s.calza && me.count < s.start && chanceExact(s, idx, q, f) > 0.38 + jitter()) return { type: 'calza' };
  if (!best || (pTrue < 0.5 + jitter() && 1 - pTrue > best.p)) return { type: 'dudo' };
  // Among raises nearly as safe as the best, pick one at random so bots aren't predictable.
  const good = raises.filter((r) => r.p >= best.p - 0.06);
  const choice = pick(good);
  return { type: 'bid', q: choice.q, f: choice.f };
}

export function bot(s, playerId) {
  if (s.phase !== 'bid' || s.players[s.turn].id !== playerId) return null;
  return decide(s, s.turn);
}

// Host control: move a stalled game on. The current player makes a computer move; on the results screen, deal
// the next round.
export function hostAction(s, a) {
  if (a.type !== 'skip') return;
  if (s.phase === 'reveal') return action(s, null, { type: 'next' });
  if (s.phase !== 'bid') return;
  const id = s.players[s.turn].id;
  action(s, id, decide(s, s.turn));
  const last = s.reveal && s.reveal.by === id ? s.reveal : s.history.at(-1);
  if (last) last.skipped = true;
}

// ---------- views ----------

export function view(s, playerId = null) {
  const lifted = s.phase !== 'bid';
  const idx = s.players.findIndex((p) => p.id === playerId);
  const myTurn = s.phase === 'bid' && idx === s.turn;
  const players = s.players.map((p) => {
    const show = lifted || p.id === playerId;
    return {
      id: p.id,
      name: p.name,
      // With hidden counts, nobody learns how many dice the others hold until the cups come up.
      count: s.hideCounts && !lifted && p.id !== playerId ? null : p.count,
      out: p.count === 0 && !(lifted && s.reveal?.loser === p.id),
      dice: show ? p.dice : null,
      matches: lifted && s.reveal ? p.dice.map((d) => counts(s, d, s.reveal.bid.f)) : null,
      lastBid: [...s.history].reverse().find((h) => h.by === p.id) ?? null,
    };
  });
  return {
    phase: s.phase,
    round: s.round,
    start: s.start,
    calza: s.calza,
    hideCounts: s.hideCounts,
    palificoRound: s.palificoRound,
    wild: wild(s),
    current: s.phase === 'bid' ? s.players[s.turn].id : null,
    total: totalDice(s),
    bid: s.bid,
    history: s.history,
    rollId: s.rollId,
    reveal: s.reveal,
    winner: s.winner,
    players,
    me:
      idx >= 0
        ? {
            out: s.players[idx].count === 0,
            myTurn,
            // Smallest legal quantity per face (null: can't bid it), and what you'd expect on the table.
            min: myTurn ? Object.fromEntries(FACES.map((f) => [f, minQty(s, idx, f)])) : null,
            expect: s.phase === 'bid' ? Object.fromEntries(FACES.map((f) => [f, Math.round(expected(s, idx, f) * 10) / 10])) : null,
          }
        : null,
  };
}
