// Breakaway balance report: plays thousands of games between computer players and measures them against the targets.
//
//   node scripts/breakaway-balance.mjs [games]      (default 1000 per section)
//
// Targets (rounds are years: everyone starts at 25), as agreed in December 2026:
//   - a solo career takes about 40 rounds: cautious players retire around 65–70, reliably, and rarely go bankrupt
//   - bold players retire younger when it works, but often go bankrupt along the way
//   - the game is a race (it ends at the first retirement), so the winner is usually in their late 40s: that's fine
//   - each style wins a fair share; a bankrupt player can still come back and win; a casino long shot now and then
// Settled at: deal cash flow ×0.55, bank rate 7% to start, savings fund $20/mo per $1,000 (since: cards 3%). Report as of then:
//   cautious solo median 70 · bold solo median 64, half go bankrupt · 4-player winner median 49 ·
//   wins cautious 19% / balanced 29% / bold 27% of seats
// As a card game (same economy), December 2026:
//   cautious solo median 56 · balanced 52 · bold 58, 11% go bankrupt · 4-player winner median 45 ·
//   wins cautious 21% / balanced 26% / bold 28% of seats
// One draw and one play a turn (opportunity cards, shares as small deals, cards 3%), deal cash flow ×0.95, December 2026:
//   cautious solo median 59 · balanced 57 · bold 56 · 4-player winner median 47, 10% of games see a bankruptcy ·
//   wins cautious 21% / balanced 26% / bold 29% of seats
// More opportunities (31 → 55 in the deck, so cash doesn't sit idle), deal cash flow ×0.8:
//   cautious solo median 60 · balanced 57 · bold 56 · 4-player winner median 48 ·
//   wins cautious 24% / balanced 25% / bold 25% of seats
// Shares out of the small deals: prices move every turn, trading takes a market card. Deal cash flow ×0.65:
//   cautious solo median 58 · balanced 56 · bold 56 · 4-player winner median 48 ·
//   wins cautious 23% / balanced 25% / bold 28% of seats
// Laid off: passive income still comes in, so the month costs expenses less tax less passive. No change in pace:
//   cautious solo median 58 · balanced 57 · bold 55 · 4-player winner median 48 ·
//   wins cautious 25% / balanced 24% / bold 26% of seats
// Only savings resist splurges (cash in hand doesn't count): a little slower, still on target:
//   cautious solo median 60 · balanced 58 · bold 57 · 4-player winner median 49 ·
//   wins cautious 23% / balanced 25% / bold 27% of seats
// Harbor Income Fund pays $36 a unit (was $15, which paid less than savings), net worth on screen, December 2026:
//   cautious solo median 60 · balanced 57 · bold 55 · 4-player winner median 48 ·
//   wins cautious 22% / balanced 26% / bold 28% of seats
// A real stock market (fair-value curves by company type, crashes, busts, a 2% fee, an index fund in place of Harbor;
// prices move once a year; bots buy and hold the index, bold ones a speculative company), December 2026: no change:
//   cautious solo median 60 · balanced 57 · bold 55 · 4-player winner median 49 ·
//   wins cautious 22% / balanced 27% / bold 27% of seats
//   (the market alone: $100 in the index makes about 5.5% a year, dividends included: see the stocks section of game.js)
// One share trade a turn for everyone (a market card for more), the side hustle gone (retirees get consulting cards
// and a $2,000 pension instead), December 2026:
//   cautious solo median 61 · balanced 58 · bold 54 · 4-player winner median 49 ·
//   wins cautious 19% / balanced 25% / bold 31% of seats
//   "Richest at": retiring as soon as you can against working to 65 wins 48% at 65, 49% at 75 and 85.
// ("Richest at" games are balanced separately: see PENSION in game.js.)
import { setup, action, bot, BOT_STYLES, START_AGE, JOBS } from '../games/breakaway/game.js';

const N = Number(process.argv[2]) || 1000;
const RICH_AGE = Number(process.env.BA_RICH_AGE) || 85; // "Richest at" age for section C
const MAX_ROUNDS = 80; // give up on a solo game at 104

// Casino long shots that came in, per game: who won them (Boxcars or Jackpot).
let bigWins = [];
function play(styles, options = {}) {
  bigWins = [];
  const players = styles.map((style, i) => ({ id: `p${i}`, name: `P${i}`, bot: true, style }));
  const s = setup(players, options);
  if (options.end) s.rounds = RICH_AGE - START_AGE + 1; // any age, not just the lobby's choices
  s.startJobs = s.players.map((p) => p.job); // a bankruptcy changes the job: count the one they were dealt
  while (s.phase !== 'over' && s.round <= MAX_ROUNDS) {
    let acted = false;
    for (const p of players) {
      const a = bot(s, p.id);
      if (!a) continue;
      action(s, p.id, a);
      acted = true;
      break;
    }
    if (!acted) throw new Error(`stuck in phase ${s.phase}`);
    for (const l of s.log) if (l.startsWith('🎰')) bigWins.push(l.slice(3, l.indexOf(' bets')));
    s.log.length = 0;
  }
  return s;
}

const pct = (n, d) => `${d ? Math.round((100 * n) / d) : 0}%`;
const quantile = (xs, q) => {
  const a = [...xs].sort((x, y) => x - y);
  return a[Math.min(a.length - 1, Math.floor(q * a.length))];
};
const mean = (xs) => (xs.length ? xs.reduce((t, x) => t + x, 0) / xs.length : 0);
const ages = (xs) => (xs.length ? `mean ${mean(xs).toFixed(1)} · 10% ${quantile(xs, 0.1)} · median ${quantile(xs, 0.5)} · 90% ${quantile(xs, 0.9)}` : 'n/a');

console.log(`Breakaway balance report: ${N} games per section\n`);

// A. Each style alone: how old are they when they retire, and how often do they go bankrupt on the way?
console.log('A. Playing alone (how long each style takes, with nobody else ending the game)');
for (const style of BOT_STYLES) {
  const retired = [];
  let never = 0;
  let bust = 0;
  let busts = 0;
  for (let g = 0; g < N; g++) {
    const s = play([style]);
    const p = s.players[0];
    if (p.free) retired.push(p.retiredAt);
    else never++;
    busts += p.restarts;
    if (p.restarts) bust++;
  }
  console.log(`  ${style.padEnd(9)} retires at ${ages(retired)}`);
  console.log(`  ${''.padEnd(9)} by 65: ${pct(retired.filter((a) => a <= 65).length, N)} · by 70: ${pct(retired.filter((a) => a <= 70).length, N)} · never (by ${START_AGE + MAX_ROUNDS - 1}): ${pct(never, N)} · bankrupt at least once: ${pct(bust, N)} (${(busts / N).toFixed(2)} a game)`);
}

// B. Four players with random styles, as in a real game with computer players.
console.log('\nB. Four players, random styles (a real game)');
const seats = Object.fromEntries(BOT_STYLES.map((st) => [st, { seats: 0, wins: 0, bust: 0, winAges: [] }]));
const jobSeats = {}; // job dealt -> { seats, wins }, per game type
const countJobs = (type, s, w) => {
  s.players.forEach((p, i) => {
    const t = ((jobSeats[s.startJobs[i]] ||= {})[type] ||= { seats: 0, wins: 0 });
    t.seats++;
    if (p === w) t.wins++;
  });
};
const length = [];
let comebacks = 0;
let anyBust = 0;
let nobody = 0;
let casinoGames = 0;
let casinoWon = 0;
for (let g = 0; g < N; g++) {
  const styles = Array.from({ length: 4 }, () => BOT_STYLES[Math.floor(Math.random() * BOT_STYLES.length)]);
  const s = play(styles);
  const w = s.players.find((p) => s.winners.includes(p.id));
  if (w?.free) length.push(w.retiredAt);
  else nobody++;
  if (w?.restarts) comebacks++;
  if (bigWins.length) casinoGames++;
  if (w && bigWins.includes(w.name)) casinoWon++;
  if (s.players.some((p) => p.restarts)) anyBust++;
  countJobs('first', s, w);
  for (const p of s.players) {
    const t = seats[p.style];
    t.seats++;
    if (p.restarts) t.bust++;
    if (p === w) {
      t.wins++;
      if (p.free) t.winAges.push(p.retiredAt);
    }
  }
}
console.log(`  winner retires at ${ages(length)}${nobody ? ` · nobody retired by ${START_AGE + MAX_ROUNDS - 1}: ${pct(nobody, N)}` : ''}`);
console.log(`  games with a bankruptcy: ${pct(anyBust, N)} · won after a bankruptcy: ${pct(comebacks, N)}`);
console.log(`  games with a casino long shot coming in: ${pct(casinoGames, N)} · won by someone who hit one: ${pct(casinoWon, N)}`);
for (const [style, t] of Object.entries(seats)) {
  console.log(`  ${style.padEnd(9)} wins ${pct(t.wins, t.seats)} of seats (fair share 25%) · bankrupt ${pct(t.bust, t.seats)} · retires at ${t.winAges.length ? mean(t.winAges).toFixed(1) : 'n/a'} when winning`);
}

// C. Each job's share of wins (fair share 25%), in a race and in "Richest at" (85, or BA_RICH_AGE=75 to try another age).
console.log(`\nC. Wins by the job each player was dealt (fair share 25%)`);
for (let g = 0; g < N; g++) {
  const styles = Array.from({ length: 4 }, () => BOT_STYLES[Math.floor(Math.random() * BOT_STYLES.length)]);
  const s = play(styles, { end: 85 });
  countJobs('richest', s, s.players.find((p) => s.winners.includes(p.id)));
}
console.log(`  ${'job'.padEnd(18)} first to retire   richest at ${RICH_AGE}`);
for (const j of JOBS) {
  const f = jobSeats[j.job]?.first || { seats: 0, wins: 0 };
  const r = jobSeats[j.job]?.richest || { seats: 0, wins: 0 };
  console.log(`  ${j.job.padEnd(18)} ${pct(f.wins, f.seats).padStart(4)} of ${String(f.seats).padEnd(6)}   ${pct(r.wins, r.seats).padStart(4)} of ${r.seats}`);
}
