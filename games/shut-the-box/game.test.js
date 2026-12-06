import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, action, hostAction, view, canMake } from './game.js';

const two = [{ id: 'p1', name: 'Ann' }, { id: 'p2', name: 'Bob' }];
const three = [...two, { id: 'p3', name: 'Cat' }];

// Make Math.random produce the given die faces, in order.
function withDice(faces, fn) {
  const real = Math.random;
  const queue = [...faces];
  Math.random = () => (queue.shift() - 1) / 6 + 0.01;
  try {
    return fn();
  } finally {
    Math.random = real;
  }
}
const roll = (s, id, faces, dice = faces.length) => withDice(faces, () => action(s, id, { type: 'roll', dice }));
const shut = (s, id, tiles) => {
  for (const t of tiles) action(s, id, { type: 'select', tile: t });
  action(s, id, { type: 'shut' });
};
// Get a player stuck right away with a known score: leave them only `open`, then roll something they can't make.
const stick = (s, id, open) => {
  s.players.find((p) => p.id === id).open = open;
  roll(s, id, [1, 1]);
  assert.equal(s.phase, 'done', `${id} should be stuck`);
  action(s, id, { type: 'next' });
};

test('canMake finds subsets', () => {
  assert.ok(canMake([1, 2, 3, 4], 10));
  assert.ok(canMake([9], 9));
  assert.ok(!canMake([5, 6], 4));
  assert.ok(!canMake([2, 4], 5));
});

test('select and shut tiles that add up to the roll', () => {
  const s = setup(two);
  assert.throws(() => action(s, 'p2', { type: 'roll' }), /Ann’s turn/);
  roll(s, 'p1', [3, 4]);
  assert.equal(s.phase, 'shut');
  action(s, 'p1', { type: 'select', tile: 5 });
  assert.throws(() => action(s, 'p1', { type: 'select', tile: 3 }), /more than 7/);
  assert.throws(() => action(s, 'p1', { type: 'shut' }), /adding up to 7/);
  shut(s, 'p1', [2]);
  assert.deepEqual(s.players[0].open, [1, 3, 4, 6, 7, 8, 9]);
  assert.deepEqual(s.last, { playerId: 'p1', type: 'shut', tiles: [2, 5], target: 7 });
});

test('by default players take turns one roll at a time, each with their own box', () => {
  const s = setup(two);
  roll(s, 'p1', [3, 4]);
  shut(s, 'p1', [7]);
  assert.equal(view(s).current, 'p2');
  assert.ok(view(s).stale);
  assert.equal(s.players[1].open.length, 9); // Bob's box is untouched
  roll(s, 'p2', [6, 6]);
  shut(s, 'p2', [3, 9]);
  assert.equal(view(s).current, 'p1');
  assert.deepEqual(view(s).open, [1, 2, 3, 4, 5, 6, 8, 9]);
});

test('a stuck player sits out the rest of the round while the others keep rolling', () => {
  const s = setup(three);
  stick(s, 'p1', [5, 6]); // Ann: 11
  assert.deepEqual(s.players[0].finished, { score: 11, shut: false });
  roll(s, 'p2', [1, 2]);
  shut(s, 'p2', [3]);
  roll(s, 'p3', [1, 2]);
  shut(s, 'p3', [3]);
  assert.equal(view(s).current, 'p2'); // Ann is skipped
  stick(s, 'p2', [8, 9]); // Bob: 17
  roll(s, 'p3', [1, 1]);
  shut(s, 'p3', [2]);
  assert.equal(view(s).current, 'p3'); // only Cat left, so she rolls again
  assert.equal(s.round, 1);
  stick(s, 'p3', [4]); // Cat: 4
  assert.equal(s.round, 2);
  assert.deepEqual(view(s).players.map((p) => p.total), [11, 17, 4]);
  assert.ok(s.players.every((p) => p.open.length === 9 && !p.finished));
  assert.equal(view(s).current, 'p2'); // the first roll moves round each round
});

test('classic turns: keep rolling until stuck', () => {
  const s = setup(two, { turns: 'stuck' });
  roll(s, 'p1', [3, 4]);
  shut(s, 'p1', [7]);
  assert.equal(view(s).current, 'p1');
  assert.equal(s.phase, 'roll');
  stick(s, 'p1', [5, 6]);
  assert.equal(view(s).current, 'p2');
});

test('shutting the box scores zero for the round', () => {
  const s = setup(two);
  s.players[0].open = [3];
  roll(s, 'p1', [1, 2]);
  shut(s, 'p1', [3]);
  assert.equal(s.last.type, 'box');
  assert.deepEqual(s.players[0].finished, { score: 0, shut: true });
  action(s, 'p1', { type: 'next' });
  assert.equal(view(s).current, 'p2');
});

test('reaching the limit knocks you out at the end of the round; last one standing wins', () => {
  const s = setup(three, { limit: 45 });
  hostAction(s, { type: 'skip' }); // Ann: 45, over the limit, but the round plays out
  assert.equal(s.players[0].out, null);
  stick(s, 'p2', [1]);
  stick(s, 'p3', [3]);
  assert.equal(s.round, 2);
  assert.equal(s.players[0].out, 1);
  assert.equal(view(s).current, 'p2');
  hostAction(s, { type: 'skip' }); // Bob: 46, out
  s.players[2].open = [1];
  roll(s, 'p3', [1, 1]);
  assert.ok(view(s).endsGame);
  action(s, 'p3', { type: 'next' });
  const v = view(s);
  assert.equal(v.phase, 'over');
  assert.deepEqual(v.winners, ['p3']);
  assert.equal(s.players[1].out, 2);
});

test('if everyone left goes out in the same round, the lowest total wins', () => {
  const s = setup(two, { limit: 30 });
  hostAction(s, { type: 'skip' }); // Ann 45
  stick(s, 'p2', [5, 6, 7, 8, 9]); // Bob 35
  assert.equal(view(s).phase, 'over');
  assert.deepEqual(view(s).winners, ['p2']);
});

test('one die only once 7 and up are shut, unless disabled', () => {
  const s = setup(two);
  assert.throws(() => action(s, 'p1', { type: 'roll', dice: 1 }), /one die/);
  s.players[0].open = [1, 2, 3, 4];
  assert.ok(view(s).oneDie);
  roll(s, 'p1', [4]);
  assert.deepEqual(s.dice, [4]);

  const never = setup(two, { oneDie: 'never' });
  never.players[0].open = [1, 2];
  assert.ok(!view(never).oneDie);
});

test('solo play lasts until you go out', () => {
  const s = setup([{ id: 'p1', name: 'Ann' }], { limit: 100 });
  hostAction(s, { type: 'skip' });
  hostAction(s, { type: 'skip' });
  assert.equal(s.round, 3);
  hostAction(s, { type: 'skip' }); // 135
  assert.equal(view(s).phase, 'over');
  assert.equal(s.players[0].out, 3);
});

test('random games always finish', () => {
  for (let g = 0; g < 60; g++) {
    const s = setup(g % 5 ? three : [three[0]], {
      tiles: [9, 10, 12][g % 3],
      limit: [30, 45, 60, 100][g % 4],
      turns: g % 2 ? 'roll' : 'stuck',
    });
    let guard = 0;
    while (s.phase !== 'over' && guard++ < 5000) {
      const v = view(s);
      if (s.phase === 'roll') action(s, v.current, { type: 'roll', dice: v.oneDie && g % 3 ? 1 : 2 });
      else if (s.phase === 'done') action(s, v.current, { type: 'next' });
      else {
        // greedy: biggest tiles first that still leave the rest makeable
        let left = v.target;
        for (const t of [...v.open].reverse()) {
          if (t <= left && canMake(v.open.filter((x) => x < t), left - t)) {
            action(s, v.current, { type: 'select', tile: t });
            left -= t;
          }
        }
        action(s, v.current, { type: 'shut' });
      }
    }
    assert.equal(s.phase, 'over');
    assert.ok(s.winners.length >= 1);
    assert.ok(s.players.filter((p) => !p.out).length <= 1);
  }
});
