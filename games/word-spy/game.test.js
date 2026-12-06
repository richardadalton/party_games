import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, action, hostAction, view, revealsWord, meta } from './game.js';
import { CATEGORIES } from './words.js';

const four = ['Ann', 'Bob', 'Cat', 'Dan'].map((name, i) => ({ id: `p${i + 1}`, name }));

const allReady = (s) => s.players.forEach((p) => action(s, p.id, { type: 'ready' }));
// Every player gives a clue in order, for every lap. Clues are unique and never the word.
function giveClues(s) {
  let i = 0;
  while (s.phase === 'clues') action(s, view(s, null).current, { type: 'clue', text: `clue${i++}` });
}
const agents = (s) => s.players.map((p) => p.id).filter((id) => id !== s.spy);
// Everyone votes for `target`; whoever *is* the target votes for someone else.
function voteFor(s, target) {
  for (const p of s.players) action(s, p.id, { type: 'vote', target: p.id === target ? s.players.find((q) => q.id !== target).id : target });
}

test('every category has enough words for the guess and no duplicates', () => {
  for (const [key, c] of Object.entries(CATEGORIES)) {
    assert.ok(c.words.length >= 8, key);
    assert.equal(new Set(c.words).size, c.words.length, key);
  }
  assert.equal(meta.id, 'word-spy');
});

test('only the agents see the word; the board sees neither the word nor the Spy', () => {
  const s = setup(four);
  for (const id of agents(s)) {
    assert.equal(view(s, id).word, s.word);
    assert.equal(view(s, id).role, 'agent');
  }
  const spyView = view(s, s.spy);
  assert.equal(spyView.role, 'spy');
  assert.equal(spyView.word, null);
  assert.ok(spyView.category, 'the Spy sees the category by default');
  const board = view(s, null);
  assert.equal(board.word, null);
  assert.equal(board.spy, null);
  assert.ok(!JSON.stringify(board).includes(s.word), 'the word is nowhere in the board view');
});

test('on hard the Spy and the board do not see the category', () => {
  const s = setup(four, { hint: 'none' });
  assert.equal(view(s, s.spy).category, null);
  assert.equal(view(s, null).category, null);
  assert.ok(view(s, agents(s)[0]).category);
});

test('the Spy never gives the first clue, and the Spy changes every round', () => {
  for (let k = 0; k < 30; k++) {
    const s = setup(four, { rounds: 8 });
    let last = null;
    for (let r = 0; r < 8; r++) {
      assert.notEqual(s.order[0], s.spy);
      assert.notEqual(s.spy, last);
      last = s.spy;
      hostAction(s, { type: 'skip' }); // reveal → clues
      while (s.phase !== 'over' && s.phase !== 'reveal') hostAction(s, { type: 'skip' });
    }
    assert.equal(s.phase, 'over');
  }
});

test('reveal waits for everyone, then clues go round the table twice', () => {
  const s = setup(four);
  action(s, 'p1', { type: 'ready' });
  action(s, 'p1', { type: 'ready' });
  assert.equal(s.phase, 'reveal');
  allReady(s);
  assert.equal(s.phase, 'clues');
  const first = view(s, null).current;
  const other = s.players.find((p) => p.id !== first).id;
  assert.throws(() => action(s, other, { type: 'clue', text: 'hello' }), /turn to give a clue/);
  giveClues(s);
  assert.equal(s.clues.length, 8);
  assert.deepEqual(s.clues.map((c) => c.lap), [1, 1, 1, 1, 2, 2, 2, 2]);
  assert.equal(s.phase, 'vote');
});

test('clues that give the word away, repeat a clue, or are too long are refused', () => {
  const s = setup(four);
  allReady(s);
  s.word = 'Fish and chips';
  s.spy = s.order[3];
  const cur = view(s, null).current;
  assert.throws(() => action(s, cur, { type: 'clue', text: 'CHIPS!' }), /gives the word away/);
  assert.throws(() => action(s, cur, { type: 'clue', text: 'x'.repeat(30) }), /short/);
  assert.throws(() => action(s, cur, { type: 'clue', text: '  ' }), /Type a clue/);
  action(s, cur, { type: 'clue', text: 'Seaside' });
  assert.throws(() => action(s, view(s, null).current, { type: 'clue', text: 'seaside' }), /already said/);
  assert.ok(revealsWord('pizzas', 'Pizza'));
  assert.ok(!revealsWord('cheese', 'Pizza'));
  assert.ok(!revealsWord('band', 'Fish and chips'), '"and" on its own does not count');
});

test('spoken clues just mark the turn done', () => {
  const s = setup(four, { clueMode: 'spoken', laps: 1 });
  allReady(s);
  while (s.phase === 'clues') action(s, view(s, null).current, { type: 'clue' });
  assert.equal(s.clues.length, 4);
  assert.ok(s.clues.every((c) => c.text === null));
  assert.equal(s.phase, 'vote');
});

test('votes are secret until everyone has voted, and can be changed', () => {
  const s = setup(four, { laps: 1 });
  allReady(s);
  giveClues(s);
  assert.throws(() => action(s, 'p1', { type: 'vote', target: 'p1' }), /yourself/);
  action(s, 'p1', { type: 'vote', target: 'p2' });
  action(s, 'p1', { type: 'vote', target: 'p3' });
  assert.equal(view(s, 'p1').myVote, 'p3');
  assert.deepEqual(view(s, null).voted, ['p1']);
  assert.ok(!('votes' in view(s, null)));
  assert.equal(view(s, null).result, null);
});

test('a Spy who escapes the vote scores 3', () => {
  const s = setup(four, { laps: 1 });
  allReady(s);
  giveClues(s);
  const innocent = agents(s)[0];
  voteFor(s, innocent);
  assert.equal(s.phase, 'result');
  const r = view(s, null).result;
  assert.equal(r.accused, innocent);
  assert.equal(r.caught, false);
  assert.equal(r.points[s.spy], 3);
  assert.equal(view(s, null).word, s.word, 'the word is revealed once the round is over');
  assert.equal(s.players.find((p) => p.id === s.spy).score, 3);
});

test('a tied vote catches no one', () => {
  const s = setup(four, { laps: 1 });
  allReady(s);
  giveClues(s);
  const [a, b, c, d] = s.players.map((p) => p.id);
  action(s, a, { type: 'vote', target: b });
  action(s, b, { type: 'vote', target: a });
  action(s, c, { type: 'vote', target: a });
  action(s, d, { type: 'vote', target: b });
  assert.equal(s.result.accused, null);
  assert.equal(s.result.caught, false);
  assert.equal(s.result.points[s.spy], 3);
});

test('a caught Spy picks from eight words; a right guess scores 2, each correct voter scores 1', () => {
  const s = setup(four, { laps: 1 });
  allReady(s);
  giveClues(s);
  voteFor(s, s.spy);
  assert.equal(s.phase, 'guess');
  const v = view(s, null);
  assert.equal(v.spy, s.spy);
  assert.equal(v.choices.length, 8);
  assert.ok(v.choices.includes(s.word));
  assert.throws(() => action(s, agents(s)[0], { type: 'guess', word: s.word }), /Only the Spy/);
  assert.throws(() => action(s, s.spy, { type: 'guess', word: 'Nonsense' }), /Pick one/);
  action(s, s.spy, { type: 'guess', word: s.word });
  const r = view(s, null).result;
  assert.ok(r.caught && r.guessedRight);
  assert.equal(r.points[s.spy], 2);
  for (const id of agents(s)) assert.equal(r.points[id], 1);
});

test('a wrong guess leaves the Spy with nothing', () => {
  const s = setup(four, { laps: 1 });
  allReady(s);
  giveClues(s);
  voteFor(s, s.spy);
  action(s, s.spy, { type: 'guess', word: s.choices.find((w) => w !== s.word) });
  assert.equal(s.result.points[s.spy], 0);
  assert.equal(s.result.guessedRight, false);
});

test('after the last round the highest score wins, and words are not repeated', () => {
  const s = setup(four, { rounds: 3, laps: 1 });
  const words = [];
  for (let r = 0; r < 3; r++) {
    words.push(s.word);
    allReady(s);
    giveClues(s);
    voteFor(s, agents(s)[0]); // Spy escapes every time
    action(s, 'p1', { type: 'next' });
  }
  assert.equal(new Set(words).size, 3);
  assert.equal(s.phase, 'over');
  const best = Math.max(...s.players.map((p) => p.score));
  assert.deepEqual(s.winners, s.players.filter((p) => p.score === best).map((p) => p.id));
  assert.throws(() => action(s, 'p1', { type: 'next' }), /over/);
});

test('the host can skip a missing player at each step', () => {
  const s = setup(four, { laps: 1 });
  hostAction(s, { type: 'skip' });
  assert.equal(s.phase, 'clues');
  const first = view(s, null).current;
  hostAction(s, { type: 'skip' });
  assert.deepEqual(s.clues[0], { playerId: first, text: null, lap: 1, skipped: true });
  giveClues(s);
  action(s, 'p1', { type: 'vote', target: 'p2' });
  hostAction(s, { type: 'skip' }); // close the vote with only one vote cast
  assert.ok(s.phase === 'result' || s.phase === 'guess');
});

test('a single category option only deals words from that category', () => {
  const s = setup(four, { category: 'animals', rounds: 8 });
  assert.ok(CATEGORIES.animals.words.includes(s.word));
  assert.equal(view(s, agents(s)[0]).category, 'Animals');
});
