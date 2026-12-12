// Breakaway client. The hub calls renderBoard() for shared screens and renderSeat() for a player's device.
// The TV shows everything public: the table (the decks, the card just drawn, the deal just turned up and the last thing
// that happened), the stock ticker and everyone's progress.
// A phone shows what's private (your hand and your financial statement) and the controls you need right now.
import { esc } from '/lib/net.js';
import { count, flow, money } from '/lib/format.js';
import { boardHead, hero, onActions, playAgain, player, thinking } from '/lib/game-ui.js';
// Same rules as the server.
const annuity = (balance, rate, n) => Math.ceil((balance * rate) / (1 - (1 + rate) ** -n) / 10) * 10;
const paymentAfter = (d, balance) =>
  balance <= 0 ? 0 : d.left ? annuity(balance, d.rate, d.left) : Math.max(10, Math.round((d.payment * balance) / d.balance / 10) * 10);
const CARD_RATE = 0.03;

// ---------- what an action changes (shown beside its button) ----------
// The splurge roll your savings buy (see DISCIPLINE below; cash in hand doesn't count), as it is and after a change in
// savings and expenses. More expenses need more months saved, so borrowing can cost you your roll and repaying can win it.
const rollFor = (saved, expenses) => DISCIPLINE.find((d) => saved >= d.months * expenses)?.need ?? null;
const rollName = (n) => (n ? `${n}+` : 'no roll');
const rollNow = (me) => rollFor(me.fund, me.expenses);
// '' if the roll doesn't change; otherwise "splurge roll 2+ → 4+", coloured by whether it gets better or worse.
function rollShift(me, dFund, dExpenses = 0) {
  const was = rollNow(me);
  const now = rollFor(Math.max(0, me.fund + dFund), me.expenses + dExpenses);
  if (was === now) return '';
  const worse = (now ?? 7) > (was ?? 7);
  return `<span class="${worse ? 'bad' : 'good'}">splurge roll ${rollName(was)} → ${rollName(now)}</span>`;
}
// The moment passive income beats expenses you retire and win ("First to retirement"), or may choose to retire
// ("Richest at"). Anything that would get you there says so beside its button. '' if it wouldn't.
function retireShift(me, dPassive, dExpenses = 0) {
  if (me.retiredAt || me.canRetire || me.passive + dPassive <= me.expenses + dExpenses) return '';
  return me.richest ? '<b class="good">you could retire</b>' : '<b class="good">you retire and win!</b>';
}
// "Richest at": payday once the salary (and its tax) stops, the pension starts and the children cost nothing.
const kidsCost = (me) => (me.grown ? 0 : me.kids * me.perChild);
const retiredPayday = (me) => me.payday - me.salary + me.tax + me.pension + kidsCost(me);
function retireHtml(me) {
  if (!me.richest || me.retiredAt) return '';
  const after = retiredPayday(me);
  if (me.canRetire) {
    const kids = kidsCost(me) ? `, your children cost nothing (${money(kidsCost(me))} less)` : '';
    return `<div class="ba-retire"><button class="big wide" data-act="retire">🏖️ Retire</button>
      <p class="small muted">Your ${money(me.salary)} salary and its ${money(me.tax)} tax stop; you get a ${money(me.pension)} pension instead${kids}: payday ${money(me.payday)} → <b class="${after < me.payday ? 'bad' : 'good'}">${money(after)}</b>. Retirees can take consulting work at their old salary when the card comes up. You can’t go back to work.</p></div>`;
  }
  return '';
}
const joinBits = (bits) => bits.filter(Boolean).join(' · ');
// How much a $1,000 repayment takes off a debt's monthly payment (a bank loan saves its interest).
const repaySaves = (me, d) => {
  if (d.free || !d.balance) return 0;
  const part = Math.min(1000, d.balance);
  return Math.round(((d.payment - paymentAfter(d, d.balance - part)) * 1000) / part);
};
// The debt that a $1,000 repayment helps most, as { name, saves } (per $1,000, a month), or null.
function bestRepay(me) {
  const all = me.debts.map((d) => ({ name: d.name, saves: repaySaves(me, d) }));
  if (me.loan) all.push({ name: 'Bank loan', saves: Math.round(1000 * me.bankRate) });
  return all.sort((a, b) => b.saves - a.saves).find((x) => x.saves > 0) ?? null;
}

const nameOf = (v, id, viewerId) => (id === viewerId ? 'You' : esc(player(v, id)?.name ?? '?'));
const COLORS = ['#f59e0b', '#38bdf8', '#f472b6', '#a3e635', '#c084fc', '#fb7185'];
const colorOf = (v, id) => COLORS[v.players.findIndex((p) => p.id === id) % COLORS.length];
const pct = (p) => Math.max(0, Math.min(100, Math.round((p.passive / Math.max(1, p.expenses)) * 100)));
const richest = (v) => v.goal === 'richest';
const lastAge = (v) => v.endAge;
// Net worth (shares in it are marked to today's prices).
const worthHtml = (p) => `<b class="${p.worth.net < 0 ? 'bad' : ''}">${money(p.worth.net)}</b>`;
const row = (k, val, cls = '') => `<div class="ba-kv ${cls}"><span>${k}</span><b>${val}</b></div>`;

const TYPE = { house: 'house', condo: 'condo', plex: 'plex', apartment: 'apartment block', land: 'land', business: 'business', mall: 'strip mall' };
// How things that happen at once look in the list of draws.
const HAPPEN = {
  splurge: '🛍️ Splurge', news: '📰 Company news', boost: '📈 Boom', expense: '🔧 Repair bill',
  rate: '🏦 Interest rates', shock: '📉 Market shock', baby: '👶 New baby', laidoff: '📦 Laid off', consult: '💼 Consulting',
};

const BET_NAMES = { evens: 'Over 7', boxcars: 'Boxcars', jackpot: 'Jackpot' };
const BETS = [
  { id: 'evens', name: 'Over 7', note: '8+ on two dice · pays 2×', max: 5000 },
  { id: 'boxcars', name: 'Boxcars', note: 'double six · pays 30×', max: 2000 },
  { id: 'jackpot', name: 'Jackpot', note: 'three 5s or 6s · pays 90×', max: 1000 },
];
const PIPS = { 1: [5], 2: [1, 9], 3: [1, 5, 9], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] };
const seenRoll = new WeakMap();
function diceHtml(v, el) {
  if (!v.dice || !v.casino) return '';
  const fresh = seenRoll.get(el) !== v.rollId;
  seenRoll.set(el, v.rollId);
  const die = (n) => `<div class="ba-die">${Array.from({ length: 9 }, (_, i) => `<i class="${PIPS[n].includes(i + 1) ? 'on' : ''}"></i>`).join('')}</div>`;
  return `<div class="ba-dice ${fresh ? 'rolling' : ''}">${v.dice.map(die).join('')}</div>`;
}

const returnOf = (d) => (d.cf > 0 ? `${Math.round(((d.cf * 12) / d.down) * 100)}%/yr` : '');

// ---------- the table (shared screen) ----------

// A deal's numbers: down payment, cash flow, and the small print.
const dealFacts = (d) => `${row('Down', money(d.down), 'strong')}
    ${row('Cash flow', `${flow(d.cf)}/mo`, d.cf > 0 ? 'good' : d.cf < 0 ? 'bad' : '')}
    <div class="ba-dealfoot muted">${esc(TYPE[d.type])} · price ${money(d.price)}${d.units ? ` · ${d.units} units` : ''}${d.acres ? ` · ${d.acres} acres` : ''}${returnOf(d) ? ` · ${returnOf(d)}` : ''}</div>`;

// A share's dividend, to the cent (most are under a dollar), and what it pays on today's price.
const cents = (n) => `$${n.toFixed(2)}`;
const yieldOf = (t) => (t.dividend && t.price ? `${((t.dividend / t.price) * 100).toFixed(1)}%` : '');
// A little chart of the last few years' prices.
function spark(history, w = 80, h = 18) {
  if (!history || history.length < 2) return `<svg class="ba-spark" width="${w}" height="${h}"></svg>`;
  const lo = Math.min(...history);
  const hi = Math.max(...history);
  const x = (i) => ((i / (history.length - 1)) * (w - 2) + 1).toFixed(1);
  const y = (p) => (hi === lo ? h / 2 : h - 2 - ((p - lo) / (hi - lo)) * (h - 4)).toFixed(1);
  const up = history[history.length - 1] >= history[0];
  return `<svg class="ba-spark ${up ? 'up' : 'down'}" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><polyline points="${history.map((p, i) => `${x(i)},${y(p)}`).join(' ')}"/></svg>`;
}

function tickerHtml(v) {
  return `${v.crash ? '<p class="ba-crash">📉 The market crashed this year</p>' : ''}<ul class="ba-ticker">${v.prices
    .map((t) => {
      const arrow = t.move > 0 ? '<i class="up">▲</i>' : t.move < 0 ? '<i class="down">▼</i>' : '<i>·</i>';
      return `<li class="${t.index ? 'index' : ''}"><b>${t.sym}</b>${spark(t.history)}<span class="price">${arrow} ${money(t.price)}</span><small class="muted">${esc(t.name)}${t.index ? '' : ` · ${esc(t.type)}`}${t.dividend ? ` · pays ${yieldOf(t)}` : ''}</small></li>`;
    })
    .join('')}</ul>`;
}

// What happened last: a splurge, a market card, a sale, a purchase.
function cardHtml(v, c) {
  if (!c) return '';
  let tone = 'market';
  let label = 'Market';
  let head = esc(c.title || '');
  let body = '';
  switch (c.kind) {
    case 'news': {
      tone = c.good ? 'market good' : 'market bad';
      label = 'Company news';
      head = `${esc(c.name)} <span class="ba-sym">${c.sym}</span>`;
      body = `<div class="ba-price">${money(c.was)} → ${money(c.price)}</div><p>${esc(c.title)}. ${esc(c.typeName)}.</p>`;
      break;
    }
    case 'rate':
      tone = c.by > 0 ? 'market bad' : 'market good';
      body = `<div class="ba-price">${Math.round(v.bankRate * 100)}%<small> bank rate now</small></div><p>${esc(c.text)}</p>`;
      break;
    case 'shock':
    case 'expense':
      tone = 'market bad';
      body = `<p>${esc(c.text)}</p>`;
      break;
    case 'boost':
      tone = 'market good';
      body = `<p>${esc(c.text)}</p>`;
      break;
    case 'baby':
      tone = 'life';
      label = 'Life';
      head = '👶 A new baby';
      body = `<p>Another mouth to feed: expenses go up for good.</p>`;
      break;
    case 'consult':
      label = 'Life';
      head = '💼 Consulting work';
      body = '<p>Only a retiree can take it: anyone still working already has a job, so it passes them by.</p>';
      break;
    case 'laidoff':
      tone = 'market bad';
      label = 'Life';
      head = '📦 Laid off';
      body = `<p>A month of costs with no salary: passive income still comes in. The next turn (and its payday) is missed.</p>`;
      break;
    case 'offer': {
      const by = esc(player(v, c.by).name);
      tone = c.passed ? 'market' : 'deal';
      const what = c.passed ? `passed by ${by}` : c.bought ? `bought by ${by}${c.negotiated ? ', negotiated' : ''}` : `turned up by ${by}`;
      label = `${esc(v.sizes[c.size].name)} · ${what}`;
      body = dealFacts(c) + (c.text ? `<p>${esc(c.text)}</p>` : '');
      break;
    }
    case 'sell':
      tone = 'market good';
      label = `${esc(player(v, c.by).name)} sells`;
      body = `<p>${esc(c.sold)} for ${money(c.offer)}${c.offer !== c.net ? `, ${money(c.net)} after the mortgage` : ''}.</p>`;
      break;
    case 'status': {
      tone = 'splurge';
      label = `Splurge · ${c.tierName}`;
      if (c.showOff) {
        body = `<div class="ba-price">${money(c.cost)}</div><p>Already owns every status symbol going, so pays a month’s upkeep showing them off.</p>`;
        break;
      }
      const seller = c.seller && player(v, c.seller);
      const old = c.retires && player(v, c.retires);
      body = `<div class="ba-symbol">${c.icon} ${esc(c.name)}</div>
        <div class="ba-price">${money(c.cost)}<small> ${seller ? `used, from ${esc(seller.name)}` : 'new from the showroom'}</small></div>
        ${row('Upkeep', `${money(c.upkeep)} a month`, 'bad')}
        <p>${esc(c.text)}${seller ? ` ${esc(seller.name)} gets the money and is rid of the upkeep.` : ''}${old ? ` ${esc(old.name)}’s is worn out and nobody will buy it.` : ''}</p>`;
      break;
    }
    case 'splurge':
      tone = 'splurge';
      label = `Splurge · ${c.tierName}`;
      body = `<div class="ba-price">${money(c.cost)}</div>
        ${c.perChild ? `<p>${c.amount ? `${money(c.amount)} + ` : ''}${money(c.perChild)} for each child.</p>` : ''}
        ${c.finance ? `<p>${c.finance.declined ? 'Finance declined: too much debt already.' : `Or finance it: ${money(c.finance.down)} down, then ${money(c.finance.payment)} a month for ${c.finance.term} paydays.`}</p>` : ''}
        ${c.text ? `<p>${esc(c.text)}</p>` : ''}`;
      break;
    default:
      return '';
  }
  if (c.discipline) {
    const d = c.discipline;
    body += `<div class="ba-discipline ${c.resisted ? 'won' : 'lost'}">🧘 ${d.months} months saved: needed ${d.need}+, rolled ${d.roll}. ${c.resisted ? '<b>Resisted!</b>' : 'Gave in.'}</div>`;
  }
  // Whose card it was, unless the label already says.
  const who = c.by && !['offer', 'sell'].includes(c.kind) ? ` · ${esc(player(v, c.by)?.name ?? '')}` : '';
  return `<article class="ba-card ${tone}"><header>${label}${who}</header><h2>${head}</h2>${body}</article>`;
}

function casinoHtml(v) {
  const c = v.casino;
  if (!c) return '';
  const last = c.bets.at(-1);
  const tone = last.won ? 'market good' : 'market bad';
  return `<article class="ba-card ${tone}"><header>Casino · the house always wins</header><h2>🎰 ${esc(player(v, c.by).name)}’s night out</h2>
    <div class="ba-price">${esc(last.name)} ${last.won ? `wins ${money(last.back)}` : `loses ${money(last.stake)}`}<small> on ${esc(BET_NAMES[last.bet])}</small></div>
    ${c.bets.slice(0, -1).map((b) => row(esc(b.name), `${b.won ? '+' : '−'}${money(b.won ? b.back - b.stake : b.stake)} · ${esc(BET_NAMES[b.bet])}`, b.won ? 'good' : 'bad')).join('')}
    ${c.pending.length ? '<p>Everyone else may place one bet.</p>' : ''}</article>`;
}

function drawnHtml(v) {
  if (!v.drawn.length) return '';
  const who = esc(player(v, v.current)?.name ?? '');
  return `<div class="ba-drawn"><span class="muted">${who} drew</span>${v.drawn.map((d) => (d.keep ? '<span class="ba-chip keep">🂠 to hand</span>' : `<span class="ba-chip">${HAPPEN[d.kind]}</span>`)).join('')}</div>`;
}

// ---------- status ----------

function status(v, viewerId) {
  if (v.phase === 'over') return '';
  const p = player(v, v.current);
  const you = v.current === viewerId;
  const a = nameOf(v, v.current, viewerId);
  const dots = p.bot ? thinking() : '';
  const waiting = v.waiting.length ? ` <span class="muted">Waiting for ${v.waiting.map(esc).join(', ')}.</span>` : '';
  const line = {
    draw: `${a}: payday, then draw.`,
    splurge: `${a} ${you ? 'have' : 'has'} a splurge to pay for.`,
    deal: `${a} ${you ? 'are' : 'is'} deciding whether to buy the deal.`,
    play: `${a} ${you ? 'are' : 'is'} playing ${you ? 'your' : 'their'} turn.`,
  }[v.phase];
  return `${line}${dots}${waiting}`;
}

function finalHtml(v, viewerId) {
  const rich = richest(v);
  const why = { free: '', time: rich ? `Time’s up at ${v.age}: the richest wins.` : `Time’s up at ${v.age}: closest to retiring wins.`, bankrupt: 'Everyone went bankrupt.' }[v.endReason];
  const rows = v.standings
    .map((id, i) => {
      const p = player(v, id);
      const tag = p.retiredAt ? `<span class="ba-tag free">Retired at ${p.retiredAt}</span>` : p.out ? '<span class="ba-tag out">Bankrupt</span>' : `<span class="muted">${pct(p)}% of the way</span>`;
      const score = rich
        ? `${worthHtml(p)}<span class="muted">passive ${money(p.passive)}</span>`
        : `<b>${money(p.passive)}</b><span class="muted">/ ${money(p.expenses)} · worth ${money(p.worth.net)}</span>`;
      return `<li class="${v.winners.includes(id) ? 'win' : ''}"><span class="rank">${i + 1}</span><span class="grow">${nameOf(v, id, viewerId)} ${tag}</span>${score}</li>`;
    })
    .join('');
  return hero({
    icon: rich ? '💰' : '🏝️',
    title: winnerTitle(v, viewerId, '!'),
    sub: why,
    extra: `<ol class="ba-final">${rows}</ol><div class="muted small">${rich ? 'Net worth · passive income a month' : 'Passive income / monthly expenses · net worth'}</div>`,
  });
}

// Everyone's portfolio, revealed when the game ends: what they own (with its income), what they owe and what it adds up
// to, in finishing order.
function portfoliosHtml(v, viewerId) {
  const note = (t) => `<small class="muted"> · ${t}</small>`;
  const cards = v.standings
    .map((id) => {
      const p = player(v, id);
      const owned = [
        p.cash && row('Cash', money(p.cash)),
        p.fund && row(`Savings fund${note(`${flow(p.fundIncome)}/mo`)}`, money(p.fund)),
        ...p.stocks.map((st) => {
          const g = Math.round(st.qty * (st.price - st.avg));
          const bits = [`paid ${money(st.avg)}`, g && `<span class="${g < 0 ? 'bad' : 'good'}">${flow(g)}</span>`, st.dividend && `${flow(st.qty * st.dividend)}/mo`].filter(Boolean);
          return row(`${count(st.qty)} ${esc(st.sym)}${note(bits.join(', '))}`, money(st.qty * st.price));
        }),
        p.home && row('Home', money(p.home)),
        ...p.assets.map((a) => row(`${esc(a.title)}${note(`${flow(a.cf)}/mo${a.mortgage ? `, owes ${money(a.mortgage)}` : ''}`)}`, money(a.price))),
        ...p.toys.map((t) => row(`${t.icon} ${esc(t.name)}${note(`${money(t.upkeep)}/mo upkeep${t.wreck ? ', worn out' : ''}`)}`, '—')),
      ].filter(Boolean);
      const owed = [
        ...p.debts.map((d) => row(esc(d.name), money(d.balance), 'bad')),
        p.loan && row('Bank loan', money(p.loan), 'bad'),
      ].filter(Boolean);
      const mortgages = p.assets.reduce((t, a) => t + (a.mortgage || 0), 0);
      return `<div class="panel ba-portfolio ${v.winners.includes(id) ? 'win' : ''}" style="--c:${colorOf(v, id)}">
        <div class="row"><i class="ba-token">${esc(p.name[0])}</i><b class="grow">${nameOf(v, id, viewerId)} <span class="muted small">${esc(p.job)}</span></b>${worthHtml(p)}</div>
        ${owned.join('') || '<p class="muted small">Owns nothing.</p>'}
        ${mortgages ? row('Mortgages', money(mortgages), 'bad') : ''}${owed.join('')}
        ${row(`Passive income${note(`against ${money(p.expenses)}/mo expenses`)}`, `${money(p.passive)}/mo`, 'total')}
      </div>`;
    })
    .join('');
  return `<section class="ba-portfolios"><h3>Portfolios</h3><div class="ba-portfolio-grid">${cards}</div></section>`;
}

// "You retired at 47!", "Ann is the richest at 65: $1,234,000", ...
function winnerTitle(v, viewerId, bang = '') {
  const w = v.winners[0];
  if (!w) return 'Nobody wins';
  const p = player(v, w);
  const you = w === viewerId;
  if (richest(v)) return `${you ? 'You’re' : `${esc(p.name)} is`} the richest at ${v.age}: ${money(p.worth.net)}${bang}`;
  if (p.retiredAt) return you ? `You retired at ${p.retiredAt}${bang}` : `${esc(p.name)} retires at ${p.retiredAt}${bang}`;
  return you ? `You win${bang}` : `${esc(p.name)} wins${bang}`;
}

function playersHtml(v, viewerId) {
  return `<ul class="ba-players">${v.players
    .map((p) => {
      const cls = [p.id === v.current && 'cur', p.retiredAt && 'free', p.out && 'out'].filter(Boolean).join(' ');
      const flags = [p.retiredAt && `🏝️ Retired at ${p.retiredAt}`, p.out && 'Bankrupt', p.restarts && `💥 ${p.restarts > 1 ? `${p.restarts} fresh starts` : 'Fresh start'}`, p.skip && 'Laid off', p.charity && `🤝 ${p.charity}`, p.kids && !p.grown && '👶'.repeat(p.kids), ...p.toys.map((t) => `${t.icon}${t.wreck ? ' (worn out)' : ''}`)].filter(Boolean);
      return `<li class="${cls}" style="--c:${colorOf(v, p.id)}">
        <div class="row"><i class="ba-token">${esc(p.name[0])}</i><b class="grow">${p.bot ? '🤖 ' : ''}${nameOf(v, p.id, viewerId)} <span class="muted small">${esc(p.job)}${p.bot && p.style ? ` · ${p.style}` : ''}</span></b><span class="ba-handsize" title="cards in hand">🂠 ${p.handSize}</span><span class="ba-cash">${money(p.cash)}</span></div>
        <div class="ba-bar"><i style="width:${pct(p)}%"></i></div>
        <div class="row small muted"><span class="grow">Passive ${money(p.passive)} / ${money(p.expenses)}</span><span>Payday ${money(p.payday)}</span></div>
        <div class="row ba-worth"><span class="grow small muted">Net worth</span>${worthHtml(p)}</div>
        ${flags.length ? `<div class="small">${flags.join(' · ')}</div>` : ''}
      </li>`;
    })
    .join('')}</ul>`;
}

function symbolsHtml(v) {
  const rows = v.symbols
    .map((y) => {
      const owner = y.owner && player(v, y.owner);
      const state = !owner
        ? '<span class="muted">In the showroom</span>'
        : `<span style="color:${colorOf(v, y.owner)}">${esc(owner.name)}</span>${y.worn ? ' <span class="ba-tag worn">worn out</span>' : ` <span class="muted small">${'●'.repeat(y.sales)}${'○'.repeat(v.resales - y.sales)}</span>`}`;
      return `<li><span class="ic">${y.icon}</span><div class="grow"><b>${esc(y.name)}</b><div class="small">${state}</div></div>
        <div class="num"><b>${money(y.nextPrice)}</b><div class="small muted">${money(y.upkeepNow)}/mo</div></div></li>`;
    })
    .join('');
  return `<h3>Status symbols</h3><ul class="ba-symbols">${rows}</ul><div class="small muted">Price to the next buyer · upkeep · ● resales used</div>`;
}

// A face-down deck: a stack whose thickness shows roughly how many cards are left.
function pileHtml(label, n, cls) {
  const layers = Math.max(1, Math.min(5, Math.ceil(n / 10)));
  const edge = Array.from({ length: layers }, (_, i) => `${(i + 1) * 2}px ${(i + 1) * 2}px 0 ${i % 2 ? '#d6d3c4' : '#f5f2e3'}`).join(', ');
  return `<div class="ba-pile ${cls}"><div class="ba-back" style="box-shadow: ${edge}, ${layers * 2 + 4}px ${layers * 2 + 6}px 14px #0009"><b>${label}</b><small>${n} cards</small></div></div>`;
}
const slotHtml = (text) => `<div class="ba-slot">${text}</div>`;

// The table: the last thing that happened along the top; the draw deck with what was just drawn beside it; the two deal
// decks with the deal just turned up beside them.
// The table redraws on every change; only something new (a new card, a new event) plays its entrance animation.
const seenOnTable = new WeakMap();
function fresh(el, slot, key) {
  const seen = seenOnTable.get(el) || {};
  seenOnTable.set(el, { ...seen, [slot]: key });
  return seen[slot] !== key ? ' enter' : '';
}
const entering = (html, cls) => html.replace('class="ba-card ', `class="ba-card${cls} `);

function feltHtml(v, el) {
  const last = v.log.at(-1);
  const c = v.card;
  const happening = v.casino
    ? entering(casinoHtml(v), fresh(el, 'card', `casino:${v.rollId}`))
    : c && entering(cardHtml(v, c), fresh(el, 'card', `${c.kind}:${c.id}:${c.resisted}:${c.done}`));
  const d = v.dealCard;
  const deal = d && entering(cardHtml(v, d), fresh(el, 'deal', `${d.id}:${d.passed}:${d.bought}`));
  const lastCls = fresh(el, 'last', `${v.log.length}:${last}`);
  return `<section class="ba-felt">
    ${last ? `<div class="ba-last${lastCls}">${esc(last)}</div>` : ''}
    <div class="ba-zones">
      <div class="ba-zone">
        <div class="ba-cards">${pileHtml('Breakaway', v.deckLeft, 'pile-game')}
          <div class="ba-faceup">${happening || slotHtml('Life and market cards land here')}</div></div>
        <div class="ba-caption">${drawnHtml(v)}${diceHtml(v, el)}</div>
      </div>
      <div class="ba-zone">
        <div class="ba-cards">${pileHtml('Small deals', v.smallLeft, 'pile-small')}${pileHtml('Large deals', v.largeLeft, 'pile-large')}
          <div class="ba-faceup">${deal || slotHtml('Play an opportunity to turn up a deal')}</div></div>
      </div>
    </div>
  </section>`;
}

export function renderBoard(el, ctx) {
  const v = ctx.view;
  el.className = 'g-board ba-board';
  onActions(el, ctx);
  const cur = v.current && player(v, v.current);
  const skip = ctx.isOwner && cur && !cur.bot ? `<button class="ba-skip" data-act="skip">Skip ${esc(cur.name)}</button>` : '';
  const again = v.phase === 'over' ? playAgain(ctx) : '';
  const goal = richest(v) ? `Richest at <b>${lastAge(v)}</b>` : '<b>First to retire</b>';
  const facts = `<span>${goal}</span><span>Bank rate <b>${Math.round(v.bankRate * 100)}%</b></span><span>Age <b>${v.age}</b></span>`;
  el.innerHTML = `${boardHead(ctx, 'Breakaway', '', facts)}
    ${v.phase === 'over' ? finalHtml(v, null) + portfoliosHtml(v, null) : ''}
    <div class="ba-layout">
      <section class="ba-main">
        ${v.phase === 'over' ? `<div class="row">${again}</div>` : `<div class="ba-status panel"><div class="grow">${status(v, null)}</div>${skip}</div>`}
        <section class="ba-now">
          ${feltHtml(v, el)}
          <div class="panel"><h3>Stocks</h3>${tickerHtml(v)}<div class="small muted">Prices move once a year · trade with a market card on your turn · ${Math.round(v.tradeFee * 100)}% fee each way</div></div>
        </section>
      </section>
      <aside class="ba-side">
        <section class="panel">${playersHtml(v, null)}</section>
        <section class="panel">${symbolsHtml(v)}</section>
      </aside>
    </div>`;
  fitCards(el);
}

// Face-up cards on the table are a fixed size; a long one (a used status symbol, a splurge with finance) shrinks its
// text until it fits.
function fitCards(el) {
  for (const card of el.querySelectorAll('.ba-faceup .ba-card')) {
    let size = 100;
    while (card.scrollHeight > card.clientHeight + 1 && size > 55) {
      size -= 5;
      card.style.fontSize = `${0.84 * (size / 100)}em`;
    }
  }
}

// ---------- seat (a player's device) ----------

let draft = { key: null, tab: 'summary', landing: null, loan: 1000, save: 1000, repay: null, repayAmt: 0, stake: 100, chip: null, stock: null, qty: 0, neg: false };

function stepper(name, value, { min = 0, max = Infinity, steps = [1] }) {
  const btn = (d) => `<button data-act="step" data-step="${name}" data-by="${d}" ${value + d < min || value + d > max ? 'disabled' : ''}>${d > 0 ? '+' : '−'}${count(Math.abs(d))}</button>`;
  return `<div class="ba-stepper">${[...steps].reverse().map((d) => btn(-d)).join('')}<b>${count(value)}</b>${steps.map(btn).join('')}</div>`;
}

function betPanel(me, title, leave) {
  draft.stake = Math.max(100, Math.min(draft.stake || 100, 5000));
  return `<h3>🎰 ${title}</h3>
    <p class="muted small">Stake from your cash (${money(me.cash)}). Every bet loses a sixth of its stake on average.</p>
    ${stepper('stake', draft.stake, { min: 100, max: 5000, steps: [100, 1000] })}
    <div class="ba-bets">${BETS.map((b) => `<button class="big" data-act="bet" data-bet="${b.id}" ${draft.stake > Math.min(b.max, me.cash) ? 'disabled' : ''}><b>${b.name}</b><small>${b.note} · max ${money(b.max)}</small></button>`).join('')}</div>
    ${leave}`;
}

// How a card in your hand reads, and what you can do with it now.
function handCardHtml(v, me, c, playing) {
  const discard = playing ? `<button class="ba-link" data-act="discard" data-discard="${c.id}">Discard</button>` : '';
  const canPlay = playing && !v.played; // one play a turn; discarding is always allowed
  let title = '';
  let text = '';
  let acts = '';
  switch (c.kind) {
    case 'opportunity': {
      // Opportunities are shown as one stack: c.n of them.
      const large = v.sizes.large.cards;
      title = `🔑 Opportunity${c.n > 1 ? ` ×${c.n}` : ''}`;
      text = `Play 1 to turn up a small deal, or ${large} together for a large deal.`;
      if (canPlay)
        acts = `<div class="row"><button class="primary grow" data-act="opp" data-size="small">Small deal (1)</button>
          <button class="grow" data-act="opp" data-size="large" ${c.n < large ? 'disabled' : ''}>Large deal (${large})</button></div>`;
      break;
    }
    case 'sell': {
      title = `🤝 ${esc(c.title)}`;
      const each = { plex: 'unit', apartment: 'unit', land: 'acre' }[c.target];
      text = c.pct != null ? `Any ${TYPE[c.target]}: ${c.pct >= 0 ? '+' : '−'}${Math.round(Math.abs(c.pct) * 100)}% on what you paid.` : `${c.biz ? 'That business' : `Any ${TYPE[c.target]}`}: ${money(c.price ?? c.unit)}${each ? ` a ${each}` : ''}.`;
      if (!c.offers.length) text += ' <span class="muted">You own nothing it wants yet.</span>';
      else if (canPlay)
        acts = c.offers
          .map((o) => {
            const net = o.offer - o.mortgage;
            return `<div class="ba-offer"><div class="grow small">${esc(o.title)}<div class="muted">${money(o.offer)}${o.mortgage ? ` − ${money(o.mortgage)} mortgage` : ''} · paid ${money(o.down)} · ${flow(o.cf)}/mo</div>
              <div class="muted">After: ${joinBits([`passive ${money(me.passive)} → ${money(me.passive - o.cf)}`, `payday ${money(me.payday - o.cf)}`])}</div></div>
              <button class="${net > o.down ? 'primary' : ''}" data-act="sell" data-sell="${c.id}" data-asset="${o.id}">Sell: ${money(net)}</button></div>`;
          })
          .join('');
      break;
    }
    case 'casino':
      title = '🎰 Casino chip';
      text = 'Place one bet; then everyone else may join in.';
      if (canPlay && !v.casino) acts = draft.chip === c.id ? betPanel(me, 'One bet', '<button class="big wide" data-act="nochip">Not now</button>') : `<button data-act="chip" data-chip="${c.id}">Play: place a bet</button>`;
      break;
    case 'charity':
      title = '🤝 Charity';
      text = `Give ${money(c.gift)} (10% of your income): for three turns, draw two cards and keep both.`;
      if (canPlay) acts = `<button data-act="play" data-play="${c.id}" ${c.gift > me.cash || me.charity ? 'disabled' : ''}>Give ${money(c.gift)}</button>`;
      break;
    case 'negotiate':
      title = '🗣️ Negotiate';
      text = '25% off the down payment of a deal you buy: a cut in the price, so you own it for less than it’s worth and your net worth goes up by the saving.';
      break;
    case 'transfer': {
      title = '💳 Balance transfer';
      text = `Your credit cards cost nothing for ${c.paydays} paydays. A ${Math.round(c.feePct * 100)}% fee is added to the balance.`;
      if (!c.balance) text += ' <span class="muted">Nothing on your cards yet.</span>';
      else if (c.active) text += ' <span class="muted">Your cards are interest-free already.</span>';
      else if (canPlay) acts = `<button class="primary" data-act="play" data-play="${c.id}">Move ${money(c.balance)} to 0% (fee ${money(c.fee)})</button>`;
      break;
    }
    case 'market':
      title = '📈 Market';
      text = v.marketOpen ? 'The market is open: trade in 📈 Market.' : 'Buy and sell any shares at today’s prices, as many trades as you like, for the rest of this turn. (Without it, you get one trade a turn.)';
      if (canPlay && !v.marketOpen) acts = `<button class="primary" data-act="play" data-play="${c.id}">Open the market</button>`;
      break;
    case 'consult':
      title = '💼 Consulting';
      text = `A month’s work at your old salary, after tax: ${money(c.pay)} now. Retirees only.`;
      if (canPlay) acts = `<button class="primary" data-act="play" data-play="${c.id}">Play: +${money(c.pay)}</button>`;
      break;
  }
  return `<li class="ba-handcard ${c.kind}"><div class="row"><b class="grow">${title}</b>${discard}</div><div class="small">${text}</div>${acts}</li>`;
}

function handHtml(v, me, playing) {
  const over = me.hand.length > v.handLimit;
  return `<h3>Your hand <span class="muted small">· ${me.hand.length} of ${v.handLimit}${over ? ` · <span class="bad">discard ${me.hand.length - v.handLimit} before you end your turn</span>` : ''}</span></h3>
    ${playing && v.played ? '<p class="muted small">You’ve made your play this turn. You can still sell shares, save, borrow and repay.</p>' : ''}
    ${me.hand.length ? `<ul class="ba-hand">${stacked(me.hand).map((c) => handCardHtml(v, me, c, playing)).join('')}</ul>` : '<p class="muted small">No cards.</p>'}`;
}

// Opportunity cards are all alike, so the hand shows them as one stack (in place of the first).
function stacked(hand) {
  const opps = hand.filter((c) => c.kind === 'opportunity');
  return hand.filter((c) => c.kind !== 'opportunity' || c === opps[0]).map((c) => (c.kind === 'opportunity' ? { ...c, n: opps.length } : c));
}

// The deal your opportunity cards turned up: buy it or pass.
function offerHtml(v, me) {
  const d = v.offer;
  const down = draft.neg && me.hasNegotiate ? me.negotiated : d.down;
  const short = down - me.cash;
  const need = Math.ceil(short / 1000) * 1000;
  const neg = me.hasNegotiate ? `<label class="small ba-neg"><input type="checkbox" data-act="neg" ${draft.neg ? 'checked' : ''}> Use Negotiate: 25% off the down payment (${money(me.negotiated)}), net worth +${money(d.down - me.negotiated)}</label>` : '';
  const fromSavings = short > 0 && me.fund >= need
    ? `<p class="small">You’re ${money(short)} short. <button class="ba-link" data-act="borrowshort" data-withdraw="1" data-amount="${need}">Take ${money(need)} out of savings</button>
        <span class="muted">${joinBits([`passive −${money((need / 1000) * me.fundYield)}/mo`, rollShift(me, -need)])}</span></p>`
    : '';
  const borrow = short <= 0 ? '' : me.maxLoan >= need
    ? `<p class="small">You’re ${money(short)} short. <button class="ba-link" data-act="borrowshort" data-amount="${need}">Borrow ${money(need)}</button>
        <span class="muted">for ${money(Math.round(need * me.bankRate))}/mo: with this deal, payday ${money(me.payday)} → <b class="${d.cf - Math.round(need * me.bankRate) < 0 ? 'bad' : ''}">${money(me.payday + d.cf - Math.round(need * me.bankRate))}</b></span></p>`
    : `<p class="small muted">You’re ${money(short)} short, and the bank will lend you only ${money(me.maxLoan)}.</p>`;
  const per = down > 0 ? Math.round((d.cf * 1000) / down) : 0;
  const compare = d.cf > 0 && down > 0 ? `<p class="small">Pays <b>${money(per)}/mo per $1,000</b> down. Savings pay ${money(me.fundYield)}${bestRepay(me) ? `; repaying your ${esc(bestRepay(me).name.toLowerCase())} saves ${money(bestRepay(me).saves)}` : ''}.</p>` : '';
  const after = short > 0 ? '' : `<p class="small muted">After buying: ${joinBits([`cash ${money(me.cash - down)}`, `passive ${money(me.passive)} → <b>${money(me.passive + d.cf)}</b> of ${money(me.expenses)}`, retireShift(me, d.cf)])}</p>`;
  return `<h3>${esc(v.sizes[d.size].name)}: ${esc(d.title)}</h3>
    <div class="ba-deal">${dealFacts(d)}</div>
    ${d.text ? `<p class="small muted">${esc(d.text)}</p>` : ''}
    ${compare}${after}
    ${neg}${fromSavings}${borrow}
    <div class="row"><button class="primary big grow" data-act="buy" ${short > 0 ? 'disabled' : ''}>Buy: ${money(down)} down</button>
      <button class="big grow" data-act="passdeal">Pass</button></div>`;
}

// ---------- Market tab: every share, its chart and your holding; tap one to trade it ----------
function tradePanel(v, me, t) {
  const h = me.stocks.find((x) => x.sym === t.sym);
  const fee = (n) => (n ? Math.max(1, Math.round(Math.abs(n) * t.price * v.tradeFee)) : 0);
  const open = v.marketOpen || (me.myTurn && v.freeTrade);
  const afford = (cash) => Math.max(0, Math.floor(cash / (t.price * (1 + v.tradeFee))));
  const maxBuy = open ? afford(me.cash) : 0;
  draft.qty = open ? Math.max(-(h?.qty || 0), Math.min(draft.qty, maxBuy)) : 0;
  const steps = t.price >= 100 ? [1, 10, 100] : [10, 100, 1000];
  // Quick amounts, so a big position is a click or two: a share of your cash, or of what you hold.
  const quick = [
    ...[['¼ of cash', 0.25], ['½ of cash', 0.5], ['All cash', 1]].map(([label, f]) => [label, afford(me.cash * f)]).filter(([, n]) => n > 0),
    ...(h ? [['Sell half', -Math.ceil(h.qty / 2)], ['Sell all', -h.qty]] : []),
  ];
  const q = draft.qty;
  const value = Math.abs(q) * t.price;
  const facts = [
    `<b>${esc(t.type)}</b>: ${esc(t.text)}`,
    t.dividend ? `Pays ${cents(t.dividend)} a share a month: <b>${yieldOf(t)}</b> at today’s price (savings pay ${((me.fundYield / 1000) * 100).toFixed(0)}%), and it doesn’t help you resist splurges.` : 'Pays no dividend: you make money only if the price rises.',
  ];
  const trade = open
    ? `${quick.length ? `<div class="row ba-quick">${quick.map(([label, n]) => `<button data-act="setqty" data-qty="${n}" class="${n === q ? 'on' : ''}">${label}</button>`).join('')}</div>` : ''}
      ${stepper('qty', q, { min: -(h?.qty || 0), max: maxBuy, steps })}
      <button class="primary wide" data-act="trade" ${q ? '' : 'disabled'}>${q >= 0 ? `Buy ${count(q)} for ${money(value + fee(q))}` : `Sell ${count(-q)} for ${money(value - fee(q))}`}</button>
      ${q ? `<p class="small muted">${joinBits([`${money(fee(q))} fee included`, `cash ${money(me.cash - (q > 0 ? value + fee(q) : -(value - fee(q))))}`, t.dividend && `dividends ${flow(Math.round(q * t.dividend))}/mo`, t.dividend && retireShift(me, Math.round(q * t.dividend))])}</p>` : ''}`
    : '';
  return `<div class="ba-trade">${spark(t.history, 240, 48)}${t.history.length > 1 ? `<div class="small muted">The last ${t.history.length} years</div>` : ''}
    <p class="small muted">${facts.join(' ')}</p>${trade}</div>`;
}

function marketTab(v, me) {
  const fee = `${Math.round(v.tradeFee * 100)}% fee each way`;
  const how = v.marketOpen
    ? `<p class="small good">📈 The market is open: buy and sell as much as you like this turn (${fee}).</p>`
    : me.myTurn && v.freeTrade
      ? `<p class="small good">📈 One trade this turn (a buy or a sell, ${fee}). A market card opens the market for as many as you like.</p>`
      : `<p class="muted small">Prices move once a year. ${me.myTurn && v.phase !== 'draw' ? 'You’ve made your one trade this turn: play a market card to trade more.' : 'One trade on your turn, or as many as you like with a market card.'} Tap a share to see it${me.myTurn ? ' and trade it' : ''}.</p>`;
  const rows = v.prices
    .map((t) => {
      const h = me.stocks.find((x) => x.sym === t.sym);
      const on = draft.stock === t.sym;
      const arrow = t.move > 0 ? '<i class="up">▲</i>' : t.move < 0 ? '<i class="down">▼</i>' : '<i>·</i>';
      const g = h ? Math.round(h.qty * (h.price - h.avg)) : 0;
      const mine = h
        ? `<div class="ba-mine small">You have <b>${count(h.qty)}</b> · ${money(h.qty * h.price)}${g ? ` · <span class="${g < 0 ? 'bad' : 'good'}">${flow(g)}</span>` : ''}${h.dividend ? ` · ${flow(Math.round(h.qty * h.dividend))}/mo` : ''}</div>`
        : '';
      return `<li class="${on ? 'on' : ''} ${t.index ? 'index' : ''} ${h ? 'held' : ''}">
        <button class="ba-stockrow" data-act="stock" data-stock="${t.sym}"><b>${t.sym}</b>${spark(t.history)}<span class="price">${arrow} ${money(t.price)}</span>
          <small class="muted">${esc(t.name)}${t.index ? '' : ` · ${esc(t.type)}`}${t.dividend ? ` · pays ${yieldOf(t)}` : ''}</small>${mine}</button>
        ${on ? tradePanel(v, me, t) : ''}</li>`;
    })
    .join('');
  const held = me.stocks.reduce((n, h) => n + h.qty * h.price, 0);
  const divs = Math.round(me.stocks.reduce((n, h) => n + h.qty * h.dividend, 0));
  return `<section class="panel ba-tab"><h3>📈 Market</h3>${v.crash ? '<p class="ba-crash">📉 The market crashed this year</p>' : ''}${how}
    ${me.stocks.length ? `<div class="ba-stats"><div><small>Your shares</small><b>${money(held)}</b></div><div><small>Dividends</small><b class="good">${flow(divs)}/mo</b></div></div>` : ''}
    <ul class="ba-market">${rows}</ul></section>`;
}

// What this player can do right now, or '' if nothing.
function controls(v, me) {
  const key = `${v.current}:${v.phase}:${v.round}`;
  if (draft.key !== key) draft = { ...draft, key, chip: null, qty: 0, neg: false };
  const parts = [];
  const turn = me.myTurn;
  const c = v.card;

  if (me.scrap) {
    const x = me.scrap;
    const short = x.cost - me.cash;
    const need = Math.ceil(short / 1000) * 1000;
    parts.push(`<h3>Your ${esc(x.name.toLowerCase())} is worn out</h3>
      <p class="small">Nobody will ever buy it now. Get rid of it for ${money(x.cost)} (a year of upkeep), or keep paying ${money(x.upkeep)} a month for good. This is your only chance.</p>
      <div class="row"><button class="primary big grow" data-act="scrap" ${short > 0 ? 'disabled' : ''}>Get rid of it: ${money(x.cost)}</button><button class="big grow" data-act="keep">Keep it</button></div>
      ${short > 0 ? `<p class="muted small">You’re ${money(short)} short. ${me.maxLoan >= need ? `<button class="ba-link" data-act="borrowshort" data-amount="${need}">Borrow ${money(need)}</button>` : 'The bank won’t lend you enough.'}</p>` : ''}`);
  }
  if (!turn && me.joinCasino) {
    parts.push(betPanel(me, `${nameOf(v, v.current, me.id)} is at the casino: one bet?`, '<button class="big wide" data-act="pass">No bet</button>'));
  }
  if (turn && v.phase === 'draw') {
    const n = v.draw + (me.charity ? 1 : 0);
    parts.push(`<button class="primary big wide" data-act="draw">💰 Payday ${money(me.payday)} & draw ${n > 1 ? n : 'a card'}</button>${me.charity ? `<p class="muted small">Charity: an extra card (${me.charity} turn${me.charity > 1 ? 's' : ''} left).</p>` : ''}`);
  }
  if (turn && v.phase === 'splurge') {
    const f = c.finance;
    const cardRise = (short) => Math.max(10, Math.round((short * CARD_RATE) / 10) * 10);
    const onCard = (n) => {
      const fromFund = Math.min(me.fund, Math.ceil(Math.max(0, n - me.cash) / 1000) * 1000);
      const short = n - Math.max(0, me.cash) - fromFund;
      const roll = rollShift(me, -fromFund, short > 0 ? cardRise(short) : 0);
      return `${fromFund ? `<small>${money(fromFund)} from savings</small>` : ''}${short > 0 ? `<small>${money(short)} on credit cards: +${money(cardRise(short))}/mo interest until you repay it</small>` : ''}${roll ? `<small>${roll}</small>` : ''}`;
    };
    const head = c.kind === 'status'
      ? `<h3>${c.icon} Buy the ${esc(c.name.toLowerCase())}</h3><p class="muted small">${c.seller ? `Used, from ${esc(player(v, c.seller).name)}` : 'New'} · upkeep ${money(c.upkeep)} a month</p>`
      : `<h3>${esc(c.title)}</h3>`;
    parts.push(`${head}<div class="row ba-splurge"><button class="big grow" data-act="paycash"><b>Pay ${money(c.cost)}</b>${onCard(c.cost)}</button>
      ${f ? `<button class="big grow" data-act="finance" ${f.declined ? 'disabled' : ''}><b>Finance: ${money(f.down)} now</b><small>then ${money(f.payment)}/mo for ${f.term} paydays, then it’s gone</small>${onCard(f.down)}</button>` : ''}</div>
      ${f?.declined ? `<p class="muted small">Finance declined. ${esc(f.declined)}</p>` : ''}`);
  }
  if (turn && v.phase === 'deal') parts.push(offerHtml(v, me));
  return parts.join('');
}

// ---------- the phone's tabs ----------
const TABS = [
  { id: 'summary', icon: '🏠', name: 'Summary' },
  { id: 'savings', icon: '🐷', name: 'Savings' },
  { id: 'flow', icon: '💵', name: 'Income' },
  { id: 'market', icon: '📈', name: 'Market' },
  { id: 'balance', icon: '⚖️', name: 'Assets' },
];
const line = (k, val, cls = '') => `<div class="ba-kv ${cls}"><span>${k}</span><b>${val}</b></div>`;
const note = (t) => `<small class="muted"> · ${t}</small>`;
// What something pays a month on what you have in it, as the rest of the game quotes it ("pays 2.0%").
const yieldPct = (monthly, of) => (of > 0 ? `${((monthly * 100) / of).toFixed(1)}%` : '—');

// Summary: how you're doing, and the cards you hold (played from here on your turn).
function summaryTab(v, me, playing, ctx) {
  const over = v.phase === 'over';
  const toGo = me.retiredAt ? (me.richest ? 'Retired, on a pension' : 'You’re free!') : me.canRetire ? 'You can retire' : `${money(me.expenses - me.passive + 1)} a month to go`;
  const mustRetire = me.retireAge && !me.retiredAt
    ? `<p class="small muted">You must retire at ${me.retireAge} (in ${me.retireAge - v.age} years): payday then <b class="${retiredPayday(me) < 0 ? 'bad' : ''}">${money(retiredPayday(me))}</b> at today’s numbers.</p>`
    : '';
  const stats = `<section class="panel ba-tab">
    <div class="ba-stats">
      <div><small>Net worth</small>${worthHtml(me)}</div>
      <div><small>Payday</small><b class="${me.payday < 0 ? 'bad' : 'gold'}">${money(me.payday)}</b></div>
      <div><small>Cards</small><b>${me.hand.length}<span class="muted small"> of ${v.handLimit}</span></b></div>
    </div>
    <div class="row small ba-progress"><span class="grow">Passive income <b>${money(me.passive)}</b> of <b>${money(me.expenses)}</b> expenses</span><b>${pct(me)}%</b></div>
    <div class="ba-bar big"><i style="width:${pct(me)}%"></i></div>
    <div class="row small muted"><span class="grow">${toGo}</span><span>${richest(v) ? `Richest at ${lastAge(v)} wins` : 'First to retire wins'}</span></div>
    ${mustRetire}${playing ? retireHtml(me) : ''}
  </section>`;
  if (over) return `${stats}${portfoliosHtml(v, ctx.playerId)}`;
  return `${stats}${me.out ? '' : `<section class="panel">${handHtml(v, me, playing)}</section>`}`;
}

// Savings: the balance, putting money in and taking it out, and what it does for you against splurges.
const DISCIPLINE = [
  { months: 3, need: 2 },
  { months: 2, need: 3 },
  { months: 1, need: 4 },
  { months: 0.5, need: 5 },
];
function savingsTab(me) {
  const step = 1000;
  draft.save = Math.max(step, draft.save || step);
  const amt = draft.save;
  const months = Math.floor((me.fund / Math.max(1, me.expenses)) * 10) / 10;
  const roll = rollNow(me);
  const ladder = [...DISCIPLINE]
    .reverse()
    .map((d) => {
      const target = Math.ceil((d.months * me.expenses) / 1000) * 1000;
      const have = me.fund >= d.months * me.expenses;
      const label = d.months < 1 ? 'Half a month' : `${d.months} month${d.months > 1 ? 's' : ''}`;
      const status = roll === d.need ? '<b class="good">you’re here</b>' : have ? '<span class="muted">✓</span>' : `<span class="muted">save ${money(target - me.fund)} more</span>`;
      return `<li class="${roll === d.need ? 'on' : have ? 'done' : ''}"><span class="ba-roll">${d.need}+</span><span class="grow">${label} of expenses <small class="muted">${money(target)}</small></span>${status}</li>`;
    })
    .join('');
  const spare = me.fund - Math.ceil((3 * me.expenses) / 1000) * 1000; // above what the best roll (2+) needs
  const better = bestRepay(me);
  const advice = [
    roll === 2 && `That’s the best roll: saving more only earns ${money(me.fundYield)}/mo per $1,000${spare >= 1000 ? `, and you have ${money(spare)} more than it needs` : ''}.`,
    better && better.saves > me.fundYield && `Repaying your ${esc(better.name.toLowerCase())} saves ${money(better.saves)}/mo per $1,000: more than saving earns (see Income).`,
  ].filter(Boolean);
  return `<section class="panel ba-tab"><h3>🐷 Savings</h3>
    <div class="ba-stats"><div><small>Balance</small><b>${money(me.fund)}</b></div><div><small>Earns</small><b class="good">${flow(me.fundIncome)}/mo</b></div><div><small>Cash</small><b>${money(me.cash)}</b></div></div>
    <p class="small muted">Each $1,000 saved pays ${money(me.fundYield)} a month, and you can take it out in $1,000s any time. If you run short, savings are used before the bank or the cards.</p>
    <div class="ba-move">
      ${stepper('save', amt, { min: step, steps: [1000, 10000] })}
      <div class="row ba-quick">${me.cash >= step ? `<button data-act="set" data-set="save" data-val="${Math.floor(me.cash / step) * step}">All cash</button>` : ''}${me.fund >= step ? `<button data-act="set" data-set="save" data-val="${me.fund}">All savings</button>` : ''}</div>
      <div class="row"><button class="primary grow" data-act="invest" ${amt > me.cash ? 'disabled' : ''}>Save ${money(amt)}</button>
        <button class="grow" data-act="withdraw" ${amt > me.fund ? 'disabled' : ''}>Take out ${money(amt)}</button></div>
      <p class="small muted">${joinBits([`Saving it: passive +${money((amt / 1000) * me.fundYield)}/mo`, rollShift(me, amt), retireShift(me, (amt / 1000) * me.fundYield)])}</p>
      ${amt <= me.fund && rollShift(me, -amt) ? `<p class="small muted">Taking it out: ${rollShift(me, -amt)}</p>` : ''}
    </div>
    <h4>Splurge protection</h4>
    <p class="small">When a splurge comes up you roll a die to resist it. The more months of expenses you have in savings, the easier the roll; cash in hand doesn’t count. You have <b>${months} months</b> saved: ${roll ? `resist on <b>${roll}+</b>` : '<b class="bad">no roll</b>, so every splurge gets you'}.</p>
    <ul class="ba-ladder">${ladder}</ul>
    ${advice.length ? `<p class="small muted">${advice.join(' ')}</p>` : ''}
  </section>`;
}

// A debt you can repay: its monthly cost, with a Repay link that opens a part-payment stepper under it.
function debtRow(me, id, name, balance, d) {
  const open = draft.repay === id;
  const per = id === 'bank' ? Math.round(1000 * me.bankRate) : repaySaves(me, d);
  const bits = [`owe ${money(balance)}`, d.free && `0% for ${d.free} more payday${d.free > 1 ? 's' : ''}`, d.left && `${d.left} paydays left`, per && `repay $1,000: −${money(per)}/mo`].filter(Boolean);
  const head = `<div class="ba-kv"><span>${esc(name)}<small class="muted"> · ${bits.join(' · ')}</small></span><b>${money(d.free ? 0 : d.payment)}</b>
    <button class="ba-link" data-act="repay" data-repay="${esc(id)}" ${me.cash < (id === 'bank' ? 1000 : 100) ? 'disabled' : ''}>${open ? 'Close' : 'Repay'}</button></div>`;
  if (!open) return head;
  const bank = id === 'bank';
  const unit = bank ? 1000 : 100;
  const max = Math.min(balance, Math.floor(me.cash / unit) * unit);
  draft.repayAmt = Math.min(Math.max(unit, draft.repayAmt), max);
  const amt = draft.repayAmt;
  const after = bank ? Math.round((balance - amt) * me.bankRate) : paymentAfter(d, balance - amt);
  const steps = bank ? [1000, 10000] : balance > 10000 ? [1000, 10000] : [100, 1000];
  return `${head}<div class="ba-repay">
    <div class="row">${stepper('repayAmt', amt, { min: unit, max, steps })}${max > amt ? `<button data-act="set" data-set="repayAmt" data-val="${max}">Max</button>` : ''}</div>
    <p class="muted small">${amt >= balance ? 'Clears it' : `Leaves ${money(balance - amt)}`}: saves ${money(d.payment - after)} a month. ${joinBits([`Payday ${money(me.payday)} → <b>${money(me.payday + d.payment - after)}</b>`, `cash ${money(me.cash - amt)}`, rollShift(me, 0, -(d.payment - after)), retireShift(me, 0, -(d.payment - after))])}</p>
    <div class="row"><button class="primary grow" data-act="repaydebt" ${amt > me.cash ? 'disabled' : ''}>Repay ${money(amt)}</button>
      ${amt < balance ? `<button class="grow" data-act="repayall" ${balance > me.cash ? 'disabled' : ''}>Pay off all: ${money(balance)}</button>` : ''}</div>
  </div>`;
}

// Income & Expenses: every source of each, what's left on payday, repaying debts and borrowing from the bank.
function flowTab(me) {
  const income = [
    line(me.onPension ? `Pension${note('the same for everyone, no tax')}` : `Salary${note(esc(me.job))}`, money(me.salary)),
    ...me.assets.filter((a) => a.cf).map((a) => line(esc(a.title), flow(a.cf), a.cf < 0 ? 'bad' : 'good')),
    ...me.stocks.filter((s) => s.dividend).map((s) => line(`${s.sym} dividends${note(`${count(s.qty)} shares`)}`, flow(Math.round(s.qty * s.dividend)), 'good')),
    me.fund && line(`Savings${note(money(me.fund))}`, flow(me.fundIncome), 'good'),
  ].filter(Boolean);
  const expenses = [
    line('Taxes', money(me.tax)),
    line('Living costs', money(me.other)),
    me.kids && !me.grown && line(`Children${note(`${me.kids} × ${money(me.perChild)}`)}`, money(me.kids * me.perChild)),
    ...me.toys.map((t) => line(`${t.icon} ${esc(t.name)} upkeep${t.wreck ? note('worn out') : ''}`, money(t.upkeep), 'bad')),
    ...me.debts.map((d) => debtRow(me, d.id, d.name, d.balance, d)),
    me.loan && debtRow(me, 'bank', 'Bank loan', me.loan, { balance: me.loan, payment: Math.round(me.loan * me.bankRate) }),
  ].filter(Boolean);
  const better = bestRepay(me);

  const step = 1000;
  draft.loan = Math.max(step, draft.loan);
  const interest = Math.round(draft.loan * me.bankRate);
  return `<section class="panel ba-tab ba-statement"><h3>💵 Income & Expenses</h3>
    <h4>Income</h4>${income.join('')}${line('Total income', money(me.income), 'total')}
    <h4>Expenses</h4>${expenses.join('')}${line('Total expenses', money(me.expenses), 'total')}
    <div class="ba-payday"><span>Payday <small class="muted">${money(me.income)} − ${money(me.expenses)}</small></span><b class="${me.payday < 0 ? 'bad' : ''}">${money(me.payday)}</b></div>
    ${better ? `<p class="small muted ba-advice">Repaying your ${esc(better.name.toLowerCase())} saves the most: ${money(better.saves)}/mo per $1,000 (savings earn ${money(me.fundYield)}).</p>` : ''}
    <h4>Borrow from the bank</h4>
    <p class="muted small">In $1,000s at ${Math.round(me.bankRate * 100)}% a month, up to ${money(me.maxLoan)} now (your payday must stay at $0 or more).</p>
    <div class="row">${stepper('loan', draft.loan, { min: step, steps: [1000, 10000] })}${me.maxLoan >= step ? `<button data-act="set" data-set="loan" data-val="${me.maxLoan}">Max</button>` : ''}<span class="grow"></span>
      <button data-act="borrow" ${draft.loan > me.maxLoan ? 'disabled' : ''}>Borrow</button></div>
    <p class="small muted">${joinBits([`Costs ${money(interest)}/mo`, `payday ${money(me.payday)} → <b class="${me.payday - interest < 0 ? 'bad' : ''}">${money(me.payday - interest)}</b>`, `cash ${money(me.cash + draft.loan)}`, rollShift(me, 0, interest)])}</p>
  </section>`;
}

// Assets & Liabilities: what you own and what each pays a month on what you have in it, what you owe, and net worth.
function balanceTab(me) {
  // [name, small print, yield a month, value]
  const own = (name, small, y, value) => `<div class="ba-kv"><span>${name}${small ? note(small) : ''}</span><i class="ba-yield">${y}</i><b>${value}</b></div>`;
  const assets = [
    own('Cash', '', '0.0%', money(me.cash)),
    me.fund && own('Savings fund', 'safe, take it out any time', yieldPct(me.fundYield, 1000), money(me.fund)),
    ...me.stocks.map((s) => {
      const g = Math.round(s.qty * (s.price - s.avg));
      return own(`${count(s.qty)} ${s.sym}`, `${money(s.price)} today, paid ${money(s.avg)}${g ? ` <span class="${g < 0 ? 'bad' : 'good'}">${flow(g)}</span>` : ''}`, yieldPct(s.dividend, s.price), money(s.qty * s.price));
    }),
    me.home && own('Your home', 'worth what you borrowed for it', '—', money(me.home)),
    // A property's cash flow is after its mortgage, so its yield is on your stake in it (price less mortgage).
    ...me.assets.map((a) => own(esc(a.title), `${flow(a.cf)}/mo${a.mortgage ? `, on ${money(a.price - a.mortgage)} of your own` : ''}`, yieldPct(a.cf, a.price - (a.mortgage || 0) || a.price), money(a.price))),
    ...me.toys.map((t) => own(`${t.icon} ${esc(t.name)}`, t.wreck ? 'worn out' : 'counts for nothing', '—', '—')),
  ].filter(Boolean);
  const liabilities = [
    ...me.assets.filter((a) => a.mortgage).map((a) => line(`Mortgage${note(esc(a.title))}`, money(a.mortgage))),
    ...me.debts.map((d) => line(esc(d.name), money(d.balance))),
    me.loan && line('Bank loan', money(me.loan)),
  ].filter(Boolean);
  const total = me.worth.net + me.worth.owed;
  return `<section class="panel ba-tab ba-statement"><h3>⚖️ Assets & Liabilities</h3>
    <h4>Assets <span class="ba-yieldhead">yield a month</span></h4>${assets.join('')}${line('Total assets', money(total), 'total')}
    <h4>Liabilities</h4>${liabilities.join('') || '<p class="muted small">None.</p>'}${line('Total liabilities', money(me.worth.owed), 'total')}
    <div class="ba-payday"><span>Net worth <small class="muted">${money(total)} − ${money(me.worth.owed)}</small></span><b class="${me.worth.net < 0 ? 'bad' : ''}">${money(me.worth.net)}</b></div>
    <p class="small muted ba-advice">Shares count at today’s price, property and businesses at their price; status symbols count for nothing. Repay debts from Income.</p>
  </section>`;
}

export function renderSeat(el, ctx) {
  const v = ctx.view;
  const me = v.me;
  el.className = 'g-seat ba-seat';
  const over = v.phase === 'over';
  const playing = me.myTurn && v.phase === 'play';

  const flags = [
    me.out && 'Bankrupt',
    me.restarts && `💥 Starting over${me.restarts > 1 ? ` (${me.restarts}×)` : ''}`,
    me.retiredAt && `🏝️ Retired at ${me.retiredAt}`,
    me.skip && 'Laid off: misses the next turn',
  ].filter(Boolean);
  const head = `<section class="panel ba-me" style="--c:${colorOf(v, me.id)}">
    <div class="row"><i class="ba-token">${esc(me.name[0])}</i>
      <div class="grow"><b>${esc(me.name)}</b><div class="muted small">${[esc(me.job), `Age ${v.age}`, ...flags].join(' · ')}</div></div>
      <div class="ba-cashbox"><small>Cash</small><b>${money(me.cash)}</b></div></div>
    <div class="ba-bar"><i style="width:${pct(me)}%"></i></div>
  </section>`;

  // Above the tabs: whatever needs deciding now (draw, a splurge, a deal, a bet), or whose turn it is.
  let top;
  if (over) {
    top = `<section class="panel ba-controls"><h3>${winnerTitle(v, ctx.playerId)}</h3>${playAgain(ctx)}</section>`;
  } else {
    const ctl = me.out ? '' : controls(v, me);
    const cur = player(v, v.current);
    const wait = me.out ? 'You’re out of the game.' : playing ? 'Your turn: play a card, trade, save, borrow or repay' : me.myTurn ? '' : `${esc(cur.name)}’s turn`;
    top = ctl ? `<section class="panel ba-controls">${ctl}</section>` : wait ? `<div class="ba-wait muted">${wait}</div>` : '';
  }

  // Your turn's play starts on Summary, where your hand is; so does the end of the game, where the portfolios are.
  const landing = over ? 'over' : playing ? `${v.round}:${v.current}` : null;
  if (landing && draft.landing !== landing) draft = { ...draft, landing, tab: 'summary' };
  const tab = draft.tab || 'summary';
  const body = {
    summary: () => summaryTab(v, me, playing, ctx),
    savings: () => savingsTab(me),
    flow: () => flowTab(me),
    market: () => marketTab(v, me),
    balance: () => balanceTab(me),
  }[tab]();

  // Fixed along the bottom: End turn (on your turn) and the tabs.
  const tooMany = me.hand.length > v.handLimit;
  const endBar = playing
    ? `<div class="ba-endbar">${v.waiting.length ? `<p class="muted small">Waiting for ${v.waiting.map(esc).join(', ')}.</p>` : tooMany ? `<p class="bad small">Discard ${me.hand.length - v.handLimit} before you end your turn.</p>` : ''}
        <button class="primary big wide" data-act="end" ${tooMany || v.waiting.length ? 'disabled' : ''}>End turn</button></div>`
    : '';
  const badge = over ? {} : { summary: me.hand.length || '', market: v.marketOpen || (me.myTurn && v.freeTrade) ? '•' : '' };
  const tabs = `<nav class="ba-tabs">${TABS.map((t) => `<button data-act="tab" data-tab="${t.id}" class="${tab === t.id ? 'on' : ''}"><i>${t.icon}</i><span>${t.name}</span>${badge[t.id] ? `<em>${badge[t.id]}</em>` : ''}</button>`).join('')}</nav>`;
  el.style.setProperty('--g-seat-pad', playing ? '150px' : '84px');

  el.innerHTML = `${head}${top}${body}<div class="g-controls ba-bottom">${endBar}${tabs}</div>`;
  const { redraw } = ctx;
  const toggle = (key) => () => {
    draft[key] = !draft[key];
    redraw();
  };
  const send = (action) => () => ctx.act(action);
  const repay = (all) => () => {
    const { repay: id, repayAmt: amount } = draft;
    draft = { ...draft, repay: null, repayAmt: 0 };
    if (id === 'bank') return ctx.act({ type: 'repay', amount: all ? me.loan : amount });
    return ctx.act(all ? { type: 'payoff', id } : { type: 'payoff', id, amount });
  };
  onActions(el, ctx, {
    step: (b) => {
      draft[b.dataset.step] += Number(b.dataset.by);
      redraw();
    },
    opp: (b) => ctx.act({ type: 'opportunity', size: b.dataset.size }),
    buy: () => ctx.act({ type: 'buy', negotiate: draft.neg && me.hasNegotiate }),
    passdeal: send({ type: 'pass' }),
    sell: (b) => ctx.act({ type: 'sell', card: Number(b.dataset.sell), asset: Number(b.dataset.asset) }),
    play: (b) => ctx.act({ type: 'play', card: Number(b.dataset.play) }),
    discard: (b) => ctx.act({ type: 'discard', card: Number(b.dataset.discard) }),
    chip: (b) => {
      draft.chip = Number(b.dataset.chip);
      redraw();
    },
    nochip: () => {
      draft.chip = null;
      redraw();
    },
    stock: (b) => {
      draft.stock = draft.stock === b.dataset.stock ? null : b.dataset.stock;
      draft.qty = 0;
      redraw();
    },
    repay: (b) => {
      draft = { ...draft, repay: draft.repay === b.dataset.repay ? null : b.dataset.repay, repayAmt: 0 };
      redraw();
    },
    repaydebt: repay(false),
    repayall: repay(true),
    bet: (b) => {
      if (!me.myTurn) return ctx.act({ type: 'gamble', bet: b.dataset.bet, stake: draft.stake });
      const chip = draft.chip;
      draft.chip = null;
      return ctx.act({ type: 'gamble', card: chip, bet: b.dataset.bet, stake: draft.stake });
    },
    tab: (b) => {
      draft.tab = b.dataset.tab;
      redraw();
      window.scrollTo(0, 0);
    },
    neg: toggle('neg'),
    setqty: (b) => {
      draft.qty = Number(b.dataset.qty);
      redraw();
    },
    set: (b) => {
      draft[b.dataset.set] = Number(b.dataset.val);
      redraw();
    },
    trade: () => {
      const qty = draft.qty;
      draft.qty = 0;
      ctx.act({ type: 'trade', sym: draft.stock, qty });
    },
    draw: send({ type: 'draw' }),
    pass: send({ type: 'pass' }),
    paycash: send({ type: 'splurge', finance: false }),
    finance: send({ type: 'splurge', finance: true }),
    end: send({ type: 'end' }),
    borrow: () => ctx.act({ type: 'borrow', amount: draft.loan }),
    invest: () => ctx.act({ type: 'invest', amount: draft.save }),
    withdraw: () => ctx.act({ type: 'withdraw', amount: draft.save }),
    borrowshort: (b) => ctx.act({ type: b.dataset.withdraw ? 'withdraw' : 'borrow', amount: Number(b.dataset.amount) }),
    scrap: send({ type: 'scrap' }),
    retire: send({ type: 'retire' }),
    keep: send({ type: 'scrap', keep: true }),
  });
}
