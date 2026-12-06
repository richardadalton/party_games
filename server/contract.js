// The game contract as JSDoc types, for editor hints and type checks (WebStorm reads these with no build step).
// Nothing here runs. A game opts in with `// @ts-check` at the top and annotations such as
//   /** @type {import('../../server/contract.js').Meta} */
// The README's "Adding a game" section describes the same contract in prose.

/**
 * @typedef {object} Choice
 * @property {string | number} value
 * @property {string} label
 */

/**
 * A lobby option. `default` must be one of the `choices`' values.
 * @typedef {object} Option
 * @property {string} key
 * @property {string} label
 * @property {string | number} default
 * @property {Choice[]} choices
 */

/**
 * @typedef {object} Link
 * @property {string} label
 * @property {string} href
 * @property {string} [icon]
 */

/**
 * @typedef {object} Meta
 * @property {string} id must equal the game's folder name
 * @property {string} name
 * @property {string} tagline
 * @property {string} description
 * @property {string} [color]
 * @property {number} minPlayers
 * @property {number} maxPlayers
 * @property {Option[]} [options]
 * @property {Link[]} [links] extra links on the game's card on the hub
 * @property {boolean} [hidden] loaded, but not listed on the home page
 */

/**
 * A seat as setup() sees it.
 * @typedef {object} Player
 * @property {string} id
 * @property {string} name
 * @property {boolean} [bot]
 */

/**
 * A move sent by a player (or chosen by a bot). Each game defines its own types and fields.
 * @typedef {{ type: string, [field: string]: any }} Action
 */

/**
 * What a game module exports. setup/action/view are required; the rest are optional.
 * `action` and `hostAction` change the state in place and throw an Error (its message goes to the player) to refuse.
 * `view` must not change the state; `playerId` null means the shared board.
 * @template State
 * @typedef {object} GameModule
 * @property {Meta} meta
 * @property {(players: Player[], options: Record<string, any>) => State} setup
 * @property {(state: State, playerId: string, action: Action) => void} action
 * @property {(state: State, playerId: string | null) => any} view
 * @property {(state: State, playerId: string) => Action | null} [bot] the move this computer player makes now, if any
 * @property {(state: State, action: Action) => void} [hostAction] host-only controls, such as Skip
 * @property {() => Option[]} [getOptions] lobby options read at runtime, instead of meta.options
 * @property {(req: { method: string, path: string, body: any }) => Promise<{ status?: number, body: any }>} [api]
 *   serves /games/<id>/api/<path>
 */

/**
 * The second argument to a game client's renderBoard(el, ctx) and renderSeat(el, ctx).
 * @typedef {object} ClientContext
 * @property {any} view what the game's view() returned for this screen
 * @property {any} room the room: code, game, phase, players, options, isOwner, …
 * @property {string | null} playerId the seat this screen plays, or null for the board
 * @property {boolean} isOwner
 * @property {boolean} withBoard the board is on the same screen, so a seat can skip what the board shows
 * @property {(action: Action) => void} act
 * @property {(action: Action) => void} hostAct
 * @property {() => void} backToLobby
 * @property {(text: string) => void} toast
 */

export {};
