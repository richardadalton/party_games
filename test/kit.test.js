// The shared rules helpers in server/kit.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { assertTurn, nextSeat, range, readOptions, rollDice, shuffle, sum, winnersBy } from '../server/kit.js';

test('kit: sum, range, rollDice', () => {
  assert.equal(sum([]), 0);
  assert.equal(sum([1, 2, 3]), 6);
  assert.deepEqual(range(4), [1, 2, 3, 4]);
  const dice = rollDice(50);
  assert.equal(dice.length, 50);
  assert.ok(dice.every((d) => Number.isInteger(d) && d >= 1 && d <= 6));
});

test('kit: shuffle returns a reordered copy and leaves the original alone', () => {
  const a = range(20);
  const b = shuffle(a);
  assert.deepEqual(a, range(20));
  assert.notEqual(a, b);
  assert.deepEqual([...b].sort((x, y) => x - y), a);
});

test('kit: readOptions keeps valid choices and falls back to defaults', () => {
  const defs = [
    { key: 'size', default: 13, choices: [{ value: 13 }, { value: 8 }] },
    { key: 'mode', default: 'a', choices: [{ value: 'a' }, { value: 'b' }] },
  ];
  assert.deepEqual(readOptions(defs, { size: 8, mode: 'b' }), { size: 8, mode: 'b' });
  assert.deepEqual(readOptions(defs, { size: '8', mode: 'zzz', extra: 1 }), { size: 13, mode: 'a' });
  assert.deepEqual(readOptions(defs, undefined), { size: 13, mode: 'a' });
  assert.deepEqual(readOptions(undefined, { size: 8 }), {});
});

test('kit: assertTurn', () => {
  assert.doesNotThrow(() => assertTurn({ id: 'p1', name: 'Ann' }, 'p1'));
  assert.throws(() => assertTurn({ id: 'p1', name: 'Ann' }, 'p2'), /It’s Ann’s turn\./);
});

test('kit: nextSeat goes round the table, skipping players who are out', () => {
  const ps = [{ in: true }, { in: false }, { in: true }, { in: false }];
  const ok = (p) => p.in;
  assert.equal(nextSeat(ps, 0, ok), 2);
  assert.equal(nextSeat(ps, 2, ok), 0);
  assert.equal(nextSeat(ps, -1, ok), 0); // before the first seat
  assert.equal(nextSeat([{ in: true }, { in: false }], 0, ok), 0); // only the player themselves is left
  assert.equal(nextSeat(ps, 0, () => false), -1);
});

test('kit: winnersBy finds the best score, ties included', () => {
  const ps = [{ id: 'a', n: 3 }, { id: 'b', n: 7 }, { id: 'c', n: 7 }];
  assert.deepEqual(winnersBy(ps, (p) => p.n), ['b', 'c']);
  assert.deepEqual(winnersBy(ps, (p) => p.n, 'min'), ['a']);
  assert.deepEqual(winnersBy([], (p) => p.n), []);
});
