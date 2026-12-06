// @ts-check
// Yacht — the classic five-dice scorecard game. On your turn roll five dice up to three times, holding any you like
// between rolls, then write a score in one empty box on your card. Thirteen boxes, thirteen rounds; highest total wins.
//
// Upper section: ones … sixes score the sum of that face; 63 or more there earns a 35 bonus.
// Lower section: three/four of a kind (sum of all dice), full house 25, small straight 30, large straight 40,
// yacht (five of a kind) 50, chance (sum of all dice).
//
// Bonus rules ('extras', on by default): every extra yacht after scoring 50 in the Yacht box is worth +100, and must
// be played as a joker — in its upper box if that is empty, otherwise any lower box at full value, otherwise an upper
// box for 0.

import { assertTurn, readOptions, rollDie, sum, winnersBy } from '../../server/kit.js';

export const UPPER = ['ones', 'twos', 'threes', 'fours', 'fives', 'sixes'];
export const LOWER = ['threeKind', 'fourKind', 'fullHouse', 'smallStraight', 'largeStraight', 'yacht', 'chance'];
export const CATEGORIES = [...UPPER, ...LOWER];
const UPPER_BONUS_AT = 63;
const UPPER_BONUS = 35;
const YACHT_BONUS = 100;

/** @type {import('../../server/contract.js').Meta} */
export const meta = {
  id: 'yacht',
  color: '#3b82f6',
  name: 'Yacht',
  tagline: 'Five dice, three rolls, thirteen boxes.',
  description:
    'The classic dice scorecard game. Roll five dice up to three times, holding the ones you want, then fill one box on your card: full houses, straights, or the big one, five of a kind. Thirteen rounds, highest total wins.',
  minPlayers: 1,
  maxPlayers: 8,
  options: [
    {
      key: 'extras',
      label: 'Extra yachts',
      default: 'bonus',
      choices: [
        { value: 'bonus', label: '+100 bonus and joker rules' },
        { value: 'none', label: 'No bonus (simple rules)' },
      ],
    },
  ],
};


function counts(dice) {
  const c = [0, 0, 0, 0, 0, 0, 0];
  for (const d of dice) c[d] += 1;
  return c;
}

const hasRun = (c, from, len) => Array.from({ length: len }, (_, i) => c[from + i] > 0).every(Boolean);
export const isYacht = (dice) => counts(dice).some((n) => n === 5);

// What `dice` would score in `cat`, ignoring joker rules.
export function rawScore(dice, cat) {
  const c = counts(dice);
  const u = UPPER.indexOf(cat);
  if (u >= 0) return c[u + 1] * (u + 1);
  switch (cat) {
    case 'threeKind':
      return c.some((n) => n >= 3) ? sum(dice) : 0;
    case 'fourKind':
      return c.some((n) => n >= 4) ? sum(dice) : 0;
    case 'fullHouse':
      return c.includes(3) && c.includes(2) ? 25 : 0;
    case 'smallStraight':
      return hasRun(c, 1, 4) || hasRun(c, 2, 4) || hasRun(c, 3, 4) ? 30 : 0;
    case 'largeStraight':
      return hasRun(c, 1, 5) || hasRun(c, 2, 5) ? 40 : 0;
    case 'yacht':
      return c.includes(5) ? 50 : 0;
    case 'chance':
      return sum(dice);
    default:
      throw new Error('Unknown box.');
  }
}

const JOKER_VALUE = { fullHouse: 25, smallStraight: 30, largeStraight: 40 };

// For a player's card and the dice: { cat: score } for every box they may fill now, and whether it's a joker
// (an extra yacht, played under the bonus rules).
export function choices(card, dice, extras = 'bonus') {
  const open = CATEGORIES.filter((c) => card[c] === null);
  const joker = extras === 'bonus' && isYacht(dice) && card.yacht !== null;
  if (!joker) return { joker: false, scores: Object.fromEntries(open.map((c) => [c, rawScore(dice, c)])) };

  const face = UPPER[dice[0] - 1];
  let allowed;
  if (card[face] === null) allowed = [face];
  else if (LOWER.some((c) => card[c] === null)) allowed = LOWER.filter((c) => card[c] === null);
  else allowed = open; // only upper boxes left: scores 0
  const scores = Object.fromEntries(allowed.map((c) => [c, JOKER_VALUE[c] ?? rawScore(dice, c)]));
  return { joker: true, scores };
}

export function totals(p) {
  const upper = sum(UPPER.map((c) => p.card[c] ?? 0));
  const bonus = upper >= UPPER_BONUS_AT ? UPPER_BONUS : 0;
  const lower = sum(LOWER.map((c) => p.card[c] ?? 0));
  const yachtBonus = p.yachtBonus * YACHT_BONUS;
  return { upper, bonus, lower, yachtBonus, total: upper + bonus + lower + yachtBonus };
}

export function setup(players, options = {}) {
  return {
    extras: readOptions(meta.options, options).extras,
    players: players.map((p) => ({
      id: p.id,
      name: p.name,
      card: Object.fromEntries(CATEGORIES.map((c) => [c, null])),
      yachtBonus: 0, // number of +100 bonuses
    })),
    round: 1,
    turn: 0,
    dice: [1, 1, 1, 1, 1],
    held: [false, false, false, false, false],
    rollsLeft: 3,
    rollId: 0,
    rerolled: [], // indexes of the dice that moved on the last roll (for the tumble animation)
    phase: 'play', // play | over
    last: null, // { playerId, cat, score, bonus } — the previous turn, for the status line
    winners: [],
  };
}

const current = (s) => s.players[s.turn];
const rolled = (s) => s.rollsLeft < 3;

function write(s, cat) {
  const me = current(s);
  const { joker, scores } = choices(me.card, s.dice, s.extras);
  if (!Object.hasOwn(scores, cat)) {
    if (me.card[cat] !== undefined && me.card[cat] !== null) throw new Error('That box is already filled.');
    if (joker) throw new Error('Joker rules: score this yacht in its upper box, or a lower box if that is full.');
    throw new Error('Unknown box.');
  }
  const bonus = joker && me.card.yacht === 50;
  if (bonus) me.yachtBonus += 1;
  me.card[cat] = scores[cat];
  s.last = { playerId: me.id, cat, score: scores[cat], bonus, dice: [...s.dice] };
  nextTurn(s);
}

function nextTurn(s) {
  s.held = [false, false, false, false, false];
  s.rollsLeft = 3;
  s.rerolled = [];
  s.turn += 1;
  if (s.turn === s.players.length) {
    s.turn = 0;
    s.round += 1;
  }
  if (s.round > CATEGORIES.length) {
    s.round = CATEGORIES.length;
    s.phase = 'over';
    s.winners = winnersBy(s.players, (p) => totals(p).total);
  }
}

export function action(s, playerId, a) {
  if (s.phase === 'over') throw new Error('The game is over.');
  const me = current(s);
  assertTurn(me, playerId);

  switch (a.type) {
    case 'roll': {
      if (s.rollsLeft === 0) throw new Error('No rolls left. Pick a box.');
      if (rolled(s) && s.held.every(Boolean)) throw new Error('You are holding every die.');
      if (!rolled(s)) s.held = [false, false, false, false, false];
      s.rerolled = [];
      s.dice = s.dice.map((d, i) => {
        if (s.held[i]) return d;
        s.rerolled.push(i);
        return rollDie();
      });
      s.rollsLeft -= 1;
      s.rollId += 1;
      return;
    }
    case 'hold': {
      if (!rolled(s)) throw new Error('Roll first.');
      if (s.rollsLeft === 0) throw new Error('No rolls left. Pick a box.');
      const i = Number(a.die);
      if (!(i >= 0 && i < 5)) throw new Error('Unknown die.');
      s.held[i] = !s.held[i];
      return;
    }
    case 'score':
      if (!rolled(s)) throw new Error('Roll first.');
      write(s, a.cat);
      return;
    default:
      throw new Error('Unknown move.');
  }
}

// Host control: skip a player who has wandered off. They roll once if they haven't, and take their best box.
export function hostAction(s, a) {
  if (s.phase === 'over' || a.type !== 'skip') return;
  if (!rolled(s)) action(s, current(s).id, { type: 'roll' });
  const { scores } = choices(current(s).card, s.dice, s.extras);
  const best = Object.entries(scores).sort((x, y) => y[1] - x[1])[0][0];
  write(s, best);
  s.last.skipped = true;
}

export function view(s) {
  const over = s.phase === 'over';
  const me = over ? null : current(s);
  const options = !over && rolled(s) ? choices(me.card, s.dice, s.extras) : null;
  return {
    extras: s.extras,
    phase: s.phase,
    round: s.round,
    rounds: CATEGORIES.length,
    current: me?.id ?? null,
    dice: s.dice,
    held: s.held,
    rolled: !over && rolled(s),
    rollsLeft: s.rollsLeft,
    rollId: s.rollId,
    rerolled: s.rerolled,
    options: options?.scores ?? null,
    joker: options?.joker ?? false,
    last: s.last,
    players: s.players.map((p) => ({ id: p.id, name: p.name, card: p.card, yachtBonus: p.yachtBonus, ...totals(p) })),
    winners: s.winners,
  };
}
