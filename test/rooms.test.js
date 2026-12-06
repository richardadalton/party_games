// Room behaviour that protects every game, whatever its rules do.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RoomManager } from '../server/rooms.js';

// A deliberately careless game: its 'half' move changes state, then throws.
const careless = {
  meta: { id: 'careless', name: 'Careless', tagline: '', description: '', minPlayers: 1, maxPlayers: 2 },
  setup: (players) => ({ players: players.map((p) => p.id), count: 0, phase: 'play' }),
  action(s, playerId, a) {
    s.count += 1;
    if (a.type === 'half') throw new Error('Changed my mind.');
  },
  hostAction(s) {
    s.count += 100;
    throw new Error('Host move failed.');
  },
  view: (s) => ({ count: s.count }),
};

function room() {
  const rooms = new RoomManager(new Map([['careless', careless]]), { joinUrlFor: (c) => `http://x/room/${c}` });
  const r = rooms.create('careless', 'owner', { display: false });
  r.handle('owner', { t: 'join', name: 'Ann' });
  r.handle('owner', { t: 'start' });
  return r;
}

test('rooms: a move that throws partway through leaves the state as it was', () => {
  const r = room();
  r.handle('owner', { t: 'action', playerId: 'p1', action: { type: 'ok' } });
  assert.equal(r.state.count, 1);
  assert.throws(() => r.handle('owner', { t: 'action', playerId: 'p1', action: { type: 'half' } }), /Changed my mind/);
  assert.equal(r.state.count, 1);
  assert.throws(() => r.handle('owner', { t: 'hostAction', action: { type: 'skip' } }), /Host move failed/);
  assert.equal(r.state.count, 1);
});

// After a game: everyone still in the room chooses Play again or Back to hub.
function finished(names = ['Ann', 'Bo', 'Cy']) {
  const rooms = new RoomManager(new Map([['careless', { ...careless, meta: { ...careless.meta, maxPlayers: 4 } }]]), { joinUrlFor: (c) => `http://x/room/${c}` });
  const r = rooms.create('careless', 'tv', { display: true });
  names.forEach((name, i) => r.handle(`phone${i + 1}`, { t: 'join', name }));
  r.handle('tv', { t: 'start' });
  return r;
}
const vote = (r, n, choice) => r.handle(`phone${n}`, { t: 'endVote', playerId: `p${n}`, choice });

test('rooms: the end-of-game vote waits for the game to be over, and only for your own player', () => {
  const r = finished();
  assert.throws(() => vote(r, 1, 'again'), /isn’t over/);
  r.state.phase = 'over';
  assert.throws(() => r.handle('phone2', { t: 'endVote', playerId: 'p1', choice: 'again' }), /not your player/);
});

test('rooms: when everyone votes to play again, the room goes back to the lobby with the same players', () => {
  const r = finished();
  r.state.phase = 'over';
  vote(r, 1, 'again');
  vote(r, 2, 'again');
  assert.equal(r.phase, 'playing');
  assert.deepEqual(r.messageFor('tv', { game: null, board: null }).room.again, ['p1', 'p2']);
  vote(r, 3, 'again');
  assert.equal(r.phase, 'lobby');
  assert.deepEqual(r.players.map((p) => p.name), ['Ann', 'Bo', 'Cy']);
  assert.equal(r.messageFor('tv', { game: null, board: null }).room.again, null);
});

test('rooms: someone who leaves drops out, and the rest go back to the lobby without them', () => {
  const r = finished();
  r.state.phase = 'over';
  vote(r, 1, 'again');
  vote(r, 2, 'leave');
  assert.equal(r.phase, 'playing');
  vote(r, 3, 'again');
  assert.equal(r.phase, 'lobby');
  assert.deepEqual(r.players.map((p) => p.name), ['Ann', 'Cy']);
});

test('rooms: the host can go back to the lobby without waiting; undecided players stay', () => {
  const r = finished();
  r.state.phase = 'over';
  vote(r, 1, 'again');
  r.handle('tv', { t: 'lobby' });
  assert.equal(r.phase, 'lobby');
  assert.equal(r.players.length, 3);
});
