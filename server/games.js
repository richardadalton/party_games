// @ts-check
// Discovers game modules: every games/<id>/game.js that exports `meta`, `setup`, `action`, `view`.
// A game with `meta.hidden` still loads but isn't listed on the home page.
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export async function loadGames(dir) {
  const games = new Map();
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const file = path.join(dir, entry.name, 'game.js');
    try {
      await fs.access(file);
    } catch {
      continue;
    }
    const mod = await import(pathToFileURL(file).href);
    for (const fn of ['setup', 'action', 'view']) {
      if (typeof mod[fn] !== 'function') throw new Error(`${file} must export ${fn}()`);
    }
    if (!mod.meta || mod.meta.id !== entry.name) {
      throw new Error(`${file} must export meta with id "${entry.name}"`);
    }
    // Options from getOptions() are checked by the contract test instead: they may read the disk.
    const problems = metaProblems(mod.meta, typeof mod.getOptions === 'function' ? [] : mod.meta.options);
    if (problems.length) throw new Error(`${file}: ${problems.join('; ')}`);
    games.set(entry.name, mod);
  }
  return games;
}

// What's wrong with a game's meta (and its lobby options), as readable sentences; empty when it's fine.
/** @param {any} meta @param {any[]} [options] @returns {string[]} */
export function metaProblems(meta, options = meta.options || []) {
  const problems = [];
  for (const key of ['name', 'tagline', 'description']) if (typeof meta[key] !== 'string') problems.push(`meta.${key} must be a string`);
  if (!Number.isInteger(meta.minPlayers) || meta.minPlayers < 1) problems.push('meta.minPlayers must be a whole number, 1 or more');
  if (!Number.isInteger(meta.maxPlayers) || meta.maxPlayers < meta.minPlayers) problems.push('meta.maxPlayers must be a whole number, at least minPlayers');
  for (const o of options) {
    if (!o.key || !o.label || !o.choices?.length) problems.push(`option ${o.key ?? '?'} needs a key, a label and choices`);
    else if (!o.choices.some((/** @type {any} */ c) => c.value === o.default)) problems.push(`option ${o.key}: its default isn’t one of its choices`);
  }
  return problems;
}

// Lobby options: [{ key, label, default, choices: [{ value, label }] }]. A game may export
// getOptions() instead of meta.options when its choices change at runtime (e.g. editions on disk).
export function gameOptions(game) {
  return typeof game.getOptions === 'function' ? game.getOptions() : game.meta.options || [];
}

export function publicMeta(game) {
  const { id, name, tagline, description, color, minPlayers, maxPlayers, links = [] } = game.meta;
  return { id, name, tagline, description, color, minPlayers, maxPlayers, links, bots: typeof game.bot === 'function', options: gameOptions(game) };
}
