# Market Day

A stock market game for 1–8 players.

## How a year plays

1. **Trade.** Everyone trades at the same time on their own device. Buy and sell any security at its current price,
   in lots set by the edition (10 shares by default). Tap **Ready** when done. "Keep trading" undoes that.
2. **Roll.** When everyone is ready, or the host taps *Close trading & roll now*, the year resolves:
   - **Dividends** are paid on what you hold, based on the price you held it at.
   - **Market card:** a card is drawn from the market deck. It decides the condition for the year (e.g. Bull or
     Bear) and may also push particular sectors. (Editions can use a dice roll for this instead; see below.)
   - **Price roll:** the dice are rolled, and each security moves by the amount in its table for *that condition*
     and that total. Any total can come up in either market; the condition only chooses which row to read.
     The edition decides whether each security gets its own roll or they all share one.
   - **News card:** one is drawn, and it pushes particular sectors or securities up or down.
   - **Split:** a price at or above the split level splits (2-for-1 by default). The price is divided and your
     shares are multiplied.
   - **Bust:** a price at or below the bust level wipes out every share in that security. It relists at the
     relist price, or is delisted for good.
3. After the last year, the richest player wins. Net worth is cash plus shares at the final prices.

## Editions: customising everything

Everything in the game comes from an **edition file** in `editions/`.

### The edition editor

The easy way: on the hub's front page, click **Edit editions** on the Market Day card
(`/games/market-day/client/editor.html`). It edits every setting below in forms, and checks for problems as you type.
**Balance check** simulates your edition so you can see whether the risky securities pay off. Use **Save as…** to
create your own edition. The built-in `default` edition is read-only, so you always have a working one to start from.
The editor has no login: anyone who can reach the site can change editions. Fine on a home network; think twice before putting it on the internet.

### Editing the file by hand

Alternatively, copy `default.json` to e.g. `editions/family.json` and edit it. It then appears in the lobby's *Edition* dropdown, with no restart needed.
If a file has a mistake, the server logs exactly what's wrong and leaves that edition out of the list.
Run `npm test` to check every edition.

```jsonc
{
  "title": "Market Day",                // shown on the board
  "tagline": "…",
  "currency": "$",                      // "€", "£", "¤", whatever you like
  "startingCash": 5000,
  "years": 10,                          // the lobby can override this and startingCash
  "lotSize": 10,                        // trades must be multiples of this (1 = any amount)
  "dice": { "count": 2, "sides": 6 },   // every roll table needs an entry for each possible total (2–12 here)

  "market": {
    "conditions": {                     // as many as you like; tone "good"/"bad" colours the card
      "bull": { "label": "Bull Market", "tone": "good" },
      "bear": { "label": "Bear Market", "tone": "bad" }
    },
    "decide": "cards",                  // "cards" = draw a market card each year; "roll" = use the "roll" table below
    "reshuffle": "whenEmpty",           // or "everyYear" (every card can come up every year)
    "cards": [
      { "condition": "bull", "headline": "Earnings beat expectations" },
      { "condition": "bear", "headline": "Credit crunch", "effects": { "Finance": -5 } },
      { "condition": "bull", "headline": "Special payout", "dividends": { "SSO": 5 } },  // extra $5 per share
      { "condition": "bull", "count": 3 }   // count = how many copies are in the deck (default 1)
    ],
    "roll": { "2": "bear", "…": "…", "12": "bull" }   // only used when decide is "roll": market-roll total → condition
  },

  "priceRoll": "perSecurity",           // or "shared": one price roll for all securities
  "split": { "at": 200, "ratio": 2 },   // or null for no splits
  "bust":  { "at": 0, "relistPrice": 50 },  // relistPrice null = delisted forever; bust null = prices bottom out at 1

  "securities": [
    {
      "id": "CTB",                      // short ticker, unique
      "name": "Civic Treasury Bond",
      "sector": "Bonds",                // news cards can target a sector…
      "kind": "bond",                   // "bond" or "stock" (a label only)
      "colour": "#9fb3c8",
      "startPrice": 100,
      "dividend": { "pct": 5 },         // % of price per year, and/or { "perShare": 4 } in currency per share
      "moves": {                        // price change for each condition × price roll total
        "bull": { "2": -2, "3": -2, "…": "…", "12": 3 },
        "bear": { "2": -2, "3": -2, "…": "…", "12": 3 }
      }
    }
  ],

  "news": {
    "enabled": true,                    // false = no news cards
    "cards": [
      { "headline": "Fuel prices spike", "text": "…", "effects": { "Energy": 12, "PMC": -8 } }  // …or a ticker id
    ]
  }
}
```

Market and news cards can carry two kinds of effect, each keyed by a sector or a ticker id. `effects` moves the price,
and `dividends` pays holders an extra amount per share that year. Extra dividends are paid with the normal dividends,
before prices move.

The default edition uses a 36-card market deck (18 Bull, 18 Bear). Each card carries a situation that pushes
particular companies or sectors, so the separate news deck is switched off. Its tables were tuned by simulation. Safe holdings (bond, utility) give steady, small returns.
Riskier ones (tech, mining, pharma) pay more on average but swing wildly and occasionally go bust.

## High scores

When a game ends, every player's final balance goes into that edition's top 10 for the settings played. Each
combination of years and starting cash has its own table, so a 20-year or $50,000 game never competes with a standard one. Each entry records the name, the date, the
balance, and the years and starting cash played. The final results screen (TV and phones) shows the table for the
settings just played, with this game's entries highlighted. The **High scores** link on the hub shows every edition and
variant without playing. Tables are stored one file per edition in `data/highscores/<edition>.json`
(on the server: `~/games/data/market-day/highscores`). To clear a table, delete its file.

