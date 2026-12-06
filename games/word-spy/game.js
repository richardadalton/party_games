// @ts-check
// Word Spy — a social deduction word game. Everyone gets the same secret word except one player, the Spy, who only
// knows the category (or nothing, on hard). Players take turns giving a one-word clue: specific enough to show the
// others you know the word, vague enough not to hand it to the Spy. Then everyone votes for who they think the Spy is.
//
// Each round:  reveal (everyone checks their card) → clues (one or two laps of the table) → vote → result.
//              If the vote catches the Spy, they get one last chance: pick the word from eight choices (guess).
// Scoring:     Spy not caught: Spy +3.  Spy caught: everyone who voted for them +1, and the Spy +2 if they then
//              guess the word.  A tied vote catches no one.
// Most points after the last round wins.
import { pick, readOptions, shuffle, winnersBy } from '../../server/kit.js';
import { CATEGORIES } from './words.js';

const ROUNDS = [3, 5, 8];
const CHOICES = 8;
const MAX_CLUE = 24;

/** @type {import('../../server/contract.js').Meta} */
export const meta = {
  id: 'word-spy',
  color: '#8b5cf6',
  name: 'Word Spy',
  tagline: 'Everyone knows the word. Except one.',
  description:
    'Everyone gets the same secret word, except the Spy. Take turns giving one-word clues to prove you know it without giving it away, then vote on who the Spy is. Catch them, or watch them bluff their way out.',
  minPlayers: 3,
  maxPlayers: 10,
  options: [
    { key: 'rounds', label: 'Rounds', default: 5, choices: ROUNDS.map((n) => ({ value: n, label: `${n} rounds` })) },
    {
      key: 'laps',
      label: 'Clues',
      default: 2,
      choices: [
        { value: 1, label: 'One clue each' },
        { value: 2, label: 'Two clues each' },
      ],
    },
    {
      key: 'clueMode',
      label: 'Giving clues',
      default: 'typed',
      choices: [
        { value: 'typed', label: 'Type them (shown on the TV)' },
        { value: 'spoken', label: 'Say them out loud' },
      ],
    },
    {
      key: 'hint',
      label: 'The Spy sees',
      default: 'category',
      choices: [
        { value: 'category', label: 'The category' },
        { value: 'none', label: 'Nothing (hard)' },
      ],
    },
    {
      key: 'category',
      label: 'Words',
      default: 'mixed',
      choices: [{ value: 'mixed', label: 'Mixed' }, ...Object.entries(CATEGORIES).map(([value, c]) => ({ value, label: c.label }))],
    },
  ],
};

const norm = (t) => String(t).toLowerCase().replace(/[^a-z0-9]/g, '');

// Does a clue give the word away? It does if it contains the word, or any real part of it ("chips" for Fish and chips).
export function revealsWord(clue, word) {
  const c = norm(clue);
  const parts = [word, ...word.split(/\s+/).filter((w) => w.length >= 3 && !['and', 'the'].includes(w.toLowerCase()))];
  return parts.some((p) => c.includes(norm(p)));
}

export function setup(players, options = {}) {
  const s = {
    ...readOptions(meta.options, options), // rounds, laps, clueMode, hint, category
    players: players.map((p) => ({ id: p.id, name: p.name, score: 0 })),
    round: 0,
    used: [], // words already played this game
    lastSpy: null,
    phase: 'reveal', // reveal → clues → vote → (guess) → result → … → over
    // this round:
    categoryKey: null,
    word: null,
    spy: null,
    order: [], // clue order (player ids), one lap
    turn: 0, // index into the clue turns: order[turn % n], lap = floor(turn / n) + 1
    clues: [], // { playerId, text, lap, skipped? }
    ready: [],
    votes: {}, // voter id → suspect id
    choices: [],
    result: null,
    winners: [],
  };
  startRound(s);
  return s;
}

function startRound(s) {
  s.round += 1;
  const keys = s.category === 'mixed' ? Object.keys(CATEGORIES) : [s.category];
  let pool = keys.flatMap((k) => CATEGORIES[k].words.filter((w) => !s.used.includes(w)).map((w) => [k, w]));
  if (!pool.length) {
    s.used = [];
    pool = keys.flatMap((k) => CATEGORIES[k].words.map((w) => [k, w]));
  }
  [s.categoryKey, s.word] = pick(pool);
  s.used.push(s.word);

  // A new Spy each round where possible, so no one is stuck with it.
  const ids = s.players.map((p) => p.id);
  s.spy = pick(ids.length > 1 ? ids.filter((id) => id !== s.lastSpy) : ids);
  s.lastSpy = s.spy;

  // The first clue moves one seat each round, but the Spy never goes first (they'd have nothing to go on).
  const n = ids.length;
  let start = (s.round - 1) % n;
  if (ids[start] === s.spy) start = (start + 1) % n;
  s.order = ids.map((_, i) => ids[(start + i) % n]);

  s.turn = 0;
  s.clues = [];
  s.ready = [];
  s.votes = {};
  s.choices = [];
  s.result = null;
  s.phase = 'reveal';
}

const nameOf = (s, id) => s.players.find((p) => p.id === id)?.name ?? '?';
const currentClue = (s) => s.order[s.turn % s.order.length];
const totalTurns = (s) => s.order.length * s.laps;

function addClue(s, playerId, text, skipped = false) {
  s.clues.push({ playerId, text, lap: Math.floor(s.turn / s.order.length) + 1, ...(skipped ? { skipped: true } : {}) });
  s.turn += 1;
  if (s.turn >= totalTurns(s)) s.phase = 'vote';
}

// Count the votes. One clear leader is accused; a tie accuses no one.
function closeVote(s) {
  const tally = {};
  for (const target of Object.values(s.votes)) tally[target] = (tally[target] || 0) + 1;
  const top = Math.max(0, ...Object.values(tally));
  const leaders = Object.keys(tally).filter((id) => tally[id] === top);
  const accused = top > 0 && leaders.length === 1 ? leaders[0] : null;
  s.result = { accused, tally, votes: { ...s.votes }, caught: accused === s.spy };
  if (s.result.caught) {
    const others = shuffle(CATEGORIES[s.categoryKey].words.filter((w) => w !== s.word)).slice(0, CHOICES - 1);
    s.choices = shuffle([s.word, ...others]);
    s.phase = 'guess';
  } else {
    finishRound(s, null);
  }
}

function finishRound(s, guess) {
  const r = s.result;
  const points = Object.fromEntries(s.players.map((p) => [p.id, 0]));
  r.guess = guess;
  r.guessedRight = guess !== null && guess === s.word;
  if (!r.caught) {
    points[s.spy] = 3;
  } else {
    for (const [voter, target] of Object.entries(r.votes)) if (target === s.spy) points[voter] += 1;
    if (r.guessedRight) points[s.spy] += 2;
  }
  for (const p of s.players) p.score += points[p.id];
  Object.assign(r, { points, spy: s.spy, word: s.word, category: CATEGORIES[s.categoryKey].label });
  s.phase = 'result';
}

function nextRound(s) {
  if (s.round >= s.rounds) {
    s.winners = winnersBy(s.players, (p) => p.score);
    s.phase = 'over';
  } else {
    startRound(s);
  }
}

export function action(s, playerId, a) {
  if (s.phase === 'over') throw new Error('The game is over.');
  switch (a.type) {
    case 'ready': {
      if (s.phase !== 'reveal') return;
      if (!s.ready.includes(playerId)) s.ready.push(playerId);
      if (s.ready.length === s.players.length) s.phase = 'clues';
      return;
    }
    case 'clue': {
      if (s.phase !== 'clues') throw new Error('It is not time for clues.');
      const cur = currentClue(s);
      if (cur !== playerId) throw new Error(`It’s ${nameOf(s, cur)}’s turn to give a clue.`);
      if (s.clueMode === 'spoken') return addClue(s, playerId, null);
      const text = String(a.text ?? '').replace(/\s+/g, ' ').trim();
      if (!text) throw new Error('Type a clue first.');
      if (text.length > MAX_CLUE) throw new Error(`Keep it short: ${MAX_CLUE} letters at most.`);
      if (playerId !== s.spy && revealsWord(text, s.word)) throw new Error("That gives the word away! Try another clue.");
      if (s.clues.some((c) => c.text && norm(c.text) === norm(text))) throw new Error('Someone already said that.');
      return addClue(s, playerId, text);
    }
    case 'vote': {
      if (s.phase !== 'vote') throw new Error('It is not time to vote.');
      if (a.target === playerId) throw new Error('You can’t vote for yourself.');
      if (!s.players.some((p) => p.id === a.target)) throw new Error('Pick a player.');
      s.votes[playerId] = a.target; // can change their mind until everyone has voted
      if (Object.keys(s.votes).length === s.players.length) closeVote(s);
      return;
    }
    case 'guess': {
      if (s.phase !== 'guess') throw new Error('It is not time to guess.');
      if (playerId !== s.spy) throw new Error('Only the Spy guesses.');
      if (!s.choices.includes(a.word)) throw new Error('Pick one of the words.');
      return finishRound(s, a.word);
    }
    case 'next': {
      if (s.phase !== 'result') throw new Error('The round is not over yet.');
      return nextRound(s);
    }
    default:
      throw new Error('Unknown move.');
  }
}

// Host control to keep things moving when someone has wandered off: move on to the next step.
export function hostAction(s, a) {
  if (a.type !== 'skip') return;
  if (s.phase === 'reveal') s.phase = 'clues';
  else if (s.phase === 'clues') addClue(s, currentClue(s), null, true);
  else if (s.phase === 'vote') closeVote(s);
  else if (s.phase === 'guess') finishRound(s, null);
  else if (s.phase === 'result') nextRound(s);
}

// What each player sees. The board (playerId null) never sees the word or the Spy until the round is over.
export function view(s, playerId) {
  const done = s.phase === 'result' || s.phase === 'over';
  const isSpy = playerId !== null && playerId === s.spy;
  const category = CATEGORIES[s.categoryKey].label;
  const showCategory = done || s.hint === 'category' || (playerId !== null && !isSpy);
  return {
    phase: s.phase,
    round: s.round,
    rounds: s.rounds,
    laps: s.laps,
    clueMode: s.clueMode,
    hint: s.hint,
    players: s.players,
    category: showCategory ? category : null,
    role: playerId === null ? null : isSpy ? 'spy' : 'agent',
    word: done || (playerId !== null && !isSpy) ? s.word : null,
    order: s.order,
    current: s.phase === 'clues' ? currentClue(s) : null,
    lap: s.phase === 'clues' ? Math.floor(s.turn / s.order.length) + 1 : null,
    clues: s.clues,
    ready: s.ready,
    voted: Object.keys(s.votes),
    myVote: playerId ? (s.votes[playerId] ?? null) : null,
    spy: s.phase === 'guess' || done ? s.spy : null, // in 'guess' the Spy has just been caught, so everyone knows
    choices: s.phase === 'guess' ? s.choices : [],
    result: done ? s.result : null,
    winners: s.winners,
  };
}
