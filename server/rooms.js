// @ts-check
// Rooms: one running (or waiting) game, the devices connected to it, and who controls which player.
//
// Vocabulary:
//   client  - a browser, identified by a random id kept in its localStorage (survives reloads/sleep).
//   display - a client showing the shared board (TV, laptop). A room may have several, or none.
//   player  - a seat in the game. Each player is controlled by exactly one client, but one client
//             may control several players (pass-and-play on a single screen).
//   bot     - a computer player (clientId null). Games opt in by exporting bot(state, playerId), which returns
//             the action that player wants to take now, or null. The room plays bot moves on a timer so
//             people can follow along.
import { gameOptions, publicMeta } from './games.js';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I/O to avoid confusion
const ROOM_TTL_MS = 6 * 60 * 60 * 1000; // a game nobody is connected to (phones asleep) is kept this long
const LOBBY_TTL_MS = 30 * 60 * 1000; // a lobby nobody is connected to goes much sooner
const MAX_ROOMS = Number(process.env.MAX_ROOMS) || 500;
const BOT_DELAY_MS = process.env.BOT_DELAY_MS ? Number(process.env.BOT_DELAY_MS) : 1500;
// One line per room event, for `docker compose logs`. Quiet under `node --test`.
const log = process.env.NODE_TEST_CONTEXT ? () => {} : (...args) => console.log(new Date().toISOString(), ...args);

const BOT_NAMES = ['Rosa', 'Diego', 'Lucía', 'Mateo', 'Inés', 'Pablo', 'Carmen', 'Tomás', 'Elena', 'Hugo', 'Marta', 'Raúl'];

export class RoomManager {
  constructor(games, { joinUrlFor }) {
    this.games = games;
    this.joinUrlFor = joinUrlFor;
    this.rooms = new Map();
    setInterval(() => this.sweep(), 5 * 60 * 1000).unref();
  }

  create(gameId, ownerId, { display }) {
    const game = this.games.get(gameId);
    if (!game) throw new Error(`Unknown game "${gameId}"`);
    if (this.rooms.size >= MAX_ROOMS) this.sweep();
    if (this.rooms.size >= MAX_ROOMS) throw new Error('The server is full right now. Please try again later.');
    let code;
    do {
      code = Array.from({ length: 4 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
    } while (this.rooms.has(code));
    const room = new Room(code, game, ownerId, { display, joinUrl: this.joinUrlFor(code) });
    this.rooms.set(code, room);
    log(`Room ${code} created for ${gameId} (${this.rooms.size} open)`);
    return room;
  }

  get(code) {
    return this.rooms.get(String(code || '').toUpperCase());
  }

  sweep() {
    const now = Date.now();
    for (const [code, room] of this.rooms) {
      if (room.sockets.size === 0 && now - room.lastActive > (room.phase === 'lobby' ? LOBBY_TTL_MS : ROOM_TTL_MS)) {
        clearTimeout(room.botTimer);
        this.rooms.delete(code);
        log(`Room ${code} closed after going quiet in the ${room.phase === 'lobby' ? 'lobby' : 'game'}`);
      }
    }
  }
}

class Room {
  constructor(code, game, ownerId, { display, joinUrl }) {
    this.code = code;
    this.game = game;
    this.ownerId = ownerId;
    this.joinUrl = joinUrl;
    this.displays = new Set(display ? [ownerId] : []);
    this.players = [];
    this.phase = 'lobby';
    this.state = null;
    this.options = Object.fromEntries(gameOptions(game).map((o) => [o.key, o.default]));
    this.sockets = new Map(); // clientId -> Set<WebSocket>
    this.nextPlayer = 1;
    this.botTimer = null;
    this.againVotes = new Set(); // when a game is over: the players who want to play again
    this.touch();
  }

  get supportsBots() {
    return typeof this.game.bot === 'function';
  }

  // Every game marks its end with phase 'over' (the contract test checks this).
  get gameOver() {
    return this.phase === 'playing' && this.state?.phase === 'over';
  }

  toLobby() {
    this.phase = 'lobby';
    this.state = null;
    this.againVotes.clear();
  }

  touch() {
    this.lastActive = Date.now();
  }

  attach(clientId, ws) {
    if (!this.sockets.has(clientId)) this.sockets.set(clientId, new Set());
    this.sockets.get(clientId).add(ws);
    this.touch();
    this.broadcast();
  }

  detach(clientId, ws) {
    const set = this.sockets.get(clientId);
    if (!set) return;
    set.delete(ws);
    if (set.size === 0) this.sockets.delete(clientId);
    this.broadcast();
  }

  handle(clientId, msg) {
    this.touch();
    const isOwner = clientId === this.ownerId;
    const meta = this.game.meta;
    switch (msg.t) {
      case 'join': {
        if (this.phase !== 'lobby') throw new Error('The game has already started.');
        if (this.players.length >= meta.maxPlayers) {
          throw new Error(this.players.some((p) => p.bot) ? 'The room is full. Remove a computer player to make room.' : 'The room is full.');
        }
        const name = cleanName(msg.name);
        if (!name) throw new Error('Please enter a name.');
        if (this.players.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
          throw new Error(`Someone is already called ${name}.`);
        }
        this.players.push({ id: `p${this.nextPlayer++}`, name, clientId });
        break;
      }
      case 'leave': {
        if (this.phase !== 'lobby') throw new Error('Players can only leave in the lobby.');
        const p = this.players.find((x) => x.id === msg.playerId);
        if (!p) return;
        if (p.clientId !== clientId && !isOwner) throw new Error('That is not your player.');
        this.players = this.players.filter((x) => x !== p);
        break;
      }
      case 'bots': {
        // Set how many computer players there are; adds or removes bots to match.
        if (!isOwner) throw new Error('Only the host can add computer players.');
        if (this.phase !== 'lobby') throw new Error('Computer players can only be changed in the lobby.');
        if (!this.supportsBots) throw new Error('This game has no computer players.');
        const bots = this.players.filter((p) => p.bot);
        const humans = this.players.length - bots.length;
        const want = Math.max(0, Math.min(Math.floor(Number(msg.count) || 0), meta.maxPlayers - humans));
        for (const b of bots.slice(want)) this.players = this.players.filter((x) => x !== b);
        for (let i = bots.length; i < want; i++) {
          const taken = new Set(this.players.map((p) => p.name.toLowerCase()));
          const name = BOT_NAMES.find((n) => !taken.has(n.toLowerCase())) ?? `Bot ${this.nextPlayer}`;
          this.players.push({ id: `p${this.nextPlayer++}`, name, clientId: null, bot: true });
        }
        break;
      }
      case 'display': {
        if (msg.value) this.displays.add(clientId);
        else this.displays.delete(clientId);
        break;
      }
      case 'options': {
        if (!isOwner) throw new Error('Only the host can change options.');
        if (this.phase !== 'lobby') throw new Error('Options are locked once the game starts.');
        for (const def of gameOptions(this.game)) {
          if (msg.options && def.key in msg.options) {
            const v = msg.options[def.key];
            if (!def.choices.some((c) => c.value === v)) throw new Error(`Invalid value for ${def.label}.`);
            this.options[def.key] = v;
          }
        }
        break;
      }
      case 'start': {
        if (!isOwner) throw new Error('Only the host can start the game.');
        if (this.phase !== 'lobby') return;
        if (this.players.length < meta.minPlayers) {
          throw new Error(`Need at least ${meta.minPlayers} player${meta.minPlayers > 1 ? 's' : ''}.`);
        }
        this.state = this.game.setup(
          this.players.map(({ id, name, bot }) => ({ id, name, bot: !!bot })),
          { ...this.options },
        );
        this.phase = 'playing';
        this.againVotes.clear();
        const bots = this.players.filter((p) => p.bot).length;
        log(`Room ${this.code} started ${meta.id}: ${this.players.length - bots} people, ${bots} computer, options ${JSON.stringify(this.options)}`);
        break;
      }
      case 'action': {
        if (this.phase !== 'playing') throw new Error('The game is not running.');
        const p = this.players.find((x) => x.id === msg.playerId);
        if (!p || p.bot || p.clientId !== clientId) throw new Error('That is not your player.');
        this.apply(() => this.game.action(this.state, p.id, msg.action || {}));
        break;
      }
      case 'hostAction': {
        if (!isOwner) throw new Error('Only the host can do that.');
        if (this.phase !== 'playing' || typeof this.game.hostAction !== 'function') return;
        this.apply(() => this.game.hostAction(this.state, msg.action || {}));
        break;
      }
      case 'lobby': {
        // The host's "Play again now": back to the lobby without waiting for everyone's vote.
        if (!isOwner) throw new Error('Only the host can do that.');
        this.toLobby();
        break;
      }
      case 'endVote': {
        // When a game is over, each person chooses: play again (back to the lobby once everyone still here
        // has said so) or leave (their player leaves the room; the others carry on without them).
        if (!this.gameOver) throw new Error('The game isn’t over yet.');
        const p = this.players.find((x) => x.id === msg.playerId);
        if (!p || p.bot || p.clientId !== clientId) throw new Error('That is not your player.');
        if (msg.choice === 'again') this.againVotes.add(p.id);
        else if (msg.choice === 'leave') {
          this.players = this.players.filter((x) => x !== p);
          this.againVotes.delete(p.id);
        } else return;
        if (this.players.filter((x) => !x.bot).every((x) => this.againVotes.has(x.id))) this.toLobby();
        break;
      }
      default:
        return;
    }
    this.botStuck = false;
    this.broadcast();
    this.scheduleBots();
  }

  // Runs a game move that changes this.state in place. If it throws partway through, the state is put back as it
  // was, so a rejected move can never leave the game half-updated.
  apply(move) {
    const before = structuredClone(this.state);
    try {
      move();
    } catch (err) {
      this.state = before;
      throw err;
    }
  }

  // The next bot move, if any computer player wants to act now.
  botMove() {
    if (this.phase !== 'playing' || !this.supportsBots || this.botStuck) return null;
    for (const p of this.players) {
      if (!p.bot) continue;
      const action = this.game.bot(this.state, p.id);
      if (action) return { player: p, action };
    }
    return null;
  }

  scheduleBots() {
    if (this.botTimer || !this.botMove()) return;
    const delay = BOT_DELAY_MS * (0.8 + Math.random() * 0.6);
    this.botTimer = setTimeout(() => {
      this.botTimer = null;
      // Everything here runs outside any request handler, so an error anywhere (the game's bot(), action() or
      // view()) must be caught: uncaught, it would take down the server and every room on it.
      try {
        const move = this.botMove(); // recomputed: people may have moved while the bot was "thinking"
        if (!move) return;
        try {
          this.apply(() => this.game.action(this.state, move.player.id, move.action));
        } catch (err) {
          // A bot that picks an illegal move would retry forever; park bots until a person acts.
          console.error(`Bot ${move.player.name} in ${this.code} (${this.game.meta.id}):`, err.message);
          this.botStuck = true;
        }
        this.touch();
        this.broadcast();
        this.scheduleBots();
      } catch (err) {
        console.error(`Bots in ${this.code} (${this.game.meta.id}) parked after an error:`, err);
        this.botStuck = true;
      }
    }, delay);
  }

  broadcast() {
    // The parts that are the same for everyone are worked out once, not once per phone.
    const shared = {
      game: publicMeta(this.game),
      board: this.phase === 'playing' ? this.game.view(this.state, null) : null,
    };
    for (const [clientId, set] of this.sockets) {
      const data = JSON.stringify(this.messageFor(clientId, shared));
      for (const ws of set) if (ws.readyState === 1) ws.send(data);
    }
  }

  messageFor(clientId, { game, board }) {
    const playing = this.phase === 'playing';
    const mine = this.players.filter((p) => !p.bot && p.clientId === clientId);
    return {
      t: 'state',
      room: {
        code: this.code,
        game,
        phase: this.phase,
        joinUrl: this.joinUrl,
        options: this.options,
        isOwner: clientId === this.ownerId,
        isDisplay: this.displays.has(clientId),
        bots: this.supportsBots,
        ownerConnected: this.sockets.has(this.ownerId),
        // Who has chosen to play again; the other people still in the room haven't decided yet.
        again: this.gameOver ? [...this.againVotes] : null,
        players: this.players.map((p) => ({
          id: p.id,
          name: p.name,
          mine: !p.bot && p.clientId === clientId,
          bot: !!p.bot,
          connected: !!p.bot || this.sockets.has(p.clientId),
        })),
      },
      board,
      seats: playing ? Object.fromEntries(mine.map((p) => [p.id, this.game.view(this.state, p.id)])) : {},
    };
  }
}

function cleanName(name) {
  return String(name || '').replace(/\s+/g, ' ').trim().slice(0, 16);
}
