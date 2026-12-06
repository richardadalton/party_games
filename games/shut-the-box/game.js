// @ts-check
// Shut The Box — the pub dice game. Every player has their own box of numbered tiles, fresh each round. Roll the dice,
// then shut open tiles that add up to the roll. When you can't, you're stuck: the tiles still open are your score for
// the round. Shut every tile and you've shut the box (score 0). Scores add up; reach the limit and you're out at the
// end of the round. Last player standing wins.
//
// Turns: 'roll' — players take turns one roll at a time until everyone is stuck (the default);
//        'stuck' — the classic rule, each player keeps rolling until they're stuck, then the next player goes.

import { assertTurn, nextSeat, range, readOptions, rollDice, sum, winnersBy } from '../../server/kit.js';

const LIMITS = [30, 45, 60, 100];

/** @type {import('../../server/contract.js').Meta} */
export const meta = {
  id: 'shut-the-box',
  color: '#f97316',
  name: 'Shut The Box',
  tagline: 'Roll, flip, and pray for a seven.',
  description:
    'The classic pub dice game. Roll two dice and shut tiles that add up to the roll. When no tiles fit, you are stuck and whatever is still open counts against you. Reach the points limit and you are out. Last player standing wins.',
  minPlayers: 1,
  maxPlayers: 8,
  options: [
    {
      key: 'limit',
      label: 'Out at',
      default: 45,
      choices: LIMITS.map((n) => ({ value: n, label: `${n} points` })),
    },
    {
      key: 'turns',
      label: 'Turns',
      default: 'roll',
      choices: [
        { value: 'roll', label: 'Take turns each roll' },
        { value: 'stuck', label: 'Play until stuck (classic)' },
      ],
    },
    {
      key: 'tiles',
      label: 'Tiles',
      default: 9,
      choices: [
        { value: 9, label: '1 – 9 (classic)' },
        { value: 10, label: '1 – 10' },
        { value: 12, label: '1 – 12 (high roller)' },
      ],
    },
    {
      key: 'oneDie',
      label: 'One die',
      default: 'high-shut',
      choices: [
        { value: 'high-shut', label: 'Allowed once 7 and up are shut' },
        { value: 'never', label: 'Always roll two dice' },
      ],
    },
  ],
};

const total = (p) => sum(p.scores);

// Can some subset of `open` add up to exactly `target`?
export function canMake(open, target) {
  const go = (i, left) => left === 0 || (i < open.length && left > 0 && (go(i + 1, left - open[i]) || go(i + 1, left)));
  return go(0, target);
}

export function setup(players, options = {}) {
  const s = {
    ...readOptions(meta.options, options), // tiles, limit, turns, oneDie
    // open: their tiles this round; finished: { score, shut } once stuck this round; out: the round they went out in
    players: players.map((p) => ({ id: p.id, name: p.name, scores: [], out: null, open: [], finished: null })),
    round: 0,
    starter: -1,
    turn: 0,
    rollId: 0,
    dice: null,
    stale: false, // the dice on show were the previous player's roll
    selected: [],
    phase: 'roll', // roll → shut → (next player | roll again) … ; done = the current player just got stuck or shut the box
    last: null, // what the previous move did, for the status line
    winners: [],
  };
  startRound(s);
  return s;
}

const current = (s) => s.players[s.turn];
const oneDieAllowed = (s) => s.oneDie !== 'never' && current(s).open.every((t) => t < 7);

// Everyone still in gets a fresh box; the first player moves round one seat each round.
function startRound(s) {
  s.round += 1;
  for (const p of s.players) {
    p.finished = null;
    p.open = p.out ? [] : range(s.tiles);
  }
  s.starter = s.turn = nextSeat(s.players, s.starter, (p) => !p.out);
  s.dice = null;
  s.selected = [];
  s.phase = 'roll';
}

// The current player is done for the round: their open tiles are their score.
function finish(s) {
  const p = current(s);
  const score = sum(p.open);
  p.finished = { score, shut: score === 0 };
  p.scores.push(score);
  s.selected = [];
  s.phase = 'done';
}

// Hand the dice to the next player still rolling this round, or end the round when everyone is finished.
const nextToRoll = (s) => nextSeat(s.players, s.turn, (p) => !p.out && !p.finished);

function passTurn(s) {
  const i = nextToRoll(s);
  if (i < 0) return endRound(s);
  s.turn = i;
  s.phase = 'roll';
  s.selected = [];
  s.stale = true;
}

// The game ends when one player (or, solo, nobody) is left standing.
const gameOver = (s, survivors) => (s.players.length === 1 ? survivors.length === 0 : survivors.length <= 1);

// Will handing on the dice now end the game? (So the button can say so.) Only once everyone has finished the round.
function endsGame(s) {
  if (s.phase !== 'done' || nextToRoll(s) >= 0) return false;
  return gameOver(s, s.players.filter((p) => !p.out && total(p) < s.limit));
}

// Anyone at or over the limit is out. If everyone left goes out in the same round, the lowest total wins.
function endRound(s) {
  const alive = s.players.filter((p) => !p.out);
  for (const p of alive) if (total(p) >= s.limit) p.out = s.round;
  const survivors = alive.filter((p) => !p.out);
  if (gameOver(s, survivors)) {
    s.winners = survivors.length ? survivors.map((p) => p.id) : winnersBy(alive, total, 'min');
    s.phase = 'over';
    return;
  }
  startRound(s);
}

export function action(s, playerId, a) {
  if (s.phase === 'over') throw new Error('The game is over.');
  const me = current(s);
  assertTurn(me, playerId);

  switch (a.type) {
    case 'roll': {
      if (s.phase !== 'roll') throw new Error(s.phase === 'shut' ? 'Shut some tiles first.' : 'Your turn is over.');
      const count = a.dice === 1 ? 1 : 2;
      if (count === 1 && !oneDieAllowed(s)) throw new Error('You can roll one die only once 7 and up are shut.');
      s.dice = rollDice(count);
      s.stale = false;
      s.rollId += 1;
      s.selected = [];
      if (canMake(me.open, sum(s.dice))) {
        s.phase = 'shut';
      } else {
        finish(s);
        s.last = { playerId, type: 'stuck', target: sum(s.dice), score: me.finished.score };
      }
      return;
    }
    case 'select': {
      if (s.phase !== 'shut') throw new Error('Roll first.');
      const t = Number(a.tile);
      if (!me.open.includes(t)) throw new Error(`${t} is already shut.`);
      if (s.selected.includes(t)) {
        s.selected = s.selected.filter((x) => x !== t);
        return;
      }
      const target = sum(s.dice);
      if (sum(s.selected) + t > target) throw new Error(`That’s more than ${target}.`);
      s.selected.push(t);
      return;
    }
    case 'clear':
      s.selected = [];
      return;
    case 'shut': {
      if (s.phase !== 'shut') throw new Error('Roll first.');
      const target = sum(s.dice);
      if (sum(s.selected) !== target) throw new Error(`Pick tiles adding up to ${target}.`);
      me.open = me.open.filter((t) => !s.selected.includes(t));
      s.last = { playerId, type: 'shut', tiles: [...s.selected].sort((x, y) => x - y), target };
      s.selected = [];
      if (me.open.length === 0) {
        finish(s);
        s.last.type = 'box';
      } else if (s.turns === 'stuck') {
        s.phase = 'roll';
      } else {
        passTurn(s);
      }
      return;
    }
    case 'next':
      if (s.phase !== 'done') throw new Error('Finish your turn first.');
      passTurn(s);
      return;
    default:
      throw new Error('Unknown move.');
  }
}

// Host control: skip a player who has wandered off. Their open tiles count, and they're done for the round.
export function hostAction(s, a) {
  if (s.phase === 'over' || a.type !== 'skip') return;
  if (s.phase !== 'done') {
    finish(s);
    s.last = { playerId: current(s).id, type: 'skipped', score: current(s).finished.score };
  }
  passTurn(s);
}

export function view(s) {
  const over = s.phase === 'over';
  return {
    tiles: s.tiles,
    limit: s.limit,
    turns: s.turns,
    round: s.round,
    phase: s.phase,
    current: over ? null : current(s).id,
    open: over ? [] : current(s).open,
    selected: s.selected,
    dice: s.dice,
    stale: s.stale,
    rollId: s.rollId,
    target: s.dice ? sum(s.dice) : null,
    oneDie: s.phase === 'roll' && oneDieAllowed(s),
    result: over ? null : current(s).finished,
    last: s.last,
    endsGame: endsGame(s),
    players: s.players.map((p) => ({ ...p, total: total(p) })),
    winners: s.winners,
  };
}
