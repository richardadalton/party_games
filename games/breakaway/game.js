// @ts-check
// Breakaway: a personal-finance card game. Everyone starts in a job with a salary, bills and debts. Collect cards, buy
// deals, and build passive income (rent, business profits, dividends) until it pays more than all your monthly
// expenses. Then you're free of the job: you've broken away.
//
// Each round is a year. On your turn:
//   1. Payday: collect your cash flow (income minus expenses); finance loans make a payment.
//   2. Draw a card. If it's life (a splurge, a new baby, being laid off) or the market (rates, booms and shocks), it happens at
//      once; anything else goes into your hand, which only you can see.
//   3. Make one play: play one kind of card from your hand (one opportunity, or three for a large deal; a buyer; a casino
//      chip; ...). A card that helps that play goes with it (negotiate, with a deal). Money moves are free and as many as
//      you like: sell shares, save, borrow, repay.
//   4. End your turn holding no more than six cards.
//
// Deals: an opportunity card doesn't show a deal, it gives you the right to see one. Play one opportunity and the top
// small deal is turned up; play three together for the top large deal. Everyone sees it; you buy it (down payment in
// cash, borrowing first if you like) or pass, and either way the opportunities are spent.
// Hand cards: opportunities; market (buy and sell shares for the rest of the turn); buyers (sell one matching asset at their price, mortgage paid off from the sale); casino chips
// (one bet; then everyone else may place one bet too, and the odds favour the house); balance transfer (your credit
// cards cost nothing for three paydays, for a 3% fee); charity (give 10% of your income:
// for three turns draw two cards and keep both); negotiate (25% off a deal's down payment:
// a cut in the price, so you own it for less than it's worth); consulting (retirees only: a month of their old salary,
// after tax).
// Splurges are sized to your lifestyle (income). Money in the savings fund buys a roll to resist (cash in hand doesn't:
// saving is a conscious choice): half a month of expenses 5+, a month 4+, two months 3+, three months 2+. Pay up, or finance the big ones; what you can't cover in cash goes on the credit cards. Some
// splurges are status symbols: see SYMBOLS.
// Savings: any time, put cash in the savings fund in $1,000s: each pays $20 a month of passive income, safely, and
// comes back out at $1,000. When you're short, savings are cashed in before borrowing or the cards.
//
// Money: you may borrow from the bank in $1,000s at a variable rate (7% a month to start; market cards move it), as long
// as your payday stays at $0 or more, and repay in $1,000s. You may pay down any debt to cut its monthly payment. If
// you must pay and can't, the bank lends you what it can; if that's not enough, your property and businesses go to the
// bank at half their down payment. If even that isn't enough, you're bankrupt: you lose everything (but your hand) and
// start again in a new job.
//
// You break away the moment your passive income is more than your total expenses.
//
// Two ways to play: "First to retirement" ends the game when someone breaks away. "Richest at" plays on to an age (65
// by default) and the highest net worth wins. There, retiring is a choice: once your passive income beats your expenses
// you may retire, and at 65 everyone still working must (the game can run on to 75, so plan for it). Retiring ends your
// salary: you get the state pension instead (the same for everyone, about what a low-paid job pays), pay no tax, and your
// children are grown and gone. Retirees can take consulting work (a card only they can draw) at their old salary. So
// low earners lose little by retiring early, and high earners give up a lot: two good roads, keep earning or get out.
// Everyone may make one share trade a turn; a market card opens the market for as many as you like.
// Net worth is marked to market: shares at today's price (prices move once a year), property and businesses at what was
// paid for them, your home at its value when you took the job, cash and savings at face value, less every debt.

import { assertTurn, pick, readOptions, rollDice, rollDie, shuffle } from '../../server/kit.js';
import { count, money } from '../../public/lib/format.js';

/** @type {import('../../server/contract.js').Meta} */
export const meta = {
  id: 'breakaway',
  color: '#22c55e',
  name: 'Breakaway',
  tagline: 'Make your money work until you don’t have to.',
  description:
    'A personal-finance card game. Start in a job with a salary, bills and debts. Play opportunity cards to turn up deals on rentals and businesses, hold buyers until the price is right, and dodge the splurges. Break away when your passive income beats your expenses. Play with friends, computer players, or both.',
  minPlayers: 1,
  maxPlayers: 6,
  options: [
    {
      // 0: first to retirement; otherwise "Richest at" this age.
      key: 'end',
      label: 'Game',
      default: 0,
      choices: [
        { value: 0, label: 'First to retirement: the first to retire wins' },
        { value: 65, label: 'Richest at 65: the highest net worth wins' },
        { value: 75, label: 'Richest at 75: the highest net worth wins' },
        { value: 85, label: 'Richest at 85: the highest net worth wins' },
      ],
    },
  ],
};

export const HAND_LIMIT = 6;
// "Richest at" games: when work ends, and what retirees get for their time.
export const RETIRE_AGE = 65;
// Workers have to retire at 65 in a "Richest at" game that goes on past it (not in "Richest at 65", which ends there).
const mustRetire = (s) => s.goal === 'richest' && START_AGE + s.rounds - 1 > RETIRE_AGE;
// From 65 your children are grown: they cost nothing, and no more babies.
export const GROWN_AGE = 65;
// Retiring in a "Richest at" game: a state pension in place of the salary (the same for everyone), no tax, and no
// children to pay for. Consulting cards, which only retirees draw, pay a month of their old salary less its tax.
export const PENSION = Number(globalThis.process?.env?.BA_PENSION) || 2000;
export const CONSULT_CARDS = Number(globalThis.process?.env?.BA_CONSULT) || 3;
export const consultPay = (p) => Math.max(0, (p.formerSalary || 0) - (p.formerTax || 0));
export const DRAW = 1;
// Opportunity cards: one turns up a small deal, three together a large one.
export const SIZES = { small: { cards: 1, name: 'Small deal' }, large: { cards: 3, name: 'Large deal' } };
export const START_HAND = 3;
// Rounds are years of working life. Everyone starts at 25; the goal is to retire (break away) as young as possible.
export const START_AGE = 25;
export const ageAt = (round) => START_AGE + round - 1;
// The last round of a "Richest at" game: the year everyone turns `age`.
export const roundsTo = (age) => age - START_AGE + 1;

// ---------- jobs ----------
// Payments are monthly. Liabilities: home mortgage, car loan, credit cards, student loan.

// Jobs are balanced on payday as a share of expenses (about 55–60%), which is what sets how long retiring takes.
// Still, deals are the same size for everyone, so low earners win races (barista 42%, surgeon 8%) and high earners
// win "Richest at 85" (surgeon 45%, barista 13%): see section C of scripts/breakaway-balance.mjs.
export const JOBS = [
  { job: 'Barista', salary: 1900, tax: 290, other: 420, perChild: 110, savings: 700,
    debts: { home: [32000, 310], car: [4000, 90], card: [2200, 70] } },
  { job: 'Retail assistant', salary: 2100, tax: 320, other: 535, perChild: 120, savings: 600,
    debts: { home: [34000, 330], car: [4500, 95], card: [2400, 75] } },
  { job: 'Delivery driver', salary: 2500, tax: 420, other: 600, perChild: 140, savings: 500,
    debts: { home: [38000, 380], car: [6500, 130], card: [2600, 80] } },
  { job: 'Chef', salary: 2900, tax: 460, other: 746, perChild: 160, savings: 600,
    debts: { home: [48000, 470], car: [5500, 110], card: [2800, 85] } },
  { job: 'Teacher', salary: 3400, tax: 590, other: 780, perChild: 180, savings: 400,
    debts: { home: [52000, 520], car: [5000, 100], card: [3000, 90], student: [14000, 70] } },
  { job: 'Mechanic', salary: 3800, tax: 680, other: 882, perChild: 200, savings: 700,
    debts: { home: [66000, 640], car: [7500, 150], card: [3200, 100] } },
  { job: 'Police officer', salary: 4100, tax: 780, other: 905, perChild: 220, savings: 600,
    debts: { home: [72000, 700], car: [8000, 160], card: [3400, 100] } },
  { job: 'Electrician', salary: 4300, tax: 830, other: 930, perChild: 230, savings: 800,
    debts: { home: [74000, 720], car: [9000, 170], card: [4000, 120] } },
  { job: 'Plumber', salary: 4600, tax: 870, other: 988, perChild: 240, savings: 900,
    debts: { home: [84000, 820], car: [9500, 180], card: [3800, 110] } },
  { job: 'Nurse', salary: 4900, tax: 980, other: 930, perChild: 260, savings: 500,
    debts: { home: [82000, 860], car: [8000, 160], card: [3500, 110], student: [16000, 120] } },
  { job: 'Accountant', salary: 5800, tax: 1280, other: 1002, perChild: 300, savings: 800,
    debts: { home: [100000, 950], car: [11000, 220], card: [4500, 140], student: [22000, 150] } },
  { job: 'Pharmacist', salary: 7000, tax: 1610, other: 986, perChild: 350, savings: 900,
    debts: { home: [120000, 1120], car: [13000, 260], card: [5500, 170], student: [65000, 370] } },
  { job: 'Software engineer', salary: 7600, tax: 1810, other: 1060, perChild: 380, savings: 1000,
    debts: { home: [142000, 1320], car: [15000, 300], card: [7000, 210], student: [30000, 200] } },
  { job: 'Airline pilot', salary: 8300, tax: 1990, other: 1105, perChild: 400, savings: 1000,
    debts: { home: [150000, 1400], car: [16000, 320], card: [7500, 220], student: [60000, 320] } },
  { job: 'Lawyer', salary: 9000, tax: 2240, other: 1100, perChild: 430, savings: 900,
    debts: { home: [165000, 1540], car: [17000, 340], card: [9000, 260], student: [60000, 330] } },
  { job: 'Dentist', salary: 11000, tax: 2800, other: 1290, perChild: 540, savings: 1200,
    debts: { home: [190000, 1770], car: [19000, 370], card: [9000, 270], student: [100000, 600] } },
  { job: 'Surgeon', salary: 13200, tax: 3450, other: 1400, perChild: 650, savings: 1500,
    debts: { home: [240000, 2230], car: [21000, 410], card: [10000, 300], student: [120000, 720] } },
];
const DEBT_NAMES = { home: 'Home mortgage', car: 'Car loan', card: 'Credit cards', student: 'Student loan' };

// ---------- casino ----------
// Every bet returns 5/6 of its stake on average: the house always wins in the end. But a long shot can change a life.
// Stakes are in $100s, from cash in hand (borrow from the bank first if you must). Playing a casino chip places your
// bet; then it's a night out: everyone else still working may place one bet too.
export const BETS = {
  evens: { name: 'Over 7', dice: 2, pays: 2, max: 5000, wins: (d) => d[0] + d[1] >= 8, odds: '5 in 12', text: 'Roll two dice: 8 or more doubles your stake.' },
  boxcars: { name: 'Boxcars', dice: 2, pays: 30, max: 2000, wins: (d) => d[0] === 6 && d[1] === 6, odds: '1 in 36', text: 'Roll two dice: double six pays 30 times your stake.' },
  jackpot: { name: 'Jackpot', dice: 3, pays: 90, max: 1000, wins: (d) => d[0] >= 5 && d.every((x) => x === d[0]), odds: '1 in 108', text: 'Roll three dice: three fives or three sixes pays 90 times your stake.' },
};

// ---------- stocks ----------
// Each company has a type, dealt at the start of the game and shown to everyone, which sets its hidden fair value: how
// fast it grows (or shrinks), how much of it is paid out as a dividend, and how likely it is to go bust. Prices move
// once a year (at the start of each round): the fair value drifts along its type's curve, and the price wanders above
// and below it (the crowd overreacts) and is pulled back towards it over a few years. About once every twelve years the
// market crashes: prices fall a quarter to a half, hitting speculative companies hardest and dividend payers least,
// then recover. No price range is shown, so nobody knows the top or the bottom.
// A buy-and-hold basket returns about 5–6% a year, growth and dividends together (savings pay 2%, a typical deal about
// 5% on its down payment), with real risk in any one company. Trading takes a market card and costs a 2% fee each way,
// so jumping in and out doesn't pay. A company that goes bust is delisted (its shares are worth nothing) and a new
// company lists in its place.
// The index fund holds the whole market, weighted by size: it moves with it, and pays out what its companies pay.
export const TRADE_FEE = 0.02;
export const tradeFee = (value) => (value > 0 ? Math.max(1, Math.round(value * TRADE_FEE)) : 0);
// growth and dividend are a year's, as a share of fair value; wobble is how far the price strays from it in a year;
// beta how hard a crash hits; bust the yearly odds of going under; size its share of the market when it lists.
export const COMPANY_TYPES = {
  steady: { name: 'Steady grower', growth: 0.055, dividend: 0.01, drift: 0.05, wobble: 0.12, beta: 1, bust: 0.002, size: 25, text: 'Grows slowly and surely, and pays a little.' },
  spec: { name: 'Speculative', growth: 0.15, dividend: 0, drift: 0.2, wobble: 0.3, beta: 1.6, bust: 0.03, size: 8, matures: 0.07, text: 'Could be the next big thing, or nothing at all. Pays nothing.' },
  bluechip: { name: 'Blue chip', growth: 0.02, dividend: 0.045, drift: 0.03, wobble: 0.08, beta: 0.5, bust: 0.002, size: 30, text: 'Barely grows, but pays a solid dividend and shrugs off crashes.' },
  cashcow: { name: 'Cash cow', growth: -0.03, dividend: 0.09, drift: 0.03, wobble: 0.08, beta: 0.3, bust: 0.005, size: 15, text: 'A shrinking business that pays out most of what it earns: a big dividend while it lasts.' },
};
// The six types dealt to the first six companies (in a random order); a company listing later is a young one.
const START_TYPES = ['steady', 'steady', 'spec', 'spec', 'bluechip', 'cashcow'];
const NEW_TYPES = ['spec', 'spec', 'steady'];
export const COMPANIES = [
  { sym: 'QLN', name: 'Quillon Tech' }, { sym: 'ORB', name: 'Orbital Health' }, { sym: 'GFG', name: 'Greenfield Grocers' },
  { sym: 'TDE', name: 'Tidewater Energy' }, { sym: 'NGR', name: 'Northgate Rail' }, { sym: 'BWU', name: 'Brightwater Utilities' },
  // Waiting to list, in this order, as companies go bust.
  { sym: 'LMN', name: 'Lumen Games' }, { sym: 'KST', name: 'Kestrel Motors' }, { sym: 'SAF', name: 'Saffron Foods' },
  { sym: 'VTC', name: 'Vantage Telecom' }, { sym: 'CPL', name: 'Copperline Mining' }, { sym: 'NMB', name: 'Nimbus Cloud' },
];
export const INDEX = { sym: 'MKT', name: 'Market Index Fund' };
export const CRASH_ODDS = Number(globalThis.process?.env?.BA_CRASH) || 1 / 12; // a year
const PULL = 0.6; // how much of a price's stray from fair value is left after a year
const HISTORY = 12; // years of prices kept for the charts

// A normal-ish random number (mean 0, spread 1).
const wiggle = () => {
  let t = 0;
  for (let i = 0; i < 12; i++) t += Math.random();
  return t - 6;
};
const cents = (n) => Math.round(n * 100) / 100;
const priceOf = (co) => Math.max(1, Math.round(co.fair * Math.exp(co.stray)));

function listCompany(s, sym, type) {
  const info = COMPANIES.find((c) => c.sym === sym);
  const t = COMPANY_TYPES[type];
  const fair = 20 + Math.floor(Math.random() * 41); // $20–60 a share
  const co = { sym, name: info.name, type, fair, stray: t.wobble * wiggle() * 0.5, shares: 0, history: [] };
  co.shares = t.size / priceOf(co); // so the company starts at its type's share of the market
  s.cos[sym] = co;
  s.prices[sym] = priceOf(co);
  s.moves[sym] = 0;
  co.history.push(s.prices[sym]);
  setDividend(s, co);
  return co;
}

function setDividend(s, co) {
  co.dividend = cents(co.fair * COMPANY_TYPES[co.type].dividend);
  for (const p of s.players) if (p.stocks[co.sym]) p.stocks[co.sym].div = co.dividend;
}

const listed = (s) => Object.values(s.cos);
const capOf = (s, co) => s.prices[co.sym] * co.shares;

// The index: a dollar in it is spread over every company by size, and it pays out their dividends.
function setIndex(s, level) {
  const cos = listed(s);
  const cap = sumOf(cos, (co) => capOf(s, co));
  const was = s.prices[INDEX.sym];
  s.index = level;
  s.prices[INDEX.sym] = Math.max(1, Math.round(level));
  s.moves[INDEX.sym] = was == null ? 0 : s.prices[INDEX.sym] - was;
  s.indexDividend = cents((level * sumOf(cos, (co) => co.dividend * co.shares)) / cap);
  for (const p of s.players) if (p.stocks[INDEX.sym]) p.stocks[INDEX.sym].div = s.indexDividend;
  (s.indexHistory ||= []).push(s.prices[INDEX.sym]);
  if (s.indexHistory.length > HISTORY) s.indexHistory.shift();
}

export function startMarket(s) {
  s.cos = {};
  s.prices = {};
  s.moves = {};
  s.listed = 0;
  const types = shuffle([...START_TYPES]);
  types.forEach((type, i) => listCompany(s, COMPANIES[i].sym, type));
  s.listed = types.length;
  setIndex(s, 100);
}

// A year on the market (the start of every round). Exported, with startMarket, for the balance script.
export function marketYear(s) {
  const crash = Math.random() < CRASH_ODDS;
  const depth = 0.25 + Math.random() * 0.25;
  if (crash) note(s, '📉 The stock market crashes! Prices tumble, the speculative ones worst.');
  const before = sumOf(listed(s), (co) => capOf(s, co));
  let after = 0;
  const bust = [];
  for (const co of listed(s)) {
    const t = COMPANY_TYPES[co.type];
    const was = s.prices[co.sym];
    co.fair *= Math.exp(t.growth - t.drift ** 2 / 2 + t.drift * wiggle());
    co.stray = PULL * co.stray + t.wobble * wiggle() - (crash ? t.beta * depth : 0);
    if (Math.random() < t.bust * (crash ? 3 : 1)) {
      bust.push(co);
      continue;
    }
    if (t.matures && Math.random() < t.matures) {
      co.type = 'steady';
      note(s, `${co.name} (${co.sym}) has grown up: it's a steady grower now.`);
    }
    s.prices[co.sym] = priceOf(co);
    s.moves[co.sym] = s.prices[co.sym] - was;
    co.history.push(s.prices[co.sym]);
    if (co.history.length > HISTORY) co.history.shift();
    setDividend(s, co);
    after += capOf(s, co);
  }
  for (const co of bust) goBust(s, co);
  setIndex(s, s.index * (after / before));
  s.crash = crash ? s.round : s.crash;
}

// A company goes under: its shares are worthless, and the next company lists in its place.
function goBust(s, co) {
  const losers = s.players.filter((p) => p.stocks[co.sym]);
  for (const p of losers) delete p.stocks[co.sym];
  delete s.cos[co.sym];
  delete s.prices[co.sym];
  delete s.moves[co.sym];
  note(s, `💀 ${co.name} (${co.sym}) goes bust: its shares are worth nothing.${losers.length ? ` ${losers.map((p) => p.name).join(' and ')} lose${losers.length > 1 ? '' : 's'} everything in it.` : ''}`);
  const next = COMPANIES[s.listed % COMPANIES.length];
  s.listed += 1;
  if (s.cos[next.sym]) return; // (every name in use: the market just shrinks)
  const fresh = listCompany(s, next.sym, pick(NEW_TYPES));
  note(s, `🔔 ${fresh.name} (${fresh.sym}) lists on the market at ${money(s.prices[fresh.sym])}: ${COMPANY_TYPES[fresh.type].name.toLowerCase()}.`);
}

// Company news: its fair value jumps or drops, and the price with it.
function companyNews(s, c) {
  const cos = listed(s);
  const co = pick(cos);
  const t = COMPANY_TYPES[co.type];
  const by = c.good ? (co.type === 'spec' ? 0.5 : 0.2) : co.type === 'spec' ? -0.4 : -0.15;
  const was = s.prices[co.sym];
  const before = sumOf(cos, (x) => capOf(s, x));
  co.fair *= 1 + by;
  s.prices[co.sym] = priceOf(co);
  s.moves[co.sym] = (s.moves[co.sym] || 0) + s.prices[co.sym] - was;
  co.history[co.history.length - 1] = s.prices[co.sym];
  setDividend(s, co);
  s.indexHistory.pop();
  setIndex(s, s.index * (sumOf(cos, (x) => capOf(s, x)) / before));
  const title = c.good ? pick(GOOD_NEWS) : pick(BAD_NEWS);
  s.card = { ...c, sym: co.sym, name: co.name, title, was, price: s.prices[co.sym], typeName: t.name };
  note(s, `📰 ${co.name} (${co.sym}): ${title.toLowerCase()}. Shares ${c.good ? 'jump' : 'drop'} from ${money(was)} to ${money(s.prices[co.sym])}.`);
}
const GOOD_NEWS = ['Record profits', 'Wins a huge contract', 'A breakthrough product', 'Takes over a rival'];
const BAD_NEWS = ['Profit warning', 'Loses its biggest customer', 'A product recall', 'The boss quits in a scandal'];

// What a share of `sym` is and pays.
export const isIndex = (sym) => sym === INDEX.sym;
export const stockName = (s, sym) => (isIndex(sym) ? INDEX.name : s.cos[sym]?.name);

// ---------- deals ----------

// Tuning: scales the monthly cash flow of every property and business deal (the game's main pace setting).
export const DEAL_CF_SCALE = Number(globalThis.process?.env?.BA_CF_SCALE) || 0.65;
// Deal returns (a year's cash flow over the down payment) are pulled halfway towards a typical 88%, so the luck of the
// draw decides less: no single card makes a career. Deals with no income (land, a startup) or a loss are left alone.
const TYPICAL_RETURN = 0.88;
export const RETURN_SPREAD = Number(globalThis.process?.env?.BA_SPREAD ?? 0.5);
const tuneCf = (down, cf) => {
  if (cf <= 0) return cf;
  const ret = TYPICAL_RETURN + ((cf * 12) / down - TYPICAL_RETURN) * RETURN_SPREAD;
  return Math.round((((down * ret) / 12) * DEAL_CF_SCALE) / 10) * 10;
};
// Small deals are those up to $10,000 down; everything bigger is a large deal.
export const SMALL_MAX_DOWN = 10000;
export const sizeOf = (d) => (d.down <= SMALL_MAX_DOWN ? 'small' : 'large');
const prop = (type, title, price, down, cf, extra = {}) => ({ kind: 'deal', type, title, price, down, cf: tuneCf(down, cf), ...extra });

const DEALS = [
  prop('house', '2-bed house, needs paint', 45000, 3000, 220, { text: 'The owner moved abroad and wants it gone.' }),
  prop('house', '2-bed house near the college', 50000, 5000, 320, { text: 'Students rent by the room.' }),
  prop('house', '3-bed house, foreclosure', 60000, 4000, 400, { text: 'The bank just wants it off the books.' }),
  prop('house', '3-bed house in the suburbs', 70000, 5000, 250),
  prop('house', '2-bed house on a busy road', 42000, 2000, 110),
  prop('condo', '1-bed condo downtown', 35000, 3000, 180),
  prop('condo', '2-bed condo with a view', 48000, 4000, 290),
  prop('condo', 'Studio condo, retiring owner', 28000, 2000, 140),
  prop('land', '10 acres of farmland', 5000, 5000, 0, { acres: 10, text: 'No income, but the town is growing this way.' }),
  prop('business', 'Snack vending route', 4000, 4000, 250, { biz: 'vending', text: '12 machines in office lobbies.' }),
  prop('business', 'Coffee cart at the station', 5000, 5000, 320, { biz: 'cart' }),
  prop('business', 'A friend’s startup', 2000, 2000, 0, { biz: 'startup', text: 'A small stake. Pays nothing now. Maybe one day…' }),
  prop('plex', 'Duplex, both sides rented', 80000, 8000, 430, { units: 2 }),
  prop('plex', 'Duplex by the hospital', 90000, 10000, 580, { units: 2 }),
  prop('plex', '4-plex, long-term tenants', 140000, 14000, 1080, { units: 4 }),
  prop('plex', '4-plex, needs a new roof', 120000, 10000, 650, { units: 4 }),
  prop('plex', '4-plex near the university', 160000, 20000, 1480, { units: 4 }),
  prop('plex', '8-plex, well run', 250000, 30000, 2520, { units: 8 }),
  prop('plex', '8-plex in a rough area', 220000, 22000, 1620, { units: 8 }),
  prop('apartment', '16-unit apartment block', 500000, 60000, 5040, { units: 16 }),
  prop('apartment', '24-unit apartment complex', 720000, 80000, 7200, { units: 24 }),
  prop('house', '4-bed house with a granny flat', 120000, 12000, 760),
  prop('house', 'Big house, owner desperate', 100000, 8000, 540),
  prop('mall', 'Small strip mall, 6 shops', 220000, 40000, 2700),
  prop('business', 'Laundromat', 120000, 25000, 2160, { biz: 'laundromat' }),
  prop('business', 'Self-service car wash', 150000, 30000, 2880, { biz: 'carwash' }),
  prop('business', 'Sandwich shop franchise', 100000, 20000, 1620, { biz: 'franchise' }),
  prop('business', 'Self-storage units', 200000, 35000, 3600, { biz: 'storage' }),
  prop('business', 'Bed & breakfast', 300000, 40000, -360, { biz: 'bnb', text: 'Charming. Loses money every month.' }),
  prop('land', '40 acres on the edge of town', 30000, 30000, 0, { acres: 40 }),
  prop('land', '20 acres by the new highway', 15000, 15000, 0, { acres: 20 }),
  prop('plex', 'Duplex, owner moving away', 70000, 6000, 290, { units: 2 }),
  prop('plex', '4-plex, sold as is', 110000, 8000, 540, { units: 4 }),
  prop('business', 'Car wash, second site', 160000, 35000, 3240, { biz: 'carwash' }),
  prop('business', 'Laundromat with dry cleaning', 140000, 28000, 2430, { biz: 'laundromat' }),
  prop('business', 'Food truck', 9000, 9000, 700, { biz: 'cart', text: 'Lunchtime queues round the block.' }),
  prop('business', 'Window-cleaning round', 3000, 3000, 210, { biz: 'vending' }),
];

// ---------- the deck ----------

const many = (n, card) => Array.from({ length: n }, () => card);
const sell = (target, title, price, extra = {}) => ({ kind: 'sell', target, title, price, ...extra });
const perUnit = (target, title, unit) => ({ kind: 'sell', target, title, unit });
// Houses and condos come in all sizes, so their buyers offer a share above (or below) what the owner paid for it.
const relative = (target, title, pct, extra = {}) => ({ kind: 'sell', target, title, pct, ...extra });

// Tuning: how many opportunity cards are in the deck.
export const OPPORTUNITIES = Number(globalThis.process?.env?.BA_OPPS) || 55;
export const SPLURGE_CARDS = Number(globalThis.process?.env?.BA_SPLURGES) || 10;

// Cards you keep in your hand.
const KEEP = [
  ...many(OPPORTUNITIES, { kind: 'opportunity' }),
  relative('house', 'A relocating doctor wants a house', 0.2, { text: 'Any house, cash offer.' }),
  relative('house', 'Young family looking for a starter home', 0.1),
  relative('house', 'Bidding war in the suburbs', 0.45),
  relative('house', 'Buyer from out of town', 0.3),
  relative('condo', 'Downtown condos in demand', 0.3),
  relative('condo', 'Retiree looking for a condo', 0.1),
  perUnit('plex', 'Investor buying small plexes', 35000),
  perUnit('plex', 'Hot rental market: plexes wanted', 45000),
  perUnit('plex', 'Lowball buyer for plexes', 25000),
  perUnit('apartment', 'Pension fund buying apartment blocks', 40000),
  perUnit('apartment', 'REIT buying apartments', 32000),
  perUnit('land', 'Developer buying land by the acre', 1500),
  perUnit('land', 'Highway approved: land prices soar', 2500),
  sell('business', 'Chain wants a car wash', 320000, { biz: 'carwash' }),
  sell('business', 'Laundromat buyer', 260000, { biz: 'laundromat' }),
  sell('business', 'Franchisor buys back shops', 210000, { biz: 'franchise' }),
  sell('business', 'Storage company expanding', 420000, { biz: 'storage' }),
  sell('business', 'Hotel group wants a B&B', 360000, { biz: 'bnb' }),
  sell('business', 'Vending company buying routes', 12000, { biz: 'vending' }),
  sell('business', 'Street-food group buying carts', 25000, { biz: 'cart' }),
  sell('business', 'Startup acquired!', 30000, { biz: 'startup', text: 'Your friend’s startup is bought by a tech giant.' }),
  sell('mall', 'Retail investor wants a strip mall', 450000),
  ...many(4, { kind: 'casino' }),
  ...many(3, { kind: 'charity' }),
  ...many(3, { kind: 'negotiate' }),
  ...many(CONSULT_CARDS, { kind: 'consult' }),
  ...many(3, { kind: 'transfer' }),
  ...many(Number(globalThis.process?.env?.BA_MARKET) || 10, { kind: 'market' }),
];

// Cards that happen at once.
const NOW = [
  ...many(SPLURGE_CARDS, { kind: 'splurge' }),
  // Company news: a company picked when it's drawn.
  { kind: 'news', good: true }, { kind: 'news', good: true }, { kind: 'news', good: false }, { kind: 'news', good: false },
  { kind: 'boost', title: 'Rents rise across town', types: ['plex', 'apartment'], perUnit: 25, text: 'Every plex and apartment unit earns $25 more a month.' },
  { kind: 'boost', title: 'Small-business boom', bizes: ['vending', 'cart', 'franchise', 'laundromat', 'carwash'], cf: 150, text: 'Every vending route, cart, sandwich shop, laundromat and car wash earns $150 more a month.' },
  { kind: 'expense', title: 'Burst pipe in your rental', types: ['house', 'condo', 'plex', 'apartment'], amount: 1500, text: 'If you own rental property, pay $1,500.' },
  { kind: 'expense', title: 'Tenant skips town owing rent', types: ['house', 'condo', 'plex', 'apartment'], amount: 900, text: 'If you own rental property, pay $900.' },
  // Rates and shocks hit everyone exposed, not just the player who drew them.
  { kind: 'rate', title: 'Interest rates rise', by: 0.03, text: 'The bank rate goes up 3 points: bank loans and mortgages cost more from now on.' },
  { kind: 'rate', title: 'Interest rates rise', by: 0.03, text: 'The bank rate goes up 3 points: bank loans and mortgages cost more from now on.' },
  { kind: 'rate', title: 'Inflation scare: rates jump', by: 0.05, text: 'The bank rate goes up 5 points: bank loans and mortgages cost more from now on.' },
  { kind: 'rate', title: 'Interest rates fall', by: -0.03, text: 'The bank rate comes down 3 points: bank loans and mortgages get cheaper.' },
  { kind: 'rate', title: 'Interest rates fall', by: -0.03, text: 'The bank rate comes down 3 points: bank loans and mortgages get cheaper.' },
  { kind: 'shock', title: 'Tenants leave across town', types: ['house', 'condo', 'plex', 'apartment'], months: 6, text: 'Every rental stands empty: owners cover six months of its rent.' },
  { kind: 'shock', title: 'Recession hits small businesses', types: ['business', 'mall'], months: 6, text: 'Every business owner covers six months of its profit.' },
  ...many(3, { kind: 'baby' }),
  ...many(2, { kind: 'laidoff' }),
];

export const DECK = [...KEEP, ...NOW];
export const isKeeper = (c) => ['opportunity', 'market', 'sell', 'casino', 'charity', 'negotiate', 'consult', 'transfer'].includes(c.kind);
export const NEGOTIATE_OFF = 0.25;
// Balance transfer: the credit cards cost nothing for a few paydays. The fee is added to the balance.
export const TRANSFER_PAYDAYS = 3;
export const TRANSFER_FEE = 0.03;
export const transferFee = (card) => Math.round((card.balance * TRANSFER_FEE) / 10) * 10;
// What a debt costs this payday: nothing while a balance transfer's interest-free period lasts.
export const due = (d) => (d.free ? 0 : d.payment);

// Splurges grow with your lifestyle. Each has three versions, picked by your total monthly income (salary plus
// passive) when it happens: under $3,000, under $8,000, and above. Getting richer, even passively, moves you up a tier.
// [title, amount, { perChild, down (offers finance), text }]
export const TIERS = [
  { name: 'Getting by', below: 3000 },
  { name: 'Comfortable', below: 8000 },
  { name: 'High life', below: Infinity },
];
export const tierOf = (p) => TIERS.findIndex((t) => income(p) < t.below);
const splurge = (...tiers) => ({ tiers: tiers.map(([title, amount, extra = {}]) => ({ title, amount, ...extra })) });
const kidsOnly = 'Only if you have children.';

const SPLURGES = [
  splurge(['Steak dinner for two', 250], ['Tasting menu with friends', 600], ['Private chef for a dinner party', 2500]),
  splurge(['Wireless earbuds', 300], ['New phone, top of the range', 1200], ['Home cinema room', 5000, { down: 1000 }]),
  splurge(['A weekend away', 800], ['A week in the sun', 3000, { down: 500 }], ['Mediterranean cruise', 9000, { down: 1500 }]),
  splurge(['New tyres', 900], ['Car repairs, out of warranty', 1500], ['Custom wheels for the sports car', 3000]),
  splurge(['New trainers and a jacket', 350], ['Designer jacket', 800], ['A watch you saw in a magazine', 6000, { down: 1000 }]),
  splurge(['Gym membership, paid up front', 450], ['Road bike', 2000, { down: 200 }], ['Personal trainer for a year', 3000]),
  splurge(['New sofa', 1800, { down: 100 }], ['Kitchen makeover', 6000, { down: 600 }], ['Swimming pool', 15000, { down: 2000 }]),
  splurge(['Second-hand guitar', 400], ['Golf clubs and a club membership', 2000], ['A sailboat', 15000, { down: 2000 }]),
  splurge(['Wedding gift and a new outfit', 400], ['Destination wedding, as a guest', 1800], ['Your 40th: a party to remember', 4000]),
  splurge(['Concert tickets', 250], ['Festival weekend, VIP', 900], ['Courtside seats for the season', 4000]),
  splurge(['Online shopping spree', 700], ['Online shopping spree', 1200], ['Online shopping spree', 3500]),
  splurge(['Big-screen TV', 1500, { down: 100 }], ['Jet ski', 8000, { down: 800 }], ['Luxury SUV', 20000, { down: 3000 }]),
  splurge(['The dentist', 700], ['A crown at the dentist', 1200], ['Cosmetic veneers', 5000, { down: 1000 }]),
  splurge(['Parking fines', 300], ['Speeding fine and a solicitor', 1000], ['New kitchen for the holiday cottage', 7000, { down: 1000 }]),
  splurge(['Kid’s birthday party', 100, { perChild: 150 }], ['Kid’s birthday party', 300, { perChild: 500 }], ['Kid’s birthday party, magician and bouncy castle', 1000, { perChild: 2000 }]),
  splurge(['School trip', 0, { perChild: 300, text: kidsOnly }], ['School ski trip', 0, { perChild: 1200, text: kidsOnly }], ['Private school fees, one term', 0, { perChild: 7000, text: kidsOnly }]),
  splurge(['Braces for the kids', 0, { perChild: 1500, text: kidsOnly }], ['Invisible braces for the kids', 0, { perChild: 3500, text: kidsOnly }], ['A pony for the kids', 0, { perChild: 6000, text: kidsOnly }]),
  { status: 'Keeping up with the neighbours', text: 'They’ve got one. Now you need one.' },
  { status: 'Midlife crisis', text: 'You’ve earned it. Haven’t you?' },
  { status: 'Your boss has one', text: 'It would look bad not to.' },
  { status: 'Seen it on social media', text: 'Everyone seems to have one.' },
  { status: 'School-gate rivalry', text: 'The other parents are watching.' },
  { status: 'Treat yourself', text: 'You work hard. You deserve nice things.' },
  { status: 'Class reunion coming up', text: 'You can’t turn up looking like you did at school.' },
  { status: 'Salesman’s special offer', text: 'This week only. Apparently.' },
];

// ---------- status symbols ----------
// There is one of each. A status splurge makes you buy one: someone else's if any symbol of your splurge tier or below
// is owned by another player (you're their way out), otherwise a new one of your tier from the bank. You hold at most
// one per tier; if you have one in every tier you can, you pay a month's upkeep showing them off instead. Used ones are
// 20% cheaper each time they're sold, but upkeep is 25% higher. After RESALES resales it's worn out: the next buyer
// gets a new one from the bank, the owner gets nothing, and that turn only they may pay a year of its upkeep to get rid
// of it. Otherwise it's theirs for good.
export const SYMBOLS = [
  { key: 'motorbike', name: 'Motorbike', icon: '🏍️', tier: 0, price: 3000, upkeep: 80 },
  { key: 'hatchback', name: 'Souped-up hatchback', icon: '🚗', tier: 0, price: 5000, upkeep: 120 },
  { key: 'hottub', name: 'Hot tub and garden room', icon: '🛁', tier: 1, price: 8000, upkeep: 180 },
  { key: 'sportscar', name: 'Sports car', icon: '🏎️', tier: 1, price: 15000, upkeep: 300 },
  { key: 'yacht', name: 'Yacht', icon: '🛥️', tier: 2, price: 30000, upkeep: 500 },
  { key: 'villa', name: 'Holiday villa', icon: '🏝️', tier: 2, price: 45000, upkeep: 700 },
];
export const RESALES = 2;
const SCRAP_MONTHS = 12;
const symbolInfo = (key) => SYMBOLS.find((y) => y.key === key);
export const usedPrice = (key, sales) => Math.round((symbolInfo(key).price * 0.8 ** sales) / 100) * 100;
export const usedUpkeep = (key, sales) => Math.round((symbolInfo(key).upkeep * 1.25 ** sales) / 10) * 10;

// The card for a status splurge: which symbol, from whom, at what price.
function statusCard(s, p, theme) {
  const tier = tierOf(p);
  const base = { kind: 'status', title: theme.status, text: theme.text, tier, tierName: TIERS[tier].name };
  // Take someone else's first (the most expensive of those), else a new one (your tier if you can, picked at random).
  const held = new Set(p.toys.filter((t) => !t.wreck).map((t) => symbolInfo(t.key).tier));
  const free = SYMBOLS.filter((y) => y.tier <= tier && !held.has(y.tier));
  const owned = free.filter((y) => s.symbols[y.key].owner).sort((x, z) => z.tier - x.tier || z.price - x.price);
  const fresh = shuffle(free.filter((y) => !s.symbols[y.key].owner)).sort((x, z) => z.tier - x.tier);
  const options = [...owned, ...fresh];
  if (!options.length) {
    const cost = p.toys.filter((t) => !t.wreck).reduce((t, x) => t + x.upkeep, 0);
    return { ...base, showOff: true, cost };
  }
  const y = options[0];
  const st = s.symbols[y.key];
  const seller = st.owner && st.sales < RESALES ? st.owner : null;
  const sales = seller ? st.sales + 1 : 0;
  const cost = usedPrice(y.key, sales);
  const down = Math.round(cost / 10 / 100) * 100;
  return {
    ...base,
    symbol: y.key,
    name: y.name,
    icon: y.icon,
    seller,
    retires: st.owner && !seller ? st.owner : null, // worn out: the old owner keeps it unless they get rid of it
    sales,
    cost,
    upkeep: usedUpkeep(y.key, sales),
    finance: financeOffer(p, down, cost - down, `${y.name} loan`),
  };
}

// The buyer has paid: hand the symbol over.
function transferSymbol(s, p, c) {
  if (c.seller) {
    // Like a mortgage, any loan on it is paid off from the sale; if it's worth less than the loan, the seller tops up.
    const seller = s.players.find((q) => q.id === c.seller);
    const toy = seller.toys.find((t) => t.key === c.symbol && !t.wreck);
    seller.toys = seller.toys.filter((t) => t !== toy);
    const loan = seller.debts.find((d) => d.id === toy.loan);
    seller.debts = seller.debts.filter((d) => d !== loan);
    const net = c.cost - (loan?.balance || 0);
    note(s, `${seller.name} sells the ${c.name.toLowerCase()} to ${p.name} for ${money(c.cost)}${loan ? `, clears the ${money(loan.balance)} loan on it` : ''} and is rid of its upkeep.`);
    if (net >= 0) seller.cash += net;
    else payOrCharge(s, seller, -net);
  }
  if (c.retires) {
    const old = s.players.find((q) => q.id === c.retires);
    const toy = old.toys.find((t) => t.key === c.symbol && !t.wreck);
    toy.wreck = true;
    s.scrap = { id: old.id, symbol: c.symbol, name: c.name, cost: toy.upkeep * SCRAP_MONTHS };
    note(s, `${old.name}’s ${c.name.toLowerCase()} is worn out: nobody will buy it. ${old.name} can pay ${money(s.scrap.cost)} to get rid of it now, or keep paying ${money(toy.upkeep)} a month.`);
  }
  p.toys.push({ key: c.symbol, name: c.name, icon: c.icon, upkeep: c.upkeep, loan: c.loanId });
  s.symbols[c.symbol] = { owner: p.id, sales: c.sales };
}

// A player leaving the game (bankrupt or broken away) takes their symbols with them; new ones go on sale.
function dropSymbols(s, p) {
  for (const t of p.toys) if (!t.wreck && s.symbols[t.key].owner === p.id) s.symbols[t.key] = { owner: null, sales: 0 };
  p.toys = [];
}

const monthly = (balance, rate) => Math.max(10, Math.round((balance * rate) / 10) * 10);

// Finance is a repayment loan: a low rate over a fixed term that grows with the loan, so most of each payment pays off
// the balance and after the last one it's gone. Credit cards are the opposite: an interest-only minimum payment at a
// much higher rate, which never ends until you repay the balance yourself.
// The lender says no to finance if your debt payments, the new one included, would be more than half your income.
export const FINANCE_TERMS = [
  { upTo: 1000, term: 6 },
  { upTo: 5000, term: 12 },
  { upTo: 15000, term: 24 },
  { upTo: 40000, term: 36 },
  { upTo: Infinity, term: 60 },
];
export const DEBT_LIMIT = 0.5;
export const FINANCE_RATE = 0.005; // a payday (about 6% a year)
export const CARD_RATE = Number(globalThis.process?.env?.BA_CARD_RATE) || 0.03; // a month, interest only: more than savings earn, so clearing the cards beats saving
// The fixed payment that clears `balance` in `n` paydays at `rate`, rounded up to $10.
export const annuity = (balance, rate, n) => Math.ceil((balance * rate) / (1 - (1 + rate) ** -n) / 10) * 10;
// The bank rate is variable: rate cards move it between RATE_MIN and RATE_MAX. Cheap money makes borrowing to buy
// pay; when rates jump, everyone carrying a big bank loan is squeezed. (Finance loans and cards are fixed-rate.)
export const BANK_RATE = Number(globalThis.process?.env?.BA_BANK_RATE) || 0.07; // where it starts, a payday
export const RATE_MIN = 0.03;
export const RATE_MAX = 0.15;
const rateOf = (p) => p.bankRate ?? BANK_RATE;
export const bankInterest = (loan, rate = BANK_RATE) => Math.round(loan * rate);
export const debtPayments = (p) => sumOf(p.debts, due) + bankInterest(p.loan, rateOf(p));
function financeOffer(p, down, balance, name) {
  const { term } = FINANCE_TERMS.find((t) => balance <= t.upTo);
  const payment = annuity(balance, FINANCE_RATE, term);
  const offer = { down, balance, payment, term, name };
  const share = (debtPayments(p) + payment) / Math.max(1, income(p));
  if (share > DEBT_LIMIT) offer.declined = `Your debt payments would be ${Math.round(share * 100)}% of your income. Lenders stop at ${DEBT_LIMIT * 100}%.`;
  return offer;
}

// One payday's worth of finance loans: the payment covers the interest and the rest comes off the balance.
function amortize(s, p) {
  for (const d of [...p.debts]) {
    if (!d.left) continue;
    d.balance = Math.max(0, d.balance - (d.payment - Math.round(d.balance * d.rate)));
    d.left -= 1;
    if (d.left <= 0 || d.balance <= 0) {
      p.debts = p.debts.filter((x) => x !== d);
      note(s, `${p.name}’s ${d.name.toLowerCase()} is paid off: ${money(d.payment)} a month less.`);
    }
  }
}
function splurgeCard(theme, p) {
  const tier = tierOf(p);
  const v = theme.tiers[tier];
  const c = { kind: 'splurge', title: v.title, amount: v.amount, perChild: v.perChild, text: v.text, tier, tierName: TIERS[tier].name };
  c.cost = c.amount + (c.perChild || 0) * kidsAtHome(p);
  if (v.down != null) c.finance = financeOffer(p, v.down, c.cost - v.down, `${v.title} loan`);
  return c;
}

// Discipline: money in the savings fund gives you a roll to resist a splurge; cash in hand doesn't count, because saving
// is a conscious choice. Half a month of expenses: 5+. A month: 4+. Two: 3+. Three: 2+.
export const DISCIPLINE = [
  { months: 3, need: 2 },
  { months: 2, need: 3 },
  { months: 1, need: 4 },
  { months: 0.5, need: 5 },
];
export const reserve = (p) => (p.fund || 0) * FUND_UNIT;
export const disciplineNeed = (p) => DISCIPLINE.find((d) => reserve(p) >= d.months * expenses(p))?.need ?? null;

// Short of cash, the savings fund is cashed in first (in $1,000s): it's what it's for.
function drawFund(s, p, amount) {
  if (p.cash >= amount || !p.fund) return;
  const units = Math.min(p.fund, Math.ceil((amount - p.cash) / FUND_UNIT));
  p.fund -= units;
  p.cash += units * FUND_UNIT;
  note(s, `${p.name} cashes in ${money(units * FUND_UNIT)} of savings.`);
}

// Splurges you can't cover in cash go on the credit cards: interest only on what you add, until you pay it off.
function payOrCharge(s, p, amount) {
  if (amount <= 0) return;
  drawFund(s, p, amount);
  const fromCash = Math.min(amount, Math.max(0, p.cash));
  p.cash -= fromCash;
  const short = amount - fromCash;
  if (!short) return;
  let card = p.debts.find((d) => d.id === 'card');
  if (!card) p.debts.push((card = { id: 'card', name: 'Credit cards', balance: 0, payment: 0 }));
  card.balance += short;
  card.payment += monthly(short, CARD_RATE);
  note(s, `${p.name} puts ${money(short)} on the credit cards (now ${money(card.balance)}, ${money(card.payment)} a month).`);
}

// ---------- money ----------

const sumOf = (a, f) => a.reduce((t, x) => t + f(x), 0);
// The savings fund: the slow, safe road. Put cash in (in $1,000s) whenever you like; each $1,000 pays a fixed income
// that counts as passive income, and comes back out at $1,000 whenever you need it. No luck involved.
export const FUND_UNIT = 1000;
export const FUND_YIELD = Number(globalThis.process?.env?.BA_FUND_YIELD) || 20; // a month, per $1,000 (2%, less than the credit card rate)
export const fundIncome = (p) => (p.fund || 0) * FUND_YIELD;
export const passive = (p) => sumOf(p.assets, (a) => a.cf) + Math.round(sumOf(Object.values(p.stocks), (h) => h.qty * (h.div || 0))) + fundIncome(p);
export const income = (p) => p.salary + passive(p);
export const upkeep = (p) => sumOf(p.toys, (t) => t.upkeep);
// Children cost money until they're grown (see GROWN_AGE).
export const kidsAtHome = (p) => (p.grown ? 0 : p.kids);
export const expenses = (p) => p.tax + p.other + kidsAtHome(p) * p.perChild + sumOf(p.debts, due) + bankInterest(p.loan, rateOf(p)) + upkeep(p);
export const payday = (p) => income(p) - expenses(p);
const pctOf = (r) => `${Math.round(r * 100)}%`;
// Still taking turns. (In a "Richest at" game retired players play on, so they're never `free`, only `retiredAt`.)
const active = (p) => !p.out && !p.free;

// Net worth, marked to market (see the top of the file). Status symbols count for nothing: they're only ever sold when
// someone has to buy one. Their finance loans still count against you.
export function worth(s, p) {
  const savings = (p.fund || 0) * FUND_UNIT;
  const shares = sumOf(Object.entries(p.stocks), ([sym, h]) => h.qty * (s.prices[sym] || 0));
  const property = sumOf(p.assets, (a) => a.price);
  const home = p.home || 0;
  const owed = sumOf(p.assets, (a) => a.mortgage) + sumOf(p.debts, (d) => d.balance) + p.loan;
  return { cash: p.cash, savings, shares, property, home, owed, net: p.cash + savings + shares + property + home - owed };
}
export const netWorth = (s, p) => worth(s, p).net;
const article = (w) => (/^[aeiou]/i.test(w) ? 'an' : 'a');

function note(s, text) {
  s.log.push(text);
  if (s.log.length > 80) s.log.shift();
}

// Decks are arrays of cards; the top is the end. An empty deck is reshuffled from the full set.
const FULL = { deck: DECK, small: DEALS.filter((d) => sizeOf(d) === 'small'), large: DEALS.filter((d) => sizeOf(d) === 'large'), splurges: SPLURGES };
// Whether a drawn card goes into this player's hand. A consulting card is for retirees: a worker who draws one can't
// take the work (they have a job), and it's gone.
const keeps = (p, c) => isKeeper(c) && (c.kind !== 'consult' || !!p.retiredAt);

function draw(s, deck) {
  if (!s.decks[deck].length) s.decks[deck] = shuffle(FULL[deck].map((c) => structuredClone(c)));
  const c = s.decks[deck].pop();
  return deck === 'splurges' ? c : { ...c, id: ++s.seq };
}

// A debt's monthly payment once its balance is paid down: a finance loan keeps its term and the payment is worked out
// again; anything else shrinks in proportion to the balance.
export const paymentAfter = (d, balance) =>
  balance <= 0 ? 0 : d.left ? annuity(balance, d.rate, d.left) : Math.max(10, Math.round((d.payment * balance) / d.balance / 10) * 10);

// The most a player can borrow now: their payday must stay at $0 or more.
export const maxLoan = (p) => Math.max(0, Math.floor(payday(p) / bankInterest(1000, rateOf(p))) * 1000);

// Sell every property and business to the bank at half its down payment. Returns the cash raised.
function liquidate(s, p) {
  let raised = 0;
  for (const a of p.assets) raised += Math.floor(a.down / 2);
  if (p.assets.length) note(s, `${p.name} has to sell everything to the bank for ${money(raised)}.`);
  p.assets = [];
  p.cash += raised;
  return raised;
}

// Pay `amount`. Short of cash, savings go first, then the bank lends what it can; then shares are sold (as many as it
// takes); then property and businesses go at half their down payment; then bankruptcy.
function pay(s, p, amount) {
  if (amount <= 0) return true;
  drawFund(s, p, amount);
  for (let attempt = 0; attempt < 3; attempt++) {
    if (p.cash >= amount) {
      p.cash -= amount;
      return true;
    }
    const need = Math.ceil((amount - p.cash) / 1000) * 1000;
    if (need <= maxLoan(p)) {
      p.loan += need;
      p.cash += need;
      note(s, `${p.name} borrows ${money(need)} from the bank.`);
      p.cash -= amount;
      return true;
    }
    if (attempt === 0 && Object.keys(p.stocks).length) {
      for (const [sym, h] of Object.entries(p.stocks)) {
        const short = amount - p.cash;
        if (short <= 0) break;
        sellShares(s, p, sym, Math.min(h.qty, Math.ceil(short / (s.prices[sym] * (1 - TRADE_FEE)))));
      }
    } else if (attempt <= 1) liquidate(s, p);
  }
  bankrupt(s, p);
  return false;
}

// Bankrupt: everything goes (cash, property, shares, savings, status symbols, debts) and you start over in a new job,
// a long way behind. You keep your children and your hand of cards.
function bankrupt(s, p) {
  if (s.scrap?.id === p.id) s.scrap = null;
  dropSymbols(s, p);
  p.assets = [];
  p.stocks = {};
  p.fund = 0;
  p.charity = 0;
  p.skip = 0;
  p.restarts = (p.restarts || 0) + 1;
  p.retiredAt = null; // back to work: they can retire again
  p.pension = false;
  p.grown = ageAt(s.round) >= GROWN_AGE;
  const j = pick(JOBS);
  startJob(p, j);
  note(s, `💥 ${p.name} goes bankrupt and loses everything. Fresh start as ${article(j.job)} ${j.job.toLowerCase()}, with ${money(p.cash)}.`);
}

// A job's salary, costs and debts, and their savings.
function startJob(p, j) {
  Object.assign(p, { job: j.job, salary: j.salary, tax: j.tax, other: j.other, perChild: j.perChild, loan: 0 });
  p.home = j.debts.home[0]; // the home the mortgage bought, worth what was borrowed for it
  p.debts = Object.entries(j.debts).map(([id, [balance, payment]]) => ({ id, name: DEBT_NAMES[id], balance, payment }));
  p.cash = j.savings; // the first payday comes at the start of their first turn
}

// ---------- setup ----------

export function setup(players, options = {}) {
  const opts = readOptions(meta.options, options);
  const jobs = shuffle([...JOBS.keys()]);
  const s = {
    goal: opts.end ? 'richest' : 'first',
    rounds: opts.end ? roundsTo(opts.end) : 0,
    round: 1,
    players: players.map((pl, i) => {
      const j = JOBS[jobs[i % jobs.length]];
      const p = {
        id: pl.id,
        name: pl.name,
        bot: !!pl.bot,
        style: pl.bot ? pl.style || pick(BOT_STYLES) : null,
        kids: 0,
        restarts: 0, // times they've gone bankrupt and started over
        fund: 0, // $1,000 units in the savings fund
        bankRate: BANK_RATE, // a copy of the game's bank rate, so expenses() can see it
        cash: 0,
        hand: [],
        assets: [],
        stocks: {},
        toys: [], // status symbols: { key, name, icon, upkeep, wreck? }
        charity: 0, // turns left drawing three and putting one back
        skip: 0,
        free: null, // the order they broke away in (1, 2, …)
        out: false,
      };
      startJob(p, j);
      return p;
    }),
    turn: 0,
    phase: 'draw', // draw → splurge (a decision) → play ⇄ deal (buy or pass) → (next player) draw ; over
    queue: [], // cards drawn this turn still to resolve
    drawn: [], // this turn's draws, for the screen: { id, kind, public? }
    // Face up on the table, each until another card replaces it: the last card that happened (a splurge, a rate change, a
    // sale), and the last deal turned up (passed or bought).
    card: null,
    dealCard: null,
    casino: null, // a casino night in progress: { by, bets, pending }
    scrap: null, // a worn-out status symbol its owner may pay to get rid of: { id, symbol, name, cost }
    dice: null,
    rollId: 0,
    offer: null, // the deal the current player's opportunity cards turned up: { ...deal, size }
    played: false, // the current player has made their one play this turn
    decks: { deck: [], small: [], large: [], splurges: [] },
    // The stock market (see startMarket): companies by symbol, today's prices (the index fund's too), and how each
    // moved at the start of this round.
    cos: {},
    prices: {},
    moves: {},
    market: false, // the current player has played a market card: they may trade for the rest of the turn
    freeTrade: false, // the current player's one share trade this turn without a market card
    traded: [], // stocks a computer player has bought this turn
    symbols: Object.fromEntries(SYMBOLS.map((y) => [y.key, { owner: null, sales: 0 }])),
    bankRate: BANK_RATE,
    seq: 0,
    freed: 0,
    log: [],
    winners: [],
    endReason: null,
  };
  startMarket(s);
  // Everyone starts with three cards to keep (anything else drawn goes back for later).
  for (const p of s.players) {
    const back = [];
    while (p.hand.length < START_HAND) {
      const c = draw(s, 'deck');
      (keeps(p, c) ? p.hand : back).push(c);
    }
    s.decks.deck = shuffle([...s.decks.deck, ...back]);
    note(s, `${p.name} is ${article(p.job)} ${p.job.toLowerCase()}: payday ${money(payday(p))}.`);
  }
  return s;
}

const current = (s) => s.players[s.turn];

// ---------- turns ----------

// The start of every turn: a year passes. Returns false if it bankrupted them.
function collectPayday(s, p) {
  const pd = payday(p);
  if (pd >= 0) {
    p.cash += pd;
    note(s, `${p.name} collects payday: ${money(pd)}.`);
  } else {
    note(s, `${p.name}'s payday is negative: pays ${money(-pd)}.`);
    if (!pay(s, p, -pd)) return false;
  }
  amortize(s, p);
  for (const d of p.debts) {
    if (!d.free) continue;
    d.free -= 1;
    if (!d.free) note(s, `${p.name}’s interest-free period ends: the credit cards cost ${money(d.payment)} a month again.`);
  }
  return true;
}

// Work through this turn's draws: keepers go to the hand, everything else happens now. Stops at a decision.
function resolveQueue(s, p) {
  while (s.queue.length) {
    const c = s.queue.shift();
    if (keeps(p, c)) {
      p.hand.push(c);
      continue;
    }
    if (happen(s, p, c)) return; // waiting for a decision
    if (p.out) break;
  }
  s.phase = 'play';
}

// Something happens. Returns true if the player must decide (a splurge with finance, or a status symbol to buy).
function happen(s, p, c) {
  switch (c.kind) {
    case 'consult':
      s.card = { ...c, by: p.id };
      note(s, `💼 ${p.name} is offered consulting work, but they already have a job.`);
      return false;
    case 'splurge': {
      const theme = draw(s, 'splurges');
      /** @type {any} */ // a splurge or a status symbol: the fields used below depend on which
      const sc = { ...(theme.status ? statusCard(s, p, theme) : splurgeCard(theme, p)), id: c.id };
      s.card = sc;
      sc.by = p.id;
      const need = disciplineNeed(p);
      if (need && (sc.cost || sc.kind === 'status')) {
        const roll = rollDie();
        sc.discipline = { need, roll, months: Math.floor((reserve(p) / expenses(p)) * 10) / 10 };
        if (roll >= need) {
          sc.resisted = true;
          note(s, `${sc.title}: tempting, but ${p.name} has ${sc.discipline.months} months of expenses saved and the discipline to say no (rolled ${roll}, needed ${need}+).`);
          return false;
        }
        note(s, `${p.name} tries to resist (rolled ${roll}, needed ${need}+), but gives in.`);
      }
      if (sc.showOff) {
        note(s, `${sc.title}: ${p.name} already has every status symbol going, so pays a month’s upkeep showing them off (${money(sc.cost)}).`);
        payOrCharge(s, p, sc.cost);
        return false;
      }
      if (sc.kind === 'status') {
        const from = sc.seller ? `${s.players.find((q) => q.id === sc.seller).name}’s, used, for ${money(sc.cost)}` : `a new one for ${money(sc.cost)}`;
        note(s, `${sc.title}: ${p.name} has to buy the ${sc.name.toLowerCase()}: ${from} (upkeep ${money(sc.upkeep)} a month).`);
        s.phase = 'splurge';
        return true;
      }
      if (sc.finance) {
        note(s, `Splurge: ${p.name} wants ${sc.title.toLowerCase()} (${money(sc.cost)}).`);
        s.phase = 'splurge';
        return true;
      }
      note(s, sc.cost ? `Splurge: ${sc.title}. ${p.name} pays ${money(sc.cost)}.` : `Splurge: ${sc.title}. ${p.name} has no children at home, so pays nothing.`);
      payOrCharge(s, p, sc.cost);
      return false;
    }
    case 'news':
      companyNews(s, { ...c, by: p.id });
      return false;
    case 'boost': {
      s.card = { ...c, by: p.id };
      let n = 0;
      for (const q of s.players) {
        for (const a of q.assets) {
          const hit = (c.types && c.types.includes(a.type)) || (c.bizes && c.bizes.includes(a.biz));
          if (!hit) continue;
          a.cf += c.perUnit ? c.perUnit * (a.units || 0) : c.cf;
          n++;
        }
      }
      note(s, `Market: ${c.title}. ${n ? `${n} asset${n > 1 ? 's' : ''} earn more.` : 'Nobody owns anything it affects.'}`);
      return false;
    }
    case 'rate': {
      s.card = { ...c, by: p.id };
      const was = s.bankRate;
      s.bankRate = Math.round(Math.min(RATE_MAX, Math.max(RATE_MIN, was + c.by)) * 100) / 100;
      for (const q of s.players) q.bankRate = s.bankRate;
      note(s, s.bankRate === was ? `Market: ${c.title}, but the bank rate is already ${pctOf(was)}.` : `Market: ${c.title}. The bank rate is now ${pctOf(s.bankRate)} (was ${pctOf(was)}).`);
      // Mortgages are variable too: every mortgaged asset's cash flow moves by 1/12 of the change on its mortgage.
      const moved = s.bankRate - was;
      if (moved) {
        for (const q of s.players.filter(active)) {
          const hit = q.assets.reduce((t, a) => t + Math.round((a.mortgage * moved) / 12 / 10) * 10, 0);
          for (const a of q.assets) a.cf -= Math.round((a.mortgage * moved) / 12 / 10) * 10;
          if (hit) note(s, `${q.name}’s mortgages ${hit > 0 ? 'cost' : 'save'} ${money(Math.abs(hit))} a month${hit > 0 ? ' more' : ''}.`);
        }
      }
      return false;
    }
    case 'shock': {
      s.card = { ...c, by: p.id };
      note(s, `Market: ${c.title}.`);
      for (const q of s.players.filter(active)) {
        const cost = shockCost(c, q);
        if (!cost) continue;
        note(s, `${q.name} pays ${money(cost)}.`);
        pay(s, q, cost);
      }
      return false;
    }
    case 'expense':
      s.card = { ...c, by: p.id };
      if (p.assets.some((a) => c.types.includes(a.type))) {
        note(s, `${c.title}: ${p.name} pays ${money(c.amount)}.`);
        pay(s, p, c.amount);
      } else {
        note(s, `${c.title}, but ${p.name} owns no rentals.`);
      }
      return false;
    case 'baby':
      s.card = { ...c, by: p.id };
      if (p.grown) {
        note(s, `A new baby in the family: ${p.name}’s first grandchild! It costs them nothing.`);
      } else if (p.kids < 3) {
        p.kids += 1;
        note(s, `${p.name} has a new baby! Expenses go up ${money(p.perChild)} a month.`);
      } else {
        note(s, `Another baby? ${p.name} decides three is plenty.`);
      }
      return false;
    case 'laidoff': {
      // A month with no salary: your costs (no tax, with no salary) less your passive income, which keeps coming in.
      // What you can't cover goes on the cards.
      s.card = { ...c, by: p.id };
      if (p.retiredAt) {
        note(s, `Layoffs, but ${p.name} is retired: there's no job to lose.`);
        return false;
      }
      const e = Math.max(0, expenses(p) - p.tax - passive(p));
      const covered = passive(p) > 0 ? ` after ${money(passive(p))} of passive income` : '';
      note(s, e > 0
        ? `${p.name} is laid off: pays a month of costs (${money(e)}${covered}) and misses their next turn, and its payday.`
        : `${p.name} is laid off, but their passive income covers the month. They miss their next turn, and its payday.`);
      p.skip = 1;
      payOrCharge(s, p, e);
      return false;
    }
  }
  return false;
}

// Moves play on to the next player who can take a turn (skipping players who are laid off, free or bankrupt).
function nextTurn(s) {
  s.dice = null;
  s.casino = null;
  s.drawn = [];
  s.queue = [];
  s.offer = null;
  s.played = false;
  s.market = false;
  s.freeTrade = false;
  s.traded = [];
  if (checkOver(s)) return;
  const n = s.players.length;
  let i = s.turn;
  for (let guard = 0; guard < n * 4; guard++) {
    i = (i + 1) % n;
    if (i === 0) {
      s.round += 1;
      if (ageAt(s.round) >= GROWN_AGE) {
        for (const q of s.players) {
          if (q.grown) continue;
          q.grown = true;
          if (q.kids) note(s, `${q.name}’s children are grown and gone: ${money(q.kids * q.perChild)} a month less to pay.`);
        }
      }
      if (s.rounds && s.round > s.rounds) return finish(s, 'time');
      marketYear(s);
    }
    const p = s.players[i];
    if (!active(p)) continue;
    if (p.skip > 0) {
      p.skip -= 1;
      note(s, `${p.name} is out of work and misses a turn.`);
      continue;
    }
    s.turn = i;
    s.phase = 'draw';
    return;
  }
  // Everyone left is laid off at once: the loop has used up their skips, so just carry on.
  s.turn = s.players.findIndex(active);
  s.phase = 'draw';
}

// Anyone whose passive income now beats their expenses breaks away.
function checkFree(s) {
  for (const p of s.players) {
    if (s.goal === 'richest') return; // there, retiring is a choice (see 'retire')
    if (p.out || p.retiredAt || passive(p) <= expenses(p)) continue;
    s.freed += 1;
    p.free = s.freed;
    note(s, `🎉 ${p.name} retires at ${ageAt(s.round)}! Passive income ${money(passive(p))} beats expenses of ${money(expenses(p))}.`);
    retire(s, p);
    dropSymbols(s, p);
  }
}

// Retiring ends the job and its tax. In a "Richest at" game the state pension takes over from the salary, and the
// children are grown and gone.
function retire(s, p) {
  p.retiredAt = ageAt(s.round);
  p.formerSalary = p.salary;
  p.formerTax = p.tax;
  p.formerJob = p.job;
  p.job = `Retired ${p.job.toLowerCase()}`;
  p.salary = 0;
  p.tax = 0;
  if (s.goal !== 'richest') return;
  p.salary = PENSION;
  p.pension = true;
  p.grown = true;
  note(s, `${p.name} retires on a ${money(PENSION)} pension, with no tax to pay and no children to keep: payday ${money(payday(p))}.`);
}

// "Richest at": a player still working may retire once their passive income beats their expenses.
export const canRetire = (s, p) => s.goal === 'richest' && !p.out && !p.retiredAt && passive(p) > expenses(p);

function checkOver(s) {
  if (s.phase === 'over') return true;
  const freed = s.players.filter((p) => p.free);
  if (s.goal === 'first' && freed.length) return finish(s, 'free'), true;
  if (!s.players.some(active)) return finish(s, freed.length ? 'free' : 'bankrupt'), true;
  return false;
}

// Rank everyone: free players in the order they got free, then by how close they got, bankrupt players last.
const progress = (p) => (p.out ? -1 : passive(p) / Math.max(1, expenses(p)));
export function standings(s) {
  if (s.goal === 'richest') return [...s.players].sort((a, b) => (a.out ? 1 : 0) - (b.out ? 1 : 0) || netWorth(s, b) - netWorth(s, a));
  return [...s.players].sort((a, b) => (a.free || 99) - (b.free || 99) || progress(b) - progress(a) || b.cash - a.cash);
}

function finish(s, reason) {
  s.phase = 'over';
  s.endReason = reason;
  s.card = null;
  s.dealCard = null;
  s.casino = null;
  s.offer = null;
  const order = standings(s);
  const best = order[0];
  s.winners = best && !best.out ? [best.id] : [];
  if (reason === 'time') note(s, `Time's up: everyone is ${ageAt(s.rounds)}.`);
  if (s.winners.length) note(s, s.goal === 'richest' ? `${best.name} is the richest, worth ${money(netWorth(s, best))}, and wins!` : `${best.name} wins!`);
}

// ---------- assets and market ----------

// What a market-wide shock costs one player.
export function shockCost(c, q) {
  return q.assets.filter((a) => c.types.includes(a.type) && a.cf > 0).reduce((t, a) => t + a.cf * c.months, 0);
}

// What a buyer card offers for one asset, or null if it isn't interested.
export function offerFor(card, a) {
  if (!card || card.kind !== 'sell' || card.target !== a.type) return null;
  if (card.biz && card.biz !== a.biz) return null;
  if (card.unit) return card.unit * (a.units || a.acres || a.qty || 1);
  if (card.pct != null) return Math.round((a.price * (1 + card.pct)) / 1000) * 1000;
  return card.price;
}

export const opportunities = (p) => p.hand.filter((c) => c.kind === 'opportunity');
export const dealDown = (deal, negotiate) => (negotiate ? Math.round((deal.down * (1 - NEGOTIATE_OFF)) / 100) * 100 : deal.down);

const takeCard = (p, id) => {
  const i = p.hand.findIndex((c) => c.id === Number(id));
  if (i < 0) throw new Error('That card isn’t in your hand.');
  return p.hand.splice(i, 1)[0];
};

// Play opportunity cards to turn up the top deal of that size.
function playOpportunity(s, p, a) {
  const size = Object.hasOwn(SIZES, a.size) ? SIZES[a.size] : null;
  if (!size) throw new Error('A small deal or a large one?');
  const cards = opportunities(p).slice(0, size.cards);
  if (cards.length < size.cards) throw new Error(`A ${size.name.toLowerCase()} takes ${size.cards} opportunity cards.`);
  for (const c of cards) takeCard(p, c.id);
  s.offer = { ...draw(s, a.size), size: a.size };
  const o = s.offer;
  s.dealCard = { ...o, kind: 'offer', by: p.id };
  s.phase = 'deal';
  note(s, `${p.name} plays ${size.cards > 1 ? `${size.cards} opportunities` : 'an opportunity'}: ${o.title.toLowerCase()}, ${money(o.down)} down, ${o.cf >= 0 ? '+' : ''}${money(o.cf)} a month.`);
}

function passDeal(s, p) {
  note(s, `${p.name} passes on the ${s.offer.title.toLowerCase()}.`);
  s.dealCard = { ...s.dealCard, passed: true };
  s.offer = null;
  s.phase = 'play';
}

function buyDeal(s, p, a) {
  const deal = s.offer;
  const neg = a.negotiate ? p.hand.find((c) => c.kind === 'negotiate') : null;
  if (a.negotiate && !neg) throw new Error('You have no Negotiate card.');
  const down = dealDown(deal, !!neg);
  if (down > p.cash) throw new Error(`The down payment is ${money(down)} and you have ${money(p.cash)}. Borrow first?`);
  if (neg) takeCard(p, neg.id);
  p.cash -= down;
  s.offer = null;
  s.phase = 'play';
  const { type, title, price, cf, units, acres, biz } = deal;
  // Negotiating cuts the price, not the loan: the mortgage is what it would have been, the property is still worth its
  // full price, and the saving is yours (net worth goes up by it).
  p.assets.push({ id: ++s.seq, type, title, price, down, mortgage: price - deal.down, cf, units, acres, biz });
  s.dealCard = { ...s.dealCard, bought: true, down, negotiated: !!neg };
  note(s, `${p.name} buys ${title.toLowerCase()} for ${money(down)} down${neg ? ` (negotiated: ${money(deal.down - down)} below its value)` : ''}: ${cf >= 0 ? '+' : ''}${money(cf)} a month.`);
}

function sellToBuyer(s, p, a) {
  const card = p.hand.find((c) => c.id === Number(a.card));
  if (!card || card.kind !== 'sell') throw new Error('That buyer isn’t in your hand.');
  const i = p.assets.findIndex((x) => x.id === Number(a.asset));
  if (i < 0) throw new Error('You don’t own that.');
  const asset = p.assets[i];
  const offer = offerFor(card, asset);
  if (offer == null) throw new Error('This buyer isn’t interested in that.');
  takeCard(p, card.id);
  p.assets.splice(i, 1);
  const net = offer - asset.mortgage;
  s.card = { ...card, sold: asset.title, offer, net, by: p.id };
  note(s, `${card.title}: ${p.name} sells ${asset.title.toLowerCase()} for ${money(offer)}${asset.mortgage ? `, clears the ${money(asset.mortgage)} mortgage` : ''} and gets ${money(net)}.`);
  if (net >= 0) p.cash += net;
  else pay(s, p, -net);
}

function trade(s, p, a) {
  const sym = String(a.sym);
  if (!isIndex(sym) && !Object.hasOwn(s.cos, sym)) throw new Error('No such stock.');
  const qty = Math.trunc(Number(a.qty));
  if (!qty) throw new Error('How many shares?');
  if (!s.market && !s.freeTrade) throw new Error(s.phase === 'draw' ? 'Draw first: then you may make one share trade.' : 'You’ve made your one trade this turn. Play a market card to trade more.');
  const price = s.prices[sym];
  if (qty > 0) {
    const fee = tradeFee(qty * price);
    const cost = qty * price + fee;
    if (cost > p.cash) throw new Error(`That costs ${money(cost)} with the fee, and you have ${money(p.cash)}. Borrow first?`);
    if (!s.market) s.freeTrade = false; // the turn's one trade without a card
    p.cash -= cost;
    const h = (p.stocks[sym] ||= { qty: 0, paid: 0, div: 0 });
    h.qty += qty;
    h.paid += cost;
    h.div = isIndex(sym) ? s.indexDividend : s.cos[sym].dividend;
    s.traded.push(sym);
    note(s, `${p.name} buys ${count(qty)} ${sym} at ${money(price)} (${money(fee)} fee).`);
    return;
  }
  const h = p.stocks[sym];
  const n = -qty;
  if (!h || n > h.qty) throw new Error(`You have ${h?.qty || 0} ${sym}.`);
  if (!s.market) s.freeTrade = false;
  sellShares(s, p, sym, n);
}

// Sell n shares at today's price, less the fee.
function sellShares(s, p, sym, n) {
  const h = p.stocks[sym];
  const price = s.prices[sym];
  const fee = tradeFee(n * price);
  const avg = h.paid / h.qty;
  h.qty -= n;
  h.paid -= avg * n;
  if (!h.qty) delete p.stocks[sym];
  p.cash += n * price - fee;
  note(s, `${p.name} sells ${count(n)} ${sym} at ${money(price)} for ${money(n * price - fee)} (after a ${money(fee)} fee).`);
}

// Casino: play a chip and place your bet; then everyone else still working may place one bet.
function playCasino(s, p, a) {
  if (s.casino) throw new Error('One casino night a turn.');
  const chip = p.hand.find((c) => c.id === Number(a.card) && c.kind === 'casino');
  if (!chip) throw new Error('You have no casino chip.');
  checkBet(p, a);
  takeCard(p, chip.id);
  s.casino = { by: p.id, bets: [], pending: [] };
  note(s, `${p.name} plays a casino chip.`);
  placeBet(s, p, a);
  s.casino.pending = s.players.filter((q) => q !== p && active(q) && q.cash >= 100).map((q) => q.id);
}

function checkBet(p, a) {
  const bet = Object.hasOwn(BETS, a.bet) ? BETS[a.bet] : null;
  if (!bet) throw new Error('Pick a bet.');
  const stake = Math.floor(Number(a.stake));
  if (!(stake >= 100) || stake % 100) throw new Error('Bet in $100s.');
  if (stake > bet.max) throw new Error(`The table limit for ${bet.name} is ${money(bet.max)}.`);
  if (stake > p.cash) throw new Error(`You have ${money(p.cash)} in cash.`);
  return { bet, stake };
}

function placeBet(s, p, a) {
  const { bet, stake } = checkBet(p, a);
  s.dice = rollDice(bet.dice);
  s.rollId += 1;
  const won = bet.wins(s.dice);
  const back = won ? stake * bet.pays : 0;
  p.cash += back - stake;
  s.casino.bets.push({ id: p.id, name: p.name, bet: a.bet, stake, dice: s.dice, won, back });
  note(s, won
    ? `${bet.pays >= 30 ? '🎰 ' : ''}${p.name} bets ${money(stake)} on ${bet.name}, rolls ${s.dice.join('-')} and wins ${money(back)}!`
    : `${p.name} bets ${money(stake)} on ${bet.name}, rolls ${s.dice.join('-')} and loses it.`);
}

function joinCasino(s, p, a) {
  if (!s.casino || !s.casino.pending.includes(p.id)) throw new Error(s.casino?.bets.some((b) => b.id === p.id) ? 'You’ve had your bet.' : 'There’s no casino night to join.');
  placeBet(s, p, a);
  s.casino.pending = s.casino.pending.filter((id) => id !== p.id);
}

// The owner of a worn-out status symbol decides, on the turn it's replaced, whether to pay to get rid of it.
function scrapDecision(s, p, a) {
  const x = s.scrap;
  if (x?.id !== p.id) throw new Error('You have nothing to get rid of right now.');
  const toy = p.toys.find((t) => t.key === x.symbol && t.wreck);
  if (a.keep) {
    note(s, `${p.name} keeps the worn-out ${toy.name.toLowerCase()} (${money(toy.upkeep)} a month, for good).`);
  } else {
    if (x.cost > p.cash) throw new Error(`Getting rid of it costs ${money(x.cost)} and you have ${money(p.cash)}. Borrow first?`);
    p.cash -= x.cost;
    p.toys = p.toys.filter((t) => t !== toy);
    note(s, `${p.name} pays ${money(x.cost)} to get rid of the worn-out ${toy.name.toLowerCase()}.`);
  }
  s.scrap = null;
}

// ---------- actions ----------

// Money moves any player may make at any time (not just on their turn).
function moneyAction(s, p, a) {
  switch (a.type) {
    case 'borrow': {
      const amt = Math.floor(Number(a.amount));
      if (!(amt > 0) || amt % 1000) throw new Error('Borrow in $1,000s.');
      if (amt > maxLoan(p)) throw new Error(maxLoan(p) ? `The bank will lend you up to ${money(maxLoan(p))}.` : 'The bank won’t lend you more: your payday would go below zero.');
      p.loan += amt;
      p.cash += amt;
      note(s, `${p.name} borrows ${money(amt)} (${money(bankInterest(amt, rateOf(p)))} a month at today’s rate).`);
      return true;
    }
    case 'invest':
    case 'withdraw': {
      const amt = Math.floor(Number(a.amount));
      if (!(amt > 0) || amt % FUND_UNIT) throw new Error('In $1,000s.');
      const units = amt / FUND_UNIT;
      if (a.type === 'invest') {
        if (amt > p.cash) throw new Error('Not enough cash.');
        p.cash -= amt;
        p.fund = (p.fund || 0) + units;
        note(s, `${p.name} puts ${money(amt)} in savings (+${money(units * FUND_YIELD)} a month).`);
      } else {
        if (units > (p.fund || 0)) throw new Error(`You have ${money((p.fund || 0) * FUND_UNIT)} saved.`);
        p.fund -= units;
        p.cash += amt;
        note(s, `${p.name} takes ${money(amt)} out of savings.`);
      }
      return true;
    }
    case 'repay': {
      const amt = Math.floor(Number(a.amount));
      if (!(amt > 0) || amt % 1000) throw new Error('Repay in $1,000s.');
      if (amt > p.loan) throw new Error(`You only owe the bank ${money(p.loan)}.`);
      if (amt > p.cash) throw new Error('Not enough cash.');
      p.loan -= amt;
      p.cash -= amt;
      note(s, `${p.name} repays ${money(amt)} of their bank loan.`);
      return true;
    }
    case 'payoff': {
      const i = p.debts.findIndex((d) => d.id === a.id);
      if (i < 0) throw new Error('No such debt.');
      const d = p.debts[i];
      // A part payment, in $100s: the monthly payment shrinks in proportion to the balance.
      if (a.amount != null && Number(a.amount) < d.balance) {
        const amt = Math.floor(Number(a.amount));
        if (!(amt > 0) || amt % 100) throw new Error('Repay in $100s.');
        if (amt > p.cash) throw new Error('Not enough cash.');
        const was = d.payment;
        d.payment = paymentAfter(d, d.balance - amt);
        d.balance -= amt;
        p.cash -= amt;
        note(s, `${p.name} pays ${money(amt)} off their ${d.name.toLowerCase()}, saving ${money(was - d.payment)} a month.`);
        return true;
      }
      if (d.balance > p.cash) throw new Error(`Paying off ${d.name.toLowerCase()} takes ${money(d.balance)}.`);
      p.cash -= d.balance;
      p.debts.splice(i, 1);
      note(s, `${p.name} pays off their ${d.name.toLowerCase()} (${money(d.balance)}), saving ${money(d.payment)} a month.`);
      return true;
    }
  }
  return false;
}

// Who the current player is waiting for before they can end their turn.
const waitingFor = (s) => [
  ...(s.casino?.pending || []).filter((id) => s.players.find((q) => q.id === id).cash >= 100),
  ...(s.scrap ? [s.scrap.id] : []),
];

export function action(s, playerId, a = {}) {
  if (s.phase === 'over') throw new Error('The game is over.');
  const p = s.players.find((x) => x.id === playerId);
  if (!p) throw new Error('You are not in this game.');
  if (p.out) throw new Error('You are bankrupt.');

  if (moneyAction(s, p, a)) return after(s);

  // Things anyone may do on someone else's turn.
  if (a.type === 'scrap') {
    scrapDecision(s, p, a);
    return after(s);
  }
  if (a.type === 'gamble' && p !== current(s)) {
    joinCasino(s, p, a);
    return after(s);
  }
  if (a.type === 'pass' && p !== current(s)) {
    if (s.casino) s.casino.pending = s.casino.pending.filter((id) => id !== p.id);
    return;
  }

  assertTurn(current(s), p.id);

  switch (a.type) {
    case 'draw': {
      if (s.phase !== 'draw') throw new Error('You’ve already drawn.');
      if (mustRetire(s) && !p.retiredAt && ageAt(s.round) >= RETIRE_AGE) {
        note(s, `${p.name} turns ${RETIRE_AGE} and has to retire.`);
        retire(s, p);
      }
      if (!collectPayday(s, p)) {
        s.phase = 'play';
        break;
      }
      const n = DRAW + (p.charity > 0 ? 1 : 0);
      s.queue = Array.from({ length: n }, () => draw(s, 'deck'));
      s.drawn = s.queue.map((c) => ({ id: c.id, kind: c.kind, keep: keeps(p, c) }));
      s.freeTrade = true; // everyone's one share trade this turn
      if (p.charity > 0) p.charity -= 1;
      note(s, `${p.name} draws ${n > 1 ? `${n} cards` : 'a card'}.`);
      resolveQueue(s, p);
      break;
    }
    case 'splurge': {
      if (s.phase !== 'splurge') throw new Error('There’s no splurge to decide.');
      const c = s.card;
      const what = (c.kind === 'status' ? c.name : c.title).toLowerCase();
      if (a.finance) {
        if (!c.finance) throw new Error('That can’t be financed.');
        const f = financeOffer(p, c.finance.down, c.finance.balance, c.finance.name); // check again: things may have changed
        if (f.declined) throw new Error(`Finance declined. ${f.declined}`);
        note(s, `${p.name} finances the ${what}: ${money(f.down)} down, then ${money(f.payment)} a month for ${f.term} paydays.`);
        payOrCharge(s, p, f.down);
        c.loanId = `f${++s.seq}`;
        p.debts.push({ id: c.loanId, name: f.name, balance: f.balance, payment: f.payment, left: f.term, rate: FINANCE_RATE });
      } else {
        note(s, `${p.name} pays ${money(c.cost)} for the ${what}.`);
        payOrCharge(s, p, c.cost);
      }
      if (c.kind === 'status') transferSymbol(s, p, c);
      c.done = true;
      resolveQueue(s, p);
      break;
    }
    case 'opportunity':
      onePlay(s);
      playOpportunity(s, p, a);
      s.played = true;
      break;
    case 'buy':
      if (s.phase !== 'deal') throw new Error('Play an opportunity card to turn up a deal first.');
      buyDeal(s, p, a);
      break;
    case 'pass':
      if (s.phase !== 'deal') throw new Error('There’s no deal to pass on.');
      passDeal(s, p);
      break;
    case 'sell':
      onePlay(s);
      sellToBuyer(s, p, a);
      s.played = true;
      break;
    case 'trade':
      needPlay(s);
      trade(s, p, a);
      break;
    case 'gamble':
      onePlay(s);
      playCasino(s, p, a);
      s.played = true;
      break;
    case 'play': {
      onePlay(s);
      const c = p.hand.find((x) => x.id === Number(a.card));
      if (!c) throw new Error('That card isn’t in your hand.');
      if (c.kind === 'charity') {
        const gift = Math.round(income(p) / 10);
        if (gift > p.cash) throw new Error(`Giving takes ${money(gift)} and you have ${money(p.cash)}.`);
        takeCard(p, c.id);
        p.cash -= gift;
        p.charity = 3;
        note(s, `🤝 ${p.name} gives ${money(gift)} to charity: for three turns they draw two cards and keep both.`);
      } else if (c.kind === 'transfer') {
        const card = p.debts.find((d) => d.id === 'card');
        if (!card) throw new Error('You have nothing on your credit cards.');
        if (card.free) throw new Error('Your cards are already interest-free.');
        takeCard(p, c.id);
        const fee = transferFee(card);
        card.payment = paymentAfter(card, card.balance + fee);
        card.balance += fee;
        card.free = TRANSFER_PAYDAYS;
        note(s, `💳 ${p.name} moves ${money(card.balance - fee)} of credit card debt to a 0% card (${money(fee)} fee): no payments for ${TRANSFER_PAYDAYS} paydays.`);
      } else if (c.kind === 'market') {
        if (s.market) throw new Error('The market is already open to you this turn.');
        s.freeTrade = false;
        takeCard(p, c.id);
        s.market = true;
        note(s, `📈 ${p.name} plays a market card: they may buy and sell shares this turn.`);
      } else if (c.kind === 'consult') {
        if (!p.retiredAt) throw new Error('Consulting is for retirees.');
        takeCard(p, c.id);
        const pay = consultPay(p);
        p.cash += pay;
        note(s, `💼 ${p.name} takes a consulting job as a ${p.formerJob.toLowerCase()} and makes ${money(pay)} after tax.`);
      } else {
        throw new Error('That card is played another way.');
      }
      s.played = true;
      break;
    }
    case 'retire':
      if (s.goal !== 'richest') throw new Error('In this game you retire the moment your passive income beats your expenses.');
      if (p.retiredAt) throw new Error('You’re already retired.');
      if (!canRetire(s, p)) throw new Error(`You can retire once your passive income beats your expenses (${money(passive(p))} of ${money(expenses(p))}).`);
      needPlay(s);
      note(s, `🏖️ ${p.name} retires at ${ageAt(s.round)}!`);
      retire(s, p);
      break;
    case 'discard': {
      if (!['play'].includes(s.phase)) throw new Error('Discard when you’re playing your turn.');
      const c = takeCard(p, a.card);
      note(s, `${p.name} discards ${c.kind === 'opportunity' ? 'an opportunity' : 'a card'}.`);
      break;
    }
    case 'end':
      needPlay(s);
      if (p.hand.length > HAND_LIMIT) throw new Error(`Discard down to ${HAND_LIMIT} cards first.`);
      if (waitingFor(s).length) throw new Error(`Waiting for ${waitingFor(s).map((id) => s.players.find((q) => q.id === id).name).join(', ')}.`);
      checkFree(s);
      nextTurn(s);
      return;
    default:
      throw new Error('Unknown move.');
  }
  return after(s);
}

// One play a turn: playing one kind of card. Money moves don't count.
function onePlay(s) {
  needPlay(s);
  if (s.played) throw new Error('You’ve made your play this turn. You can still sell shares, save, borrow and repay.');
}

function needPlay(s) {
  if (s.phase === 'draw') throw new Error('Collect your payday and draw first.');
  if (s.phase === 'deal') throw new Error('Buy the deal or pass on it first.');
  if (s.phase !== 'play') throw new Error('Deal with what you drew first.');
}

function after(s) {
  checkFree(s);
  if (current(s).out && s.phase !== 'over') nextTurn(s);
  else checkOver(s);
}

// Host control: move a stalled game on by making a computer move for whoever is holding it up.
export function hostAction(s, a) {
  if (a.type !== 'skip' || s.phase === 'over') return;
  const p = current(s);
  if (s.casino) s.casino.pending = [];
  if (s.scrap) scrapDecision(s, s.players.find((x) => x.id === s.scrap.id), { keep: true });
  note(s, `(${p.name} was skipped.)`);
  if (s.phase === 'draw') action(s, p.id, { type: 'draw' });
  if (s.phase === 'splurge') action(s, p.id, { type: 'splurge', finance: false });
  if (s.phase === 'deal') action(s, p.id, { type: 'pass' });
  while (p.hand.length > HAND_LIMIT) takeCard(p, p.hand[0].id);
  if (s.phase === 'play' && current(s) === p) action(s, p.id, { type: 'end' });
}

// ---------- computer players ----------

// Computer players play one of three styles:
//   cautious  keeps a cash reserve, never borrows to buy, pays debts down eagerly, saves, pays cash for splurges.
//   balanced  borrows for a deal when its income covers the loan, keeps a modest buffer.
//   bold      no reserve, takes lower-return deals, finances everything, carries its cards and loans, gambles.
//             It borrows from the bank for a deal whose income covers half the loan's cost, betting on growth.
export const BOT_STYLES = ['cautious', 'balanced', 'bold'];
const STYLE = {
  cautious: { reserve: 1.5, minReturn: 0.2, borrow: false, cover: 1 },
  balanced: { reserve: 0, minReturn: 0.25, borrow: true, cover: 1 },
  bold: { reserve: 0, minReturn: 0.15, borrow: true, cover: 0.5 },
};
const styleOf = (p) => STYLE[p.style] || STYLE.balanced;

// A good sale: well above what they put in, or years of the asset's income.
function goodSale(p, card) {
  let best = null;
  for (const a of p.assets) {
    const offer = offerFor(card, a);
    if (offer == null) continue;
    const net = offer - a.mortgage;
    if (net <= 0) continue;
    const good = a.cf <= 0 ? net > a.down * 1.5 : net >= Math.max(a.down * 3, a.cf * 60);
    if (good && (!best || net > best.net)) best = { asset: a, net };
  }
  return best;
}

// Whether this player wants the deal on offer, and how (buy now, or raise the cash first). Null means pass.
function dealMove(s, p) {
  const st = styleOf(p);
  const hasNeg = p.hand.some((c) => c.kind === 'negotiate');
  const options = [];
  for (const d of [s.offer]) {
    const good = d.cf > 0 ? (d.cf * 12) / d.down >= st.minReturn : d.type === 'land' && d.down <= (p.cash - expenses(p)) / 3;
    if (!good) continue;
    const down = dealDown(d, hasNeg);
    const want = down + st.reserve * expenses(p);
    if (want <= p.cash) {
      options.push({ d, score: d.cf + 1, move: { type: 'buy', negotiate: hasNeg } });
      continue;
    }
    const short = want - p.cash;
    if (p.fund && short <= p.fund * FUND_UNIT) {
      options.push({ d, score: d.cf, move: { type: 'withdraw', amount: Math.ceil(short / FUND_UNIT) * FUND_UNIT } });
      continue;
    }
    if (st.borrow && down > p.cash) {
      const need = Math.ceil((down - p.cash - (p.fund || 0) * FUND_UNIT) / 1000) * 1000;
      // Only cash in savings when the bank will lend the rest (or the savings and the loan check would undo each other).
      const limit = Math.max(0, Math.floor((payday(p) - fundIncome(p)) / bankInterest(1000, rateOf(p))) * 1000); // once the savings are out
      if (need > limit || d.cf < bankInterest(need, rateOf(p)) * st.cover) continue;
      options.push({ d, score: d.cf - 1, move: p.fund ? { type: 'withdraw', amount: p.fund * FUND_UNIT } : { type: 'borrow', amount: need } });
    }
  }
  options.sort((x, y) => y.score - x.score);
  return options[0]?.move || null;
}

// Computer players buy and hold. They take profits on a company that has doubled (never on the index fund), and
// otherwise leave their shares alone.
function shareSale(s, p) {
  for (const [sym, h] of Object.entries(p.stocks)) {
    if (!isIndex(sym) && s.prices[sym] >= (h.paid / h.qty) * 2) return { type: 'trade', sym, qty: -h.qty };
  }
  return null;
}

// Shares to buy, once a turn: half their spare cash (above a few months of expenses and what a small deal needs) goes
// into the index fund; bold players put it into a speculative company instead.
export const INVEST_KEEP = 4000;
function shareBuy(s, p) {
  const st = styleOf(p);
  const spare = p.cash - expenses(p) * (2 + st.reserve) - INVEST_KEEP;
  if (spare < 2000) return null;
  const spec = p.style === 'bold' && listed(s).filter((co) => co.type === 'spec').sort((x, y) => s.prices[x.sym] - s.prices[y.sym])[0];
  const sym = spec ? spec.sym : INDEX.sym;
  if (s.traded.includes(sym)) return null;
  const qty = Math.floor(spare / 2 / (s.prices[sym] * (1 + TRADE_FEE)));
  return qty > 0 ? { type: 'trade', sym, qty } : null;
}

// When to play opportunities: three for a large deal once they could pay for a typical one (cash, savings, and the
// bank if their style borrows); otherwise one for a small deal when they could pay for that. A player within reach of
// a large deal holds on to two or more rather than spend them one at a time.
export const LARGE_READY = 25000;
export const SMALL_READY = 4000;
function opportunityMove(s, p) {
  const n = opportunities(p).length;
  if (!n) return null;
  const st = styleOf(p);
  const funds = p.cash + (p.fund || 0) * FUND_UNIT - st.reserve * expenses(p) + (st.borrow ? maxLoan(p) : 0);
  if (n >= SIZES.large.cards && funds >= LARGE_READY) return { type: 'opportunity', size: 'large' };
  const saving = n >= 2 && n < SIZES.large.cards + 1 && funds >= LARGE_READY / 2;
  if (funds >= SMALL_READY && !saving) return { type: 'opportunity', size: 'small' };
  return null;
}

// Cautious players never gamble. Balanced ones have a little flutter when they're flush. Bold ones buy a jackpot
// ticket, and when the credit cards are piling up they chase it: one big bet at Over 7 to clear them.
function betFor(p) {
  if (p.style === 'cautious') return null;
  const card = p.debts.find((d) => d.id === 'card')?.balance || 0;
  if (p.style === 'balanced') return p.cash >= expenses(p) * 3 && Math.random() < 0.3 ? { bet: 'evens', stake: 200 } : null;
  if (card > income(p) * 2 && p.cash >= 1000) return { bet: 'evens', stake: Math.min(BETS.evens.max, Math.floor(p.cash / 100) * 100) };
  const ticket = Math.min(BETS.jackpot.max, Math.floor(p.cash / 4 / 100) * 100);
  return ticket >= 100 ? { bet: 'jackpot', stake: ticket } : null;
}

// How much a card in hand is worth keeping (for discarding).
function cardValue(p, c) {
  switch (c.kind) {
    case 'opportunity':
      return 6 - Math.max(0, opportunities(p).length - SIZES.large.cards);
    case 'sell':
      return p.assets.some((a) => offerFor(c, a) != null) ? 6 : 2;
    case 'negotiate':
      return 4;
    case 'consult':
      return 9;
    case 'transfer':
      return p.debts.some((d) => d.id === 'card' && !d.free) ? 7 : 3;
    case 'market':
      return Object.keys(p.stocks).length ? 6 : 3;
    case 'charity':
      return p.style === 'cautious' ? 3 : 2;
    case 'casino':
      return p.style === 'bold' ? 4 : 0;
    default:
      return 1;
  }
}

function decide(s, p) {
  switch (s.phase) {
    case 'draw':
      return { type: 'draw' };
    case 'splurge': {
      const c = s.card;
      const canFinance = !!c.finance && !c.finance.declined && c.finance.payment <= payday(p) * 0.6;
      if (p.style === 'bold') return { type: 'splurge', finance: canFinance }; // keep the cash for deals
      if (p.style === 'cautious') return { type: 'splurge', finance: canFinance && c.cost > p.cash - expenses(p) };
      return { type: 'splurge', finance: canFinance && p.cash < c.cost * 2 };
    }
    case 'deal':
      return dealMove(s, p) || { type: 'pass' };
    case 'play': {
      const trade = (s.market || s.freeTrade) && (shareSale(s, p) || shareBuy(s, p));
      if (trade) return trade;
      const play = s.played ? null : bestPlay(s, p);
      if (play) return play;
      const tidy = tidyUp(s, p);
      if (tidy) return tidy;
      if (canRetire(s, p) && wantsToRetire(s, p)) return { type: 'retire' };
      if (p.hand.length > HAND_LIMIT) {
        const worst = [...p.hand].sort((x, y) => cardValue(p, x) - cardValue(p, y))[0];
        return { type: 'discard', card: worst.id };
      }
      return { type: 'end' };
    }
  }
  return null;
}

// A computer player's one play a turn, best first: a good sale, cashing in shares, a deal, buying shares, a balance
// transfer, consulting, charity, the casino.
function bestPlay(s, p) {
  for (const c of p.hand.filter((x) => x.kind === 'sell')) {
    const sale = goodSale(p, c);
    if (sale) return { type: 'sell', card: c.id, asset: sale.asset.id };
  }
  const market = !s.market && p.hand.find((c) => c.kind === 'market');
  if (market && shareSale(s, p)) return { type: 'play', card: market.id }; // cash in a spike
  const opp = opportunityMove(s, p);
  if (opp) return opp;
  if (market && shareBuy(s, p)) return { type: 'play', card: market.id }; // buy a dip
  const transfer = p.hand.find((c) => c.kind === 'transfer');
  const card = p.debts.find((d) => d.id === 'card');
  if (transfer && card && !card.free && card.payment > transferFee(card) / TRANSFER_PAYDAYS) return { type: 'play', card: transfer.id };
  const consult = p.retiredAt && p.hand.find((c) => c.kind === 'consult');
  if (consult) return { type: 'play', card: consult.id };
  const charity = p.hand.find((c) => c.kind === 'charity');
  if (charity && !p.charity && p.cash - income(p) / 10 >= expenses(p) * 1.5) return { type: 'play', card: charity.id };
  const chip = p.hand.find((c) => c.kind === 'casino');
  if (chip && !s.casino) {
    const b = betFor(p);
    if (b) return { type: 'gamble', card: chip.id, ...b };
  }
  return null;
}

// Spare cash goes to the bank loan first, then down the credit cards, then the debt with the best payment for its size.
function tidyUp(s, p) {
  // Bold players keep cash for the dearest deal on the table, clearing the bank loan (the dearest debt) with what's
  // spare; beyond that war chest they pay down debts and save like anyone else.
  let buffer = p.style === 'cautious' ? expenses(p) * 1.5 : expenses(p) * 2 + 3000;
  if (p.style === 'bold') {
    const spare = p.cash - 1000;
    if (p.loan && spare >= 1000) return { type: 'repay', amount: Math.min(p.loan, Math.floor(spare / 1000) * 1000) };
    if (opportunities(p).length >= 2) buffer += LARGE_READY; // a war chest for the large deal they're working towards
  }
  if (p.loan && p.cash - 1000 >= buffer) return { type: 'repay', amount: Math.min(p.loan, Math.floor((p.cash - buffer) / 1000) * 1000) };
  const card = p.debts.find((d) => d.id === 'card');
  const spare = Math.floor((p.cash - buffer) / 100) * 100;
  if (card && !card.free && spare >= 500) return { type: 'payoff', id: 'card', amount: Math.min(card.balance, spare) };
  const debt = p.debts.filter((d) => !d.free && p.cash - d.balance >= buffer * 2 && d.payment / d.balance >= 0.02).sort((x, y) => y.payment / y.balance - x.payment / x.balance)[0];
  if (debt) return { type: 'payoff', id: debt.id };
  // Cautious players save everything above their buffer; balanced ones save what's well beyond it.
  const keep = p.style === 'cautious' ? buffer + 1000 : buffer + 10000;
  const save = Math.floor((p.cash - keep) / FUND_UNIT) * FUND_UNIT;
  return save >= FUND_UNIT ? { type: 'invest', amount: save } : null;
}

// A computer player gets rid of a worn-out symbol if it eats a big share of payday or they're close to breaking away,
// borrowing for it when the loan costs less a month than the upkeep.
function scrapOrKeep(s, p) {
  const { cost, symbol } = s.scrap;
  const toy = p.toys.find((t) => t.key === symbol && t.wreck);
  const worth = toy.upkeep >= 0.2 * Math.max(1, payday(p) + toy.upkeep) || passive(p) >= 0.6 * expenses(p);
  if (!worth) return { type: 'scrap', keep: true };
  if (cost <= p.cash) return { type: 'scrap' };
  const need = Math.ceil((cost - p.cash) / 1000) * 1000;
  if (need <= maxLoan(p) && bankInterest(need, rateOf(p)) < toy.upkeep) return { type: 'borrow', amount: need };
  return { type: 'scrap', keep: true };
}

// Whether a computer player retires as soon as it can ("Richest at" games). p.plan ('retire' or 'work') overrides.
function wantsToRetire(s, p) {
  if (p.plan) return p.plan === 'retire';
  return true;
}

export function bot(s, playerId) {
  if (s.phase === 'over') return null;
  const p = s.players.find((x) => x.id === playerId);
  if (!p || p.out) return null;
  if (s.scrap?.id === p.id) return scrapOrKeep(s, p);
  if (p !== current(s)) {
    if (s.casino?.pending.includes(p.id)) {
      const b = p.cash >= 100 ? betFor(p) : null;
      return b ? { type: 'gamble', bet: b.bet, stake: Math.min(b.stake, BETS[b.bet].max) } : { type: 'pass' };
    }
    return null;
  }
  const move = decide(s, p);
  if (move?.type === 'end' && waitingFor(s).length) return null; // let the others bet, or decide about a worn-out symbol
  return move;
}

// ---------- views ----------

function publicPlayer(s, p) {
  return {
    id: p.id,
    name: p.name,
    bot: p.bot,
    job: p.job,
    cash: p.cash,
    salary: p.salary,
    passive: passive(p),
    income: income(p),
    expenses: expenses(p),
    payday: payday(p),
    kids: p.kids,
    grown: !!p.grown,
    onPension: !!p.pension,
    charity: p.charity,
    skip: p.skip,
    free: p.free,
    out: p.out,
    restarts: p.restarts,
    style: p.style,
    retiredAt: p.retiredAt,
    worth: worth(s, p),
    home: p.home || 0,
    loan: p.loan,
    fund: (p.fund || 0) * FUND_UNIT,
    fundIncome: fundIncome(p),
    tax: p.tax,
    other: p.other,
    perChild: p.perChild,
    debts: p.debts,
    assets: p.assets,
    toys: p.toys,
    upkeep: upkeep(p),
    handSize: p.hand.length,
    stocks: Object.entries(p.stocks).map(([sym, h]) => ({ sym, name: stockName(s, sym), qty: h.qty, avg: Math.round((h.paid / h.qty) * 100) / 100, price: s.prices[sym], dividend: h.div || 0 })),
    maxLoan: maxLoan(p),
  };
}

// A card in someone's hand, with what it can do for them now.
function handCard(s, p, c) {
  const out = { ...c };
  if (c.kind === 'sell') out.offers = p.assets.map((a) => ({ id: a.id, title: a.title, offer: offerFor(c, a), mortgage: a.mortgage, down: a.down, cf: a.cf })).filter((o) => o.offer != null);
  if (c.kind === 'charity') out.gift = Math.round(income(p) / 10);
  if (c.kind === 'consult') out.pay = consultPay(p);
  if (c.kind === 'transfer') {
    const card = p.debts.find((d) => d.id === 'card');
    Object.assign(out, { paydays: TRANSFER_PAYDAYS, feePct: TRANSFER_FEE, balance: card?.balance || 0, active: !!card?.free });
    if (card) out.fee = transferFee(card);
  }
  return out;
}

// The market for the screen: the index fund first, then each company with its type, price, dividend and history.
function marketView(s) {
  const index = { sym: INDEX.sym, name: INDEX.name, index: true, type: 'Index fund', text: 'Holds every company on the market, weighted by size: it moves with the market and pays out its dividends.', price: s.prices[INDEX.sym], move: s.moves[INDEX.sym] || 0, dividend: s.indexDividend, history: s.indexHistory };
  const cos = listed(s).map((co) => ({ sym: co.sym, name: co.name, type: COMPANY_TYPES[co.type].name, kind: co.type, text: COMPANY_TYPES[co.type].text, price: s.prices[co.sym], move: s.moves[co.sym] || 0, dividend: co.dividend, history: co.history }));
  return [index, ...cos];
}

export function view(s, playerId = null) {
  const over = s.phase === 'over';
  const me = s.players.find((p) => p.id === playerId);
  const cur = current(s);
  let mine = null;
  if (me) {
    const myTurn = !over && me === cur && !me.out;
    mine = {
      ...publicPlayer(s, me),
      myTurn,
      hand: me.hand.map((c) => handCard(s, me, c)),
      opportunities: opportunities(me).length,
      negotiated: myTurn && s.offer ? dealDown(s.offer, true) : null,
      hasNegotiate: me.hand.some((c) => c.kind === 'negotiate'),
      joinCasino: !!s.casino?.pending.includes(me.id) && me.cash >= 100,
      gift: Math.round(income(me) / 10),
      richest: s.goal === 'richest',
      bankRate: rateOf(me),
      fundYield: FUND_YIELD,
      pension: PENSION,
      canRetire: canRetire(s, me),
      retireAge: mustRetire(s) ? RETIRE_AGE : null,
      scrap: s.scrap?.id === me.id ? { cost: s.scrap.cost, name: s.scrap.name, upkeep: me.toys.find((t) => t.key === s.scrap.symbol && t.wreck).upkeep } : null,
    };
  }
  return {
    phase: s.phase,
    round: s.round,
    age: ageAt(s.rounds ? Math.min(s.round, s.rounds) : s.round),
    endAge: s.rounds ? ageAt(s.rounds) : null,
    bankRate: s.bankRate,
    rounds: s.rounds,
    goal: s.goal,
    current: over ? null : cur.id,
    dice: s.dice,
    rollId: s.rollId,
    card: s.card,
    dealCard: s.dealCard,
    smallLeft: s.decks.small.length || FULL.small.length,
    largeLeft: s.decks.large.length || FULL.large.length,
    // What was drawn this turn: things that happened are public, cards kept are not.
    drawn: s.drawn.map((d) => (d.keep ? { keep: true } : { kind: d.kind })),
    casino: s.casino,
    offer: s.offer,
    sizes: SIZES,
    prices: marketView(s),
    tradeFee: TRADE_FEE,
    crash: s.crash === s.round,
    deckLeft: s.decks.deck.length || FULL.deck.length,
    handLimit: HAND_LIMIT,
    draw: DRAW,
    played: s.played,
    marketOpen: s.market,
    freeTrade: s.freeTrade,
    waiting: over ? [] : waitingFor(s).map((id) => s.players.find((q) => q.id === id).name),
    resales: RESALES,
    symbols: SYMBOLS.map((y) => {
      const st = s.symbols[y.key];
      const worn = st.owner && st.sales >= RESALES;
      const next = st.owner && !worn ? st.sales + 1 : 0;
      return { ...y, owner: st.owner, sales: st.sales, upkeepNow: st.owner ? usedUpkeep(y.key, st.sales) : y.upkeep, nextPrice: usedPrice(y.key, next), worn };
    }),
    players: s.players.map((p) => publicPlayer(s, p)),
    standings: over ? standings(s).map((p) => p.id) : null,
    winners: s.winners,
    endReason: s.endReason,
    log: s.log.slice(-30),
    me: mine,
  };
}
