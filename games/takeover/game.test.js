import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, action, bot, hostAction, view, classify, price, bonuses, sizeOf, canEnd, COLS, SAFE } from './game.js';

const three = [{ id: 'p1', name: 'Ann' }, { id: 'p2', name: 'Bob' }, { id: 'p3', name: 'Cat' }];
const T = (col, row) => 'ABCDEFGHI'.indexOf(row) * COLS + (col - 1); // T(1,'A') is 1A

// An empty board, Ann to play, with the given hand and plenty of tiles left to draw.
function fresh(hand = [], options) {
  const s = setup(three, options);
  s.board.fill(null);
  s.log = [];
  s.turn = 0;
  s.phase = 'place';
  s.players[0].hand = [...hand];
  const used = new Set([...hand, ...s.players.flatMap((p, i) => (i ? p.hand : []))]);
  s.pile = [...Array(108).keys()].filter((t) => !used.has(t));
  return s;
}
const fill = (s, id, tiles) => tiles.forEach((t) => (s.board[t] = id));
const row = (r, from, to) => Array.from({ length: to - from + 1 }, (_, i) => T(from + i, r));

test('share prices climb with size and tier', () => {
  assert.equal(price('pixel', 2), 200);
  assert.equal(price('pixel', 5), 500);
  assert.equal(price('pixel', 10), 600);
  assert.equal(price('pixel', 11), 700);
  assert.equal(price('nimbus', 21), 900);
  assert.equal(price('zenith', 41), 1200);
});

test('setup: everyone has $6000 and six tiles, one opening tile each on the board', () => {
  const s = setup(three);
  assert.equal(s.board.filter((v) => v !== null).length, 3);
  for (const p of s.players) {
    assert.equal(p.cash, 6000);
    assert.equal(p.hand.length, 6);
  }
  assert.equal(s.pile.length, 108 - 3 - 18);
});

test('placing next to a loose tile founds a company with a free share, then you buy', () => {
  const s = fresh([T(2, 'A'), T(9, 'I')]);
  s.board[T(1, 'A')] = '*';
  assert.equal(classify(s, T(2, 'A')).kind, 'found');
  action(s, 'p1', { type: 'place', tile: T(2, 'A') });
  assert.equal(s.phase, 'found');
  assert.throws(() => action(s, 'p1', { type: 'found', company: 'nope' }), /already on the board/);
  action(s, 'p1', { type: 'found', company: 'helix' });
  assert.equal(sizeOf(s, 'helix'), 2);
  assert.equal(s.players[0].shares.helix, 1);
  assert.equal(s.bank.helix, 24);
  assert.equal(s.phase, 'buy');
  assert.throws(() => action(s, 'p1', { type: 'buy', buys: { helix: 4 } }), /at most 3/);
  assert.throws(() => action(s, 'p1', { type: 'buy', buys: { pixel: 1 } }), /on the board/);
  action(s, 'p1', { type: 'buy', buys: { helix: 3 } });
  assert.equal(s.players[0].cash, 6000 - 3 * 400);
  assert.equal(s.players[0].hand.length, 6, 'drew back up');
  assert.equal(view(s).current, 'p2');
});

test('a company grows and takes in loose tiles it touches', () => {
  const s = fresh([T(3, 'A')]);
  fill(s, 'pixel', [T(1, 'A'), T(2, 'A')]);
  s.board[T(4, 'A')] = '*';
  s.board[T(4, 'B')] = '*';
  action(s, 'p1', { type: 'place', tile: T(3, 'A') });
  assert.equal(sizeOf(s, 'pixel'), 5);
});

test('you can’t found an eighth company; joining two safe companies is never playable', () => {
  const s = fresh([T(12, 'I')]);
  ['pixel', 'sprout', 'nimbus', 'quanta', 'ember', 'helix', 'zenith'].forEach((id, i) => fill(s, id, [T(1, 'ABCDEFG'[i]), T(2, 'ABCDEFG'[i])]));
  // Rows A-G are next to each other, so move them apart: only their sizes matter here.
  s.board[T(11, 'I')] = '*';
  assert.equal(classify(s, T(12, 'I')).kind, 'blocked');
  assert.throws(() => action(s, 'p1', { type: 'place', tile: T(12, 'I') }), /all seven/);

  const t = fresh();
  fill(t, 'pixel', row('A', 1, 11));
  fill(t, 'sprout', row('C', 1, 11));
  assert.equal(classify(t, T(1, 'B')).kind, 'dead');
  t.players[0].hand = [T(1, 'B'), T(12, 'I')];
  action(t, 'p1', { type: 'place', tile: T(12, 'I') });
  action(t, 'p1', { type: 'buy', buys: {} });
  assert.ok(!t.players[0].hand.includes(T(1, 'B')), 'dead tile discarded and replaced');
  assert.equal(t.players[0].hand.length, 6);
});

test('bonuses: majority 10x, minority 5x; ties split, rounded up to $100', () => {
  const s = fresh();
  fill(s, 'pixel', row('A', 1, 3)); // $300
  const [a, b, c] = s.players;
  a.shares.pixel = 5;
  b.shares.pixel = 3;
  assert.deepEqual(bonuses(s, 'pixel', 3), [{ id: 'p1', amount: 3000 }, { id: 'p2', amount: 1500 }]);
  c.shares.pixel = 3;
  assert.deepEqual(bonuses(s, 'pixel', 3), [{ id: 'p1', amount: 3000 }, { id: 'p2', amount: 800 }, { id: 'p3', amount: 800 }]);
  b.shares.pixel = 5;
  assert.deepEqual(bonuses(s, 'pixel', 3).map((x) => x.amount), [2300, 2300]);
  b.shares.pixel = 0;
  c.shares.pixel = 0;
  assert.deepEqual(bonuses(s, 'pixel', 3), [{ id: 'p1', amount: 4500 }], 'sole holder gets both');
});

test('takeover: bonuses, then each holder sells, trades 2-for-1 or keeps, placer first', () => {
  const s = fresh([T(4, 'A')]);
  fill(s, 'nimbus', row('A', 5, 9)); // 5 tiles: survives
  fill(s, 'pixel', row('A', 1, 3)); // 3 tiles: $300
  s.players[1].shares.pixel = 4;
  s.players[0].shares.pixel = 2;
  action(s, 'p1', { type: 'place', tile: T(4, 'A') });
  assert.equal(s.phase, 'dispose');
  assert.equal(s.players[1].cash, 6000 + 3000);
  assert.equal(s.players[0].cash, 6000 + 1500);
  assert.equal(view(s).actor, 'p1', 'placer decides first');
  assert.throws(() => action(s, 'p2', { type: 'dispose', sell: 4 }), /Waiting for Ann/);
  assert.throws(() => action(s, 'p1', { type: 'dispose', trade: 1 }), /pairs/);
  action(s, 'p1', { type: 'dispose', sell: 2 });
  assert.equal(s.players[0].cash, 7500 + 600);
  action(s, 'p2', { type: 'dispose', trade: 2, sell: 1 }); // keeps 1
  assert.equal(s.players[1].shares.pixel, 1);
  assert.equal(s.players[1].shares.nimbus, 1);
  assert.equal(sizeOf(s, 'nimbus'), 9);
  assert.equal(sizeOf(s, 'pixel'), 0);
  assert.equal(s.phase, 'buy');
  assert.equal(view(s).current, 'p1');
});

test('tied takeover: the placer picks the survivor; several defunct companies go biggest first', () => {
  const s = fresh([T(4, 'B')]);
  fill(s, 'nimbus', row('B', 1, 3));
  fill(s, 'pixel', row('B', 5, 7));
  fill(s, 'sprout', [T(4, 'C'), T(4, 'D')]);
  s.players[2].shares.sprout = 1;
  s.players[2].shares.nimbus = 1;
  action(s, 'p1', { type: 'place', tile: T(4, 'B') });
  assert.equal(s.phase, 'survivor');
  assert.deepEqual(view(s).pending.options.sort(), ['nimbus', 'pixel']);
  action(s, 'p1', { type: 'survivor', company: 'pixel' });
  assert.equal(view(s).dispose.defunct, 'nimbus');
  action(s, 'p3', { type: 'dispose', sell: 1 });
  assert.equal(view(s).dispose.defunct, 'sprout');
  action(s, 'p3', { type: 'dispose', sell: 1 });
  assert.equal(sizeOf(s, 'pixel'), 3 + 3 + 2 + 1);
});

test('the game can end at 41 tiles or when every company is safe; final bonuses and sales', () => {
  const s = fresh([T(12, 'I')]);
  fill(s, 'pixel', row('A', 1, 10));
  assert.ok(!canEnd(s));
  s.board[T(11, 'A')] = 'pixel';
  assert.ok(canEnd(s));
  s.players[1].shares.pixel = 2; // $700 a share at 11 tiles
  action(s, 'p1', { type: 'place', tile: T(12, 'I') });
  assert.ok(view(s, 'p1').canEnd);
  action(s, 'p1', { type: 'buy', buys: { pixel: 1 }, end: true });
  assert.equal(s.phase, 'over');
  // Bob: majority 7000 + 2 × 700; Ann: minority 3500 + 700, less the 700 she paid.
  assert.equal(s.players[1].cash, 6000 + 7000 + 1400);
  assert.equal(s.players[0].cash, 6000 - 700 + 3500 + 700);
  assert.equal(view(s).final[0].id, 'p2');
  assert.ok(view(s).final[0].winner);
});

test('ending is refused until allowed', () => {
  const s = fresh([T(12, 'I')]);
  fill(s, 'pixel', row('A', 1, 3));
  action(s, 'p1', { type: 'place', tile: T(12, 'I') });
  assert.throws(() => action(s, 'p1', { type: 'buy', buys: {}, end: true }), /can’t end/);
});

test('tiles in hand are private; hidden holdings stay hidden until the end', () => {
  const s = setup(three, { holdings: 'hidden' });
  const v = view(s, 'p1');
  assert.equal(v.me.hand.length, 6);
  assert.ok(v.me.hand.every((h) => h.label && h.hint));
  assert.equal(view(s, null).me, null);
  assert.equal(v.players[1].cash, null);
  assert.equal(v.players[0].cash, 6000);
  assert.equal(JSON.stringify(view(s, null)).includes('"hand"'), false);
  const open = setup(three);
  assert.equal(view(open, 'p1').players[1].cash, 6000);
});

test('host skip moves for whoever has to act', () => {
  const s = fresh([T(1, 'A')]);
  hostAction(s, { type: 'skip' });
  assert.equal(s.board[T(1, 'A')], '*');
  assert.equal(view(s).current, 'p2');
});

test('bots only move when it’s their turn, never make illegal moves, and games always finish', () => {
  const six = Array.from({ length: 6 }, (_, i) => ({ id: `p${i + 1}`, name: `P${i + 1}` }));
  const seen = { found: 0, survivor: 0, dispose: 0, ended: 0 };
  for (let g = 0; g < 60; g++) {
    const n = 2 + (g % 5);
    const s = setup(six.slice(0, n), { holdings: g % 2 ? 'open' : 'hidden' });
    let moves = 0;
    while (s.phase !== 'over') {
      const movers = s.players.filter((p) => bot(s, p.id));
      assert.equal(movers.length, 1);
      const a = bot(s, movers[0].id);
      if (seen[s.phase] !== undefined) seen[s.phase] += 1;
      if (a.end) seen.ended += 1;
      action(s, movers[0].id, a); // throws if illegal
      assert.ok(++moves < 3000);
    }
    const money = s.players.reduce((t, p) => t + p.cash, 0);
    assert.ok(money >= n * 6000 * 0.5, 'nobody vanished money');
    assert.ok(s.players.every((p) => Object.values(p.shares).every((x) => x >= 0) && p.cash >= 0));
    for (const id of Object.keys(s.bank)) assert.equal(s.bank[id] + s.players.reduce((t, p) => t + p.shares[id], 0), 25);
  }
  assert.ok(seen.found > 0 && seen.dispose > 0 && seen.ended > 0, JSON.stringify(seen));
});

test('a bot beats players who place and buy at random', () => {
  let wins = 0;
  for (let g = 0; g < 40; g++) {
    const s = setup(three);
    while (s.phase !== 'over') {
      const id = view(s).actor;
      if (id === 'p1') {
        action(s, id, bot(s, id));
        continue;
      }
      const me = s.players.find((p) => p.id === id);
      const v = view(s, id);
      const pick = (a) => a[Math.floor(Math.random() * a.length)];
      if (s.phase === 'place') action(s, id, { type: 'place', tile: pick(v.me.hand.filter((h) => h.ok)).tile });
      else if (s.phase === 'found' || s.phase === 'survivor') action(s, id, { type: s.phase, company: pick(v.pending.options) });
      else if (s.phase === 'dispose') action(s, id, { type: 'dispose', sell: me.shares[v.dispose.defunct] });
      else {
        const co = v.companies.filter((c) => c.active && c.bank > 0 && c.price <= me.cash);
        action(s, id, { type: 'buy', buys: co.length ? { [pick(co).id]: 1 } : {}, end: v.canEnd && Math.random() < 0.2 });
      }
    }
    if (s.final[0].id === 'p1') wins += 1;
  }
  assert.ok(wins > 20, `bot won ${wins}/40`);
});

test('safe companies are 11+', () => assert.equal(SAFE, 11));
