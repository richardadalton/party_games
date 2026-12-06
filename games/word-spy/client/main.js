// Word Spy client. The hub calls renderBoard() for shared screens and renderSeat() for a player's device.
import { esc } from '/lib/net.js';
import { boardHead, byScore, hero, nameOf, onActions, placeOf, playAgain, player, plural, winnersTitle } from '/lib/game-ui.js';

// The secret card starts face down, and hides again when a shared device switches to another player.
const revealed = new Set(); // `${playerId}:${round}`
const lastSeat = new WeakMap(); // seat element → player id it last showed

// ---------- shared pieces ----------

function clueCell(v, c) {
  if (!c) return '<td class="empty"></td>';
  if (c.skipped) return '<td class="muted">skipped</td>';
  if (c.text === null) return '<td class="said">🗣️ said</td>';
  return `<td class="clue">${esc(c.text)}</td>`;
}

// One row per player in clue order, one column per lap.
function clueTable(v) {
  const laps = Array.from({ length: v.laps }, (_, i) => i + 1);
  const rows = v.order
    .map((id) => {
      const cur = id === v.current;
      const cells = laps
        .map((lap) => {
          const c = v.clues.find((x) => x.playerId === id && x.lap === lap);
          if (!c && cur && v.lap === lap) return `<td class="thinking">${v.clueMode === 'spoken' ? 'speaking…' : 'thinking…'}</td>`;
          return clueCell(v, c);
        })
        .join('');
      const spy = v.spy === id ? ' <span class="ws-tag spy">SPY</span>' : '';
      return `<tr class="${cur ? 'cur' : ''}"><th>${esc(nameOf(v, id))}${spy}</th>${cells}</tr>`;
    })
    .join('');
  return `<table class="ws-clues">${rows}</table>`;
}

function scoreList(v, result) {
  return `<ol class="ws-scores">${[...v.players]
    .sort(byScore())
    .map((p) => {
      const gain = result?.points?.[p.id];
      return `<li class="${v.winners.includes(p.id) ? 'win' : ''}"><span class="grow">${esc(p.name)}</span>
        ${gain ? `<span class="gain">+${gain}</span>` : ''}<b>${p.score}</b></li>`;
    })
    .join('')}</ol>`;
}

function chips(v, done, label) {
  return `<div class="ws-chips">${v.players
    .map((p) => `<span class="ws-chip ${done.includes(p.id) ? 'done' : ''}">${done.includes(p.id) ? '✓' : '○'} ${esc(p.name)}</span>`)
    .join('')}</div><div class="muted">${done.length} of ${v.players.length} ${label}</div>`;
}

function resultHeadline(v) {
  const r = v.result;
  const spy = esc(nameOf(v, r.spy));
  if (!r.caught) {
    const why = r.accused ? `Everyone suspected ${esc(nameOf(v, r.accused))}.` : 'The vote was tied.';
    return { emoji: '🕶️', title: `${spy} got away with it!`, sub: `${why} The Spy scores 3.` };
  }
  if (r.guessedRight) return { emoji: '🎯', title: `${spy} was caught… but guessed the word!`, sub: 'The Spy scores 2, and everyone who voted for them scores 1.' };
  const g = r.guess ? `They guessed “${esc(r.guess)}”.` : 'They gave up.';
  return { emoji: '🚨', title: `Caught! ${spy} was the Spy.`, sub: `${g} Everyone who voted for them scores 1.` };
}

// Who voted for whom, as a bar per suspect.
function tallyHtml(v) {
  const r = v.result;
  const max = Math.max(1, ...Object.values(r.tally));
  return `<ul class="ws-tally">${v.players
    .filter((p) => r.tally[p.id])
    .sort((a, b) => r.tally[b.id] - r.tally[a.id])
    .map((p) => {
      const voters = Object.entries(r.votes).filter(([, t]) => t === p.id).map(([id]) => nameOf(v, id));
      return `<li class="${p.id === r.spy ? 'spy' : ''}"><span class="nm">${esc(p.name)}${p.id === r.spy ? ' 🕵️' : ''}</span>
        <span class="bar"><i style="width:${(r.tally[p.id] / max) * 100}%"></i></span><b>${r.tally[p.id]}</b>
        <span class="muted g-small voters">${esc(voters.join(', '))}</span></li>`;
    })
    .join('')}</ul>`;
}

function finalHero(v) {
  return hero({ title: winnersTitle(v.winners.map((id) => nameOf(v, id))), sub: `after ${plural(v.rounds, 'round')} of spying` });
}

// ---------- board (shared screen) ----------

const SKIP_LABEL = {
  reveal: () => 'Start the clues',
  clues: (v) => `Skip ${esc(nameOf(v, v.current))}`,
  vote: () => 'Close the vote',
  guess: () => 'The Spy gives up',
  result: (v) => (v.round >= v.rounds ? 'Final scores' : 'Next round'),
};

export function renderBoard(el, ctx) {
  const v = ctx.view;
  el.className = 'g-board ws-board';
  onActions(el, ctx);
  const cat = v.category ? `<span class="ws-cat">${esc(v.category)}</span>` : '<span class="ws-cat secret">Category secret</span>';
  const head =
    v.phase === 'over'
      ? boardHead(ctx, '🕵️ Word Spy', 'Game over')
      : boardHead(ctx, '🕵️ Word Spy', `Round <b>${v.round}</b> of ${v.rounds}`, cat);

  let main = '';
  if (v.phase === 'reveal') {
    main = `<section class="panel ws-stage"><div class="ws-emoji">🤫</div>
      <h2>Look at your secret word</h2>
      <p class="muted">Everyone's phone shows the same word, except one: the Spy's.</p>
      ${chips(v, v.ready, 'ready')}</section>`;
  } else if (v.phase === 'clues') {
    const who = esc(nameOf(v, v.current));
    main = `<section class="panel ws-stage">
      <div class="ws-turn">${v.clueMode === 'spoken' ? `${who}, say your clue out loud` : `${who}'s clue…`}</div>
      <div class="muted">${v.laps > 1 ? `Lap ${v.lap} of ${v.laps} · ` : ''}One word. Prove you know it, without giving it away.</div>
      ${clueTable(v)}</section>`;
  } else if (v.phase === 'vote') {
    main = `<section class="panel ws-stage"><div class="ws-emoji">🔍</div><h2>Who is the Spy?</h2>
      <p class="muted">Vote on your phone. Votes stay secret until everyone has voted.</p>
      ${chips(v, v.voted, 'voted')}${v.clueMode === 'typed' ? clueTable(v) : ''}</section>`;
  } else if (v.phase === 'guess') {
    main = `<section class="panel ws-stage caught"><div class="ws-emoji">🚨</div>
      <h2>Caught! ${esc(nameOf(v, v.spy))} is the Spy</h2>
      <p class="muted">One last chance: can they pick the word?</p>
      <div class="ws-choices">${v.choices.map((w) => `<span>${esc(w)}</span>`).join('')}</div></section>`;
  } else if (v.phase === 'result') {
    const h = resultHeadline(v);
    main = `<section class="panel ws-stage ${v.result.caught ? 'caught' : 'escaped'}">
      <div class="muted">The word was</div><div class="ws-word">${esc(v.word)}</div>
      <div class="ws-headline"><span class="ws-emoji">${h.emoji}</span><div><h2>${h.title}</h2><div class="muted">${h.sub}</div></div></div>
      ${tallyHtml(v)}</section>`;
  } else if (v.phase === 'over') {
    el.innerHTML = `${head}<div class="g-final stack">${finalHero(v)}
      <section class="panel stack"><h3>Final scores</h3>${scoreList(v)}</section>${playAgain(ctx)}</div>`;
    return;
  }

  el.innerHTML = `${head}<div class="g-grid">${main}
    <aside class="stack"><div class="panel stack"><h3>Scores</h3>${scoreList(v, v.phase === 'result' ? v.result : null)}</div>
      ${ctx.isOwner ? `<button data-act="skip" class="${v.phase === 'result' ? 'primary big' : ''}">${SKIP_LABEL[v.phase](v)}</button>` : ''}
    </aside></div>`;
}

// ---------- seat (a player's device) ----------

function secretCard(v, key) {
  const open = revealed.has(key);
  if (!open) {
    return `<button class="ws-card back" data-act="flip"><span class="ws-emoji">👀</span>
      <b>Tap to see your secret word</b><span class="muted g-small">Keep it hidden from everyone else</span></button>`;
  }
  const inner =
    v.role === 'spy'
      ? `<div class="ws-role">🕵️ You're the Spy</div>
         <div class="ws-card-cat">${v.category ? `Category: <b>${esc(v.category)}</b>` : 'No category this time'}</div>
         <div class="muted g-small">You don't know the word. Listen to the clues, blend in, and don't get caught.</div>`
      : `<div class="ws-card-cat">${esc(v.category)}</div><div class="ws-word">${esc(v.word)}</div>
         <div class="muted g-small">One player doesn't know this word. Give clues that prove you do, without giving it away.</div>`;
  return `<button class="ws-card front ${v.role}" data-act="flip">${inner}<span class="muted g-small hide">Tap to hide</span></button>`;
}

export function renderSeat(el, ctx) {
  const v = ctx.view;
  const me = player(v, ctx.playerId);
  const key = `${me.id}:${v.round}`;
  if (lastSeat.get(el) !== me.id) {
    revealed.clear(); // a different player picked up this device
    lastSeat.set(el, me.id);
  }
  el.className = 'g-seat ws-seat';
  onActions(el, ctx, {
    vote: (b) => ctx.act({ type: 'vote', target: b.dataset.vote }),
    guess: (b) => ctx.act({ type: 'guess', word: b.dataset.guess }),
    flip: () => {
      if (revealed.has(key)) revealed.delete(key);
      else revealed.add(key);
      ctx.redraw();
    },
    ready: () => ctx.act({ type: 'ready' }),
    said: () => ctx.act({ type: 'clue' }),
    next: () => ctx.act({ type: 'next' }),
  });

  // The clue box keeps what's been typed across redraws (data-keep) until the next clue is given.
  const clueKey = `clue:${me.id}:${key}:${v.clues.length}`;
  const freshBox = el.querySelector('#ws-clue')?.dataset.keep !== clueKey;

  const header = `<div class="panel row"><h2 class="grow">${esc(me.name)}</h2>
    <span class="muted">${v.phase === 'over' ? 'Game over' : `Round ${v.round}/${v.rounds}`} · <b>${me.score}</b> pts</span></div>`;
  let body = '';
  let controls = '';

  if (v.phase === 'reveal') {
    const ready = v.ready.includes(me.id);
    body = secretCard(v, key);
    controls = ready
      ? `<div class="grow ws-center muted">Waiting for everyone: ${v.ready.length} of ${v.players.length} ready</div>`
      : `<button class="primary big grow" data-act="ready" ${revealed.has(key) ? '' : 'disabled'}>Got it</button>`;
  } else if (v.phase === 'clues') {
    const mine = v.current === me.id;
    body = `${secretCard(v, key)}
      <div class="panel ws-wait">${mine ? `<b>Your turn${v.laps > 1 ? ` (lap ${v.lap} of ${v.laps})` : ''}!</b> ${v.clueMode === 'spoken' ? 'Say one word out loud.' : 'Type one word.'}` : `${esc(nameOf(v, v.current))} is giving a clue…`}</div>
      ${ctx.withBoard ? '' : `<div class="panel">${clueTable(v)}</div>`}`;
    if (mine) {
      controls =
        v.clueMode === 'spoken'
          ? '<button class="primary big grow" data-act="said">I\'ve said my clue</button>'
          : `<form class="row grow" id="clueform"><input id="ws-clue" class="grow" maxlength="24" placeholder="Your clue" autocomplete="off" autocapitalize="off" data-keep="${clueKey}">
             <button class="primary big">Send</button></form>`;
    }
  } else if (v.phase === 'vote') {
    const others = v.players.filter((p) => p.id !== me.id);
    body = `${secretCard(v, key)}
      <div class="panel stack"><h3>Who is the Spy?</h3>
        <div class="ws-votes">${others.map((p) => `<button data-act="vote" data-vote="${p.id}" class="${v.myVote === p.id ? 'on' : ''}">${esc(p.name)}</button>`).join('')}</div>
        <div class="muted g-small">${v.myVote ? 'Vote cast. You can change it until everyone has voted.' : 'Your vote is secret.'} ${v.voted.length} of ${v.players.length} voted.</div></div>
      ${v.clueMode === 'typed' && !ctx.withBoard ? `<div class="panel">${clueTable(v)}</div>` : ''}`;
  } else if (v.phase === 'guess') {
    if (v.spy === me.id) {
      body = `<div class="panel ws-stage caught"><div class="ws-emoji">🚨</div><h2>You've been caught!</h2>
        <p>Last chance: pick the secret word to score 2 points.</p>
        <div class="ws-choices pick">${v.choices.map((w) => `<button data-act="guess" data-guess="${esc(w)}">${esc(w)}</button>`).join('')}</div></div>`;
    } else {
      body = `<div class="panel ws-stage caught"><div class="ws-emoji">🚨</div><h2>${esc(nameOf(v, v.spy))} is the Spy!</h2>
        <p class="muted">They're trying to guess the word…</p></div>`;
    }
  } else if (v.phase === 'result') {
    const h = resultHeadline(v);
    const gain = v.result.points[me.id];
    body = `<div class="panel ws-stage ${v.result.caught ? 'caught' : 'escaped'}">
        <div class="muted">The word was</div><div class="ws-word">${esc(v.word)}</div>
        <div class="ws-emoji">${h.emoji}</div><h2>${h.title}</h2><div class="muted">${h.sub}</div>
        <div class="ws-gain ${gain ? 'yes' : ''}">${gain ? `You scored +${gain}` : 'No points for you this round'}</div></div>
      ${ctx.withBoard ? '' : `<div class="panel stack">${tallyHtml(v)}</div><div class="panel stack"><h3>Scores</h3>${scoreList(v, v.result)}</div>`}`;
    controls = `<button class="primary big grow" data-act="next">${v.round >= v.rounds ? 'Final scores' : 'Next round'}</button>`;
  } else if (v.phase === 'over') {
    const rank = placeOf(v, me.id);
    body = ctx.withBoard
      ? `<div class="panel stack"><h2>${v.winners.includes(me.id) ? '🏆 You win!' : `You finished #${rank}`}</h2><div class="ws-big">${me.score} points</div></div>${playAgain(ctx)}`
      : `${finalHero(v)}<div class="panel stack"><h3>Final scores</h3>${scoreList(v)}</div>${playAgain(ctx)}`;
  }

  el.innerHTML = `${header}${body}<div class="g-controls">${controls}</div>`;

  const input = el.querySelector('#ws-clue');
  if (input && freshBox) input.focus({ preventScroll: true });
  el.querySelector('#clueform')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (text) ctx.act({ type: 'clue', text });
  });
}
