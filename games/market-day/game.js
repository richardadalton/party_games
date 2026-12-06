// @ts-check
// Market Day — a stock market game. All content (names, securities, tables, rules) comes from an
// edition file in ./editions/*.json; see README.md for the format. The rules live in client/engine.js.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as engine from './client/engine.js';
import { newGame, validateEdition } from './client/engine.js';

export { validateEdition } from './client/engine.js';

const BUNDLED_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'editions');
const PROTECTED = new Set(['default']); // the built-in edition can be copied but not overwritten or deleted

// With GAMES_DATA_DIR set (as in Docker), editions live in <GAMES_DATA_DIR>/market-day/editions so ones saved in
// the editor survive redeploys. That folder starts as a copy of ./editions, and the built-in default is refreshed
// from ./editions once per start: the first time editions are needed, not on import (so tests touch no files).
let editionsDir = null;
function editionsFolder() {
  if (editionsDir) return editionsDir;
  const dir = process.env.GAMES_DATA_DIR ? path.join(process.env.GAMES_DATA_DIR, 'market-day', 'editions') : BUNDLED_DIR;
  if (dir !== BUNDLED_DIR) {
    const fresh = !fs.existsSync(dir);
    fs.mkdirSync(dir, { recursive: true });
    for (const file of fs.readdirSync(BUNDLED_DIR).filter((f) => f.endsWith('.json'))) {
      if (fresh || PROTECTED.has(file.replace(/\.json$/, ''))) fs.copyFileSync(path.join(BUNDLED_DIR, file), path.join(dir, file));
    }
  }
  return (editionsDir = dir);
}
const editionFiles = () => fs.readdirSync(editionsFolder()).filter((f) => f.endsWith('.json')).sort();

/** @type {import('../../server/contract.js').Meta} */
export const meta = {
  id: 'market-day',
  color: '#14b8a6',
  name: 'Market Day',
  tagline: 'Buy low, sell high, survive the crash.',
  description:
    'Trade stocks and bonds over a run of years. Each year a market card decides bull or bear, then the dice move every price. Splits, crashes, dividends and news. Richest player wins.',
  minPlayers: 1,
  maxPlayers: 8,
  links: [
    { label: 'High scores', icon: '🏆', href: '/games/market-day/client/highscores.html' },
    { label: 'Edit editions', icon: '✏️', href: '/games/market-day/client/editor.html' },
  ],
};

// ---------- editions ----------

const warned = new Set();

// The lobby lists editions on every state update, so the list is kept until an edition file is added, removed or
// changed: checking that costs one stat per file, not reading and validating every edition.
let listed = { key: null, editions: [] };

export function listEditions() {
  const dir = editionsFolder();
  const files = editionFiles();
  const key = files
    .map((f) => {
      const st = fs.statSync(path.join(dir, f));
      return `${f}@${st.mtimeMs}:${st.size}`;
    })
    .join('|');
  if (key !== listed.key) listed = { key, editions: readEditions(files) };
  return listed.editions;
}

function readEditions(files) {
  const out = [];
  for (const file of files) {
    const id = file.replace(/\.json$/, '');
    try {
      const ed = loadEdition(id);
      out.push({ id, title: ed.title });
    } catch (err) {
      const msg = `[market-day] Skipping edition ${file}: ${err.message}`;
      if (!warned.has(msg)) console.warn(msg);
      warned.add(msg);
    }
  }
  // default first
  return out.sort((a, b) => (a.id === 'default' ? -1 : b.id === 'default' ? 1 : a.title.localeCompare(b.title)));
}

export function loadEdition(id) {
  if (!/^[\w-]+$/.test(id)) throw new Error('Bad edition id');
  const raw = JSON.parse(fs.readFileSync(path.join(editionsFolder(), `${id}.json`), 'utf8'));
  const errors = validateEdition(raw);
  if (errors.length) throw new Error(errors.join('; '));
  return raw;
}

// Lobby options (re-read on each lobby so new/edited editions appear without a restart).
export function getOptions() {
  const editions = listEditions();
  return [
    {
      key: 'edition',
      label: 'Edition',
      default: editions[0]?.id ?? 'default',
      // show the file name when two editions share a title
      choices: editions.map((e) => ({
        value: e.id,
        label: editions.filter((x) => x.title === e.title).length > 1 ? `${e.title} (${e.id})` : e.title,
      })),
    },
    {
      key: 'years',
      label: 'Years',
      default: 'edition',
      choices: [{ value: 'edition', label: "Edition's default" }, ...[3, 5, 8, 10, 12, 15, 20].map((n) => ({ value: n, label: `${n} years` }))],
    },
    {
      key: 'cash',
      label: 'Starting cash',
      default: 'edition',
      choices: [{ value: 'edition', label: "Edition's default" }, ...[1000, 2500, 5000, 10000, 25000, 50000].map((n) => ({ value: n, label: n.toLocaleString('en') }))],
    },
  ];
}

export function setup(players, options = {}) {
  const editionId = options.edition || 'default';
  const ed = loadEdition(editionId);
  return Object.assign(newGame(ed, players, {
    years: options.years && options.years !== 'edition' ? options.years : ed.years,
    cash: options.cash && options.cash !== 'edition' ? options.cash : ed.startingCash,
  }), { editionId });
}

// ---------- moves (the engine's rules, plus recording high scores when a game ends) ----------

export function action(s, playerId, a) {
  engine.action(s, playerId, a);
  afterMove(s);
}

export function hostAction(s, a) {
  engine.hostAction(s, a);
  afterMove(s);
}

export function view(s, playerId) {
  const v = engine.view(s, playerId);
  if (s.highScores) v.highScores = s.highScores.map((e) => ({ ...e, thisGame: s.newScoreIds.includes(e.id) }));
  return v;
}

function afterMove(s) {
  if (s.phase === 'over' && !s.highScores) recordHighScores(s);
}

// ---------- high scores: the top 10 final balances for each edition and settings variant ----------
//
// One file per edition holds every variant's entries. A variant is the years and starting cash a game was played
// with, so a 20-year or $50,000 game never competes with a standard one.

export const HIGH_SCORE_COUNT = 10;

// <GAMES_DATA_DIR>/market-day/highscores in Docker, ./data/highscores when run from the repo.
// MARKET_DAY_SCORES_DIR overrides it (the tests use a temporary folder).
function scoresDir() {
  if (process.env.MARKET_DAY_SCORES_DIR) return process.env.MARKET_DAY_SCORES_DIR;
  if (process.env.GAMES_DATA_DIR) return path.join(process.env.GAMES_DATA_DIR, 'market-day', 'highscores');
  return path.join(path.dirname(fileURLToPath(import.meta.url)), 'data', 'highscores');
}

const sameVariant = (a, b) => a.years === b.years && a.startCash === b.startCash;

// Every entry for an edition, all variants, best first.
export function loadHighScores(editionId) {
  if (!/^[\w-]+$/.test(editionId)) return [];
  try {
    const list = JSON.parse(fs.readFileSync(path.join(scoresDir(), `${editionId}.json`), 'utf8'));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

// The top 10 for one variant.
export function variantTable(list, { years, startCash }) {
  return list.filter((e) => sameVariant(e, { years, startCash })).slice(0, HIGH_SCORE_COUNT);
}

// Merge entries ({ name, worth, date, years, startCash }) into an edition's file, keeping the top 10 of each variant.
// Ties keep the earlier score above the new one. Returns { list, added: ids of the new entries that made it }.
export function addHighScores(editionId, entries) {
  const stamp = Date.now().toString(36);
  const fresh = entries.map((e, i) => ({ id: `${stamp}-${i}`, ...e }));
  const sorted = [...loadHighScores(editionId), ...fresh].sort((a, b) => b.worth - a.worth);
  const list = sorted.filter((e) => sorted.filter((x) => sameVariant(x, e)).indexOf(e) < HIGH_SCORE_COUNT);
  fs.mkdirSync(scoresDir(), { recursive: true });
  fs.writeFileSync(path.join(scoresDir(), `${editionId}.json`), JSON.stringify(list, null, 2) + '\n');
  return { list, added: fresh.filter((e) => list.includes(e)).map((e) => e.id) };
}

function recordHighScores(s) {
  s.highScores = [];
  s.newScoreIds = [];
  if (!s.editionId) return;
  const date = new Date().toISOString().slice(0, 10);
  const variant = { years: s.totalYears, startCash: s.startCash };
  const entries = s.players.map((p) => ({ name: p.name, worth: p.worthHistory[p.worthHistory.length - 1], date, ...variant }));
  try {
    const { list, added } = addHighScores(s.editionId, entries);
    s.highScores = variantTable(list, variant);
    s.newScoreIds = added;
  } catch (err) {
    console.warn(`market-day: could not save high scores: ${err.message}`);
  }
}

// ---------- editor API: /games/market-day/api/... ----------

export async function api({ method, path: p, body }) {
  if (method === 'GET' && p === 'editions') {
    const out = [];
    for (const file of editionFiles()) {
      const id = file.replace(/\.json$/, '');
      try {
        const ed = JSON.parse(fs.readFileSync(path.join(editionsFolder(), file), 'utf8'));
        out.push({ id, title: ed.title || id, readOnly: PROTECTED.has(id), errors: validateEdition(ed) });
      } catch (err) {
        out.push({ id, title: id, readOnly: PROTECTED.has(id), errors: [`Not valid JSON: ${err.message}`] });
      }
    }
    return { body: out };
  }
  const hs = p.match(/^highscores\/([\w-]+)$/);
  if (method === 'GET' && hs) return { body: loadHighScores(hs[1]) };
  const m = p.match(/^editions\/([\w-]+)$/);
  if (!m) return { status: 404, body: { error: 'Not found' } };
  const id = m[1];
  const file = path.join(editionsFolder(), `${id}.json`);

  if (method === 'GET') {
    if (!fs.existsSync(file)) return { status: 404, body: { error: 'No such edition' } };
    try {
      return { body: { id, readOnly: PROTECTED.has(id), edition: JSON.parse(fs.readFileSync(file, 'utf8')) } };
    } catch (err) {
      return { status: 422, body: { error: `${id}.json is not valid JSON: ${err.message}` } };
    }
  }
  if (method === 'PUT') {
    if (PROTECTED.has(id)) return { status: 403, body: { error: 'The default edition is read-only. Save it under a new name.' } };
    const errors = validateEdition(body?.edition || {});
    if (errors.length) return { status: 422, body: { error: 'The edition has problems', errors } };
    fs.writeFileSync(file, JSON.stringify(body.edition, null, 2) + '\n');
    return { body: { ok: true, id } };
  }
  if (method === 'DELETE') {
    if (PROTECTED.has(id)) return { status: 403, body: { error: 'The default edition cannot be deleted.' } };
    if (fs.existsSync(file)) fs.unlinkSync(file);
    return { body: { ok: true } };
  }
  return { status: 405, body: { error: 'Method not allowed' } };
}
