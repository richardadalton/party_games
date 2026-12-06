import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, action, bot, hostAction, view, minQty, countFace } from './game.js';

const three = [{ id: 'p1', name: 'Ann' }, { id: 'p2', name: 'Bob' }, { id: 'p3', name: 'Cat' }];

// A game with known dice, Ann to start.
function rigged(hands, options) {
  const s = setup(three.slice(0, hands.length), options);
  s.players.forEach((p, i) => {
    p.dice = hands[i];
    p.count = hands[i].length;
  });
  s.turn = 0;
  return s;
}

test('ones are wild, except when bidding on ones', () => {
  const s = rigged([[1, 1, 3, 4, 5], [2, 3, 3, 6, 6], [1, 5, 5, 5, 2]]);
  assert.equal(countFace(s, 5), 7); // four fives + three aces
  assert.equal(countFace(s, 1), 3);
  s.palificoRound = true;
  assert.equal(countFace(s, 5), 4);
});

test('bid raising rules, including switching to and from aces', () => {
  const s = rigged([[2, 2, 2, 2, 2], [3, 3, 3, 3, 3], [4, 4, 4, 4, 4]]);
  assert.equal(minQty(s, 0, 1), null, 'no opening on aces');
  assert.throws(() => action(s, 'p1', { type: 'bid', q: 2, f: 1 }), /open on aces/);
  assert.throws(() => action(s, 'p1', { type: 'dudo' }), /no bid/);
  assert.throws(() => action(s, 'p2', { type: 'bid', q: 2, f: 3 }), /Ann’s turn/);
  action(s, 'p1', { type: 'bid', q: 5, f: 4 });
  assert.equal(minQty(s, 1, 4), 6);
  assert.equal(minQty(s, 1, 5), 5);
  assert.equal(minQty(s, 1, 3), 6);
  assert.equal(minQty(s, 1, 1), 3, 'halve, rounding up');
  assert.throws(() => action(s, 'p2', { type: 'bid', q: 5, f: 3 }), /at least 6 threes/);
  action(s, 'p2', { type: 'bid', q: 3, f: 1 });
  assert.equal(minQty(s, 2, 1), 4);
  assert.equal(minQty(s, 2, 6), 7, 'double plus one');
  action(s, 'p3', { type: 'bid', q: 7, f: 6 });
  assert.equal(view(s).current, 'p1');
  assert.throws(() => action(s, 'p1', { type: 'bid', q: 16, f: 6 }), /aren’t enough dice|only 15/);
});

test('dudo: the bidder loses when the bid was too high, otherwise the doubter; loser starts', () => {
  const s = rigged([[2, 2, 3, 4, 5], [1, 3, 3, 6, 6], [5, 5, 5, 6, 2]]);
  action(s, 'p1', { type: 'bid', q: 4, f: 2 }); // there are 2+1(ace)+1 = 4 twos
  action(s, 'p2', { type: 'dudo' });
  assert.equal(s.phase, 'reveal');
  assert.equal(s.reveal.actual, 4);
  assert.equal(s.reveal.loser, 'p2');
  assert.equal(s.players[1].count, 4);
  const v = view(s, 'p3');
  assert.deepEqual(v.players[0].dice, [2, 2, 3, 4, 5], 'cups are lifted');
  assert.deepEqual(v.players[1].matches, [true, false, false, false, false]);
  assert.throws(() => action(s, 'p1', { type: 'bid', q: 1, f: 2 }), /next round/);
  action(s, 'p3', { type: 'next' }); // anyone can deal the next round
  assert.equal(s.phase, 'bid');
  assert.equal(view(s).current, 'p2');
  assert.equal(s.players[1].dice.length, 4);

  action(s, 'p2', { type: 'bid', q: 13, f: 6 });
  action(s, 'p3', { type: 'dudo' });
  assert.equal(s.reveal.loser, 'p2');
});

test('dice are secret until the cups come up', () => {
  const s = rigged([[2, 2, 3, 4, 5], [1, 3, 3, 6, 6], [5, 5, 5, 6, 2]]);
  const board = view(s, null);
  assert.ok(board.players.every((p) => p.dice === null));
  const ann = view(s, 'p1');
  assert.deepEqual(ann.players[0].dice, [2, 2, 3, 4, 5]);
  assert.equal(ann.players[1].dice, null);
  assert.ok(ann.me.myTurn && ann.me.min[2] === 1 && ann.me.min[1] === null);
  assert.equal(view(s, 'p2').me.min, null);
});

test('calza: exact wins a die back (up to the start), wrong loses one', () => {
  const s = rigged([[2, 2, 3, 4], [1, 3, 3, 6, 6], [5, 5, 5, 6, 2]]);
  action(s, 'p1', { type: 'bid', q: 3, f: 5 });
  action(s, 'p2', { type: 'bid', q: 4, f: 5 }); // fives: 3 + 1 ace = 4
  action(s, 'p3', { type: 'calza' });
  assert.ok(s.reveal.right);
  assert.equal(s.reveal.gained, false, 'already has 5');
  assert.equal(s.players[2].count, 5);
  action(s, 'p1', { type: 'next' });

  const t = rigged([[2, 2, 3, 4], [1, 3, 3, 6, 6], [5, 5, 5, 6, 2]]);
  action(t, 'p1', { type: 'bid', q: 4, f: 5 });
  t.turn = 0; // let Ann call
  action(t, 'p1', { type: 'calza' });
  assert.ok(t.reveal.gained);
  assert.equal(t.players[0].count, 5);

  const u = rigged([[2, 2, 3, 4], [1, 3, 3, 6, 6], [5, 5, 5, 6, 2]]);
  action(u, 'p1', { type: 'bid', q: 5, f: 5 });
  action(u, 'p2', { type: 'calza' });
  assert.equal(u.reveal.loser, 'p2');
  assert.equal(u.reveal.nextStarter, 1);

  const off = rigged([[2], [3]], { calza: 'off' });
  action(off, 'p1', { type: 'bid', q: 1, f: 2 });
  assert.throws(() => action(off, 'p2', { type: 'calza' }), /isn’t being played/);
});

test('palifico: dropping to one die makes a round with no wilds and a locked face', () => {
  const s = rigged([[2, 2], [1, 3, 3], [5, 5, 6]]);
  action(s, 'p1', { type: 'bid', q: 5, f: 2 });
  action(s, 'p2', { type: 'dudo' });
  assert.equal(s.players[0].count, 1);
  assert.ok(s.reveal.nextPalifico);
  action(s, 'p2', { type: 'next' });
  assert.ok(s.palificoRound);
  assert.equal(view(s).current, 'p1', 'the palifico player opens');
  assert.equal(minQty(s, 0, 1), 1, 'may open on aces');
  action(s, 'p1', { type: 'bid', q: 2, f: 3 });
  assert.equal(minQty(s, 1, 4), null, 'face is locked');
  assert.throws(() => action(s, 'p2', { type: 'bid', q: 3, f: 4 }), /Palifico/);
  action(s, 'p2', { type: 'bid', q: 3, f: 3 });
  // Players on one die may change the face.
  s.players[2].count = 1;
  s.players[2].dice = [6];
  assert.equal(minQty(s, 2, 4), 3);
  assert.equal(minQty(s, 2, 2), 4);

  // Only once per player, and never with two players left.
  const t = rigged([[2, 2], [3, 3]]);
  action(t, 'p1', { type: 'bid', q: 4, f: 2 });
  action(t, 'p2', { type: 'dudo' });
  assert.equal(t.reveal.nextPalifico, false);
  const off = rigged([[2, 2], [1, 3, 3], [5, 5, 6]], { palifico: 'off' });
  action(off, 'p1', { type: 'bid', q: 5, f: 2 });
  action(off, 'p2', { type: 'dudo' });
  assert.equal(off.reveal.nextPalifico, false);
});

test('losing your last die knocks you out; the next player starts; last one standing wins', () => {
  const s = rigged([[2], [3], [4, 4]]);
  action(s, 'p1', { type: 'bid', q: 3, f: 2 });
  action(s, 'p2', { type: 'dudo' });
  assert.ok(s.reveal.eliminated);
  assert.equal(view(s).players[0].out, false, 'still shown while the cups are up');
  action(s, 'p2', { type: 'next' });
  assert.equal(view(s).players[0].out, true);
  assert.equal(view(s).current, 'p2');
  assert.throws(() => action(s, 'p1', { type: 'dudo' }), /out of dice/);
  // The new round dealt fresh dice; fix them so "three 3s" is a lie (random dice make it true 1 time in 27).
  s.players[1].dice = [2];
  s.players[2].dice = [4, 4];
  action(s, 'p2', { type: 'bid', q: 3, f: 3 });
  assert.equal(view(s).current, 'p3', 'skips players who are out');
  action(s, 'p3', { type: 'dudo' });
  assert.equal(s.players[1].count, 0);
  assert.equal(s.phase, 'over');
  assert.equal(s.winner, 'p3');
});

test('host skip makes a computer move for the current player, and deals the next round', () => {
  const s = rigged([[2, 2, 3, 4, 5], [1, 3, 3, 6, 6], [5, 5, 5, 6, 2]]);
  hostAction(s, { type: 'skip' });
  assert.equal(s.history.length, 1);
  assert.ok(s.history[0].skipped);
  s.phase = 'reveal';
  s.reveal = { nextStarter: 2, nextPalifico: false };
  hostAction(s, { type: 'skip' });
  assert.equal(s.phase, 'bid');
  assert.equal(view(s).current, 'p3');
});

test('bots only move on their turn, never make illegal moves, and games always finish', () => {
  const six = Array.from({ length: 6 }, (_, i) => ({ id: `p${i + 1}`, name: `P${i + 1}` }));
  const stats = { dudo: 0, calza: 0, bid: 0 };
  for (let g = 0; g < 200; g++) {
    const n = 2 + (g % 5);
    const s = setup(six.slice(0, n), { dice: [3, 4, 5][g % 3], calza: g % 2 ? 'on' : 'off', palifico: g % 4 ? 'on' : 'off' });
    let moves = 0;
    while (s.phase !== 'over') {
      if (s.phase === 'reveal') {
        assert.ok(s.players.every((p) => bot(s, p.id) === null), 'bots wait on the results screen');
        action(s, 'p1', { type: 'next' });
        continue;
      }
      const movers = s.players.filter((p) => bot(s, p.id));
      assert.equal(movers.length, 1);
      const a = bot(s, movers[0].id);
      stats[a.type] += 1;
      action(s, movers[0].id, a); // throws if illegal
      assert.ok(++moves < 2000);
    }
    assert.equal(s.players.filter((p) => p.count > 0).length, 1);
    assert.ok(s.players.find((p) => p.id === s.winner).count > 0);
  }
  assert.ok(stats.dudo > 0 && stats.calza > 0 && stats.bid > stats.dudo);
});

test('a smart bot beats random-ish bidders', () => {
  // Bot p1 against two players who always make the minimum raise on a random face and never doubt.
  let wins = 0;
  for (let g = 0; g < 100; g++) {
    const s = setup(three, { calza: 'off' });
    while (s.phase !== 'over') {
      if (s.phase === 'reveal') {
        action(s, 'p1', { type: 'next' });
        continue;
      }
      const cur = s.players[s.turn];
      if (cur.id === 'p1') action(s, 'p1', bot(s, 'p1'));
      else {
        const faces = [1, 2, 3, 4, 5, 6].filter((f) => minQty(s, s.turn, f) !== null);
        if (!faces.length) action(s, cur.id, { type: 'dudo' });
        else {
          const f = faces[Math.floor(Math.random() * faces.length)];
          action(s, cur.id, { type: 'bid', q: minQty(s, s.turn, f), f });
        }
      }
    }
    if (s.winner === 'p1') wins += 1;
  }
  assert.ok(wins > 60, `bot won ${wins}/100`);
});

test('dice counts stay hidden until the reveal, unless the option shows them', () => {
  const s = rigged([[2, 3], [4, 4, 4], [5]]);
  assert.deepEqual(view(s, null).players.map((p) => p.count), [null, null, null]);
  assert.deepEqual(view(s, 'p2').players.map((p) => p.count), [null, 3, null], 'you know your own');
  assert.equal(view(s, null).total, 6, 'the total is still public');
  action(s, 'p1', { type: 'bid', q: 2, f: 4 });
  action(s, 'p2', { type: 'dudo' });
  assert.deepEqual(view(s, null).players.map((p) => p.count), [2, 2, 1], 'shown once the cups are up (Bob called wrong and lost one)');

  const open = rigged([[2, 3], [4, 4, 4], [5]], { counts: 'shown' });
  assert.deepEqual(view(open, null).players.map((p) => p.count), [2, 3, 1]);
});
