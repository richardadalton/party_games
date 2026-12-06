// Market Day rules engine. Pure (no I/O), so it runs on the server for real games and in the browser
// for the edition editor's validation and balance simulation.

// ---------- edition validation ----------

export function validateEdition(ed) {
  const errs = [];
  if (!ed || typeof ed !== 'object') return ['The edition must be a JSON object'];
  const need = (cond, msg) => cond || errs.push(msg);
  need(typeof ed.title === 'string' && ed.title, 'title is required');
  need(Number.isFinite(ed.startingCash) && ed.startingCash > 0, 'startingCash must be a positive number');
  need(Number.isInteger(ed.years) && ed.years > 0, 'years must be a positive whole number');
  need(Number.isInteger(ed.lotSize ?? 1) && (ed.lotSize ?? 1) > 0, 'lotSize must be a positive whole number');
  const { count = 2, sides = 6 } = ed.dice || {};
  need(Number.isInteger(count) && count > 0 && Number.isInteger(sides) && sides > 1, 'dice.count/sides invalid');
  const sums = range(count, count * sides).map(String);
  const conds = Object.keys(ed.market?.conditions || {});
  need(conds.length > 0, 'market.conditions needs at least one condition');
  const decide = ed.market?.decide ?? 'roll';
  need(['cards', 'roll'].includes(decide), 'market.decide must be "cards" or "roll"');
  if (decide === 'roll') {
    for (const s of sums) need(conds.includes(ed.market?.roll?.[s]), `market.roll["${s}"] must be one of: ${conds.join(', ')}`);
  } else {
    const cards = ed.market?.cards;
    need(Array.isArray(cards) && cards.length > 0, 'market.cards must be a non-empty list when market.decide is "cards"');
    for (let [i, card] of (Array.isArray(cards) ? cards : []).entries()) {
      card = card || {};
      need(conds.includes(card.condition), `market.cards[${i}]: condition must be one of: ${conds.join(', ')}`);
      need(card.count === undefined || (Number.isInteger(card.count) && card.count > 0), `market.cards[${i}]: count must be a positive whole number`);
      for (const [k, v] of Object.entries(card.effects || {})) need(Number.isFinite(v), `market.cards[${i}]: effect ${k} must be a number`);
      for (const [k, v] of Object.entries(card.dividends || {})) need(Number.isFinite(v), `market.cards[${i}]: extra dividend ${k} must be a number`);
    }
    need(['whenEmpty', 'everyYear'].includes(ed.market?.reshuffle ?? 'whenEmpty'), 'market.reshuffle must be "whenEmpty" or "everyYear"');
  }
  need(['perSecurity', 'shared'].includes(ed.priceRoll ?? 'perSecurity'), 'priceRoll must be "perSecurity" or "shared"');
  need(Array.isArray(ed.securities) && ed.securities.length > 0, 'securities must be a non-empty list');
  const ids = new Set();
  for (let [i, sec] of (Array.isArray(ed.securities) ? ed.securities : []).entries()) {
    sec = sec || {};
    const where = `securities[${i}]${sec?.id ? ` (${sec.id})` : ''}`;
    need(typeof sec.id === 'string' && sec.id && !ids.has(sec.id), `${where}: id must be unique`);
    ids.add(sec.id);
    need(typeof sec.name === 'string' && sec.name, `${where}: name is required`);
    need(Number.isFinite(sec.startPrice) && sec.startPrice > 0, `${where}: startPrice must be positive`);
    const d = sec.dividend || {};
    need(d.pct === undefined || Number.isFinite(d.pct), `${where}: dividend.pct must be a number`);
    need(d.perShare === undefined || Number.isFinite(d.perShare), `${where}: dividend.perShare must be a number`);
    for (const c of conds) {
      for (const s of sums) {
        need(Number.isFinite(sec.moves?.[c]?.[s]), `${where}: moves.${c}["${s}"] must be a number`);
      }
    }
  }
  if (ed.split) need(ed.split.at > 0 && ed.split.ratio > 1, 'split needs "at" > 0 and "ratio" > 1 (or set split to null)');
  if (ed.bust) need(Number.isFinite(ed.bust.at), 'bust.at must be a number (or set bust to null)');
  for (let [i, card] of (Array.isArray(ed.news?.cards) ? ed.news.cards : []).entries()) {
    card = card || {};
    need(typeof card.headline === 'string', `news.cards[${i}]: headline is required`);
    for (const [k, v] of Object.entries(card.effects || {})) need(Number.isFinite(v), `news.cards[${i}]: effect ${k} must be a number`);
    for (const [k, v] of Object.entries(card.dividends || {})) need(Number.isFinite(v), `news.cards[${i}]: extra dividend ${k} must be a number`);
  }
  return errs;
}

// ---------- game ----------

// Start a game from an edition object. `years`/`cash` override the edition's defaults.
export function newGame(ed, players, { years = ed.years, cash = ed.startingCash } = {}) {
  return {
    edition: ed,
    year: 1,
    totalYears: years,
    phase: 'trading',
    startCash: cash,
    securities: ed.securities.map((s) => ({
      id: s.id,
      price: s.startPrice,
      history: [s.startPrice],
      splits: 0,
      busts: 0,
      delisted: false,
    })),
    players: players.map((p) => ({ id: p.id, name: p.name, cash, holdings: {}, ready: false, worthHistory: [cash] })),
    reports: [],
    deck: shuffle(range(0, (ed.news?.cards?.length || 0) - 1)),
    marketDeck: buildMarketDeck(ed),
  };
}

export function action(s, playerId, a) {
  const p = s.players.find((x) => x.id === playerId);
  if (!p) throw new Error('Unknown player.');
  // After the last year: everyone looks over the final year's results, then taps Finish (a 'ready').
  if (s.phase === 'review') {
    if (a.type !== 'ready') throw new Error('Trading is closed.');
    p.ready = !!a.value;
    if (s.players.every((x) => x.ready)) finish(s);
    return;
  }
  if (s.phase !== 'trading') throw new Error('Trading is closed.');
  const lot = s.edition.lotSize || 1;

  if (a.type === 'trade') {
    if (p.ready) throw new Error('You are marked ready. Tap "Keep trading" first.');
    const sec = s.securities.find((x) => x.id === a.sec);
    if (!sec || sec.delisted) throw new Error('That security is not trading.');
    const held = p.holdings[sec.id] || 0;
    let qty;
    if (a.qty === 'max') qty = Math.floor(p.cash / sec.price / lot) * lot;
    else if (a.qty === 'all') qty = -held;
    else qty = Math.trunc(Number(a.qty));
    if (!qty) return;
    if (qty % lot !== 0) throw new Error(`Shares trade in lots of ${lot}.`);
    if (qty > 0 && qty * sec.price > p.cash) throw new Error('Not enough cash.');
    if (qty < 0 && -qty > held) throw new Error(`You only have ${held} shares.`);
    p.cash -= qty * sec.price;
    p.holdings[sec.id] = held + qty;
    if (!p.holdings[sec.id]) delete p.holdings[sec.id];
  } else if (a.type === 'ready') {
    p.ready = !!a.value;
    if (s.players.every((x) => x.ready)) resolveYear(s);
  } else {
    throw new Error('Unknown action.');
  }
}

// The host can close trading without waiting (e.g. someone wandered off).
export function hostAction(s, a) {
  if (a.type === 'advance' && s.phase === 'trading') resolveYear(s);
  else if (a.type === 'advance' && s.phase === 'review') finish(s);
}

function finish(s) {
  for (const p of s.players) p.ready = false;
  s.phase = 'over';
}

function resolveYear(s) {
  const ed = s.edition;
  const { count = 2, sides = 6 } = ed.dice || {};
  const roll = () => Array.from({ length: count }, () => 1 + Math.floor(Math.random() * sides));
  const sum = (dice) => dice.reduce((a, b) => a + b, 0);

  let marketDice = null;
  let marketCard = null;
  let condition;
  if ((ed.market.decide ?? 'roll') === 'cards') {
    if (!s.marketDeck.length || ed.market.reshuffle === 'everyYear') s.marketDeck = buildMarketDeck(ed);
    const card = ed.market.cards[s.marketDeck.pop()];
    condition = card.condition;
    marketCard = { condition, headline: card.headline || '', effects: card.effects || {}, dividends: card.dividends || {} };
  } else {
    marketDice = roll();
    condition = ed.market.roll[sum(marketDice)];
  }
  const sharedDice = ed.priceRoll === 'shared' ? roll() : null;

  let news = null;
  if (ed.news?.enabled !== false && ed.news?.cards?.length) {
    if (!s.deck.length) s.deck = shuffle(range(0, ed.news.cards.length - 1));
    news = ed.news.cards[s.deck.pop()];
  }

  const report = {
    year: s.year,
    marketDice,
    marketCard,
    condition,
    sharedDice,
    news: news && { headline: news.headline, text: news.text || '', effects: news.effects || {}, dividends: news.dividends || {} },
    moves: {},
    dividends: {},
    events: [],
  };

  // 1. Dividends, on prices held through the year, plus any extra per-share payouts from this year's cards.
  const extra = {};
  for (const sec of s.securities) {
    const def = secDef(s, sec.id);
    const fx = (d) => (d?.[def.sector] || 0) + (d?.[def.id] || 0);
    extra[sec.id] = sec.delisted ? 0 : fx(report.marketCard?.dividends) + fx(report.news?.dividends);
  }
  report.extraDividends = Object.fromEntries(Object.entries(extra).filter(([, n]) => n));
  for (const p of s.players) {
    let total = 0;
    for (const sec of s.securities) {
      const q = p.holdings[sec.id] || 0;
      const def = secDef(s, sec.id).dividend || {};
      if (q) total += Math.round(q * ((def.perShare || 0) + (sec.price * (def.pct || 0)) / 100 + extra[sec.id]));
    }
    p.cash += total;
    report.dividends[p.id] = total;
  }

  // 2. Price moves.
  for (const sec of s.securities) {
    if (sec.delisted) continue;
    const def = secDef(s, sec.id);
    const dice = sharedDice || roll();
    const tableMove = def.moves[condition][sum(dice)];
    const fx = (e) => (e?.[def.sector] || 0) + (e?.[def.id] || 0);
    const newsMove = fx(news?.effects) + fx(marketCard?.effects);
    const change = tableMove + newsMove;
    const from = sec.price;
    let to = from + change;
    const move = { from, change, tableMove, newsMove, dice: sharedDice ? null : dice, to, split: false, bust: false };

    if (ed.bust && to <= ed.bust.at) {
      move.bust = true;
      sec.busts++;
      for (const p of s.players) delete p.holdings[sec.id];
      if (ed.bust.relistPrice) {
        to = ed.bust.relistPrice;
        report.events.push({ type: 'bust', sec: sec.id, text: `${def.name} went bust! All shares are wiped out. It relists at ${money(ed, to)}.` });
      } else {
        to = 0;
        sec.delisted = true;
        report.events.push({ type: 'bust', sec: sec.id, text: `${def.name} went bust and is delisted. All shares are wiped out.` });
      }
    } else if (ed.split && to >= ed.split.at) {
      const r = ed.split.ratio;
      move.split = true;
      sec.splits++;
      to = Math.ceil(to / r);
      for (const p of s.players) if (p.holdings[sec.id]) p.holdings[sec.id] *= r;
      report.events.push({ type: 'split', sec: sec.id, text: `${def.name} split ${r}-for-1! Holders now have ${r}× the shares at ${money(ed, to)}.` });
    } else if (to < 1) {
      to = 1; // no bust rule: prices bottom out instead of going negative
    }
    move.to = to;
    sec.price = to;
    sec.history.push(to);
    report.moves[sec.id] = move;
  }

  for (const p of s.players) {
    p.ready = false;
    p.worthHistory.push(netWorth(s, p));
  }
  s.reports.push(report);
  if (s.year >= s.totalYears) s.phase = 'review';
  else s.year++;
}

// ---------- views ----------

export function view(s, playerId) {
  const ed = s.edition;
  return {
    me: playerId,
    title: ed.title,
    tagline: ed.tagline || '',
    currency: ed.currency ?? '$',
    lotSize: ed.lotSize || 1,
    conditions: ed.market.conditions,
    split: ed.split || null,
    year: s.year,
    totalYears: s.totalYears,
    phase: s.phase,
    startCash: s.startCash,
    securities: s.securities.map((sec) => {
      const def = secDef(s, sec.id);
      return {
        id: sec.id,
        name: def.name,
        sector: def.sector || '',
        kind: def.kind || 'stock',
        colour: def.colour || null,
        dividend: def.dividend || {},
        price: sec.price,
        history: sec.history,
        delisted: sec.delisted,
        splits: sec.splits,
        busts: sec.busts,
      };
    }),
    players: s.players.map((p) => ({
      id: p.id,
      name: p.name,
      cash: p.cash,
      holdings: p.holdings,
      ready: p.ready,
      worth: netWorth(s, p),
      worthHistory: p.worthHistory,
    })),
    reports: s.reports,
  };
}

// ---------- helpers ----------

function secDef(s, id) {
  return s.edition.securities.find((x) => x.id === id);
}

function netWorth(s, p) {
  return p.cash + s.securities.reduce((t, sec) => t + (p.holdings[sec.id] || 0) * sec.price, 0);
}

function money(ed, n) {
  return `${ed.currency ?? '$'}${n.toLocaleString('en')}`;
}

// Indices into market.cards, each repeated `count` times, shuffled.
function buildMarketDeck(ed) {
  if ((ed.market.decide ?? 'roll') !== 'cards') return [];
  return shuffle(ed.market.cards.flatMap((c, i) => Array(c.count || 1).fill(i)));
}

function range(a, b) {
  return b < a ? [] : Array.from({ length: b - a + 1 }, (_, i) => a + i);
}

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// ---------- balance simulation (used by the edition editor) ----------

// For each security: a lone player puts all their starting cash into it in year 1 and holds to the end.
// Returns final net-worth stats, plus a cash-only baseline.
export function simulate(ed, { games = 1000 } = {}) {
  const results = [];
  for (const sec of ed.securities) {
    const finals = [];
    let busts = 0;
    let splits = 0;
    for (let g = 0; g < games; g++) {
      const s = newGame(ed, [{ id: 'p', name: 'p' }]);
      action(s, 'p', { type: 'trade', sec: sec.id, qty: 'max' });
      while (s.phase !== 'over') {
        hostAction(s, { type: 'advance' });
        const m = s.reports[s.reports.length - 1].moves[sec.id];
        if (m?.bust) busts++;
        if (m?.split) splits++;
      }
      finals.push(s.players[0].worthHistory[s.players[0].worthHistory.length - 1]);
    }
    finals.sort((a, b) => a - b);
    results.push({
      id: sec.id,
      name: sec.name,
      colour: sec.colour,
      mean: Math.round(finals.reduce((a, b) => a + b, 0) / games),
      p10: finals[Math.floor(games * 0.1)],
      p50: finals[Math.floor(games * 0.5)],
      p90: finals[Math.floor(games * 0.9)],
      min: finals[0],
      max: finals[games - 1],
      bustsPerGame: busts / games,
      splitsPerGame: splits / games,
    });
  }
  return { startCash: ed.startingCash, years: ed.years, results };
}
