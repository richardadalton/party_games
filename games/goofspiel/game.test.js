import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, action, hostAction, bot, view } from './game.js';

const two = [{ id: 'p1', name: 'Ann' }, { id: 'p2', name: 'Bob' }];
const three = [...two, { id: 'p3', name: 'Cat' }];
const bid = (s, bids) => Object.entries(bids).forEach(([id, card]) => action(s, id, { type: 'bid', card }));

test('everyone starts with the full hand and a shuffled prize deck', () => {
  const s = setup(three);
  assert.deepEqual(s.players[0].hand, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
  assert.deepEqual([...s.deck].sort((a, b) => a - b), s.players[0].hand);
  assert.equal(setup(two, { size: 8 }).deck.length, 8);
});

test('bids are hidden until everyone has bid, and can be changed', () => {
  const s = setup(three);
  action(s, 'p1', { type: 'bid', card: 5 });
  action(s, 'p1', { type: 'bid', card: 9 });
  assert.equal(view(s, 'p1').myBid, 9);
  assert.equal(view(s, 'p2').myBid, null);
  assert.equal(view(s, null).players[0].bid, true);
  assert.ok(!JSON.stringify(view(s, 'p2')).includes('"bids"'));
  assert.throws(() => action(s, 'p2', { type: 'bid', card: 14 }), /don’t have/);
});

test('the highest bid wins the prize, and bid cards are used up', () => {
  const s = setup(three);
  s.deck[0] = 10;
  const prize = s.deck[0];
  bid(s, { p1: 4, p2: 12, p3: 7 });
  assert.equal(s.phase, 'reveal');
  assert.equal(s.last.winner, 'p2');
  assert.equal(s.players[1].score, prize);
  assert.ok(!s.players[1].hand.includes(12));
  assert.ok(!s.players[0].hand.includes(4));
  assert.equal(s.deck.length, 12);
  assert.throws(() => action(s, 'p1', { type: 'bid', card: 1 }), /next prize/);
  action(s, 'p3', { type: 'next' });
  assert.equal(s.phase, 'bid');
  assert.throws(() => action(s, 'p2', { type: 'bid', card: 12 }), /don’t have/);
});

test('a tie rolls the prize over to the next winner', () => {
  const s = setup(three);
  s.deck = [5, 8, ...s.deck.filter((c) => c !== 5 && c !== 8)];
  bid(s, { p1: 10, p2: 10, p3: 2 });
  assert.equal(s.last.outcome, 'carried');
  assert.deepEqual(s.last.tied, ['p1', 'p2']);
  action(s, 'p1', { type: 'next' });
  assert.deepEqual(view(s, null).pot, [5]);
  assert.equal(view(s, null).potValue, 13);
  bid(s, { p1: 1, p2: 2, p3: 3 });
  assert.equal(s.last.winner, 'p3');
  assert.equal(s.players[2].score, 13);
  assert.deepEqual(s.players[2].won, [5, 8]);
});

test('with the classic rule a tie throws the prize away', () => {
  const s = setup(two, { ties: 'discard' });
  bid(s, { p1: 6, p2: 6 });
  assert.equal(s.last.outcome, 'discarded');
  action(s, 'p1', { type: 'next' });
  assert.deepEqual(view(s, null).pot, []);
});

test('a tie on the last card is thrown away even when prizes roll over', () => {
  const s = setup(two, { size: 8 });
  for (let i = 1; i <= 7; i++) {
    bid(s, { p1: i, p2: i });
    action(s, 'p1', { type: 'next' });
  }
  bid(s, { p1: 8, p2: 8 });
  assert.equal(s.last.outcome, 'discarded');
  action(s, 'p1', { type: 'next' });
  assert.equal(s.phase, 'over');
  assert.deepEqual(s.winners, ['p1', 'p2']);
});

test('the game ends after the last prize and the most points wins', () => {
  const s = setup(two, { size: 8 });
  for (let i = 1; i <= 8; i++) {
    bid(s, { p1: i, p2: 9 - i });
    action(s, 'p2', { type: 'next' });
  }
  assert.equal(s.phase, 'over');
  const [a, b] = s.players;
  assert.equal(a.score + b.score, 36 - (s.history.filter((h) => h.outcome === 'discarded').reduce((t, h) => t + h.value, 0)));
  assert.deepEqual(s.winners, a.score === b.score ? ['p1', 'p2'] : [a.score > b.score ? 'p1' : 'p2']);
  assert.throws(() => action(s, 'p1', { type: 'next' }), /over/);
});

test('the host can make missing players bid their lowest card, and move on', () => {
  const s = setup(three);
  action(s, 'p1', { type: 'bid', card: 13 });
  hostAction(s, { type: 'skip' });
  assert.equal(s.phase, 'reveal');
  assert.deepEqual(s.last.bids, { p1: 13, p2: 1, p3: 1 });
  hostAction(s, { type: 'skip' });
  assert.equal(s.phase, 'bid');
});

test('bots always bid a card they hold, wait on the reveal, and games finish', () => {
  for (let k = 0; k < 50; k++) {
    const s = setup(three, { size: k % 2 ? 8 : 13, ties: k % 3 ? 'carry' : 'discard' });
    let steps = 0;
    while (s.phase !== 'over' && steps++ < 200) {
      if (s.phase === 'reveal') {
        assert.ok(s.players.every((p) => bot(s, p.id) === null));
        action(s, 'p1', { type: 'next' });
        continue;
      }
      for (const p of s.players) {
        const a = bot(s, p.id);
        if (a) {
          assert.ok(p.hand.includes(a.card));
          action(s, p.id, a);
        }
      }
    }
    assert.equal(s.phase, 'over');
    assert.ok(s.players.every((p) => p.hand.length === 0));
  }
});

test('bots bid high on the best prize and low on the worst', () => {
  let hi = 0;
  let lo = 0;
  for (let k = 0; k < 40; k++) {
    const s = setup(two);
    s.deck = [13, ...s.deck.filter((c) => c !== 13)];
    hi += bot(s, 'p1').card;
    s.deck = [1, ...s.deck.filter((c) => c !== 1)];
    lo += bot(s, 'p1').card;
  }
  assert.ok(hi / 40 >= 11, `average bid on the King was ${hi / 40}`);
  assert.ok(lo / 40 <= 3, `average bid on the Ace was ${lo / 40}`);
});
