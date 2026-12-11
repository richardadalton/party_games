import test from 'node:test';
import assert from 'node:assert/strict';
import { COMPANY_TYPES, setup, action, bot, hostAction, view, worth, standings, consultPay, PENSION, passive, expenses, payday, maxLoan, offerFor, tierOf, usedPrice, usedUpkeep, RESALES, SYMBOLS, disciplineNeed, JOBS, BETS, HAND_LIMIT, START_HAND, DECK, isKeeper, sizeOf } from './game.js';

const two = [{ id: 'p1', name: 'Ann' }, { id: 'p2', name: 'Bob' }];

const deal = (type, title, price, down, cf, extra = {}) => ({ kind: 'deal', type, title, price, down, cf, ...extra });
const HOUSE = deal('house', '2-bed house', 45000, 3000, 200);
const DUPLEX = deal('plex', 'Duplex', 80000, 8000, 400, { units: 2 });
const CARWASH = deal('business', 'Car wash', 150000, 30000, 1500, { biz: 'carwash' });
const LAND = deal('land', '10 acres', 5000, 5000, 0, { acres: 10 });
const CART = deal('business', 'Coffee cart', 5000, 5000, 200, { biz: 'cart' });

// A game where everyone is a barista with $5,000, empty hands and known deal decks: no luck involved.
function fresh(options, players = two) {
  const s = setup(players, options);
  const barista = JOBS[0];
  for (const p of s.players) {
    Object.assign(p, { job: barista.job, salary: barista.salary, tax: barista.tax, other: barista.other, perChild: barista.perChild });
    p.debts = [
      { id: 'home', name: 'Home mortgage', balance: 32000, payment: 310 },
      { id: 'car', name: 'Car loan', balance: 4000, payment: 90 },
      { id: 'card', name: 'Credit cards', balance: 2200, payment: 70 },
    ];
    p.home = 32000;
    p.cash = 5000;
    p.hand = [];
  }
  // The top of a deck is its end: the next small deal is the house, then the duplex; the next large one the car wash.
  s.decks.small = [CART, LAND, DUPLEX, HOUSE].map((d) => ({ ...d }));
  s.decks.large = [CARWASH].map((d) => ({ ...d }));
  s.turn = 0;
  s.log = [];
  return s;
}
const ann = (s) => s.players[0];
const bob = (s) => s.players[1];

const OPP = { kind: 'opportunity' };
const give = (s, p, ...cards) => cards.map((c) => {
  const x = { ...c, id: ++s.seq };
  p.hand.push(x);
  return x;
});
// Someone's turn: payday, then draw these cards, in order. Math.random is 0 throughout (dice roll 1s) unless given.
function turn(s, p, cards, { splurges = [], random = () => 0 } = {}) {
  s.turn = s.players.indexOf(p);
  s.phase = 'draw';
  s.decks.deck.push(...[...cards].reverse().map((c) => structuredClone(c)));
  s.decks.splurges.push(...[...splurges].reverse());
  const rnd = Math.random;
  Math.random = random;
  try {
    action(s, p.id, { type: 'draw' });
  } finally {
    Math.random = rnd;
  }
}
const quiet = [OPP, OPP]; // a draw where nothing happens
const DINNER = { tiers: [{ title: 'Steak dinner for two', amount: 250 }, { title: 'Tasting menu with friends', amount: 600 }, { title: 'Private chef for a dinner party', amount: 2500 }] };
const TYRES = { tiers: [{ title: 'New tyres', amount: 900 }, { title: 'Car repairs', amount: 1500 }, { title: 'Custom wheels', amount: 3000 }] };
const JETSKI = { tiers: [0, 1, 2].map(() => ({ title: 'Jet ski', amount: 8000, down: 800 })) };
const STATUS = { status: 'Midlife crisis', text: 'You’ve earned it.' };

test('a barista starts with salary minus expenses as payday', () => {
  const s = fresh();
  assert.equal(expenses(ann(s)), 290 + 420 + 310 + 90 + 70);
  assert.equal(payday(ann(s)), 1900 - 1180);
  assert.equal(passive(ann(s)), 0);
});

test('setup: everyone starts with three cards to keep', () => {
  const s = setup([...two, { id: 'p3', name: 'Cy' }]);
  for (const p of s.players) {
    assert.equal(p.hand.length, START_HAND);
    assert.ok(p.hand.every(isKeeper));
    assert.ok(payday(p) > 0, p.job);
  }
  assert.ok(DECK.length > 90);
});

test('hands are secret: the table sees only how many cards each player holds', () => {
  const s = setup(two);
  const board = view(s);
  assert.equal(board.me, null);
  assert.ok(board.players.every((p) => p.handSize === START_HAND && !('hand' in p)));
  const mine = view(s, 'p1');
  assert.equal(mine.me.hand.length, START_HAND);
  assert.ok(mine.players.every((p) => !('hand' in p)));
  assert.equal(JSON.stringify(board).includes('"hand"'), false);
});

test('a turn: payday, draw one card; keepers go to your hand, life happens at once; then you play and end', () => {
  const s = fresh();
  const a = ann(s);
  assert.throws(() => action(s, 'p1', { type: 'end' }), /payday and draw first/);
  assert.throws(() => action(s, 'p2', { type: 'draw' }), /Ann’s turn/);
  turn(s, a, [{ kind: 'baby' }, OPP]);
  assert.equal(a.cash, 5000 + 720);
  assert.equal(a.hand.length, 0); // one card drawn: the baby
  assert.equal(a.kids, 1);
  assert.equal(s.phase, 'play');
  assert.deepEqual(view(s).drawn, [{ kind: 'baby' }]);
  assert.throws(() => action(s, 'p1', { type: 'draw' }), /already drawn/);
  action(s, 'p1', { type: 'end' });
  assert.equal(view(s).current, 'p2');
  assert.equal(s.phase, 'draw');
  turn(s, bob(s), [OPP]);
  assert.equal(bob(s).hand.length, 1);
  assert.deepEqual(view(s).drawn, [{ keep: true }]); // the table doesn't see what you kept
});

test('one opportunity turns up a small deal for everyone to see; buy it for the down payment', () => {
  const s = fresh();
  const a = ann(s);
  turn(s, a, quiet);
  a.hand = [];
  assert.throws(() => action(s, 'p1', { type: 'opportunity', size: 'small' }), /takes 1 opportunity card/);
  assert.throws(() => action(s, 'p1', { type: 'buy' }), /opportunity card to turn up a deal first/);
  give(s, a, OPP, { kind: 'charity' });
  action(s, 'p1', { type: 'opportunity', size: 'small' });
  assert.equal(s.phase, 'deal');
  assert.deepEqual(a.hand.map((c) => c.kind), ['charity']); // the opportunity is spent
  assert.equal(view(s).offer.title, '2-bed house'); // the table sees the deal
  assert.equal(s.dealCard.kind, 'offer');
  assert.throws(() => action(s, 'p1', { type: 'end' }), /Buy the deal or pass/);
  action(s, 'p1', { type: 'buy' });
  assert.equal(s.phase, 'play');
  assert.equal(s.offer, null);
  assert.equal(a.cash, 5720 - 3000);
  assert.equal(passive(a), 200);
  assert.equal(a.assets[0].mortgage, 42000);
  assert.ok(s.dealCard.bought);
});

test('three opportunities together turn up a large deal', () => {
  const s = fresh();
  const a = ann(s);
  turn(s, a, quiet);
  a.hand = [];
  a.cash = 50000;
  give(s, a, OPP, OPP);
  assert.throws(() => action(s, 'p1', { type: 'opportunity', size: 'large' }), /takes 3 opportunity cards/);
  give(s, a, OPP, OPP);
  action(s, 'p1', { type: 'opportunity', size: 'large' });
  assert.equal(s.offer.title, 'Car wash');
  assert.equal(a.hand.length, 1);
  action(s, 'p1', { type: 'buy' });
  assert.equal(a.cash, 20000);
});

test('deals are small up to $10,000 down and large beyond', () => {
  assert.deepEqual([2000, 10000, 12000, 80000].map((down) => sizeOf({ down })), ['small', 'small', 'large', 'large']);
});

test('passing on a deal spends the opportunity, and the turn’s one play', () => {
  const s = fresh();
  const a = ann(s);
  turn(s, a, quiet);
  a.hand = [];
  give(s, a, OPP, OPP);
  action(s, 'p1', { type: 'opportunity', size: 'small' });
  action(s, 'p1', { type: 'pass' });
  assert.equal(s.phase, 'play');
  assert.equal(a.assets.length, 0);
  assert.equal(a.hand.length, 1);
  assert.ok(s.dealCard.passed);
  assert.throws(() => action(s, 'p1', { type: 'opportunity', size: 'small' }), /made your play this turn/);
});

test('one play a turn: one kind of card; money moves are free', () => {
  const s = fresh();
  const a = ann(s);
  turn(s, a, quiet);
  a.hand = [];
  a.cash = 20000;
  const [charity] = give(s, a, OPP, { kind: 'charity' }, { kind: 'negotiate' }).slice(1);
  action(s, 'p1', { type: 'opportunity', size: 'small' });
  action(s, 'p1', { type: 'buy', negotiate: true }); // negotiate goes with the deal
  assert.equal(a.assets.length, 1);
  assert.throws(() => action(s, 'p1', { type: 'play', card: charity.id }), /made your play this turn/);
  action(s, 'p1', { type: 'invest', amount: 1000 });
  action(s, 'p1', { type: 'payoff', id: 'card' });
  action(s, 'p1', { type: 'borrow', amount: 1000 });
  action(s, 'p1', { type: 'repay', amount: 1000 });
  action(s, 'p1', { type: 'end' });
  turn(s, bob(s), quiet);
  action(s, 'p2', { type: 'end' });
  turn(s, a, quiet);
  action(s, 'p1', { type: 'play', card: charity.id }); // a new turn, a new play
});

test('short of the down payment, borrow while the deal is on offer, then buy', () => {
  const s = fresh();
  const a = ann(s);
  turn(s, a, quiet);
  a.hand = [];
  a.cash = 1000;
  give(s, a, OPP);
  action(s, 'p1', { type: 'opportunity', size: 'small' });
  assert.throws(() => action(s, 'p1', { type: 'buy' }), /Borrow first/);
  action(s, 'p1', { type: 'borrow', amount: 2000 });
  action(s, 'p1', { type: 'buy' });
  assert.equal(a.assets.length, 1);
});

test('negotiate takes 25% off a down payment: a cut in the price, so net worth goes up by the saving', () => {
  const s = fresh();
  const a = ann(s);
  turn(s, a, quiet);
  a.hand = [];
  a.cash = 10000;
  s.decks.small.push({ ...DUPLEX });
  give(s, a, OPP, { kind: 'negotiate' });
  action(s, 'p1', { type: 'opportunity', size: 'small' });
  assert.equal(view(s, 'p1').me.negotiated, 6000);
  const before = worth(s, a).net;
  action(s, 'p1', { type: 'buy', negotiate: true });
  assert.equal(a.cash, 10000 - 6000);
  assert.equal(a.assets[0].mortgage, 72000); // the same loan as without negotiating
  assert.equal(a.assets[0].price, 80000); // still worth its full price
  assert.equal(worth(s, a).net, before + 2000);
  assert.equal(a.hand.length, 0);
});

test('the host skipping a player who is deciding on a deal passes on it', () => {
  const s = fresh();
  const a = ann(s);
  turn(s, a, quiet);
  give(s, a, OPP);
  action(s, 'p1', { type: 'opportunity', size: 'small' });
  hostAction(s, { type: 'skip' });
  assert.equal(a.assets.length, 0);
  assert.equal(view(s).current, 'p2');
});

test('buyer cards: sell one matching asset at their price, the mortgage paid off from the sale', () => {
  const s = fresh();
  const a = ann(s);
  a.assets.push({ id: 90, type: 'plex', title: '4-plex', price: 140000, down: 14000, mortgage: 126000, cf: 500, units: 4 });
  turn(s, a, quiet);
  const [buyer] = give(s, a, { kind: 'sell', target: 'plex', title: 'Investor buying plexes', unit: 45000 });
  const [wrong] = give(s, a, { kind: 'sell', target: 'condo', title: 'Condos wanted', pct: 0.3 });
  assert.equal(view(s, 'p1').me.hand.find((c) => c.id === buyer.id).offers[0].offer, 180000);
  assert.throws(() => action(s, 'p1', { type: 'sell', card: wrong.id, asset: 90 }), /isn’t interested/);
  action(s, 'p1', { type: 'sell', card: buyer.id, asset: 90 });
  assert.equal(a.cash, 5000 + 720 + 500 + 180000 - 126000); // payday included the plex's $500
  assert.equal(a.assets.length, 0);
  assert.equal(a.hand.filter((c) => c.kind === 'sell').length, 1);
});

test('house and condo buyers offer a percentage of what the owner paid, rounded to $1,000', () => {
  const card = { kind: 'sell', target: 'house', pct: 0.2 };
  assert.equal(offerFor(card, { type: 'house', price: 45000 }), 54000);
  assert.equal(offerFor(card, { type: 'condo', price: 45000 }), null);
  assert.equal(offerFor({ ...card, pct: -0.15 }, { type: 'house', price: 60000 }), 51000);
});

// A known market: every company steady at a fair value of $100 and a price of $100, the index at $100.
function steadyMarket(s) {
  for (const co of Object.values(s.cos)) Object.assign(co, { type: 'steady', fair: 100, stray: 0, dividend: 1, shares: 1, history: [100] });
  for (const sym of Object.keys(s.cos)) s.prices[sym] = 100;
  Object.assign(s, { index: 100, indexDividend: 2, indexHistory: [100] });
  s.prices.MKT = 100;
}
// Run code with Math.random fixed.
function withRandom(r, f) {
  const rnd = Math.random;
  Math.random = typeof r === 'function' ? r : () => r;
  try {
    return f();
  } finally {
    Math.random = rnd;
  }
}

test('stocks: trading takes a market card (your play) and costs a 2% fee each way', () => {
  const s = fresh();
  steadyMarket(s);
  s.cos.QLN.dividend = 0;
  const a = ann(s);
  turn(s, a, quiet);
  a.hand = [];
  s.prices.QLN = 5;
  // Everyone gets one trade a turn without a card.
  assert.equal(view(s).freeTrade, true);
  action(s, 'p1', { type: 'trade', sym: 'QLN', qty: 100 });
  assert.equal(a.cash, 5720 - 500 - 10);
  assert.throws(() => action(s, 'p1', { type: 'trade', sym: 'QLN', qty: 100 }), /one trade this turn/);
  // A market card opens it for as many as you like.
  const [market, charity] = give(s, a, { kind: 'market' }, { kind: 'charity' });
  action(s, 'p1', { type: 'play', card: market.id });
  assert.equal(view(s).marketOpen, true);
  assert.throws(() => action(s, 'p1', { type: 'trade', sym: 'QLN', qty: 2000 }), /costs \$10,200 with the fee/);
  action(s, 'p1', { type: 'trade', sym: 'QLN', qty: 1000 });
  assert.equal(a.cash, 5210 - 5000 - 100);
  s.prices.QLN = 25;
  assert.throws(() => action(s, 'p1', { type: 'trade', sym: 'QLN', qty: -2000 }), /You have 1100 QLN/);
  action(s, 'p1', { type: 'trade', sym: 'QLN', qty: -400 });
  assert.equal(a.cash, 110 + 10000 - 200);
  assert.equal(a.stocks.QLN.qty, 700);
  assert.throws(() => action(s, 'p1', { type: 'trade', sym: 'NOPE', qty: 1 }), /No such stock/);
  assert.throws(() => action(s, 'p1', { type: 'play', card: charity.id }), /made your play/); // the market was the play
  a.hand = [];
  action(s, 'p1', { type: 'end' });
  assert.equal(view(s).marketOpen, false); // closed again on the next turn
});

test('the index fund pays its dividend as passive income; so do companies', () => {
  const s = fresh();
  steadyMarket(s);
  const a = ann(s);
  turn(s, a, quiet);
  a.hand = [];
  const before = passive(a);
  action(s, 'p1', { type: 'play', card: give(s, a, { kind: 'market' })[0].id });
  a.cash = 100000;
  action(s, 'p1', { type: 'trade', sym: 'MKT', qty: 100 });
  action(s, 'p1', { type: 'trade', sym: 'QLN', qty: 50 });
  assert.equal(passive(a), before + 100 * 2 + 50 * 1);
  const me = view(s, 'p1').me;
  assert.deepEqual(me.stocks.map((h) => [h.sym, h.name, h.qty, h.dividend]), [['MKT', 'Market Index Fund', 100, 2], ['QLN', 'Quillon Tech', 50, 1]]);
});

test('prices move once a year, at the start of each round, not every turn', () => {
  const s = fresh();
  steadyMarket(s);
  turn(s, ann(s), quiet);
  withRandom(0.5, () => action(s, 'p1', { type: 'end' })); // on to Bob, same round: nothing moves
  assert.equal(s.prices.QLN, 100);
  turn(s, bob(s), quiet);
  // 0.5 everywhere: no crash, no surprises, so each company grows along its curve (5.5% a year, less a little).
  withRandom(0.5, () => action(s, 'p2', { type: 'end' }));
  assert.equal(s.round, 2);
  assert.equal(s.prices.QLN, 106);
  const t = view(s).prices.find((x) => x.sym === 'QLN');
  assert.deepEqual([t.type, t.move, t.history], ['Steady grower', 6, [100, 106]]);
  assert.equal(view(s).prices[0].sym, 'MKT'); // the index fund comes first, and moves with the market
  assert.equal(s.prices.MKT, 106);
});

test('a crash knocks prices down, hardest for the riskiest; a company that goes bust is replaced', () => {
  const s = fresh();
  steadyMarket(s);
  s.cos.ORB.type = 'bluechip';
  s.cos.GFG.type = 'spec';
  const a = ann(s);
  a.stocks.TDE = { qty: 10, paid: 1000, div: 1 };
  turn(s, a, quiet);
  action(s, 'p1', { type: 'end' });
  turn(s, bob(s), quiet);
  // The first number picks a crash (and its depth); then 0.5 (no surprises), except TDE goes bust.
  let n = 0;
  const steady = COMPANY_TYPES.steady.bust;
  try {
    withRandom(() => (n++ === 0 ? 0 : 0.5), () => {
      COMPANY_TYPES.steady.bust = 0.6; // > 0.5: every steady company goes bust
      s.cos.QLN.type = s.cos.NGR.type = s.cos.BWU.type = 'cashcow';
      action(s, 'p2', { type: 'end' });
    });
  } finally {
    COMPANY_TYPES.steady.bust = steady;
  }
  assert.ok(s.log.some((l) => l.includes('crashes')));
  assert.equal(view(s).crash, true);
  // A crash of 25% (the shallowest) cuts prices by their exposure to the market: blue chips half as hard, speculative 1.6×.
  const drop = (sym) => 100 - s.prices[sym];
  assert.ok(drop('GFG') > drop('ORB') && drop('ORB') > drop('QLN') && drop('QLN') > 0);
  assert.equal(s.prices.TDE, undefined);
  assert.equal(a.stocks.TDE, undefined);
  assert.ok(s.log.some((l) => l.includes('Tidewater Energy (TDE) goes bust') && l.includes('Ann loses everything in it')));
  assert.ok(s.log.some((l) => l.includes('Lumen Games (LMN) lists')));
  assert.equal(view(s).prices.length, 7); // still six companies and the index
  assert.ok(s.prices.MKT < 100);
});

test('company news moves one company’s price', () => {
  const s = fresh();
  steadyMarket(s);
  turn(s, ann(s), [{ kind: 'news', good: true }, OPP]); // random 0: the first company, the first headline
  assert.equal(s.prices.QLN, 120);
  assert.equal(s.card.sym, 'QLN');
  assert.equal(s.cos.QLN.dividend, 1.2);
  assert.ok(s.log.some((l) => l.includes('Quillon Tech (QLN): record profits. Shares jump from $100 to $120')));
  assert.ok(s.prices.MKT > 100);
});

test('short of money with the bank tapped out, shares are sold before property', () => {
  const s = fresh();
  steadyMarket(s);
  const a = ann(s);
  a.cash = 0;
  a.salary = 0; // payday is negative, so the bank won't lend
  a.stocks.MKT = { qty: 100, paid: 10000, div: 0 };
  a.assets.push({ id: 1, type: 'land', title: 'Land', price: 1000, down: 1000, mortgage: 0, cf: 0, acres: 10 });
  turn(s, a, quiet);
  assert.ok(a.stocks.MKT.qty < 100 && a.stocks.MKT.qty > 0);
  assert.equal(a.assets.length, 1);
  assert.ok(s.log.some((l) => l.includes('Ann sells') && l.includes('MKT')));
});

test('balance transfer: credit cards cost nothing for three paydays, for a 3% fee', () => {
  const s = fresh();
  const a = ann(s);
  turn(s, a, quiet);
  a.hand = [];
  const [card] = give(s, a, { kind: 'transfer' });
  const before = expenses(a);
  action(s, 'p1', { type: 'play', card: card.id });
  const cc = a.debts.find((d) => d.id === 'card');
  assert.equal(cc.balance, 2200 + 70); // 3% fee
  assert.equal(cc.free, 3);
  assert.equal(expenses(a), before - 70);
  assert.throws(() => action(s, 'p1', { type: 'play', card: give(s, a, { kind: 'transfer' })[0].id }), /made your play/);
  s.played = false; // as if on a later turn
  assert.throws(() => action(s, 'p1', { type: 'play', card: a.hand.at(-1).id }), /already interest-free/);
  a.hand = [];
  action(s, 'p1', { type: 'end' });
  for (let i = 0; i < 3; i++) {
    turn(s, bob(s), quiet); // Bob's turns pass
    a.hand = [];
    bob(s).hand = [];
    action(s, 'p2', { type: 'end' });
    turn(s, a, quiet);
    a.hand = [];
    action(s, 'p1', { type: 'end' });
  }
  assert.equal(cc.free, 0);
  assert.equal(expenses(a), before); // paying again
});

test('balance transfer needs something on the credit cards', () => {
  const s = fresh();
  const a = ann(s);
  turn(s, a, quiet);
  a.debts = a.debts.filter((d) => d.id !== 'card');
  const [card] = give(s, a, { kind: 'transfer' });
  assert.throws(() => action(s, 'p1', { type: 'play', card: card.id }), /nothing on your credit cards/);
});

test('discipline counts savings, not cash in hand', () => {
  const s = fresh();
  const a = ann(s);
  a.cash = 10000; // three months and more, but in hand: no roll
  assert.equal(disciplineNeed(a), null);
  a.fund = 3; // $3,000 saved: over two months of a barista's $1,180 expenses
  assert.equal(disciplineNeed(a), 3);
  a.fund = 4; // $4,000: over three months, so only a 1 gives in
  assert.equal(disciplineNeed(a), 2);
});

test('hand limit: you can’t end your turn holding more than six cards', () => {
  const s = fresh();
  const a = ann(s);
  give(s, a, OPP, OPP, OPP, OPP, OPP, OPP);
  turn(s, a, [OPP]);
  assert.equal(a.hand.length, HAND_LIMIT + 1);
  assert.throws(() => action(s, 'p1', { type: 'end' }), /Discard down to 6/);
  action(s, 'p1', { type: 'discard', card: a.hand[0].id });
  action(s, 'p1', { type: 'end' });
  assert.equal(view(s).current, 'p2');
});

test('bank loans: $1,000s at the bank rate (7% to start), only while payday stays at zero or more', () => {
  const s = fresh();
  assert.equal(maxLoan(ann(s)), 10000); // $720 payday / $70 a month per $1,000
  assert.throws(() => action(s, 'p1', { type: 'borrow', amount: 11000 }), /up to \$10,000/);
  assert.throws(() => action(s, 'p1', { type: 'borrow', amount: 500 }), /\$1,000s/);
  action(s, 'p1', { type: 'borrow', amount: 3000 });
  assert.equal(payday(ann(s)), 720 - 210);
  action(s, 'p1', { type: 'repay', amount: 2000 });
  assert.equal(ann(s).loan, 1000);
  action(s, 'p1', { type: 'payoff', id: 'car' });
  assert.equal(payday(ann(s)), 720 - 70 + 90);
  assert.equal(ann(s).cash, 5000 + 3000 - 2000 - 4000);
});

test('the bank rate moves with the market, and mortgages move with it', () => {
  const s = fresh();
  const a = ann(s);
  a.loan = 10000;
  a.assets.push({ id: 1, type: 'plex', title: '4-plex', price: 120000, down: 12000, mortgage: 108000, cf: 500, units: 4 });
  const before = payday(a);
  turn(s, a, [{ kind: 'rate', title: 'Interest rates rise', by: 0.03 }, OPP]);
  assert.equal(s.card.kind, 'rate');
  assert.equal(s.bankRate, 0.1);
  assert.equal(a.assets[0].cf, 500 - 270); // $108,000 × 3% / 12
  assert.equal(payday(a), before - 270 - 300); // mortgage, and the bank loan at 10% instead of 7%
});

test('debts can be paid down in part, in $100s: the monthly payment shrinks in proportion', () => {
  const s = fresh();
  ann(s).cash = 20000;
  action(s, 'p1', { type: 'payoff', id: 'home', amount: 16000 });
  const home = ann(s).debts.find((d) => d.id === 'home');
  assert.deepEqual([home.balance, home.payment], [16000, 160]);
  assert.throws(() => action(s, 'p1', { type: 'payoff', id: 'car', amount: 150 }), /\$100s/);
});

test('passive income above expenses breaks you away, and ends the game', () => {
  const s = fresh();
  const a = ann(s);
  turn(s, a, quiet);
  a.assets.push({ id: 1, type: 'business', title: 'Car wash', price: 150000, down: 30000, mortgage: 120000, cf: 1200 });
  action(s, 'p1', { type: 'end' });
  assert.equal(s.phase, 'over');
  assert.deepEqual(s.winners, ['p1']);
  assert.equal(a.retiredAt, 25);
});

test('splurges are sized to your income: passive income moves you up a tier', () => {
  const s = fresh();
  const a = ann(s);
  assert.equal(tierOf(a), 0);
  turn(s, a, [{ kind: 'splurge' }, OPP], { splurges: [DINNER] });
  assert.equal(s.card.title, 'Steak dinner for two');
  assert.equal(a.cash, 5000 + 720 - 250);
  action(s, 'p1', { type: 'end' });

  a.salary = 7000;
  assert.equal(tierOf(a), 1);
  a.assets.push({ id: 1, type: 'business', title: 'Car wash', price: 150000, down: 30000, mortgage: 120000, cf: 1100 });
  assert.equal(tierOf(a), 2); // $7,000 salary + $1,100 passive
  turn(s, a, [{ kind: 'splurge' }, OPP], { splurges: [DINNER] });
  assert.equal(s.card.title, 'Private chef for a dinner party');
  assert.equal(s.card.tierName, 'High life');
});

test('discipline: savings buy a roll to resist a splurge', () => {
  const s = fresh(); // expenses $1,180
  const a = ann(s);
  for (const [fund, need] of [[0, null], [1, 5], [2, 4], [3, 3], [4, 2]]) {
    a.fund = fund;
    assert.equal(disciplineNeed(a), need, `$${fund},000 saved`);
  }
  a.fund = 2; // $2,000: over a month, 4+
  a.cash = 460;
  turn(s, a, [{ kind: 'splurge' }, OPP], { splurges: [TYRES], random: () => 0.5 }); // rolls a 4
  assert.equal(s.card.resisted, true);
  assert.deepEqual([s.card.discipline.need, s.card.discipline.roll], [4, 4]);
  assert.equal(a.cash, 460 + 720 + 40); // payday, plus the savings' $40
  action(s, 'p1', { type: 'end' });

  a.cash = 460;
  turn(s, a, [{ kind: 'splurge' }, OPP], { splurges: [TYRES], random: () => 0.4 }); // rolls a 3: gives in and pays
  assert.equal(s.card.resisted, undefined);
  assert.equal(a.cash, 460 + 720 + 40 - 900);
});

test('a splurge you can’t cover in cash goes on the credit cards; finance is a fixed-term loan', () => {
  const s = fresh();
  const a = ann(s);
  a.cash = -620; // $100 after payday
  turn(s, a, [{ kind: 'splurge' }, OPP], { splurges: [JETSKI] });
  assert.equal(s.phase, 'splurge');
  assert.throws(() => action(s, 'p1', { type: 'end' }), /Deal with what you drew first/);
  action(s, 'p1', { type: 'splurge', finance: false });
  const card = a.debts.find((d) => d.id === 'card');
  assert.equal(a.cash, 0);
  assert.equal(card.balance, 2200 + 7900);
  assert.equal(card.payment, 70 + 240); // plus 3% interest on the $7,900 added
  assert.equal(s.phase, 'play');

  const t = fresh();
  const b = ann(t);
  b.cash = -490; // $300 after payday ($790 without the card payment)
  b.debts = b.debts.filter((d) => d.id !== 'card'); // paid off earlier
  turn(t, b, [{ kind: 'splurge' }, OPP], { splurges: [JETSKI] });
  action(t, 'p1', { type: 'splurge', finance: true });
  assert.equal(b.cash, 0);
  assert.deepEqual(b.debts.map((d) => [d.name, d.balance, d.payment, d.left]).slice(-2), [['Credit cards', 500, 20, undefined], ['Jet ski loan', 7200, 320, 24]]);
});

test('finance loans are paid down each payday, then gone', () => {
  const s = fresh();
  const a = ann(s);
  a.cash = 20000;
  turn(s, a, [{ kind: 'splurge' }, OPP], { splurges: [JETSKI] });
  action(s, 'p1', { type: 'splurge', finance: true });
  const balances = [];
  for (let i = 0; i < 24; i++) {
    a.hand = [];
    action(s, 'p1', { type: 'end' });
    turn(s, bob(s), quiet);
    bob(s).hand = [];
    action(s, 'p2', { type: 'end' });
    turn(s, a, quiet);
    balances.push(a.debts.find((d) => d.name === 'Jet ski loan')?.balance ?? 0);
  }
  assert.equal(balances[0], 7200 - (320 - 36)); // $36 interest, the rest off the balance
  assert.ok(balances.every((b, i) => i === 0 || b < balances[i - 1] || b === 0));
  assert.equal(balances.at(-1), 0);
  assert.ok(s.log.some((l) => l.includes('jet ski loan is paid off')));
});

test('part-paying a finance loan keeps its term and lowers the payment', () => {
  const s = fresh();
  ann(s).debts.push({ id: 'f1', name: 'Jet ski loan', balance: 7200, payment: 320, left: 24, rate: 0.005 });
  action(s, 'p1', { type: 'payoff', id: 'f1', amount: 3600 });
  const d = ann(s).debts.find((x) => x.id === 'f1');
  assert.deepEqual([d.balance, d.payment, d.left], [3600, 160, 24]);
});

test('finance is declined when debt payments would pass half your income', () => {
  const s = fresh();
  const a = ann(s);
  a.cash = 400; // $720 payday less the new loan's $400 = $720 in hand
  a.debts.push({ id: 'x', name: 'Other loan', balance: 20000, payment: 400 }); // 470 + 400 = 870 of 1,900
  turn(s, a, [{ kind: 'splurge' }, OPP], { splurges: [JETSKI] });
  assert.throws(() => action(s, 'p1', { type: 'splurge', finance: true }), /Finance declined.*63%.*50%/);
  action(s, 'p1', { type: 'splurge', finance: false }); // so it goes on the cards
  assert.equal(a.debts.find((d) => d.id === 'card').balance, 2200 + 8000 - 720);
});

// Status symbols. Everyone's a barista: tier 0, a motorbike or a hatchback.
const three = [...two, { id: 'p3', name: 'Cy' }];
function freshThree() {
  const s = fresh(undefined, three);
  for (const p of s.players) p.cash = 50000;
  return s;
}
const info = (key) => SYMBOLS.find((y) => y.key === key);
function landOnStatus(s, who) {
  if (s.phase === 'play') action(s, s.players[s.turn].id, { type: 'end' });
  turn(s, who, [{ kind: 'splurge' }, OPP], { splurges: [STATUS] });
}
function forcedBuy(s, p, finance = false) {
  landOnStatus(s, p);
  const c = s.card;
  action(s, p.id, { type: 'splurge', finance });
  return c;
}

test('status symbols: bought new first, then passed on used, cheaper but costlier to run', () => {
  const s = freshThree();
  const [a, b] = s.players;
  landOnStatus(s, a);
  const k = s.card.symbol;
  assert.equal(s.card.kind, 'status');
  assert.equal(info(k).tier, 0);
  assert.equal(s.card.seller, null);
  assert.equal(s.card.cost, info(k).price);
  const before = expenses(a);
  action(s, 'p1', { type: 'splurge', finance: false });
  assert.equal(a.cash, 50000 + 720 - info(k).price);
  assert.equal(expenses(a), before + info(k).upkeep);

  landOnStatus(s, b);
  assert.equal(s.card.symbol, k); // Bob is Ann's way out
  assert.equal(s.card.seller, 'p1');
  assert.equal(s.card.cost, usedPrice(k, 1));
  assert.ok(s.card.cost < info(k).price);
  assert.equal(s.card.upkeep, usedUpkeep(k, 1));
  assert.ok(s.card.upkeep > info(k).upkeep);
  const aCash = a.cash;
  action(s, 'p2', { type: 'splurge', finance: false });
  assert.equal(a.cash, aCash + s.card.cost); // Ann is paid and rid of it
  assert.equal(expenses(a), before);
  assert.equal(view(s).symbols.find((y) => y.key === k).owner, 'p2');
});

test('status symbols: selling one pays off the loan on it first', () => {
  const s = freshThree();
  const [a, b] = s.players;
  const c = forcedBuy(s, a, true);
  assert.equal(a.debts.at(-1).name, `${c.name} loan`);
  const debts = a.debts.length;
  const aCash = a.cash;
  const sale = forcedBuy(s, b);
  assert.equal(a.debts.length, debts - 1);
  assert.equal(a.cash, aCash + sale.cost - c.finance.balance);
});

test('status symbols: one per tier; holding one in every tier you can, you show them off', () => {
  const s = freshThree();
  const a = s.players[0];
  const c = forcedBuy(s, a);
  action(s, 'p1', { type: 'end' });
  const cash = a.cash;
  landOnStatus(s, a);
  assert.equal(s.card.showOff, true);
  assert.equal(a.cash, cash + payday(a) - info(c.symbol).upkeep);
  assert.equal(s.phase, 'play');
});

test(`status symbols: after ${RESALES} resales the next buyer gets a new one; the old owner may pay a year’s upkeep to get rid of theirs, that turn only`, () => {
  const s = freshThree();
  const [a, b, c] = s.players;
  const order = [a, b, c].slice(0, RESALES + 1); // new, then the resales
  let k;
  for (const p of order) k = forcedBuy(s, p).symbol;
  const last = order.at(-1);
  const next = order.find((p) => p !== last);
  assert.equal(s.symbols[k].sales, RESALES);
  const worn = last.toys[0].upkeep;
  assert.equal(worn, usedUpkeep(k, RESALES));

  landOnStatus(s, next);
  assert.equal(s.card.symbol, k);
  assert.equal(s.card.seller, null);
  assert.equal(s.card.retires, last.id);
  assert.equal(s.card.cost, info(k).price); // new, from the bank
  const lastCash = last.cash;
  action(s, next.id, { type: 'splurge', finance: false });
  assert.equal(last.cash, lastCash); // the old owner gets nothing
  assert.equal(last.toys[0].wreck, true);
  assert.equal(view(s, last.id).me.scrap.cost, worn * 12);
  assert.throws(() => action(s, next.id, { type: 'end' }), new RegExp(`Waiting for ${last.name}`));
  assert.throws(() => action(s, next.id, { type: 'scrap' }), /nothing to get rid of/);
  action(s, last.id, { type: 'scrap' });
  assert.equal(last.cash, lastCash - worn * 12);
  assert.equal(last.toys.length, 0);
  assert.deepEqual(s.symbols[k], { owner: next.id, sales: 0 });
  action(s, next.id, { type: 'end' });
});

test('status symbols: a worn-out one you keep costs upkeep for good; going bankrupt puts yours back on sale', () => {
  const s = freshThree();
  const [a, b, c] = s.players;
  let k;
  for (const p of [a, b, c]) k = forcedBuy(s, p).symbol;
  forcedBuy(s, a); // c's is worn out: a gets a new one
  action(s, 'p3', { type: 'scrap', keep: true });
  assert.equal(c.toys[0].wreck, true);
  assert.equal(expenses(c), 1180 + usedUpkeep(k, RESALES));
  // c's wreck is no longer for sale: Bob takes Ann's new one.
  const sale = forcedBuy(s, b);
  assert.equal(sale.seller, 'p1');
  action(s, 'p2', { type: 'end' });
  // Bob goes bankrupt (a negative payday he can't pay): his symbol goes back to the showroom.
  b.cash = 0;
  b.salary = 0;
  turn(s, b, quiet);
  assert.equal(b.restarts, 1);
  assert.deepEqual(s.symbols[k], { owner: null, sales: 0 });
});

test('bankrupt: lose everything (but your hand) and start again in a new job; you stay in the game', () => {
  const s = fresh();
  const a = ann(s);
  a.kids = 2;
  a.cash = 0;
  a.salary = 0; // payday is deeply negative and the bank won't lend
  a.assets.push({ id: 1, type: 'land', title: 'Land', price: 1000, down: 1000, mortgage: 0, cf: 0, acres: 10 });
  a.stocks = { QLN: { qty: 10, paid: 10 } };
  give(s, a, OPP);
  turn(s, a, quiet); // random 0: the first job in the list
  assert.equal(a.out, false);
  assert.equal(a.restarts, 1);
  assert.equal(a.job, JOBS[0].job);
  assert.deepEqual([a.assets, a.stocks, a.loan, a.fund], [[], {}, 0, 0]);
  assert.equal(a.kids, 2); // you keep your children
  assert.equal(a.hand.length, 1); // and your hand: no draw this turn
  assert.equal(a.cash, JOBS[0].savings);
  assert.equal(s.phase, 'play');
  assert.ok(s.log.some((l) => l.includes('goes bankrupt and loses everything')));
  action(s, 'p1', { type: 'end' });
  assert.equal(view(s).current, 'p2');
});

test('laid off: pay a month of costs (no tax) less passive income and miss your next turn and its payday; what you can’t cover goes on the cards', () => {
  const s = fresh();
  turn(s, ann(s), [{ kind: 'laidoff' }, OPP]);
  assert.equal(ann(s).cash, 5000 + 720 - (1180 - 290));
  action(s, 'p1', { type: 'end' });
  turn(s, bob(s), quiet);
  action(s, 'p2', { type: 'end' }); // Ann misses this one
  assert.equal(view(s).current, 'p2');
  turn(s, bob(s), quiet);
  bob(s).hand = [];
  action(s, 'p2', { type: 'end' });
  assert.equal(view(s).current, 'p1');

  const t = fresh();
  ann(t).cash = 300;
  ann(t).salary = 1180; // a payday of $0
  turn(t, ann(t), [{ kind: 'laidoff' }, OPP]);
  assert.equal(ann(t).cash, 0);
  assert.equal(ann(t).debts.find((d) => d.id === 'card').balance, 2200 + 890 - 300);
  assert.equal(ann(t).loan, 0);

  // Passive income keeps coming in: rent covers part of the month, or all of it.
  const u = fresh();
  ann(u).assets.push({ id: 1, type: 'condo', title: 'Condo', price: 35000, down: 3000, cf: 400, mortgage: 32000 });
  const cash = ann(u).cash;
  turn(u, ann(u), [{ kind: 'laidoff' }, OPP]);
  assert.equal(ann(u).cash, cash + payday(ann(u)) - (expenses(ann(u)) - ann(u).tax - 400));
  assert.equal(ann(u).skip, 1);

  const w = fresh();
  ann(w).assets.push({ id: 1, type: 'plex', title: 'Fourplex', price: 90000, down: 9000, cf: 1000, mortgage: 81000 });
  const cash2 = ann(w).cash;
  turn(w, ann(w), [{ kind: 'laidoff' }, OPP]);
  assert.equal(ann(w).cash, cash2 + payday(ann(w)));
  assert.ok(w.log.some((l) => l.includes('passive income covers the month')));
});

test('charity: give 10% of your income; for three turns draw two cards and keep both', () => {
  const s = fresh();
  const a = ann(s);
  turn(s, a, quiet);
  const [card] = give(s, a, { kind: 'charity' });
  action(s, 'p1', { type: 'play', card: card.id });
  assert.equal(a.cash, 5720 - 190);
  assert.equal(a.charity, 3);
  a.hand = [];
  action(s, 'p1', { type: 'end' });
  turn(s, bob(s), quiet);
  action(s, 'p2', { type: 'end' });
  turn(s, a, [OPP, { kind: 'negotiate' }, { kind: 'baby' }]);
  assert.deepEqual(a.hand.map((c) => c.kind), ['opportunity', 'negotiate']); // both kept
  assert.equal(a.kids, 0); // the third card stays in the deck
  assert.equal(a.charity, 2);
});

test('consulting: only retirees can take it; it pays a month of their old salary, after tax', () => {
  const s = fresh({ end: 85 });
  const a = ann(s);
  turn(s, a, [{ kind: 'consult' }, OPP]); // a worker has a job already: the card is gone, and that's their draw
  assert.deepEqual(a.hand, []);
  assert.equal(a.cash, 5720);
  assert.equal(s.card.kind, 'consult');
  assert.deepEqual(view(s).drawn, [{ kind: 'consult' }]);
  assert.ok(s.log.some((l) => l.includes('offered consulting work, but they already have a job')));
  const [c] = give(s, a, { kind: 'consult' });
  a.hand = [c];
  assert.throws(() => action(s, 'p1', { type: 'play', card: c.id }), /for retirees/);
  a.assets.push({ id: 1, type: 'business', title: 'Car wash', price: 150000, down: 30000, mortgage: 120000, cf: 1200 });
  action(s, 'p1', { type: 'retire' });
  const cash = a.cash;
  assert.equal(consultPay(a), 1900 - 290);
  action(s, 'p1', { type: 'play', card: c.id });
  assert.equal(a.cash, cash + 1610);
  assert.ok(s.log.some((l) => l.includes('consulting job as a barista')));
});

test('casino: a chip places your bet; then everyone else may place one bet too', () => {
  const s = fresh(undefined, three);
  const [a, b, c] = s.players;
  turn(s, a, quiet);
  const [chip] = give(s, a, { kind: 'casino' });
  a.hand = [chip];
  a.cash = 3000;
  b.cash = 2000;
  c.cash = 50;
  const rnd = Math.random;
  const seq = (xs) => {
    let i = 0;
    Math.random = () => xs[i++ % xs.length];
  };
  try {
    assert.throws(() => action(s, 'p2', { type: 'gamble', bet: 'evens', stake: 100 }), /no casino night/);
    assert.throws(() => action(s, 'p1', { type: 'gamble', card: chip.id, bet: 'jackpot', stake: 2000 }), /table limit/);
    assert.throws(() => action(s, 'p1', { type: 'gamble', card: chip.id, bet: 'evens', stake: 150 }), /\$100s/);
    assert.throws(() => action(s, 'p1', { type: 'gamble', card: chip.id, bet: 'evens', stake: 3100 }), /in cash/);
    seq([0.99, 0.99, 0.8]); // 6-6-5: no jackpot
    action(s, 'p1', { type: 'gamble', card: chip.id, bet: 'jackpot', stake: 1000 });
    assert.equal(a.cash, 2000);
    assert.equal(a.hand.length, 0);
    assert.deepEqual(s.casino.pending, ['p2']); // Cy can't afford a bet
    assert.throws(() => action(s, 'p1', { type: 'end' }), /Waiting for Bob/);
    seq([0.8, 0.8, 0.8]); // three fives
    action(s, 'p2', { type: 'gamble', bet: 'jackpot', stake: 500 });
    assert.equal(b.cash, 2000 + 44500);
    assert.throws(() => action(s, 'p2', { type: 'gamble', bet: 'evens', stake: 100 }), /had your bet/);
    action(s, 'p1', { type: 'end' });
    assert.equal(view(s).current, 'p2');
  } finally {
    Math.random = rnd;
  }
  // Every bet pays back 5/6 of its stake on average.
  for (const bet of Object.values(BETS)) {
    let won = 0;
    const faces = bet.dice === 2 ? 36 : 216;
    for (let i = 0; i < faces; i++) {
      const d = bet.dice === 2 ? [1 + (i % 6), 1 + Math.floor(i / 6)] : [1 + (i % 6), 1 + (Math.floor(i / 6) % 6), 1 + Math.floor(i / 36)];
      if (bet.wins(d)) won++;
    }
    assert.ok(Math.abs((won * bet.pays) / faces - 5 / 6) < 0.01, bet.name);
  }
});

test('savings fund: $1,000s in and out at any time, a safe passive income, cashed in first when short', () => {
  const s = fresh();
  const a = ann(s);
  assert.throws(() => action(s, 'p1', { type: 'invest', amount: 500 }), /\$1,000s/);
  assert.throws(() => action(s, 'p1', { type: 'invest', amount: 6000 }), /Not enough cash/);
  const before = passive(a);
  action(s, 'p1', { type: 'invest', amount: 4000 });
  assert.equal(a.cash, 1000);
  assert.equal(passive(a), before + 80);
  assert.throws(() => action(s, 'p1', { type: 'withdraw', amount: 5000 }), /\$4,000 saved/);
  action(s, 'p1', { type: 'withdraw', amount: 1000 });
  assert.deepEqual([a.cash, a.fund], [2000, 3]);
  // An $830 layoff ($890 of costs less the fund's $60) with $300 in hand: $1,000 of savings is cashed in, nothing goes on the cards.
  a.cash = 300;
  a.salary = 1180; // a payday of $0 (plus the fund's $60)
  const card = a.debts.find((d) => d.id === 'card').balance;
  turn(s, a, [{ kind: 'laidoff' }, OPP]);
  assert.equal(a.fund, 2);
  assert.equal(a.debts.find((d) => d.id === 'card').balance, card);
  assert.ok(s.log.some((l) => l.includes('cashes in $1,000 of savings')));
});

test('net worth is marked to market: shares at today’s price, property at cost, the home, less all debts', () => {
  const s = fresh();
  const a = ann(s);
  // $5,000 cash + $32,000 home − ($32,000 + $4,000 + $2,200) debts
  assert.equal(worth(s, a).net, 5000 + 32000 - 38200);
  a.fund = 2;
  a.stocks.QLN = { qty: 100, paid: 1000 };
  s.prices.QLN = 25;
  a.assets.push({ id: 1, type: 'condo', title: 'Condo', price: 35000, down: 3000, cf: 100, mortgage: 32000 });
  a.loan = 1000;
  const w = worth(s, a);
  assert.equal(w.shares, 2500);
  assert.equal(w.net, 5000 + 2000 + 2500 + 35000 + 32000 - 32000 - 38200 - 1000);
  s.prices.QLN = 5; // the market falls: so does net worth
  assert.equal(worth(s, a).net, w.net - 2000);
  assert.equal(view(s, 'p1').me.worth.net, w.net - 2000);
  assert.equal(view(s).players[0].worth.shares, 500);
});

test('the game options: first to retirement by default, or richest at an age', () => {
  assert.equal(setup(two).goal, 'first');
  assert.equal(setup(two).rounds, 0);
  const r = setup(two, { end: 85 });
  assert.equal(r.goal, 'richest');
  assert.equal(r.rounds, 61); // the round everyone is 85
  assert.equal(setup(two, { end: 75 }).rounds, 51);
  assert.equal(setup(two, { end: 65 }).rounds, 41);
  assert.equal(setup(two, { end: 55 }).goal, 'first'); // not a choice
});

test('richest at 65: nobody is forced to retire on the last turn, so the last payday still comes', () => {
  const s = fresh({ end: 65 });
  s.round = s.rounds; // 65
  const salary = ann(s).salary;
  turn(s, ann(s), quiet);
  assert.ok(!ann(s).retiredAt);
  assert.equal(ann(s).salary, salary);
  assert.equal(view(s, 'p1').me.retireAge, null);
  assert.equal(view(fresh({ end: 75 }), 'p1').me.retireAge, 65);
});

test('richest at: retiring is a choice once passive income beats expenses; a pension replaces the salary', () => {
  const s = fresh({ end: 85 });
  const a = ann(s);
  a.kids = 1;
  turn(s, a, quiet);
  assert.throws(() => action(s, 'p1', { type: 'retire' }), /passive income beats/);
  a.assets.push({ id: 1, type: 'business', title: 'Car wash', price: 150000, down: 30000, mortgage: 120000, cf: 1300 });
  action(s, 'p1', { type: 'end' });
  assert.notEqual(s.phase, 'over');
  assert.equal(a.retiredAt, undefined); // still working: it's a choice
  assert.equal(a.salary, 1900);
  turn(s, bob(s), quiet);
  action(s, 'p2', { type: 'end' });
  turn(s, a, quiet);
  action(s, 'p1', { type: 'retire' });
  assert.equal(a.retiredAt, 26); // a year on
  assert.equal(a.salary, PENSION); // the same pension for everyone
  assert.equal(a.tax, 0);
  assert.equal(a.grown, true); // and no children to pay for
  assert.equal(a.job, 'Retired barista');
  assert.equal(payday(a), PENSION + 1300 - (420 + 310 + 90 + 70));
  assert.equal(view(s, 'p1').players[0].onPension, true);
  action(s, 'p1', { type: 'end' });
  turn(s, bob(s), quiet);
  action(s, 'p2', { type: 'end' });
  // A retiree can't be laid off.
  turn(s, a, [{ kind: 'laidoff' }, OPP]);
  assert.equal(a.skip, 0);
});

test('from 65 children are grown: they cost nothing, and a new baby is a grandchild', () => {
  const s = fresh({ end: 85 });
  const a = ann(s);
  a.kids = 2;
  const before = expenses(a);
  s.round = 40; // 64
  turn(s, a, quiet);
  action(s, 'p1', { type: 'end' });
  turn(s, bob(s), quiet);
  action(s, 'p2', { type: 'end' }); // a new round: everyone is 65
  assert.equal(expenses(a), before - 2 * a.perChild);
  turn(s, bob(s), [{ kind: 'baby' }, OPP]);
  assert.equal(bob(s).kids, 0);
  assert.ok(s.log.some((l) => l.includes('grandchild')));
});

test('richest at: everyone still working retires at 65', () => {
  const s = fresh({ end: 85 });
  s.round = 41; // 65
  turn(s, ann(s), quiet);
  assert.equal(ann(s).retiredAt, 65);
  assert.equal(ann(s).salary, PENSION);
  assert.notEqual(s.phase, 'over');
});

test('richest at: the game ends at that age and the highest net worth wins', () => {
  const s = fresh({ end: 85 });
  s.round = s.rounds;
  // Ann is closer to retiring (passive income), Bob is richer (cash).
  ann(s).assets.push({ id: 1, type: 'condo', title: 'Condo', price: 35000, down: 3000, cf: 300, mortgage: 32000 });
  bob(s).cash = 50000;
  turn(s, ann(s), quiet);
  action(s, 'p1', { type: 'end' });
  turn(s, bob(s), quiet);
  action(s, 'p2', { type: 'end' });
  assert.equal(s.phase, 'over');
  assert.equal(s.endReason, 'time');
  assert.equal(view(s).age, 85); // not 86: the game ended after the turn at 85
  assert.equal(view(s).endAge, 85);
  assert.deepEqual(s.winners, ['p2']);
  assert.deepEqual(standings(s).map((p) => p.id), ['p2', 'p1']);
  assert.ok(s.log.some((l) => l.includes('Bob is the richest')));
});

test('computer players finish whole games without getting stuck, and view() never changes state', () => {
  for (let g = 0; g < 30; g++) {
    const players = [1, 2, 3, 4].map((i) => ({ id: `b${i}`, name: `Bot ${i}`, bot: true }));
    const s = setup(players, g % 2 ? { end: 85 } : {});
    let moves = 0;
    while (s.phase !== 'over') {
      let acted = false;
      for (const p of players) {
        const a = bot(s, p.id);
        if (!a) continue;
        const before = JSON.stringify(s);
        view(s, p.id);
        view(s);
        bot(s, p.id);
        assert.equal(JSON.stringify(s), before);
        action(s, p.id, a);
        acted = true;
        break;
      }
      assert.ok(acted, `stuck in phase ${s.phase}`);
      assert.ok(++moves < 20000, 'game too long');
    }
    assert.ok(s.winners.length <= 1);
  }
});

test('host skip moves a stalled player on', () => {
  const s = fresh();
  give(s, ann(s), OPP, OPP, OPP, OPP, OPP, OPP);
  s.decks.deck.push(structuredClone(OPP), structuredClone(OPP));
  hostAction(s, { type: 'skip' });
  assert.equal(view(s).current, 'p2');
  assert.equal(ann(s).hand.length, HAND_LIMIT);
});
