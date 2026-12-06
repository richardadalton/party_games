// @ts-check
// Goofspiel — the game of pure strategy. Every player holds the same hand of cards, Ace (1) to King (13). Each round
// a prize card is turned up and everyone secretly bids one card from their hand. Bids are revealed together and the
// highest bid wins the prize, worth its face value. Bid cards are gone for good, so a King spent on a 2 is a King
// you won't have for the Queen. When every card has been played, the most points wins.
//
// Ties for the highest bid: 'carry' — the prize rolls over and goes to whoever wins the next card (the default);
//                           'discard' — the prize is thrown away (the classic rule).

import { range, readOptions, shuffle, sum, winnersBy } from '../../server/kit.js';

/** @type {import('../../server/contract.js').Meta} */
export const meta = {
  id: 'goofspiel',
  color: '#16a34a',
  name: 'Goofspiel',
  tagline: 'Bid your cards, win the prizes.',
  description:
    'A prize card is turned up and everyone secretly bids a card from the same hand, Ace to King. Highest bid takes the prize, but every card you spend is gone. Outguess your friends to collect the most points.',
  minPlayers: 2,
  maxPlayers: 8,
  options: [
    {
      key: 'ties',
      label: 'Tied bids',
      default: 'carry',
      choices: [
        { value: 'carry', label: 'Prize rolls over to the next card' },
        { value: 'discard', label: 'Prize is thrown away (classic)' },
      ],
    },
    {
      key: 'size',
      label: 'Cards',
      default: 13,
      choices: [
        { value: 13, label: 'Ace to King (13 rounds)' },
        { value: 8, label: 'Ace to 8 (quick game)' },
      ],
    },
  ],
};

export function setup(players, options = {}) {
  const { size, ties } = readOptions(meta.options, options);
  const s = {
    size,
    ties,
    players: players.map((p) => ({ id: p.id, name: p.name, hand: range(size), won: [], score: 0 })),
    deck: shuffle(range(size)), // prize cards still to come; deck[0] is up now
    pot: [], // prizes carried over from tied rounds
    bids: {}, // player id → card, this round
    round: 1,
    phase: 'bid', // bid → reveal → bid … → over
    last: null, // the round just revealed
    history: [], // every revealed round
    winners: [],
  };
  return s;
}

const prizeUp = (s) => [...s.pot, s.deck[0]];

// Everyone has bid: reveal. The single highest bid takes the prize (and anything carried over).
function reveal(s) {
  const prizes = prizeUp(s);
  const value = sum(prizes);
  const top = Math.max(...Object.values(s.bids));
  const leaders = s.players.filter((p) => s.bids[p.id] === top);
  const winner = leaders.length === 1 ? leaders[0] : null;
  for (const p of s.players) p.hand = p.hand.filter((c) => c !== s.bids[p.id]);
  s.deck.shift();
  const lastCard = s.deck.length === 0;
  let outcome;
  if (winner) {
    winner.won.push(...prizes);
    winner.score += value;
    s.pot = [];
    outcome = 'won';
  } else if (s.ties === 'carry' && !lastCard) {
    s.pot = prizes;
    outcome = 'carried';
  } else {
    s.pot = [];
    outcome = 'discarded';
  }
  s.last = { round: s.round, prizes, value, bids: { ...s.bids }, top, winner: winner?.id ?? null, tied: leaders.map((p) => p.id), outcome };
  s.history.push(s.last);
  s.bids = {};
  s.phase = 'reveal';
}

function next(s) {
  if (s.deck.length === 0) {
    s.winners = winnersBy(s.players, (p) => p.score);
    s.phase = 'over';
  } else {
    s.round += 1;
    s.phase = 'bid';
  }
}

export function action(s, playerId, a) {
  if (s.phase === 'over') throw new Error('The game is over.');
  const me = s.players.find((p) => p.id === playerId);
  switch (a.type) {
    case 'bid': {
      if (s.phase !== 'bid') throw new Error('Wait for the next prize.');
      const card = Number(a.card);
      if (!me.hand.includes(card)) throw new Error('You don’t have that card.');
      s.bids[playerId] = card; // can change their mind until everyone has bid
      if (s.players.every((p) => p.id in s.bids)) reveal(s);
      return;
    }
    case 'next': {
      if (s.phase !== 'reveal') throw new Error('Not everyone has bid yet.');
      return next(s);
    }
    default:
      throw new Error('Unknown move.');
  }
}

// Host control: anyone who hasn't bid plays their lowest card; on the reveal screen, move on.
export function hostAction(s, a) {
  if (a.type !== 'skip') return;
  if (s.phase === 'bid') {
    for (const p of s.players) if (!(p.id in s.bids)) s.bids[p.id] = Math.min(...p.hand);
    reveal(s);
  } else if (s.phase === 'reveal') {
    next(s);
  }
}

// Each computer player has a style, fixed for the game: cautious ones bid a little under the odds, bold ones over.
// Without it, bots holding the same hand would bid the same card and tie round after round.
const style = (playerId) => ([...playerId].reduce((t, c) => t + c.charCodeAt(0), 0) % 3) - 1;

// Computer players bid in proportion: the better the prize compared with what's still to come, the higher the card,
// shifted by their style, with some noise so they can't be read exactly. On the reveal screen they wait for the people.
export function bot(s, playerId) {
  if (s.phase !== 'bid' || playerId in s.bids) return null;
  const me = s.players.find((p) => p.id === playerId);
  const hand = [...me.hand].sort((x, y) => x - y);
  if (hand.length === 1) return { type: 'bid', card: hand[0] };
  const value = sum(prizeUp(s));
  const coming = [...s.deck.slice(1), value].sort((x, y) => x - y);
  const rank = coming.indexOf(value) / (coming.length - 1 || 1); // 0 = worst prize left, 1 = best
  const noise = Math.round((Math.random() - 0.5) * 3.4); // -2 … +2, mostly -1 … +1
  const i = Math.max(0, Math.min(hand.length - 1, Math.round(rank * (hand.length - 1)) + style(playerId) + noise));
  return { type: 'bid', card: hand[i] };
}

// Bids stay hidden until the reveal; everything else (prizes, scores, the cards each player has left) is public,
// as it would be at a real table.
export function view(s, playerId) {
  const over = s.phase === 'over';
  return {
    phase: s.phase,
    size: s.size,
    ties: s.ties,
    round: s.round,
    prize: over || s.phase === 'reveal' ? null : s.deck[0],
    pot: s.phase === 'bid' ? s.pot : [],
    potValue: s.phase === 'bid' ? sum(prizeUp(s)) : 0,
    prizesLeft: s.deck.length,
    upcoming: (s.phase === 'bid' ? s.deck.slice(1) : [...s.deck]).sort((x, y) => x - y), // prizes after this one (not their order); a copy: sorting the deck itself would fix its order
    players: s.players.map((p) => ({ id: p.id, name: p.name, hand: p.hand, won: p.won, score: p.score, bid: p.id in s.bids })),
    myBid: playerId ? (s.bids[playerId] ?? null) : null,
    last: s.last,
    history: s.history,
    winners: s.winners,
  };
}
