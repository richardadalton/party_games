import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, action, hostAction, view, rawScore, choices, totals, CATEGORIES } from './game.js';

const two = [{ id: 'p1', name: 'Ann' }, { id: 'p2', name: 'Bob' }];

// Make Math.random produce the given die faces, in order.
function withDice(faces, fn) {
  const real = Math.random;
  const queue = [...faces];
  Math.random = () => (queue.length ? (queue.shift() - 1) / 6 + 0.01 : real());
  try {
    return fn();
  } finally {
    Math.random = real;
  }
}
const roll = (s, id, faces) => withDice(faces, () => action(s, id, { type: 'roll' }));
const emptyCard = () => Object.fromEntries(CATEGORIES.map((c) => [c, null]));

test('raw scores for every box', () => {
  assert.equal(rawScore([3, 3, 3, 5, 6], 'threes'), 9);
  assert.equal(rawScore([3, 3, 3, 5, 6], 'ones'), 0);
  assert.equal(rawScore([3, 3, 3, 5, 6], 'threeKind'), 20);
  assert.equal(rawScore([3, 3, 2, 5, 6], 'threeKind'), 0);
  assert.equal(rawScore([4, 4, 4, 4, 1], 'fourKind'), 17);
  assert.equal(rawScore([4, 4, 4, 1, 1], 'fourKind'), 0);
  assert.equal(rawScore([2, 2, 5, 5, 5], 'fullHouse'), 25);
  assert.equal(rawScore([5, 5, 5, 5, 5], 'fullHouse'), 0);
  assert.equal(rawScore([1, 3, 2, 4, 4], 'smallStraight'), 30);
  assert.equal(rawScore([6, 3, 5, 4, 1], 'smallStraight'), 30);
  assert.equal(rawScore([1, 2, 3, 5, 6], 'smallStraight'), 0);
  assert.equal(rawScore([2, 3, 4, 5, 6], 'largeStraight'), 40);
  assert.equal(rawScore([1, 2, 3, 4, 6], 'largeStraight'), 0);
  assert.equal(rawScore([6, 6, 6, 6, 6], 'yacht'), 50);
  assert.equal(rawScore([1, 2, 3, 4, 6], 'chance'), 16);
});

test('three rolls, holding dice between them, then score a box', () => {
  const s = setup(two);
  assert.throws(() => action(s, 'p1', { type: 'hold', die: 0 }), /Roll first/);
  assert.throws(() => action(s, 'p1', { type: 'score', cat: 'chance' }), /Roll first/);
  assert.throws(() => action(s, 'p2', { type: 'roll' }), /Ann’s turn/);
  roll(s, 'p1', [6, 6, 2, 3, 4]);
  action(s, 'p1', { type: 'hold', die: 0 });
  action(s, 'p1', { type: 'hold', die: 1 });
  roll(s, 'p1', [6, 1, 1]);
  assert.deepEqual(s.dice, [6, 6, 6, 1, 1]);
  assert.deepEqual(s.rerolled, [2, 3, 4]);
  assert.equal(view(s).options.fullHouse, 25);
  roll(s, 'p1', [1, 1, 1]);
  assert.throws(() => roll(s, 'p1', [1, 1, 1]), /No rolls left/);
  action(s, 'p1', { type: 'score', cat: 'sixes' });
  assert.equal(s.players[0].card.sixes, 12); // the third roll rerolled the third 6
  assert.equal(view(s).current, 'p2');
  assert.equal(s.rollsLeft, 3);
  assert.deepEqual(s.held, [false, false, false, false, false]);
});

test('a filled box cannot be scored again', () => {
  const s = setup(two);
  roll(s, 'p1', [1, 2, 3, 4, 5]);
  action(s, 'p1', { type: 'score', cat: 'chance' });
  roll(s, 'p2', [1, 2, 3, 4, 5]);
  action(s, 'p2', { type: 'score', cat: 'chance' });
  roll(s, 'p1', [1, 2, 3, 4, 5]);
  assert.throws(() => action(s, 'p1', { type: 'score', cat: 'chance' }), /already filled/);
  assert.throws(() => action(s, 'p1', { type: 'score', cat: 'nonsense' }), /Unknown box/);
});

test('upper bonus at 63', () => {
  const p = { card: { ...emptyCard(), ones: 3, twos: 6, threes: 9, fours: 12, fives: 15, sixes: 18 }, yachtBonus: 0 };
  assert.deepEqual(totals(p), { upper: 63, bonus: 35, lower: 0, yachtBonus: 0, total: 98 });
  p.card.sixes = 12;
  assert.equal(totals(p).bonus, 0);
});

test('extra yachts: +100 and joker rules', () => {
  const card = { ...emptyCard(), yacht: 50 };
  // Upper box open: must go there.
  assert.deepEqual(choices(card, [4, 4, 4, 4, 4]), { joker: true, scores: { fours: 20 } });
  // Upper box full: any lower box at full value.
  card.fours = 12;
  const { scores } = choices(card, [4, 4, 4, 4, 4]);
  assert.deepEqual(scores, { threeKind: 20, fourKind: 20, fullHouse: 25, smallStraight: 30, largeStraight: 40, chance: 20 });
  // No lower boxes left: an upper box for 0.
  for (const c of ['threeKind', 'fourKind', 'fullHouse', 'smallStraight', 'largeStraight', 'chance']) card[c] = 0;
  assert.deepEqual(choices(card, [4, 4, 4, 4, 4]).scores, { ones: 0, twos: 0, threes: 0, fives: 0, sixes: 0 });
  // Simple rules: no joker, so a yacht can go anywhere at face value.
  assert.equal(choices({ ...emptyCard(), yacht: 50 }, [4, 4, 4, 4, 4], 'none').scores.fullHouse, 0);

  const s = setup(two);
  s.players[0].card.yacht = 50;
  roll(s, 'p1', [2, 2, 2, 2, 2]);
  assert.ok(view(s).joker);
  assert.throws(() => action(s, 'p1', { type: 'score', cat: 'chance' }), /Joker/);
  action(s, 'p1', { type: 'score', cat: 'twos' });
  assert.equal(s.players[0].yachtBonus, 1);
  assert.equal(totals(s.players[0]).total, 50 + 10 + 100);
  assert.ok(s.last.bonus);
});

test('no bonus when the Yacht box was scratched with 0', () => {
  const s = setup(two);
  s.players[0].card.yacht = 0;
  roll(s, 'p1', [3, 3, 3, 3, 3]);
  action(s, 'p1', { type: 'score', cat: 'threes' });
  assert.equal(s.players[0].yachtBonus, 0);
});

test('host skip rolls if needed and takes the best box', () => {
  const s = setup(two);
  withDice([5, 5, 5, 5, 5], () => hostAction(s, { type: 'skip' }));
  assert.equal(s.players[0].card.yacht, 50);
  assert.ok(s.last.skipped);
  assert.equal(view(s).current, 'p2');
});

test('random games always finish after 13 rounds with the highest total winning', () => {
  for (let g = 0; g < 50; g++) {
    const s = setup(two, { extras: g % 2 ? 'none' : 'bonus' });
    let moves = 0;
    while (s.phase !== 'over') {
      const id = view(s).current;
      action(s, id, { type: 'roll' });
      if (Math.random() < 0.5 && s.rollsLeft > 0) {
        action(s, id, { type: 'hold', die: Math.floor(Math.random() * 5) });
        action(s, id, { type: 'roll' });
      }
      const opts = Object.keys(view(s).options);
      action(s, id, { type: 'score', cat: opts[Math.floor(Math.random() * opts.length)] });
      assert.ok(++moves <= 26);
    }
    assert.equal(moves, 26);
    for (const p of s.players) assert.ok(CATEGORIES.every((c) => p.card[c] !== null));
    const v = view(s);
    const best = Math.max(...v.players.map((p) => p.total));
    assert.deepEqual(v.winners, v.players.filter((p) => p.total === best).map((p) => p.id));
    assert.throws(() => action(s, 'p1', { type: 'roll' }), /over/);
  }
});
