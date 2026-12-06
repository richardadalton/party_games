// @ts-check
// Games hub server: serves the hub + game clients over HTTP and runs rooms over WebSockets.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import QRCode from 'qrcode';
import { loadGames, publicMeta } from './games.js';
import { RoomManager } from './rooms.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'public');
const GAMES = path.join(ROOT, 'games');
const PORT = Number(process.env.PORT) || 3000;
// Changes on every restart (i.e. every deploy). HTML pages load scripts as ?v=BUILD so browsers and
// Cloudflare can't keep serving last deploy's code.
const BUILD = Date.now().toString(36);

// Phones need a LAN address, not "localhost", so join links/QR codes use this.
const lanIp =
  Object.values(os.networkInterfaces())
    .flat()
    .find((i) => i && i.family === 'IPv4' && !i.internal)?.address || 'localhost';
const baseUrl = (process.env.PUBLIC_URL || `http://${lanIp}:${PORT}`).replace(/\/$/, '');

const games = await loadGames(GAMES);
const rooms = new RoomManager(games, { joinUrlFor: (code) => `${baseUrl}/room/${code}` });

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.woff2': 'font/woff2',
};

async function sendFile(res, file) {
  try {
    const raw = await fs.readFile(file);
    const body = path.extname(file) === '.html' ? raw.toString('utf8').replaceAll('__BUILD__', BUILD) : raw;
    res.writeHead(200, {
      'content-type': TYPES[path.extname(file)] || 'application/octet-stream',
      'cache-control': 'no-cache',
    });
    res.end(body);
  } catch {
    notFound(res);
  }
}

function notFound(res) {
  res.writeHead(404, { 'content-type': 'text/plain' });
  res.end('Not found');
}

function json(res, status, data) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(data));
}

// Resolve `rel` inside `base`, refusing anything that escapes it.
function safeJoin(base, rel) {
  const full = path.resolve(base, '.' + path.posix.normalize('/' + rel));
  return full.startsWith(base + path.sep) ? full : null;
}

async function readBody(req, limit = 10_000) {
  let data = '';
  for await (const chunk of req) {
    data += chunk;
    if (data.length > limit) throw new Error('Body too large');
  }
  return data ? JSON.parse(data) : {};
}

const server = http.createServer(async (req, res) => {
  // Answer HEAD (uptime monitors, link checkers) like GET; Node drops the body for HEAD responses by itself.
  if (req.method === 'HEAD') req.method = 'GET';

  try {
    const url = new URL(req.url, 'http://x');
    const p = decodeURIComponent(url.pathname); // throws on a malformed path like /%E0%A4%A: a 400, not a crash
    if (req.method === 'GET' && p === '/') return sendFile(res, path.join(PUBLIC, 'index.html'));
    if (req.method === 'GET' && /^\/room\/[A-Za-z]{4}\/?$/.test(p)) return sendFile(res, path.join(PUBLIC, 'room.html'));

    if (req.method === 'GET' && p === '/api/games') {
      return json(res, 200, [...games.values()].filter((g) => !g.meta.hidden).map(publicMeta));
    }
    if (req.method === 'POST' && p === '/api/rooms') {
      const body = await readBody(req);
      const room = rooms.create(body.gameId, String(body.clientId || '').slice(0, 64), { display: !!body.display });
      return json(res, 200, { code: room.code });
    }
    if (req.method === 'GET' && p.startsWith('/api/rooms/')) {
      const room = rooms.get(p.split('/').pop());
      return room ? json(res, 200, { code: room.code, phase: room.phase }) : json(res, 404, { error: 'No such room' });
    }
    if (req.method === 'GET' && p === '/qr.svg') {
      // Only links to this site: otherwise anyone could use it to make QR codes pointing anywhere.
      const text = url.searchParams.get('text') || baseUrl;
      if (text !== baseUrl && !text.startsWith(`${baseUrl}/`)) return json(res, 400, { error: 'Only links to this site.' });
      const svg = await QRCode.toString(text, { type: 'svg', margin: 1 });
      res.writeHead(200, { 'content-type': 'image/svg+xml' });
      return res.end(svg);
    }

    // Per-game HTTP API: a game may export api({ method, path, body }) -> { status?, body }
    const apiMatch = p.match(/^\/games\/([a-z0-9-]+)\/api\/(.*)$/);
    if (apiMatch && typeof games.get(apiMatch[1])?.api === 'function') {
      const body = ['POST', 'PUT', 'PATCH'].includes(req.method) ? await readBody(req, 2_000_000) : undefined;
      const out = await games.get(apiMatch[1]).api({ method: req.method, path: apiMatch[2], body });
      return json(res, out.status || 200, out.body ?? {});
    }

    // Static: hub assets under /lib/, game clients under /games/<id>/client/
    if (req.method === 'GET' && p.startsWith('/lib/')) {
      const file = safeJoin(PUBLIC, p);
      return file ? sendFile(res, file) : notFound(res);
    }
    const m = p.match(/^\/games\/([a-z0-9-]+)\/client\/(.+)$/);
    if (req.method === 'GET' && m && games.has(m[1])) {
      const file = safeJoin(path.join(GAMES, m[1], 'client'), m[2]);
      return file ? sendFile(res, file) : notFound(res);
    }
    notFound(res);
  } catch (err) {
    json(res, 400, { error: err.message });
  }
});

const wss = new WebSocketServer({ server, path: '/ws' });
wss.on('connection', (ws) => {
  let room = null;
  let clientId = null;
  const reply = (msg) => ws.readyState === 1 && ws.send(JSON.stringify(msg));

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    try {
      if (msg.t === 'hello') {
        if (room) room.detach(clientId, ws);
        clientId = String(msg.clientId || '').slice(0, 64);
        room = rooms.get(msg.code);
        if (!room || !clientId) return reply({ t: 'gone' });
        room.attach(clientId, ws);
        return;
      }
      if (msg.t === 'ping') return reply({ t: 'pong' });
      if (room) room.handle(clientId, msg);
    } catch (err) {
      reply({ t: 'error', message: err.message });
      // A plain Error is a refused move ("It's Ann's turn."); anything else (TypeError, …) is a bug worth seeing.
      if (process.env.DEBUG || err?.constructor !== Error) console.error(err);
    }
  });
  ws.on('close', () => room?.detach(clientId, ws));
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Games hub running.`);
  console.log(`  On this computer: http://localhost:${PORT}`);
  console.log(`  On your network:  ${baseUrl}   (phones/tablets join here)`);
  console.log(`  Games: ${[...games.keys()].join(', ') || '(none)'}`);
});

// Last line of defence: rooms live only in memory, so one stray exception must not end every game on the server.
process.on('unhandledRejection', (err) => console.error('Unhandled rejection (kept running):', err));
process.on('uncaughtException', (err) => console.error('Uncaught exception (kept running):', err));
