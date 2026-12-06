// Market Day client. The hub calls renderBoard() for shared screens and renderSeat() for a player's device.
import { esc } from '/lib/net.js';
import { count, money as fmtMoney } from '/lib/format.js';
import { boardHead, hero, onActions, playAgain } from '/lib/game-ui.js';

const PLAYER_COLOURS = ['#f2b33d', '#5aa9e6', '#e05263', '#3ccf7f', '#9b7bff', '#ff8c42', '#3fd0c9', '#f7d046'];
const stepBySeat = {};

// ---------- shared bits ----------

const money = (v, n) => fmtMoney(n, esc(v.currency));
const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');
const tone = (n) => (n > 0 ? 'up' : n < 0 ? 'down' : 'flat');
const lastReport = (v) => v.reports[v.reports.length - 1] || null;
const ranked = (v) => [...v.players].sort((a, b) => b.worth - a.worth);
const playerColour = (v, id) => PLAYER_COLOURS[v.players.findIndex((p) => p.id === id) % PLAYER_COLOURS.length];

function dice(values) {
  if (!values) return '';
  return `<span class="dice">${values.map((d) => (d >= 1 && d <= 6 ? `<i>${'⚀⚁⚂⚃⚄⚅'[d - 1]}</i>` : `<b>${d}</b>`)).join('')}</span>`;
}

function dividendText(v, sec) {
  const d = sec.dividend || {};
  const parts = [];
  if (d.pct) parts.push(`${d.pct}%`);
  if (d.perShare) parts.push(`${money(v, d.perShare)}/sh`);
  return parts.join(' + ') || '—';
}

function sparkline(history, w = 110, h = 30) {
  if (history.length < 2) return `<svg class="spark" width="${w}" height="${h}"></svg>`;
  const max = Math.max(...history);
  const min = Math.min(...history);
  const span = max - min || 1;
  const pts = history.map((p, i) => `${((i / (history.length - 1)) * (w - 4) + 2).toFixed(1)},${(h - 3 - ((p - min) / span) * (h - 6)).toFixed(1)}`);
  const last = history[history.length - 1] - history[history.length - 2];
  return `<svg class="spark ${tone(last)}" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><polyline points="${pts.join(' ')}"/></svg>`;
}

function conditionBadge(v, report) {
  const c = v.conditions[report.condition] || { label: report.condition };
  return `<span class="cond ${esc(c.tone || '')}">${esc(c.label)}</span>`;
}

function effectsList(v, card) {
  const fx = [
    ...Object.entries(card.effects || {}).map(([k, n]) => `<span class="fx ${tone(n)}">${esc(k)} ${signed(n)}</span>`),
    ...Object.entries(card.dividends || {}).map(
      ([k, n]) => `<span class="fx div ${tone(n)}" title="Extra dividend per share">💰 ${esc(k)} ${n < 0 ? '−' : '+'}${money(v, Math.abs(n))}/share</span>`,
    ),
  ].join(' ');
  return fx ? `<div class="fxs">${fx}</div>` : '';
}

// How this year's market condition was decided: a drawn card, or a labelled dice roll.
function marketBlock(v, report) {
  const c = v.conditions[report.condition] || { label: report.condition };
  if (report.marketCard) {
    const card = report.marketCard;
    return `<div class="market-card ${esc(c.tone || '')}">
      <div class="small muted">Market card</div>
      <div class="mc-cond">${esc(c.label)}</div>
      ${card.headline ? `<div class="mc-head">${esc(card.headline)}</div>` : ''}
      ${effectsList(v, card)}</div>`;
  }
  return `<div class="row"><span class="muted">Market roll</span>${dice(report.marketDice)}<span class="grow"></span>${conditionBadge(v, report)}</div>`;
}

function newsBlock(v, report) {
  if (!report.news) return '';
  return `<div class="news"><div class="headline">📰 ${esc(report.news.headline)}</div>
    ${report.news.text ? `<div class="muted">${esc(report.news.text)}</div>` : ''}${effectsList(v, report.news)}</div>`;
}

function eventsBlock(report) {
  return report.events.length
    ? `<ul class="events">${report.events.map((e) => `<li class="${e.type}">${e.type === 'split' ? '✂️' : '💥'} ${esc(e.text)}</li>`).join('')}</ul>`
    : '';
}

function worthChart(v, w = 640, h = 260) {
  const years = v.players[0].worthHistory.length;
  const all = v.players.flatMap((p) => p.worthHistory);
  const max = Math.max(...all) * 1.05;
  const min = Math.min(0, ...all);
  const x = (i) => 40 + (i / Math.max(1, years - 1)) * (w - 60);
  const y = (n) => h - 24 - ((n - min) / (max - min || 1)) * (h - 40);
  const grid = [0, 0.25, 0.5, 0.75, 1]
    .map((f) => {
      const n = min + f * (max - min);
      return `<line x1="40" x2="${w - 20}" y1="${y(n)}" y2="${y(n)}"/><text x="36" y="${y(n) + 4}" text-anchor="end">${Math.round(n / 1000)}k</text>`;
    })
    .join('');
  const labels = Array.from({ length: years }, (_, i) => `<text x="${x(i)}" y="${h - 6}" text-anchor="middle">${i}</text>`).join('');
  const lines = v.players
    .map((p) => `<polyline style="stroke:${playerColour(v, p.id)}" points="${p.worthHistory.map((n, i) => `${x(i)},${y(n)}`).join(' ')}"/>`)
    .join('');
  return `<svg class="worth-chart" viewBox="0 0 ${w} ${h}"><g class="grid">${grid}${labels}</g><g class="lines">${lines}</g></svg>`;
}

function standings(v, { showReady }) {
  const [yes, no] = v.phase === 'review' ? ['✓ finished', 'looking…'] : ['✓ ready', 'trading…'];
  return `<ol class="standings">${ranked(v)
    .map(
      (p) => `<li><span class="swatch" style="background:${playerColour(v, p.id)}"></span>
        <span class="grow">${esc(p.name)}</span>
        ${showReady ? `<span class="ready ${p.ready ? 'yes' : ''}">${p.ready ? yes : no}</span>` : ''}
        <b>${money(v, p.worth)}</b></li>`,
    )
    .join('')}</ol>`;
}

// The price board: every security, its price and how it moved in the last year.
function marketTable(v, r) {
  const rows = v.securities
    .map((s) => {
      const m = r?.moves[s.id];
      const change = m
        ? `<span class="chg ${tone(m.change)}">${signed(m.change)}</span>${m.dice ? dice(m.dice) : ''}${m.split ? ' <span class="tag split">split</span>' : ''}${m.bust ? ' <span class="tag bust">bust</span>' : ''}`
        : '<span class="muted">—</span>';
      return `<tr class="${s.delisted ? 'delisted' : ''}">
        <td><span class="swatch" style="background:${esc(s.colour || '#888')}"></span><b>${esc(s.id)}</b></td>
        <td>${esc(s.name)}<div class="muted small">${esc(s.sector)}${s.kind === 'bond' ? ' · bond' : ''}</div></td>
        <td class="num">${dividendText(v, s)}</td>
        <td class="num price">${s.delisted ? 'delisted' : money(v, s.price)}</td>
        <td class="num">${change}</td>
        <td>${sparkline(s.history)}</td></tr>`;
    })
    .join('');

  return `<table class="market">
    <thead><tr><th></th><th>Security</th><th class="num">Dividend</th><th class="num">Price</th><th class="num">${v.phase === 'trading' ? 'Last year' : 'Final year'}${r && !r.sharedDice ? ' · price roll' : ''}</th><th>Trend</th></tr></thead>
    <tbody>${rows}</tbody></table>`;
}

// ---------- board (shared screen) ----------

export function renderBoard(el, ctx) {
  const v = ctx.view;
  const r = lastReport(v);
  const over = v.phase === 'over';
  el.className = 'g-board md-board';
  onActions(el, ctx, { advance: () => ctx.hostAct({ type: 'advance' }) });

  const reportHtml = r
    ? `<div class="panel report stack">
        <h3>Year ${r.year} result</h3>
        ${marketBlock(v, r)}
        ${r.sharedDice ? `<div class="row"><span class="muted">Price roll (all securities)</span>${dice(r.sharedDice)}</div>` : ''}
        ${newsBlock(v, r)}${eventsBlock(r)}</div>`
    : `<div class="panel report"><h3>Year 1</h3><p class="muted">Everyone starts with ${money(v, v.startCash)}. Buy what you like, then tap <b>Ready</b>. When everyone is ready, the market is decided and prices move.</p></div>`;

  const waiting = v.players.filter((p) => !p.ready).map((p) => p.name);

  const review = v.phase === 'review';
  el.innerHTML = over
    ? finalBoard(v, ctx)
    : `${boardHead(ctx, esc(v.title), `Year <b>${v.year}</b> of ${v.totalYears}${review ? ' · final year' : ''}`)}
       <div class="g-grid">
         <section class="panel">${marketTable(v, r)}</section>
         <aside class="stack">
           ${reportHtml}
           <div class="panel stack"><h3>Standings</h3>${standings(v, { showReady: true })}
             ${waiting.length ? `<div class="muted">Waiting for ${esc(waiting.join(', '))}${review ? ' to finish' : ''}</div>` : ''}
             ${ctx.isOwner ? `<button data-act="advance">${review ? 'Show final results now' : 'Close trading &amp; roll now'}</button>` : ''}</div>
         </aside>
       </div>`;
}

// The game-over screen: the winner, how everyone finished, the net-worth race and the high score table.
function finalBoard(v, ctx) {
  const order = ranked(v);
  const top = order[0];
  const pct = (n) => `${n >= v.startCash ? '+' : '−'}${Math.abs(Math.round(((n - v.startCash) / v.startCash) * 100))}%`;
  const rows = order
    .map((p, i) => {
      const shares = p.worth - p.cash;
      return `<tr class="${i === 0 ? 'first' : ''}"><td class="rank">${i + 1}</td>
        <td><span class="swatch" style="background:${playerColour(v, p.id)}"></span><b>${esc(p.name)}</b></td>
        <td class="num">${money(v, p.cash)}</td><td class="num">${money(v, shares)}</td>
        <td class="num worth">${money(v, p.worth)}</td><td class="num chg ${tone(p.worth - v.startCash)}">${pct(p.worth)}</td></tr>`;
    })
    .join('');
  return `${boardHead(ctx, `${esc(v.title)} · Final results`, `${v.totalYears} years · ${money(v, v.startCash)} start`)}
    ${hero({
      title: `${esc(top.name)} wins!`,
      extra: `<div class="row"><span class="amount">${money(v, top.worth)}</span><span class="chg ${tone(top.worth - v.startCash)}">${pct(top.worth)}</span></div>`,
    })}
    <div class="g-grid">
      <div class="stack">
        <section class="panel stack"><h3>Final standings</h3>
          <table class="final-standings"><thead><tr><th></th><th>Player</th><th class="num">Cash</th><th class="num">Shares</th><th class="num">Net worth</th><th class="num">Return</th></tr></thead>
          <tbody>${rows}</tbody></table></section>
        <section class="panel stack"><h3>Net worth by year</h3>${worthChart(v)}</section>
      </div>
      <aside class="stack">${highScoreTable(v)}${playAgain(ctx)}</aside>
    </div>`;
}

// The edition's top-10 table, shown when a game ends. Rows from the game just played are highlighted.
function highScoreTable(v) {
  if (!v.highScores?.length) return '';
  const rows = v.highScores
    .map(
      (e, i) => `<tr class="${e.thisGame ? 'new' : ''}"><td class="num">${i + 1}</td><td>${esc(e.name)}${e.thisGame ? ' <span class="tag new">new</span>' : ''}</td>
        <td class="num">${money(v, e.worth)}</td><td class="muted when">${esc(e.date)}</td></tr>`,
    )
    .join('');
  return `<div class="panel stack"><h3>🏅 ${esc(v.title)} high scores</h3>
    <div class="muted small">${v.totalYears} years · ${money(v, v.startCash)} start</div>
    <table class="highscores"><tbody>${rows}</tbody></table></div>`;
}

function highScoreNote(v, name) {
  const i = (v.highScores || []).findIndex((e) => e.thisGame && e.name === name);
  return i < 0 ? '' : `<div class="hs-note">${i === 0 ? '🎉 New record! #1 on the high score table' : `🏅 You made the high score table at #${i + 1}`}</div>`;
}

// ---------- seat (a player's device) ----------

// What a player ended the game holding.
function finalHoldings(v, me) {
  const rows = v.securities
    .filter((s) => me.holdings[s.id])
    .map((s) => {
      const held = me.holdings[s.id];
      return `<tr><td><span class="swatch" style="background:${esc(s.colour || '#888')}"></span><b>${esc(s.id)}</b></td>
        <td class="num">${count(held)} × ${money(v, s.price)}</td><td class="num"><b>${money(v, held * s.price)}</b></td></tr>`;
    })
    .join('');
  return `<table class="portfolio"><tbody>${rows}
    <tr><td class="muted">Cash</td><td></td><td class="num"><b>${money(v, me.cash)}</b></td></tr></tbody></table>`;
}

export function renderSeat(el, ctx) {
  const v = ctx.view;
  const me = v.players.find((p) => p.id === ctx.playerId);
  const r = lastReport(v);
  const lot = v.lotSize;
  const steps = [lot, lot * 5, lot * 10];
  const step = stepBySeat[me.id] && steps.includes(stepBySeat[me.id]) ? stepBySeat[me.id] : lot * (lot === 1 ? 10 : 1);
  const rank = ranked(v).findIndex((p) => p.id === me.id) + 1;
  const locked = me.ready || v.phase !== 'trading';
  const review = v.phase === 'review';
  el.className = 'g-seat md-seat';
  onActions(el, ctx, {
    step: (b) => {
      stepBySeat[me.id] = Number(b.dataset.step);
      ctx.redraw();
    },
    trade: (b) => {
      const q = b.dataset.qty;
      ctx.act({ type: 'trade', sec: b.dataset.trade, qty: q === 'max' || q === 'all' ? q : Number(q) });
    },
    ready: (b) => ctx.act({ type: 'ready', value: b.dataset.ready === '1' }),
  });

  if (v.phase === 'over') {
    // Beside the board, the seat shows only this player's own result; the board has the rest.
    el.innerHTML = `<div class="panel stack">
      <h2>${rank === 1 ? '🏆 You win!' : `You finished #${rank}`}</h2>
      <div class="big-worth">${money(v, me.worth)}</div>
      ${highScoreNote(v, me.name)}
      ${finalHoldings(v, me)}</div>
      ${ctx.withBoard ? '' : `<div class="panel stack"><h3>Final standings</h3>${standings(v, { showReady: false })}</div>${highScoreTable(v)}`}
      ${playAgain(ctx)}`;
    return;
  }

  const myDiv = r ? r.dividends[me.id] || 0 : 0;
  const myEvents = r ? r.events.filter((e) => me.holdings[e.sec] || e.type === 'bust') : [];
  const summary = r
    ? `<details class="panel summary" ${review ? 'open' : ''}><summary>${conditionBadge(v, r)} Year ${r.year}${r.news ? ` · ${esc(r.news.headline)}` : ''}
         ${myDiv ? `<span class="chg up">+${money(v, myDiv)} dividends</span>` : ''}</summary>
         ${marketBlock(v, r)}${newsBlock(v, r)}${eventsBlock({ events: myEvents })}</details>`
    : '';

  const cards = v.securities
    .map((s) => {
      const held = me.holdings[s.id] || 0;
      const m = r?.moves[s.id];
      const canBuy = !locked && !s.delisted && me.cash >= s.price * step;
      const canMax = !locked && !s.delisted && me.cash >= s.price * lot;
      const canSell = !locked && held >= step;
      return `<div class="card ${held ? 'owned' : ''} ${s.delisted ? 'delisted' : ''}">
        <div class="row">
          <span class="swatch" style="background:${esc(s.colour || '#888')}"></span>
          <div class="grow"><b>${esc(s.id)}</b> <span class="muted">${esc(s.name)}</span>
            <div class="muted small">${esc(s.sector)} · div ${dividendText(v, s)}</div></div>
          <div class="num"><div class="price">${s.delisted ? '—' : money(v, s.price)}</div>
            ${m ? `<div class="chg ${tone(m.change)} small">${signed(m.change)}</div>` : ''}</div>
        </div>
        <div class="row trade">
          <span class="grow held">${held ? `<b>${count(held)}</b> sh · ${money(v, held * s.price)}` : '<span class="muted">none</span>'}</span>
          <button data-act="trade" data-trade="${esc(s.id)}" data-qty="all" ${!locked && held ? '' : 'disabled'}>Sell all</button>
          <button data-act="trade" data-trade="${esc(s.id)}" data-qty="${-step}" ${canSell ? '' : 'disabled'}>−${step}</button>
          <button data-act="trade" data-trade="${esc(s.id)}" data-qty="${step}" ${canBuy ? '' : 'disabled'} class="buy">+${step}</button>
          <button data-act="trade" data-trade="${esc(s.id)}" data-qty="max" ${canMax ? '' : 'disabled'}>Max</button>
        </div></div>`;
    })
    .join('');

  const waitingOn = v.players.filter((p) => !p.ready).length;
  el.innerHTML = `
    <div class="panel me">
      <div class="row"><h2 class="grow">${esc(me.name)}</h2><span class="muted">Year ${v.year}/${v.totalYears}${review ? ' · final' : ''} · #${rank}</span></div>
      <div class="row money-row">
        <div><div class="muted small">Cash</div><div class="big-cash">${money(v, me.cash)}</div></div>
        <div class="grow"></div>
        <div class="num"><div class="muted small">Net worth</div><div>${money(v, me.worth)}</div></div>
      </div>
    </div>
    ${summary}
    ${review ? '' : `<div class="row steps"><span class="muted">Trade in</span>${steps
      .map((n) => `<button data-act="step" data-step="${n}" class="${n === step ? 'on' : ''}">${n}</button>`)
      .join('')}<span class="muted">shares</span></div>`}
    <div class="cards ${locked ? 'locked' : ''}">${cards}</div>
    <div class="g-controls">
      ${
        review
          ? me.ready
            ? `<button class="big" data-act="ready" data-ready="0">Back</button><span class="muted">${waitingOn ? `Waiting for ${waitingOn} more to finish…` : 'Finishing…'}</span>`
            : `<button class="primary big grow" data-act="ready" data-ready="1">Finish — see final results</button>`
          : me.ready
          ? `<button class="big" data-act="ready" data-ready="0">Keep trading</button><span class="muted">${waitingOn ? `Waiting for ${waitingOn} more…` : 'Rolling…'}</span>`
          : `<button class="primary big grow" data-act="ready" data-ready="1">I'm done — Ready</button>`
      }
    </div>`;
}
