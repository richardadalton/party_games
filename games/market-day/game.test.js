import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setup, action, hostAction, view, listEditions, loadEdition, validateEdition, loadHighScores, addHighScores, variantTable } from './game.js';
import { simulate } from './client/engine.js';

// High scores go to a throwaway folder, never the real table.
process.env.MARKET_DAY_SCORES_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'md-scores-'));

const two = [{ id: 'p1', name: 'Ann' }, { id: 'p2', name: 'Bob' }];

test('every edition file is valid', () => {
  assert.ok(listEditions().length >= 1);
  for (const e of listEditions()) assert.doesNotThrow(() => loadEdition(e.id));
});

test('validation reports missing table entries', () => {
  const ed = structuredClone(loadEdition('default'));
  delete ed.securities[0].moves.bull['7'];
  ed.market.cards[0].condition = 'sideways';
  let errs = validateEdition(ed);
  assert.ok(errs.some((e) => e.includes('moves.bull["7"]')));
  assert.ok(errs.some((e) => e.includes('market.cards[0]: condition')));
  errs = validateEdition({ ...ed, market: { ...ed.market, decide: 'roll', roll: { 2: 'bull' } } });
  assert.ok(errs.some((e) => e.includes('market.roll["12"]')));
});

test('buying and selling respects cash, lots and holdings', () => {
  const s = setup(two, { edition: 'default' });
  const sec = s.securities[0];
  action(s, 'p1', { type: 'trade', sec: sec.id, qty: 10 });
  assert.equal(s.players[0].cash, 5000 - 10 * sec.price);
  assert.throws(() => action(s, 'p1', { type: 'trade', sec: sec.id, qty: 5 }), /lots of 10/);
  assert.throws(() => action(s, 'p1', { type: 'trade', sec: sec.id, qty: -20 }), /only have 10/);
  assert.throws(() => action(s, 'p1', { type: 'trade', sec: sec.id, qty: 1000 }), /Not enough cash/);
  action(s, 'p1', { type: 'trade', sec: sec.id, qty: 'all' });
  assert.equal(s.players[0].cash, 5000);
  action(s, 'p1', { type: 'trade', sec: sec.id, qty: 'max' });
  assert.equal(s.players[0].holdings[sec.id], 50);
});

test('ready players cannot trade; year resolves when everyone is ready', () => {
  const s = setup(two, { edition: 'default' });
  action(s, 'p1', { type: 'ready', value: true });
  assert.throws(() => action(s, 'p1', { type: 'trade', sec: 'CTB', qty: 10 }), /ready/);
  assert.equal(s.year, 1);
  action(s, 'p2', { type: 'ready', value: true });
  assert.equal(s.year, 2);
  assert.equal(s.reports.length, 1);
  assert.ok(s.players.every((p) => !p.ready));
});

test('splits double shares, busts wipe them', () => {
  const s = setup(two, { edition: 'default' });
  // Force deterministic moves: every table entry +150 for the first security, −500 for the second.
  for (const c of Object.keys(s.edition.market.conditions)) {
    for (const k of Object.keys(s.edition.securities[1].moves[c])) {
      s.edition.securities[1].moves[c][k] = 150;
      s.edition.securities[2].moves[c][k] = -500;
    }
  }
  s.edition.news.enabled = false;
  for (const card of s.edition.market.cards) card.effects = {};
  const [, a, b] = s.securities;
  action(s, 'p1', { type: 'trade', sec: a.id, qty: 10 });
  action(s, 'p1', { type: 'trade', sec: b.id, qty: 10 });
  hostAction(s, { type: 'advance' });
  assert.equal(s.players[0].holdings[a.id], 20);
  assert.equal(a.price, 125); // (100 + 150) / 2
  assert.equal(s.players[0].holdings[b.id], undefined);
  assert.equal(b.price, s.edition.bust.relistPrice);
});

test('a full game ends after the configured years, with options overriding the edition', () => {
  const s = setup(two, { edition: 'default', years: 3, cash: 1000 });
  assert.equal(s.players[0].cash, 1000);
  for (let y = 0; y < 3; y++) {
    action(s, 'p1', { type: 'trade', sec: s.securities[7].id, qty: 'max' });
    hostAction(s, { type: 'advance' });
  }
  // The final year's results are shown until everyone taps Finish.
  assert.equal(s.phase, 'review');
  assert.throws(() => action(s, 'p1', { type: 'trade', sec: s.securities[0].id, qty: 10 }), /closed/);
  action(s, 'p1', { type: 'ready', value: true });
  assert.equal(s.phase, 'review');
  action(s, 'p2', { type: 'ready', value: true });
  assert.equal(s.phase, 'over');
  assert.throws(() => action(s, 'p1', { type: 'ready', value: true }), /closed/);
  const v = view(s, 'p1');
  assert.equal(v.players[0].worthHistory.length, 4);
  assert.equal(v.reports.length, 3);
});

test('market cards decide the condition; deck is drawn without replacement and reshuffles', () => {
  const s = setup(two, { edition: 'default', years: 50 });
  const n = s.edition.market.cards.length;
  const conds = [];
  for (let y = 0; y < n; y++) {
    hostAction(s, { type: 'advance' });
    const r = s.reports.at(-1);
    assert.equal(r.marketDice, null);
    assert.equal(r.marketCard.condition, r.condition);
    conds.push(r.condition);
  }
  const expected = s.edition.market.cards.map((c) => c.condition).sort();
  assert.deepEqual(conds.sort(), expected, 'one full pass through the deck uses every card once');
  hostAction(s, { type: 'advance' }); // deck empty -> reshuffled
  assert.ok(s.reports.at(-1).marketCard);
});

test('market card counts and effects apply', () => {
  const s = setup(two, { edition: 'default' });
  s.edition.market.cards = [{ condition: 'bear', count: 3, effects: { CTB: 100 } }];
  s.marketDeck = [];
  s.edition.news.enabled = false;
  const before = s.securities[0].price;
  hostAction(s, { type: 'advance' });
  const m = s.reports[0].moves.CTB;
  assert.equal(s.reports[0].condition, 'bear');
  assert.equal(m.newsMove, 100);
  assert.equal(m.from, before);
  assert.equal(s.marketDeck.length, 2);
});

test('cards can pay an extra dividend per share to a security or a whole sector', () => {
  const s = setup(two, { edition: 'default' });
  const [a, b] = [s.edition.securities[1], s.edition.securities[2]];
  s.edition.market.cards = [{ condition: 'bull', headline: 'Bonus payout', effects: {}, dividends: { [a.id]: 7, [b.sector]: 3 } }];
  s.marketDeck = [];
  s.edition.news.enabled = false;
  for (const sec of s.edition.securities) sec.dividend = {};
  const p = s.players[0];
  p.holdings = { [a.id]: 10, [b.id]: 20, [s.edition.securities[3].id]: 50 };
  const cash = p.cash;
  hostAction(s, { type: 'advance' });
  assert.equal(p.cash - cash, 10 * 7 + 20 * 3);
  assert.deepEqual(s.reports[0].extraDividends, { [a.id]: 7, [b.id]: 3 });
  assert.deepEqual(s.reports[0].marketCard.dividends, { [a.id]: 7, [b.sector]: 3 });
  const bad = structuredClone(loadEdition('default'));
  bad.market.cards[0].dividends = { [a.id]: 'lots' };
  assert.ok(validateEdition(bad).some((e) => e.includes('extra dividend')));
});

test('roll mode still decides the condition from the market roll table', () => {
  const s = setup(two, { edition: 'default' });
  s.edition.market = { ...s.edition.market, decide: 'roll', roll: Object.fromEntries([2,3,4,5,6,7,8,9,10,11,12].map((k) => [k, 'bear'])) };
  hostAction(s, { type: 'advance' });
  assert.equal(s.reports[0].condition, 'bear');
  assert.equal(s.reports[0].marketDice.length, 2);
  assert.equal(s.reports[0].marketCard, null);
});

test('shared price roll and custom dice work', () => {
  const ed = loadEdition('default');
  assert.equal(validateEdition({ ...ed, dice: { count: 1, sides: 6 } }).length > 0, true, 'tables must match dice range');
});

test('a security with an all-zero table stays at its price and only pays dividends', () => {
  const s = setup(two, { edition: 'default', years: 10 });
  const sec = s.edition.securities[0];
  for (const c of Object.keys(sec.moves)) for (const k of Object.keys(sec.moves[c])) sec.moves[c][k] = 0;
  for (const card of s.edition.market.cards) card.effects = {};
  sec.dividend = { pct: 5 };
  action(s, 'p1', { type: 'trade', sec: sec.id, qty: 'max' });
  while (s.phase !== 'over') hostAction(s, { type: 'advance' });
  assert.deepEqual(new Set(s.securities[0].history), new Set([100]));
  assert.equal(s.players[0].worthHistory.at(-1), 5000 + 10 * 250); // 50 × $100 × 5% × 10 years
});

test('simulate() reports stats for every security', () => {
  const ed = loadEdition('default');
  const r = simulate(ed, { games: 50 });
  assert.equal(r.results.length, ed.securities.length);
  for (const x of r.results) assert.ok(x.p10 <= x.p50 && x.p50 <= x.p90 && x.mean > 0);
});

test('finished games record the top 10 final balances per edition', () => {
  process.env.MARKET_DAY_SCORES_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'md-scores-'));
  const s = setup(two, { edition: 'default', years: 3 });
  for (let i = 0; i < 3; i++) hostAction(s, { type: 'advance' });
  assert.equal(s.phase, 'review');
  assert.equal(loadHighScores('default').length, 0); // not recorded until everyone has finished
  hostAction(s, { type: 'advance' });
  assert.equal(s.phase, 'over');
  const table = loadHighScores('default');
  assert.equal(table.length, 2);
  assert.deepEqual(table.map((e) => e.name).sort(), ['Ann', 'Bob']);
  assert.ok(table[0].worth >= table[1].worth);
  assert.match(table[0].date, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(table[0].years, 3);
  const v = view(s, null);
  assert.equal(v.highScores.length, 2);
  assert.ok(v.highScores.every((e) => e.thisGame));
  hostAction(s, { type: 'advance' }); // recorded once only
  assert.equal(loadHighScores('default').length, 2);

  // Only the top 10 are kept; a low score doesn't get in.
  addHighScores('t', Array.from({ length: 12 }, (_, i) => ({ name: `P${i}`, worth: 1000 * (i + 1), date: '2026-11-28', years: 10, startCash: 5000 })));
  const t = loadHighScores('t');
  assert.equal(t.length, 10);
  assert.equal(t[0].worth, 12000);
  assert.equal(t[9].worth, 3000);
  const { added } = addHighScores('t', [{ name: 'Low', worth: 10, date: '2026-11-28', years: 10, startCash: 5000 }]);
  assert.deepEqual(added, []);
  assert.deepEqual(loadHighScores('../x'), []);
});

test('each years + starting cash variant has its own top 10', () => {
  process.env.MARKET_DAY_SCORES_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'md-scores-'));
  const e = (name, worth, years, startCash) => ({ name, worth, date: '2026-11-28', years, startCash });
  addHighScores('v', Array.from({ length: 12 }, (_, i) => e(`S${i}`, 10000 + i, 10, 5000)));
  addHighScores('v', [e('Long', 90000, 20, 5000), e('Rich', 80000, 10, 50000)]);
  const all = loadHighScores('v');
  assert.equal(all.length, 12); // 10 standard + 1 + 1
  const std = variantTable(all, { years: 10, startCash: 5000 });
  assert.equal(std.length, 10);
  assert.equal(std[0].name, 'S11'); // the big variant scores don't push anyone out
  assert.deepEqual(variantTable(all, { years: 20, startCash: 5000 }).map((x) => x.name), ['Long']);

  // A finished game shows only its own variant's table.
  addHighScores('default', [e('Huge', 999999, 20, 50000)]);
  const s = setup(two, { edition: 'default', years: 3 });
  for (let i = 0; i < 4; i++) hostAction(s, { type: 'advance' });
  const v = view(s, 'p1');
  assert.ok(v.highScores.every((x) => x.years === 3 && x.startCash === s.startCash));
  assert.ok(!v.highScores.some((x) => x.name === 'Huge'));
});
