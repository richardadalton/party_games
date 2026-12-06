// The game contract, checked against every game in games/: whatever a game does, the hub relies on these.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadGames, gameOptions, metaProblems, publicMeta } from '../server/games.js';

const GAMES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'games');
const games = await loadGames(GAMES);

const seats = (n, bot = false) => Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, name: `Player ${i + 1}`, bot }));
const defaults = (game) => Object.fromEntries(gameOptions(game).map((o) => [o.key, o.default]));
// Every option value, one at a time, with the rest at their defaults (all combinations would multiply up fast).
function optionSets(game) {
  const sets = [defaults(game)];
  for (const o of gameOptions(game)) for (const c of o.choices) if (c.value !== o.default) sets.push({ ...defaults(game), [o.key]: c.value });
  return sets;
}
// view() must be serializable (it goes down a WebSocket) and must never change the state.
function checkViews(game, s, players, where) {
  const before = JSON.stringify(s);
  for (const id of [null, ...players.map((p) => p.id)]) JSON.stringify(game.view(s, id));
  assert.equal(JSON.stringify(s), before, `${where}: view() changed the state`);
}

for (const [id, game] of games) {
  test(`contract: ${id}`, async (t) => {
    await t.test('meta is valid', () => {
      assert.equal(game.meta.id, id);
      assert.deepEqual(metaProblems(game.meta, gameOptions(game)), []);
      JSON.stringify(publicMeta(game));
    });

    await t.test('setup works at the smallest and largest table with every option; views are pure', () => {
      for (const n of new Set([game.meta.minPlayers, game.meta.maxPlayers])) {
        for (const options of optionSets(game)) {
          const players = seats(n);
          const s = game.setup(players, options);
          checkViews(game, s, players, `${n} players, ${JSON.stringify(options)}`);
          structuredClone(s); // the room snapshots state before every move
        }
      }
    });

    await t.test('an unknown action is refused with an Error', () => {
      const players = seats(Math.max(game.meta.minPlayers, 2));
      const s = game.setup(players.slice(0, Math.max(game.meta.minPlayers, Math.min(2, game.meta.maxPlayers))), defaults(game));
      for (const p of players.slice(0, 1)) assert.throws(() => game.action(s, p.id, { type: '__no_such_action__' }), Error);
    });

    if (typeof game.bot === 'function') {
      await t.test('computer players (and the host’s Skip) finish games with legal moves; bot() and view() never change state', () => {
        for (const n of new Set([game.meta.minPlayers, Math.min(4, game.meta.maxPlayers)])) {
          for (const options of optionSets(game)) {
            const players = seats(n, true);
            const s = game.setup(players, options);
            let moves = 0;
            while (!isOver(s)) {
              checkViews(game, s, players, `move ${moves}, phase ${s.phase}`); // every screen the game passes through
              let acted = false;
              for (const p of players) {
                const before = JSON.stringify(s);
                const a = game.bot(s, p.id);
                assert.equal(JSON.stringify(s), before, 'bot() changed the state');
                if (!a) continue;
                game.action(s, p.id, a);
                acted = true;
                break;
              }
              // Some screens (a reveal, say) wait for a person to move on; the host's Skip stands in for them.
              if (!acted && typeof game.hostAction === 'function') {
                const before = JSON.stringify(s);
                game.hostAction(s, { type: 'skip' });
                acted = JSON.stringify(s) !== before;
              }
              assert.ok(acted, `nobody can move, and Skip doesn't help (${n} players, ${JSON.stringify(options)})`);
              assert.ok(++moves < 50_000, 'game never ends');
            }
            checkViews(game, s, players, 'game over');
          }
        }
      });
    }
  });
}

// Every game marks its end the same way: phase 'over'.
function isOver(s) {
  return s.phase === 'over';
}

test('metaProblems names each mistake in a broken meta', () => {
  const meta = { name: 'X', tagline: 'x', minPlayers: 3, maxPlayers: 2 };
  const options = [{ key: 'size', label: 'Size', default: 9, choices: [{ value: 8, label: '8' }] }, { key: 'oops' }];
  assert.deepEqual(metaProblems(meta, options), [
    'meta.description must be a string',
    'meta.maxPlayers must be a whole number, at least minPlayers',
    'option size: its default isn’t one of its choices',
    'option oops needs a key, a label and choices',
  ]);
});
