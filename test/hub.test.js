// End-to-end: start the real server, create a room, join two phones + a TV, play a whole game.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

// Games played here record high scores; keep them out of the real table.
const scoresDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-scores-'));

const PORT = 3999;
const base = `http://localhost:${PORT}`;

function client(code, clientId) {
  const ws = new WebSocket(`ws://localhost:${PORT}/ws`);
  const c = { ws, last: null, errors: [], waiters: [] };
  ws.on('message', (d) => {
    const m = JSON.parse(d);
    if (m.t === 'state') c.last = m;
    if (m.t === 'error') c.errors.push(m.message);
    c.waiters = c.waiters.filter((w) => !(w.pred(c) && (w.resolve(), true)));
  });
  c.send = (m) => ws.send(JSON.stringify(m));
  c.until = (pred) => (pred(c) ? Promise.resolve() : new Promise((resolve) => c.waiters.push({ pred, resolve })));
  return new Promise((res) => ws.on('open', () => { c.send({ t: 'hello', clientId, code }); res(c); }));
}

test('hub: lobby → game → finish', async (t) => {
  const srv = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT, MARKET_DAY_SCORES_DIR: scoresDir } });
  t.after(() => srv.kill());
  await new Promise((r) => srv.stdout.on('data', (d) => d.toString().includes('running') && r()));

  const games = await (await fetch(`${base}/api/games`)).json();
  assert.ok(games.some((g) => g.id === 'market-day'));
  const { code } = await (await fetch(`${base}/api/rooms`, { method: 'POST', body: JSON.stringify({ gameId: 'market-day', clientId: 'tv', display: true }) })).json();
  assert.match(code, /^[A-Z]{4}$/);
  assert.equal((await fetch(`${base}/room/${code}`)).status, 200);
  assert.equal((await fetch(`${base}/games/market-day/client/main.js`)).status, 200);
  assert.equal((await fetch(`${base}/games/market-day/game.js`)).status, 404, 'server code is not served');
  assert.equal((await fetch(`${base}/lib/..%2f..%2fpackage.json`)).status, 404, 'no path traversal');

  const tv = await client(code, 'tv');
  const ann = await client(code, 'ann');
  const bob = await client(code, 'bob');
  ann.send({ t: 'join', name: 'Ann' });
  await tv.until((c) => c.last?.room.players.length === 1);
  bob.send({ t: 'join', name: 'Bob' });
  bob.send({ t: 'join', name: 'Bobby' }); // second player on Bob's device
  await tv.until((c) => c.last?.room.players.length === 3);

  bob.send({ t: 'start' });
  await bob.until((c) => c.errors.length);
  assert.match(bob.errors[0], /Only the host/);

  tv.send({ t: 'options', options: { years: 3 } });
  tv.send({ t: 'start' });
  for (const c of [tv, ann, bob]) await c.until((c) => c.last?.room.phase === 'playing');
  assert.ok(tv.last.board, 'display gets the board');
  assert.deepEqual(Object.keys(bob.last.seats).sort(), ['p2', 'p3']);
  assert.deepEqual(Object.keys(ann.last.seats), ['p1']);

  ann.send({ t: 'action', playerId: 'p2', action: { type: 'ready', value: true } });
  await ann.until((c) => c.errors.length);
  assert.match(ann.errors[0], /not your player/);

  for (let y = 1; y <= 3; y++) {
    ann.send({ t: 'action', playerId: 'p1', action: { type: 'trade', sec: 'QSR', qty: 'max' } });
    ann.send({ t: 'action', playerId: 'p1', action: { type: 'ready', value: true } });
    bob.send({ t: 'action', playerId: 'p2', action: { type: 'ready', value: true } });
    bob.send({ t: 'action', playerId: 'p3', action: { type: 'ready', value: true } });
    await tv.until((c) => c.last.board.reports.length === y);
  }
  // The final year's results stay up until every player taps Finish.
  await tv.until((c) => c.last.board.phase === 'review');
  ann.send({ t: 'action', playerId: 'p1', action: { type: 'ready', value: true } });
  bob.send({ t: 'action', playerId: 'p2', action: { type: 'ready', value: true } });
  bob.send({ t: 'action', playerId: 'p3', action: { type: 'ready', value: true } });
  await tv.until((c) => c.last.board.phase === 'over');

  tv.send({ t: 'lobby' });
  await ann.until((c) => c.last.room.phase === 'lobby');
  for (const c of [tv, ann, bob]) c.ws.close();
});

test('market-day editor API: list, read, save, protect default, delete', async (t) => {
  const srv = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: PORT + 1, MARKET_DAY_SCORES_DIR: scoresDir } });
  t.after(() => srv.kill());
  await new Promise((r) => srv.stdout.on('data', (d) => d.toString().includes('running') && r()));
  const api = `http://localhost:${PORT + 1}/games/market-day/api/editions`;
  const id = `test-${process.pid}`;
  t.after(() => fetch(`${api}/${id}`, { method: 'DELETE' }).catch(() => {}));

  const list = await (await fetch(api)).json();
  const def = list.find((e) => e.id === 'default');
  assert.ok(def && def.readOnly && def.errors.length === 0);
  const { edition } = await (await fetch(`${api}/default`)).json();

  const put = (target, body) => fetch(`${api}/${target}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  assert.equal((await put('default', { edition })).status, 403, 'default is read-only');
  assert.equal((await put(id, { edition: { ...edition, securities: [] } })).status, 422, 'invalid editions are refused');
  assert.equal((await put(id, { edition: { ...edition, title: 'Test Edition' } })).status, 200);

  const games = await (await fetch(`http://localhost:${PORT + 1}/api/games`)).json();
  const editionOpt = games.find((g) => g.id === 'market-day').options.find((o) => o.key === 'edition');
  assert.ok(editionOpt.choices.some((c) => c.value === id && c.label === 'Test Edition'), 'new edition appears in the lobby');

  assert.equal((await fetch(`${api}/default`, { method: 'DELETE' })).status, 403);
  assert.equal((await fetch(`${api}/${id}`, { method: 'DELETE' })).status, 200);
  assert.equal((await fetch(`${api}/${id}`)).status, 404);
  assert.equal((await fetch(`${api}/..%2Fgame`)).status, 404, 'no path tricks');
});

test('computer players: host sets how many, bots play their own turns', async (t) => {
  const port = PORT + 2;
  const srv = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: port, BOT_DELAY_MS: '5', MARKET_DAY_SCORES_DIR: scoresDir } });
  t.after(() => srv.kill());
  await new Promise((r) => srv.stdout.on('data', (d) => d.toString().includes('running') && r()));
  const games = await (await fetch(`http://localhost:${port}/api/games`)).json();
  assert.equal(games.find((g) => g.id === 'perudo').bots, true);
  assert.equal(games.find((g) => g.id === 'yacht').bots, false);

  const { code } = await (await fetch(`http://localhost:${port}/api/rooms`, { method: 'POST', body: JSON.stringify({ gameId: 'perudo', clientId: 'host' }) })).json();
  const connectTo = (id) => {
    const ws = new WebSocket(`ws://localhost:${port}/ws`);
    const c = { ws, last: null, errors: [], waiters: [] };
    ws.on('message', (d) => {
      const m = JSON.parse(d);
      if (m.t === 'state') c.last = m;
      if (m.t === 'error') c.errors.push(m.message);
      c.waiters = c.waiters.filter((w) => !(w.pred(c) && (w.resolve(), true)));
    });
    c.send = (m) => ws.send(JSON.stringify(m));
    c.until = (pred) => (pred(c) ? Promise.resolve() : new Promise((resolve) => c.waiters.push({ pred, resolve })));
    return new Promise((res) => ws.on('open', () => { c.send({ t: 'hello', clientId: id, code }); res(c); }));
  };
  const host = await connectTo('host');
  const guest = await connectTo('guest');
  host.send({ t: 'join', name: 'Ann' });
  await host.until((c) => c.last?.room.players.length === 1);
  assert.equal(host.last.room.bots, true);

  guest.send({ t: 'bots', count: 2 });
  await guest.until((c) => c.errors.length);
  assert.match(guest.errors[0], /Only the host/);

  host.send({ t: 'bots', count: 99 }); // capped at the free seats
  await host.until((c) => c.last.room.players.length === 6);
  host.send({ t: 'bots', count: 2 });
  await host.until((c) => c.last.room.players.length === 3);
  const bots = host.last.room.players.filter((p) => p.bot);
  assert.equal(bots.length, 2);
  assert.ok(bots.every((b) => b.connected && !b.mine));

  host.send({ t: 'start' });
  await host.until((c) => c.last?.room.phase === 'playing');
  assert.deepEqual(Object.keys(host.last.seats), ['p1']);

  // Play Ann's turns by calling Dudo when there's a bid (or opening low); bots handle the rest.
  let rounds = 0;
  while (host.last.seats.p1.phase !== 'over' && host.last.seats.p1.players[0].count > 0 && rounds < 50) {
    await host.until((c) => c.last.seats.p1.me.myTurn || c.last.seats.p1.phase !== 'bid');
    const v = host.last.seats.p1;
    if (v.phase === 'reveal') {
      rounds += 1;
      host.send({ t: 'action', playerId: 'p1', action: { type: 'next' } });
      await host.until((c) => c.last.seats.p1.phase !== 'reveal');
    } else if (v.phase === 'bid') {
      const before = v.history.length;
      host.send({ t: 'action', playerId: 'p1', action: v.bid ? { type: 'dudo' } : { type: 'bid', q: 1, f: 2 } });
      await host.until((c) => c.last.seats.p1.phase !== 'bid' || c.last.seats.p1.history.length !== before);
    }
  }
  assert.ok(rounds >= 1, 'at least one round was played with the bots');
  for (const c of [host, guest]) c.ws.close();
});
