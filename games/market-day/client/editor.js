// Market Day edition editor. Edits an edition object in memory, validates it live with the same
// rules the server uses (engine.js), and saves it through /games/market-day/api/editions.
import { esc, toast } from '/lib/net.js';
import { validateEdition, simulate } from './engine.js';

const API = '/games/market-day/api/editions';
const TABS = [
  ['general', 'General'],
  ['market', 'Market'],
  ['securities', 'Securities'],
  ['news', 'News'],
  ['balance', 'Balance check'],
  ['json', 'JSON'],
];

let ed = null; // the edition being edited
let currentId = null; // file name (null = not saved yet)
let readOnly = false;
let dirty = false;
let editions = [];
let simResult = null;
let tab = TABS.some(([t]) => t === location.hash.slice(1)) ? location.hash.slice(1) : 'general';
let pendingDiscard = null;
let pendingDelete = false;

const $ = (s) => document.querySelector(s);
const pane = $('#pane');

// ---------- data helpers ----------

const getAt = (path) => path.reduce((o, k) => (o == null ? undefined : o[k]), ed);
function setAt(path, value) {
  let o = ed;
  for (let i = 0; i < path.length - 1; i++) {
    if (o[path[i]] == null || typeof o[path[i]] !== 'object') o[path[i]] = typeof path[i + 1] === 'number' ? [] : {};
    o = o[path[i]];
  }
  if (value === undefined) delete o[path[path.length - 1]];
  else o[path[path.length - 1]] = value;
}
const P = (path) => esc(JSON.stringify(path));
const condIds = () => Object.keys(ed.market?.conditions || {});
const condLabel = (id) => ed.market?.conditions?.[id]?.label || id;
const pct = (p) => `${(p * 100).toFixed(p < 0.1 ? 1 : 0)}%`;
const signed = (n) => (n > 0 ? `+${n}` : `${n}`);

function diceInfo() {
  const count = clampInt(ed.dice?.count ?? 2, 1, 6);
  const sides = clampInt(ed.dice?.sides ?? 6, 2, 20);
  let dist = { 0: 1 };
  for (let d = 0; d < count; d++) {
    const next = {};
    for (const [s, w] of Object.entries(dist)) for (let f = 1; f <= sides; f++) next[+s + f] = (next[+s + f] || 0) + w;
    dist = next;
  }
  const total = sides ** count;
  const sums = Object.keys(dist).map(Number).sort((a, b) => a - b);
  return { sums, prob: Object.fromEntries(sums.map((s) => [s, dist[s] / total])) };
}
function clampInt(n, lo, hi) {
  n = Math.round(Number(n));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : lo;
}

// Chance of each market condition per year.
function conditionChances() {
  const out = Object.fromEntries(condIds().map((c) => [c, 0]));
  if ((ed.market?.decide ?? 'roll') === 'cards') {
    const cards = ed.market?.cards || [];
    const total = cards.reduce((t, c) => t + (Number(c.count) || 1), 0);
    for (const c of cards) if (c.condition in out) out[c.condition] += (Number(c.count) || 1) / (total || 1);
  } else {
    const { prob } = diceInfo();
    for (const [s, p] of Object.entries(prob)) if (ed.market?.roll?.[s] in out) out[ed.market.roll[s]] += p;
  }
  return out;
}

// Make sure containers exist so the forms can render (doesn't invent values).
function ensureShape() {
  ed.market ??= {};
  ed.market.conditions ??= {};
  if (!Array.isArray(ed.securities)) ed.securities = [];
  ed.news ??= { enabled: false, cards: [] };
  if (!Array.isArray(ed.news.cards)) ed.news.cards = [];
  for (const s of ed.securities) s.moves ??= {};
}

// Fill any missing table cells with 0 / first condition (after dice or conditions change).
function fillTables() {
  ensureShape();
  const { sums } = diceInfo();
  const conds = condIds();
  for (const s of ed.securities) {
    for (const c of conds) {
      s.moves[c] ??= {};
      for (const n of sums) if (!Number.isFinite(s.moves[c][n])) s.moves[c][n] = 0;
    }
  }
  if ((ed.market.decide ?? 'roll') === 'roll') {
    ed.market.roll ??= {};
    for (const n of sums) if (!conds.includes(ed.market.roll[n])) ed.market.roll[n] = conds[0];
  } else {
    ed.market.cards ??= [];
  }
}

function effectTargets() {
  const sectors = [...new Set(ed.securities.map((s) => s.sector).filter(Boolean))];
  return { sectors, ids: ed.securities.map((s) => s.id).filter(Boolean) };
}

function warnings() {
  const out = [];
  const { sectors, ids } = effectTargets();
  const known = new Set([...sectors, ...ids]);
  const check = (cards, where) =>
    (cards || []).forEach((c, i) => {
      for (const k of [...Object.keys(c?.effects || {}), ...Object.keys(c?.dividends || {})]) {
        if (!known.has(k)) out.push(`${where} ${i + 1} ("${c.headline || 'untitled'}") affects "${k}", which isn't a sector or security`);
      }
    });
  check(ed.market?.cards, 'Market card');
  if (ed.news?.enabled !== false) check(ed.news?.cards, 'News card');
  const chances = conditionChances();
  for (const [c, p] of Object.entries(chances)) if (p === 0) out.push(`The "${condLabel(c)}" condition can never happen`);
  return out;
}

// ---------- field builders ----------

function input(path, { attrs = '', cls = '', rerender = false } = {}) {
  return `<input class="${cls}" data-path="${P(path)}" ${rerender ? 'data-rerender' : ''} value="${esc(getAt(path) ?? '')}" ${attrs}>`;
}
function num(path, { attrs = '', cls = '', rerender = false } = {}) {
  return `<input type="number" step="any" class="${cls}" data-path="${P(path)}" data-num ${rerender ? 'data-rerender' : ''} value="${esc(getAt(path) ?? '')}" ${attrs}>`;
}
function select(path, options, { rerender = false, cls = '' } = {}) {
  const v = getAt(path) ?? '';
  return `<select class="${cls}" data-path="${P(path)}" ${rerender ? 'data-rerender' : ''}>${options
    .map((o) => `<option value="${esc(o.value)}" ${String(o.value) === String(v) ? 'selected' : ''}>${esc(o.label)}</option>`)
    .join('')}</select>`;
}
const condOptions = () => condIds().map((c) => ({ value: c, label: condLabel(c) }));

// Price effects (`effects`) and extra per-share dividends (`dividends`) share one editor.
function effectsEditor(path, kind = 'price') {
  const isDiv = kind === 'dividend';
  const fx = getAt(path) || {};
  const { sectors, ids } = effectTargets();
  const opts = (current) => {
    const known = [...sectors, ...ids].includes(current);
    return `${known ? '' : `<option selected>${esc(current)}</option>`}
      <optgroup label="Sectors">${sectors.map((s) => `<option ${s === current ? 'selected' : ''}>${esc(s)}</option>`).join('')}</optgroup>
      <optgroup label="Securities">${ids.map((s) => `<option ${s === current ? 'selected' : ''}>${esc(s)}</option>`).join('')}</optgroup>`;
  };
  return `<div class="effects ${isDiv ? 'div' : ''}">${isDiv && Object.keys(fx).length ? '<span class="small muted">💰 Extra dividend per share:</span>' : ''}${Object.entries(fx)
    .map(
      ([k, v]) => `<span class="effect"><select data-effect-key data-effects-path="${P(path)}" data-old-key="${esc(k)}" title="Sector or security">${opts(k)}</select>
        <input type="number" step="any" data-path="${P([...path, k])}" data-num value="${esc(v)}" title="${isDiv ? 'Extra dividend per share' : 'Price change'}">
        <button class="icon-btn" data-act="del-effect" data-effects-path="${P(path)}" data-key="${esc(k)}" title="Remove effect">✕</button></span>`,
    )
    .join('')}<button class="icon-btn" data-act="add-effect" data-effects-path="${P(path)}">${isDiv ? '+ extra dividend' : '+ price effect'}</button></div>`;
}

// ---------- tabs ----------

function tabGeneral() {
  const { sums } = diceInfo();
  return `
  ${readOnly ? `<div class="panel readonly-note">The default edition is read-only. Change anything you like, then use <b>Save as…</b> to keep it as your own edition.</div>` : ''}
  <section class="panel stack"><h2>General</h2><div class="fields">
    <label>Title</label>${input(['title'])}
    <label>Tagline</label>${input(['tagline'])}
    <label>Currency symbol</label>${input(['currency'], { cls: 'narrow' })}
    <label>Starting cash</label>${num(['startingCash'])}
    <label>Years</label>${num(['years'], { attrs: 'min="1" step="1"' })}
    <label>Lot size</label>${num(['lotSize'], { attrs: 'min="1" step="1"' })}
    <div class="help">Shares are bought and sold in multiples of this.</div>
  </div></section>
  <section class="panel stack"><h2>Dice</h2><div class="fields">
    <label>Number of dice</label>${num(['dice', 'count'], { rerender: true, attrs: 'min="1" max="6" step="1"' })}
    <label>Sides per die</label>${num(['dice', 'sides'], { rerender: true, attrs: 'min="2" max="20" step="1"' })}
    <div class="help">Rolls total ${sums[0]}–${sums[sums.length - 1]}. Every price table has a column for each total.</div>
    <label>Price roll</label>${select(['priceRoll'], [
      { value: 'perSecurity', label: 'Each security rolls separately' },
      { value: 'shared', label: 'One roll for all securities' },
    ])}
  </div></section>
  <section class="panel stack"><h2>Splits &amp; bankruptcy</h2><div class="fields">
    <label>Stock splits</label><label class="inline"><input type="checkbox" data-toggle="split" ${ed.split ? 'checked' : ''}> enabled</label>
    ${ed.split ? `<label>Split when price reaches</label>${num(['split', 'at'])}<label>Split ratio</label><span class="inline">${num(['split', 'ratio'])} for 1</span>` : ''}
    <label>Bankruptcy</label><label class="inline"><input type="checkbox" data-toggle="bust" ${ed.bust ? 'checked' : ''}> enabled</label>
    ${
      ed.bust
        ? `<label>Bust when price falls to</label>${num(['bust', 'at'])}
           <label>Relist price</label>${num(['bust', 'relistPrice'])}
           <div class="help">The company comes back at this price with all old shares wiped out. Leave empty to delist it for the rest of the game.</div>`
        : '<div class="help">Without bankruptcy, prices stop falling at 1.</div>'
    }
  </div></section>`;
}

function tabMarket() {
  const conds = Object.entries(ed.market.conditions);
  const chances = conditionChances();
  const decide = ed.market.decide ?? 'roll';
  const toneOpts = [
    { value: 'good', label: 'Good (green)' },
    { value: 'bad', label: 'Bad (red)' },
    { value: '', label: 'Neutral' },
  ];
  const condRows = conds
    .map(
      ([id]) => `<tr>
        <td><input class="id" style="text-transform:none" value="${esc(id)}" data-rename-cond="${esc(id)}" title="Internal id"></td>
        <td>${input(['market', 'conditions', id, 'label'])}</td>
        <td>${select(['market', 'conditions', id, 'tone'], toneOpts)}</td>
        <td class="muted">${pct(chances[id] || 0)} of years</td>
        <td><button class="icon-btn danger" data-act="del-cond" data-id="${esc(id)}" ${conds.length < 2 ? 'disabled' : ''} title="Remove">✕</button></td></tr>`,
    )
    .join('');

  let how;
  if (decide === 'cards') {
    const cards = ed.market.cards || [];
    const total = cards.reduce((t, c) => t + (Number(c.count) || 1), 0);
    how = `<div class="fields">
        <label>Reshuffle</label>${select(['market', 'reshuffle'], [
          { value: 'whenEmpty', label: 'When the deck runs out (each card once per pass)' },
          { value: 'everyYear', label: 'Every year (any card can come up any year)' },
        ])}
      </div>
      <div class="row"><h3 class="grow">Market deck · ${total} card${total === 1 ? '' : 's'}</h3>
        ${condIds().map((c) => `<span class="pill">${esc(condLabel(c))}: ${Math.round((chances[c] || 0) * total)}</span>`).join('')}
        <button data-act="add-card" data-list="market">+ Add card</button></div>
      <div class="list">${cards
        .map((card, i) => {
          const base = ['market', 'cards', i];
          return `<div class="item card-row ${esc(ed.market.conditions[card.condition]?.tone || '')}">
            <div>${select([...base, 'condition'], condOptions(), { rerender: true })}</div>
            <div>${num([...base, 'count'], { attrs: 'min="1" step="1" placeholder="1" title="Copies in the deck"' })}<div class="small muted">copies</div></div>
            <div class="texts">${input([...base, 'headline'], { attrs: 'placeholder="Card text"' })}
              ${effectsEditor([...base, 'effects'])}${effectsEditor([...base, 'dividends'], 'dividend')}</div>
            <div><button class="icon-btn danger" data-act="del-card" data-list="market" data-i="${i}" title="Remove card">✕</button></div>
          </div>`;
        })
        .join('')}</div>`;
  } else {
    const { sums, prob } = diceInfo();
    how = `<p class="muted">Roll the dice; the total picks the market condition for the year.</p>
      <div class="roll-grid">${sums
        .map((n) => `<label><span><b>${n}</b> <span class="muted small">${pct(prob[n])}</span></span>${select(['market', 'roll', String(n)], condOptions())}</label>`)
        .join('')}</div>`;
  }

  return `
  <section class="panel stack"><h2>Market conditions</h2>
    <p class="muted">Each year has one condition (e.g. Bull or Bear). Every security has a row of price moves for each condition.</p>
    <table><thead><tr class="muted small"><th>Id</th><th>Label</th><th>Colour</th><th></th><th></th></tr></thead><tbody>${condRows}</tbody></table>
    <div><button data-act="add-cond">+ Add condition</button></div>
  </section>
  <section class="panel stack"><h2>How each year's condition is decided</h2>
    <div class="fields"><label>Method</label>${select(['market', 'decide'], [
      { value: 'cards', label: 'Draw a market card' },
      { value: 'roll', label: 'Roll the dice' },
    ], { rerender: true })}</div>
    ${how}
  </section>`;
}

function expectedText(sec, cond) {
  const { sums, prob } = diceInfo();
  const avg = sums.reduce((t, n) => t + prob[n] * (Number(sec.moves?.[cond]?.[n]) || 0), 0);
  return `avg ${signed(Math.round(avg * 10) / 10)}`;
}
function overallText(sec) {
  const chances = conditionChances();
  const { sums, prob } = diceInfo();
  const avg = Object.entries(chances).reduce(
    (t, [c, pc]) => t + pc * sums.reduce((u, n) => u + prob[n] * (Number(sec.moves?.[c]?.[n]) || 0), 0),
    0,
  );
  const d = sec.dividend || {};
  const divYield = (Number(d.pct) || 0) + ((Number(d.perShare) || 0) / (Number(sec.startPrice) || 100)) * 100;
  return `Average move per year: <b>${signed(Math.round(avg * 10) / 10)}</b> before card effects · dividend ≈ ${Math.round(divYield * 10) / 10}% of price`;
}

function tabSecurities() {
  const { sums, prob } = diceInfo();
  const conds = condIds();
  const { sectors } = effectTargets();
  const items = ed.securities
    .map((s, i) => {
      const base = ['securities', i];
      return `<div class="item stack">
      <div class="item-head">
        <input type="color" data-path="${P([...base, 'colour'])}" value="${esc(/^#[0-9a-f]{6}$/i.test(s.colour || '') ? s.colour : '#888888')}" title="Colour">
        <input class="id" value="${esc(s.id || '')}" data-rename-sec="${i}" title="Ticker (short id)" placeholder="ID">
        <span class="grow">${input([...base, 'name'], { attrs: 'placeholder="Company name"' })}</span>
        <button class="icon-btn" data-act="sec-up" data-i="${i}" ${i === 0 ? 'disabled' : ''} title="Move up">↑</button>
        <button class="icon-btn" data-act="sec-down" data-i="${i}" ${i === ed.securities.length - 1 ? 'disabled' : ''} title="Move down">↓</button>
        <button class="icon-btn" data-act="dup-sec" data-i="${i}" title="Duplicate">Copy</button>
        <button class="icon-btn danger" data-act="del-sec" data-i="${i}" ${ed.securities.length < 2 ? 'disabled' : ''} title="Remove">✕</button>
      </div>
      <div class="row small">
        <label class="inline muted">Sector ${input([...base, 'sector'], { attrs: 'list="sectors" style="width:150px"' })}</label>
        <label class="inline muted">Kind ${select([...base, 'kind'], [{ value: 'stock', label: 'Stock' }, { value: 'bond', label: 'Bond' }])}</label>
        <label class="inline muted">Start price ${num([...base, 'startPrice'], { cls: 'narrow' })}</label>
        <label class="inline muted">Dividend % ${num([...base, 'dividend', 'pct'], { cls: 'narrow' })}</label>
        <label class="inline muted">+ per share ${num([...base, 'dividend', 'perShare'], { cls: 'narrow' })}</label>
      </div>
      <div class="table-wrap"><table class="moves">
        <thead><tr><th>Price roll</th>${sums.map((n) => `<th>${n}<span class="prob">${pct(prob[n])}</span></th>`).join('')}<th></th></tr></thead>
        <tbody>${conds
          .map(
            (c) => `<tr><td class="label">${esc(condLabel(c))}</td>${sums
              .map((n) => `<td>${num([...base, 'moves', c, String(n)])}</td>`)
              .join('')}<td class="exp muted" data-exp="${i}|${esc(c)}">${expectedText(s, c)}</td></tr>`,
          )
          .join('')}</tbody></table></div>
      <div class="small muted" data-overall="${i}">${overallText(s)}</div>
    </div>`;
    })
    .join('');
  return `<section class="stack">
    <div class="row"><h2 class="grow">Securities</h2><button data-act="add-sec">+ Add security</button></div>
    <p class="muted">Each number is how much the price changes for that market condition and price-roll total.
      The small percentages show how likely each total is. Market cards and news add their effects on top.</p>
    <datalist id="sectors">${sectors.map((s) => `<option value="${esc(s)}">`).join('')}</datalist>
    <div class="list">${items}</div></section>`;
}

function tabNews() {
  const on = ed.news.enabled !== false;
  return `<section class="panel stack"><h2>News cards</h2>
    <p class="muted">An optional second deck: one news card is drawn each year, on top of the market card, and pushes sectors or securities up or down.</p>
    <label class="inline"><input type="checkbox" data-toggle="news" ${on ? 'checked' : ''}> Draw a news card each year</label>
    ${
      on
        ? `<div class="row"><h3 class="grow">${ed.news.cards.length} news card${ed.news.cards.length === 1 ? '' : 's'}</h3><button data-act="add-card" data-list="news">+ Add card</button></div>
      <div class="list">${ed.news.cards
        .map((card, i) => {
          const base = ['news', 'cards', i];
          return `<div class="item card-row" style="grid-template-columns:minmax(0,1fr) auto">
            <div class="texts">${input([...base, 'headline'], { attrs: 'placeholder="Headline"' })}
              ${input([...base, 'text'], { attrs: 'placeholder="Extra text (optional)"' })}${effectsEditor([...base, 'effects'])}${effectsEditor([...base, 'dividends'], 'dividend')}</div>
            <div><button class="icon-btn danger" data-act="del-card" data-list="news" data-i="${i}" title="Remove card">✕</button></div></div>`;
        })
        .join('')}</div>`
        : ''
    }</section>`;
}

function tabBalance() {
  const errors = validateEdition(ed);
  let body = '';
  if (errors.length) body = `<p class="bad">Fix the problems listed on the right first.</p>`;
  else if (simResult) {
    const r = simResult;
    const lo = Math.min(r.startCash, ...r.results.map((x) => x.p10));
    const hi = Math.max(r.startCash, ...r.results.map((x) => x.p90));
    const x = (n) => `${(((n - lo) / (hi - lo || 1)) * 100).toFixed(1)}%`;
    const cur = ed.currency ?? '$';
    const m = (n) => `${cur}${Math.round(n).toLocaleString('en')}`;
    body = `<p class="muted">One player puts all ${m(r.startCash)} into a single security in year 1 and holds it for ${r.years} years,
      collecting dividends. ${r.games.toLocaleString('en')} games each. The bar spans the middle 80% of outcomes, the white tick is the average,
      and the dashed line is the starting cash.</p>
      <table class="sim-table"><thead><tr><th>Security</th><th class="num">Average</th><th>Typical range</th><th class="num">Busts / game</th><th class="num">Splits / game</th></tr></thead>
      <tbody>${r.results
        .sort((a, b) => b.mean - a.mean)
        .map(
          (s) => `<tr><td><span class="swatch" style="background:${esc(s.colour || '#888')}"></span><b>${esc(s.id)}</b> <span class="muted">${esc(s.name)}</span></td>
          <td class="num"><b>${m(s.mean)}</b></td>
          <td><div class="sim-bar" title="${m(s.p10)} – ${m(s.p90)}">
            <span class="base" style="left:${x(r.startCash)}"></span>
            <span class="range" style="left:${x(s.p10)};width:calc(${x(s.p90)} - ${x(s.p10)});background:${esc(s.colour || '#888')}"></span>
            <span class="mean" style="left:${x(s.mean)}"></span></div>
            <div class="small muted">${m(s.p10)} – ${m(s.p90)}</div></td>
          <td class="num">${s.bustsPerGame.toFixed(2)}</td><td class="num">${s.splitsPerGame.toFixed(2)}</td></tr>`,
        )
        .join('')}</tbody></table>`;
  }
  return `<section class="panel stack"><div class="row"><h2 class="grow">Balance check</h2>
    <button class="primary" data-act="run-sim" ${errors.length ? 'disabled' : ''}>${simResult ? 'Run again' : 'Run simulation'}</button></div>
    <p class="muted">Simulates this edition (including unsaved changes) to show how each security tends to pay off: a good edition has safe choices with
      small, steady returns and risky ones that pay more on average but swing widely.</p>${body}</section>`;
}

function tabJson() {
  return `<section class="panel stack"><div class="row"><h2 class="grow">Raw JSON</h2>
    <button data-act="json-apply" class="primary">Apply changes</button></div>
    <p class="muted">For power users: edit the whole edition as text, then press <b>Apply changes</b>. Nothing is saved until you press <b>Save</b>.</p>
    <textarea class="json" id="json" spellcheck="false">${esc(JSON.stringify(ed, null, 2))}</textarea></section>`;
}

// ---------- rendering ----------

function render() {
  if (!ed) return;
  $('#tabs').innerHTML = TABS.map(([id, label]) => `<button data-tab="${id}" class="${id === tab ? 'on' : ''}">${label}</button>`).join('');
  pane.innerHTML = { general: tabGeneral, market: tabMarket, securities: tabSecurities, news: tabNews, balance: tabBalance, json: tabJson }[tab]();
  renderStatus();
}

function renderStatus() {
  const errors = validateEdition(ed);
  const warns = warnings();
  $('#problems').innerHTML = `<div class="panel">
    <h3>${errors.length ? `<span class="bad">${errors.length} problem${errors.length === 1 ? '' : 's'}</span>` : '<span class="ok">✓ Ready to play</span>'}</h3>
    ${errors.length ? `<ul>${errors.map((e) => `<li class="bad">${esc(e)}</li>`).join('')}</ul>` : ''}
    ${warns.length ? `<h3 style="margin-top:12px">Worth checking</h3><ul>${warns.map((w) => `<li class="warn">${esc(w)}</li>`).join('')}</ul>` : ''}
  </div>`;
  $('#status').textContent = readOnly ? 'read-only' : !currentId ? 'not saved yet' : dirty ? 'unsaved changes' : 'saved';
  $('#btn-save').disabled = readOnly || !currentId || !dirty || errors.length > 0;
  $('#btn-saveas').disabled = errors.length > 0;
  $('#btn-delete').disabled = readOnly || !currentId;
  $('#btn-delete').textContent = pendingDelete ? 'Really delete?' : 'Delete';
  const sel = $('#edition-select');
  sel.innerHTML =
    (currentId ? '' : `<option selected>${esc(ed.title || 'New edition')} (unsaved)</option>`) +
    editions.map((e) => `<option value="${esc(e.id)}" ${e.id === currentId ? 'selected' : ''}>${esc(e.title)}${e.readOnly ? ' (built-in)' : ''} · ${esc(e.id)}</option>`).join('');
}

function markDirty() {
  dirty = true;
  simResult = null;
}

// ---------- events ----------

pane.addEventListener('input', (e) => {
  const t = e.target;
  if (!t.dataset.path) return;
  const path = JSON.parse(t.dataset.path);
  let v = t.value;
  if (t.dataset.num !== undefined) v = v === '' ? undefined : Number(v);
  setAt(path, v);
  markDirty();
  // live-update the averages next to a price table
  if (path[0] === 'securities' && (path[2] === 'moves' || path[2] === 'dividend' || path[2] === 'startPrice')) {
    const i = path[1];
    const sec = ed.securities[i];
    for (const c of condIds()) {
      const cell = pane.querySelector(`[data-exp="${i}|${CSS.escape(c)}"]`);
      if (cell) cell.textContent = expectedText(sec, c);
    }
    const o = pane.querySelector(`[data-overall="${i}"]`);
    if (o) o.innerHTML = overallText(sec);
  }
  renderStatus();
});

pane.addEventListener('change', (e) => {
  const t = e.target;
  if (t.dataset.renameCond !== undefined) return renameCondition(t.dataset.renameCond, t.value);
  if (t.dataset.renameSec !== undefined) return renameSecurity(Number(t.dataset.renameSec), t.value);
  if (t.dataset.effectKey !== undefined) {
    const path = JSON.parse(t.dataset.effectsPath);
    const fx = getAt(path);
    const old = t.dataset.oldKey;
    if (t.value !== old) {
      if (t.value in fx) toast(`This card already has one of these for ${t.value}.`);
      else {
        // keep order
        setAt(path, Object.fromEntries(Object.entries(fx).map(([k, v]) => [k === old ? t.value : k, v])));
        markDirty();
      }
    }
    return render();
  }
  if (t.dataset.toggle) {
    const k = t.dataset.toggle;
    if (k === 'split') ed.split = t.checked ? { at: 200, ratio: 2 } : null;
    if (k === 'bust') ed.bust = t.checked ? { at: 0, relistPrice: 50 } : null;
    if (k === 'news') ed.news.enabled = t.checked;
    markDirty();
    return render();
  }
  if (t.dataset.rerender !== undefined) {
    fillTables();
    render();
  }
});

pane.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (!b || b.disabled) return;
  const act = b.dataset.act;
  const i = Number(b.dataset.i);
  const list = b.dataset.list === 'news' ? ed.news.cards : (ed.market.cards ??= []);
  switch (act) {
    case 'add-cond': {
      let n = 1;
      while (ed.market.conditions[`condition${n}`]) n++;
      ed.market.conditions[`condition${n}`] = { label: `Condition ${n}`, tone: '' };
      fillTables();
      break;
    }
    case 'del-cond': {
      const id = b.dataset.id;
      delete ed.market.conditions[id];
      const fallback = condIds()[0];
      for (const s of ed.securities) delete s.moves?.[id];
      for (const c of ed.market.cards || []) if (c.condition === id) c.condition = fallback;
      for (const k in ed.market.roll || {}) if (ed.market.roll[k] === id) ed.market.roll[k] = fallback;
      break;
    }
    case 'add-card': {
      const card = b.dataset.list === 'news' ? { headline: '', text: '', effects: {} } : { condition: condIds()[0], headline: '', effects: {} };
      list.push(card);
      break;
    }
    case 'del-card':
      list.splice(i, 1);
      break;
    case 'add-sec': {
      let n = ed.securities.length + 1;
      while (ed.securities.some((s) => s.id === `NEW${n}`)) n++;
      ed.securities.push({ id: `NEW${n}`, name: 'New company', sector: '', kind: 'stock', colour: '#888888', startPrice: 100, dividend: { pct: 0 }, moves: {} });
      fillTables();
      break;
    }
    case 'dup-sec': {
      const copy = structuredClone(ed.securities[i]);
      let n = 2;
      while (ed.securities.some((s) => s.id === `${copy.id}${n}`)) n++;
      copy.id = `${copy.id}${n}`;
      copy.name = `${copy.name} (copy)`;
      ed.securities.splice(i + 1, 0, copy);
      break;
    }
    case 'del-sec':
      ed.securities.splice(i, 1);
      break;
    case 'sec-up':
    case 'sec-down': {
      const j = act === 'sec-up' ? i - 1 : i + 1;
      [ed.securities[i], ed.securities[j]] = [ed.securities[j], ed.securities[i]];
      break;
    }
    case 'add-effect': {
      const path = JSON.parse(b.dataset.effectsPath);
      const fx = getAt(path) || {};
      const { sectors, ids } = effectTargets();
      const key = [...sectors, ...ids].find((k) => !(k in fx));
      if (!key) return toast('This card already covers every sector and security.');
      setAt(path, { ...fx, [key]: 5 });
      break;
    }
    case 'del-effect': {
      const path = JSON.parse(b.dataset.effectsPath);
      const fx = { ...getAt(path) };
      delete fx[b.dataset.key];
      setAt(path, fx);
      break;
    }
    case 'run-sim':
      b.disabled = true;
      b.textContent = 'Running…';
      setTimeout(() => {
        const games = 1000;
        simResult = { ...simulate(ed, { games }), games };
        render();
      }, 30);
      return;
    case 'json-apply': {
      try {
        ed = JSON.parse($('#json').value);
        if (!ed || typeof ed !== 'object' || Array.isArray(ed)) throw new Error('The edition must be a JSON object.');
        ensureShape();
        toast('Applied.');
      } catch (err) {
        return toast(`Can’t apply: ${err.message}`);
      }
      break;
    }
    default:
      return;
  }
  markDirty();
  render();
});

function renameCondition(oldId, newId) {
  newId = newId.trim();
  if (!newId || newId === oldId) return render();
  if (ed.market.conditions[newId]) {
    toast('There is already a condition with that id.');
    return render();
  }
  ed.market.conditions = Object.fromEntries(Object.entries(ed.market.conditions).map(([k, v]) => [k === oldId ? newId : k, v]));
  for (const s of ed.securities) {
    if (s.moves?.[oldId]) {
      s.moves[newId] = s.moves[oldId];
      delete s.moves[oldId];
    }
  }
  for (const c of ed.market.cards || []) if (c.condition === oldId) c.condition = newId;
  for (const k in ed.market.roll || {}) if (ed.market.roll[k] === oldId) ed.market.roll[k] = newId;
  markDirty();
  render();
}

function renameSecurity(i, newId) {
  newId = newId.trim().toUpperCase();
  const old = ed.securities[i].id;
  if (!newId || newId === old) return render();
  if (ed.securities.some((s) => s.id === newId)) {
    toast(`There is already a security called ${newId}.`);
    return render();
  }
  ed.securities[i].id = newId;
  for (const list of [ed.market.cards, ed.news?.cards]) {
    for (const c of list || []) {
      for (const f of ['effects', 'dividends']) {
        if (c[f] && old in c[f]) c[f] = Object.fromEntries(Object.entries(c[f]).map(([k, v]) => [k === old ? newId : k, v]));
      }
    }
  }
  markDirty();
  render();
}

$('#tabs').addEventListener('click', (e) => {
  const t = e.target.closest('[data-tab]')?.dataset.tab;
  if (!t) return;
  tab = t;
  history.replaceState(null, '', `${location.pathname}${location.search}#${tab}`);
  render();
  window.scrollTo(0, 0);
});

$('#edition-select').addEventListener('change', (e) => {
  const id = e.target.value;
  if (dirty && pendingDiscard !== id) {
    pendingDiscard = id;
    setTimeout(() => (pendingDiscard = null), 5000);
    toast('You have unsaved changes. Choose that edition again to discard them.');
    return renderStatus();
  }
  pendingDiscard = null;
  load(id);
});

$('#btn-save').addEventListener('click', () => save(currentId));

$('#btn-saveas').addEventListener('click', () => {
  const form = $('#saveas');
  form.hidden = false;
  const name = $('#saveas-name');
  name.value = name.value || slug(ed.title);
  name.focus();
  name.select();
});
$('#saveas-cancel').addEventListener('click', () => ($('#saveas').hidden = true));
$('#saveas').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = $('#saveas-name').value.trim();
  if (!/^[\w-]+$/.test(id)) return toast('Use letters, numbers, - and _ only.');
  if (editions.some((x) => x.id === id) && id !== currentId) return toast(`There is already an edition called "${id}". Pick another name.`);
  if (await save(id)) $('#saveas').hidden = true;
});

$('#btn-new').addEventListener('click', () => {
  ed = structuredClone(ed);
  ed.title = `${ed.title || 'Edition'} (copy)`;
  currentId = null;
  readOnly = false;
  markDirty();
  history.replaceState(null, '', `${location.pathname}#${tab}`);
  render();
  $('#saveas-name').value = slug(ed.title);
  $('#btn-saveas').click();
});

$('#btn-delete').addEventListener('click', async () => {
  if (!pendingDelete) {
    pendingDelete = true;
    renderStatus();
    setTimeout(() => {
      pendingDelete = false;
      renderStatus();
    }, 4000);
    return;
  }
  pendingDelete = false;
  const res = await fetch(`${API}/${currentId}`, { method: 'DELETE' });
  const data = await res.json();
  if (!res.ok) return toast(data.error);
  toast('Edition deleted.');
  dirty = false;
  await refreshList();
  load('default');
});

window.addEventListener('beforeunload', (e) => {
  if (dirty) e.preventDefault();
});

// ---------- server ----------

async function refreshList() {
  editions = await (await fetch(API)).json();
}

async function load(id) {
  const res = await fetch(`${API}/${encodeURIComponent(id)}`);
  const data = await res.json();
  if (!res.ok) {
    toast(data.error);
    if (id !== 'default') return load('default');
    return;
  }
  ed = data.edition;
  ensureShape();
  currentId = id;
  readOnly = data.readOnly;
  dirty = false;
  simResult = null;
  history.replaceState(null, '', `${location.pathname}?edition=${encodeURIComponent(id)}#${tab}`);
  render();
}

async function save(id) {
  const res = await fetch(`${API}/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ edition: ed }),
  });
  const data = await res.json();
  if (!res.ok) {
    toast(data.errors ? `${data.error}: ${data.errors[0]}` : data.error);
    return false;
  }
  currentId = id;
  readOnly = false;
  dirty = false;
  await refreshList();
  history.replaceState(null, '', `${location.pathname}?edition=${encodeURIComponent(id)}#${tab}`);
  toast('Saved. It will be used the next time a game starts with this edition.');
  render();
  return true;
}

function slug(s) {
  return (String(s || 'edition').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'edition').slice(0, 40);
}

await refreshList();
await load(new URLSearchParams(location.search).get('edition') || 'default');
