// @ts-check
// Small helpers for the games' rules, shared so each game doesn't carry its own copy. Server-side only: a game imports
// it as '../../server/kit.js'. (Code that must also run in the browser, like Market Day's engine, can't use it.)

export const sum = (a) => a.reduce((t, n) => t + n, 0);
export const range = (n) => Array.from({ length: n }, (_, i) => i + 1); // 1 … n

// ---------- chance ----------

export const randomInt = (n) => Math.floor(Math.random() * n); // 0 … n-1
export const pick = (a) => a[randomInt(a.length)];
export const rollDie = (sides = 6) => 1 + randomInt(sides);
export const rollDice = (n, sides = 6) => Array.from({ length: n }, () => rollDie(sides));

// A shuffled copy (Fisher–Yates); `a` itself is left alone.
export function shuffle(a) {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
}

// ---------- options ----------

// The lobby options a game was started with, one value per option in `defs` (meta.options): the value given if it is
// one of the option's choices, its default if not. Defaults live only in meta, so the lobby and setup() can't disagree.
export function readOptions(defs = [], given = {}) {
  return Object.fromEntries(defs.map((o) => [o.key, o.choices.some((c) => c.value === given?.[o.key]) ? given[o.key] : o.default]));
}

// ---------- turns ----------

// Throws unless `playerId` is `current`, the player whose turn it is.
export function assertTurn(current, playerId) {
  if (current.id !== playerId) throw new Error(`It’s ${current.name}’s turn.`);
}

// The seat after `from`, going round the table, whose player passes `ok(player, index)`. `from` itself comes last, so
// it is returned only if nobody else qualifies. -1 if nobody does.
export function nextSeat(players, from, ok) {
  for (let k = 1; k <= players.length; k++) {
    const i = (from + k) % players.length;
    if (ok(players[i], i)) return i;
  }
  return -1;
}

// ---------- scoring ----------

// Ids of the players with the best score: 'max' (the default) or 'min'. Several when tied, none for no players.
export function winnersBy(players, score, best = 'max') {
  const scores = players.map(score);
  const top = best === 'min' ? Math.min(...scores) : Math.max(...scores);
  return players.filter((_, i) => scores[i] === top).map((p) => p.id);
}
