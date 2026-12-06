# Party Games

A self-hosted hub for multiplayer party and board games. Play on a shared screen (TV or laptop), on everyone's
own phone, or both. Phones join by scanning a QR code or typing a 4-letter room code; no app or account needed.

## Games

| Game | Players | About | Computer players |
|---|---|---|---|
| Breakaway | 1–6 | Make your money work until you don't have to. | ✓ |
| Goofspiel | 2–8 | Bid your cards, win the prizes. | ✓ |
| Market Day | 1–8 | Buy low, sell high, survive the crash. Fully customisable via editions ([details](games/market-day/README.md)). | |
| Perudo | 2–6 | Liar's dice: bid, bluff, and call Dudo. | ✓ |
| Shut The Box | 1–8 | Roll, flip, and pray for a seven. | |
| Takeover | 2–6 | Grow startups, force mergers, cash in. | ✓ |
| Word Spy | 3–10 | Everyone knows the word. Except one. | |
| Yacht | 1–8 | Five dice, three rolls, thirteen boxes. | |

## Running it

Needs Node.js 20 or later.

```sh
npm install
npm start        # or: npm run dev  (restarts when server code changes)
npm test
npm run lint     # ESLint: catches undefined names, == , unused variables
```

Open `http://localhost:3000` on the TV/laptop. The server prints a network address
(e.g. `http://192.168.0.99:3000`). Phones and tablets on the same Wi-Fi join there, by scanning the QR code
in the lobby or by typing the 4-letter room code.

## Ways to play

| Setup | How |
|---|---|
| TV + phones | Pick **📺 This is the TV** on the hub and start the game there. Everyone joins on their phone. |
| Phones only | Pick **📱 This is my phone**, start on one phone and join with your name. Others join with the code. |
| TV only (pass-and-play) | Start on the TV, then add every player on the TV itself. Tabs switch between players. |
| Mixed | Any combination. A device can show the board, control one or more players, or both. |
| With computer players | In games that support it (Perudo, Goofspiel, Takeover, Breakaway), the host sets how many computer players to add in the lobby. |

Phones that sleep or drop off Wi-Fi reconnect automatically and get their seat back.
Rooms are kept in memory, so restarting the server ends any games in progress.

## Layout

```
server/            hub server: HTTP, WebSockets, rooms, lobby (game-agnostic)
public/            hub pages: landing page, room/lobby page, shared browser helpers (lib/)
games/<id>/        one folder per game
  game.js          rules, runs on the server (never sent to browsers)
  client/main.js   renderBoard(el, ctx) for shared screens, renderSeat(el, ctx) for a player's device
  client/style.css loaded automatically
```

## Adding a game

Create `games/<id>/game.js` exporting:

- `meta`: `{ id, name, tagline, description, minPlayers, maxPlayers, options? }`. `id` must equal the folder name.
- `setup(players, options)` returns the initial state. `players` is `[{ id, name }]`.
- `action(state, playerId, action)` mutates the state. Throw an `Error` to reject a move; its message is shown to that player.
- `view(state, playerId | null)` returns what to send to a player (`null` means the shared board). Hide secrets here.
- Optional: `hostAction(state, action)` for host-only controls, and `getOptions()` instead of `meta.options` when the
  lobby choices are read at runtime. `api({ method, path, body })` returning `{ status?, body }` serves
  `/games/<id>/api/<path>` (Market Day uses it for its edition editor). `meta.links: [{ label, href }]` adds links to
  the game's card on the hub. Options look like `{ key, label, default, choices: [{ value, label }] }`.
- Optional: `bot(state, playerId)` adds computer players. It returns the action that player wants to take right now,
  or `null`. The host then gets a "Computer players" count in the lobby. The room plays bot moves about 1.5s apart
  (`BOT_DELAY_MS` overrides that). `setup()` sees bots as `{ id, name, bot: true }`. Perudo has an example.

`server/kit.js` has the helpers most games need: `shuffle`, `pick`, `rollDie`/`rollDice`, `sum`, `range`,
`readOptions(meta.options, options)` (each option's value, or its default), `assertTurn`, `nextSeat` and `winnersBy`.
Import it as `'../../server/kit.js'`.
`server/contract.js` describes the same contract as JSDoc types; start `game.js` with `// @ts-check` and annotate
`meta` with `/** @type {import('../../server/contract.js').Meta} */` to have WebStorm check it as you type.

Then create `games/<id>/client/main.js` exporting `renderBoard(el, ctx)` and `renderSeat(el, ctx)`. These are called
on every state change. `ctx` provides `view`, `room`, `playerId`, `isOwner`, `act(action)`, `hostAct(action)`,
`backToLobby()`, `vote(choice)` (end of game: `'again'` or `'leave'`), `toast(text)` and `redraw()` (draw this view again, e.g. after a local-only change like a
stepper). Each render replaces the element's contents; give anything that must survive that, such as a fold-away
panel or a text box, a `data-keep="<key>"` and its open state, typed text, focus and scroll are carried across.
`/lib/game-ui.js` and `game-ui.css` hold the shared header, winner banner, dice, controls bar and click handling.
When a game reaches phase `'over'`, the room runs a Play again / Back to hub vote; show it with `playAgain(ctx)` on
the board and on every phone.
The server discovers the game on startup.

## Deploying with Docker

The app runs as a single container (`Dockerfile`, `docker-compose.yml`) behind a reverse proxy, with no published
port: the compose file joins an external Docker network called `proxy` (create it once with
`docker network create proxy`) where the proxy reaches it as `http://games:3000`. Turn on WebSocket support in the
proxy; the games need it.

Copy `.env.example` to `.env` and fill in:

- `PUBLIC_URL`: the public address, used for join links and the lobby QR code.
- `DEPLOY_SERVER`: the SSH target for `deploy.sh`.

```sh
./deploy.sh      # runs the tests, rsyncs to ~/games on the server, rebuilds the image, restarts, checks it's up
```

- **Data:** editions saved in the Market Day editor live in `~/games/data/market-day/editions` on the server and are
  never touched by a deploy. The folder is seeded from `games/market-day/editions` on first start, and the built-in
  `default.json` is refreshed on every start.
- **The Market Day edition editor has no login.** Anyone who can reach the site can create, change or delete
  editions, so don't expose it to the internet unless you're happy with that.
- Rooms are kept in memory, so a deploy ends any games in progress.
