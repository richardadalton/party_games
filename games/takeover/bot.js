// @ts-check
// Takeover's computer player: how it values tiles, companies and shares, and the move it makes in each phase.
// The rules are in game.js; this file only reads the state.
import { MAX_BUY, SAFE, CO, active, actorIndex, bonuses, canEnd, classify, playable, price, priceNow, sizeOf, worth } from './game.js';

// How much better off player `me` is than the best opponent from the bonuses for taking over `defunct`.
function mergerGain(s, me, defunct) {
  let gain = 0;
  for (const d of defunct) {
    const list = bonuses(s, d, sizeOf(s, d));
    const mine = list.find((b) => b.id === me.id)?.amount ?? 0;
    const theirs = Math.max(0, ...list.filter((b) => b.id !== me.id).map((b) => b.amount));
    gain += mine - theirs / 2;
  }
  return gain;
}

function lead(s, me, id) {
  const others = Math.max(0, ...s.players.filter((p) => p !== me).map((p) => p.shares[id]));
  return me.shares[id] - others;
}

// The move player `idx` makes now. Also used by the host's Skip.
export function decide(s, idx) {
  const me = s.players[idx];
  const r = () => Math.random();

  if (s.phase === 'place') {
    const options = me.hand.filter((t) => playable(s, t)).map((t) => {
      const c = classify(s, t);
      let score = r() * 0.5;
      if (c.kind === 'found') score += 3;
      if (c.kind === 'grow') {
        const l = lead(s, me, c.chain);
        score += l > 0 ? 1.5 : me.shares[c.chain] > 0 ? 0.6 : -0.3;
      }
      if (c.kind === 'merge') {
        const big = Math.max(...c.chains.map((id) => sizeOf(s, id)));
        const survivor = c.chains.find((id) => sizeOf(s, id) === big);
        score += mergerGain(s, me, c.chains.filter((id) => id !== survivor)) / 500;
      }
      return { t, score };
    });
    return { type: 'place', tile: options.sort((a, b) => b.score - a.score)[0].t };
  }

  if (s.phase === 'found') {
    // Prefer the pricier companies (the free share is worth more), with a little randomness.
    const pick = s.pending.options.map((id) => ({ id, v: CO[id].tier + r() * 1.5 })).sort((a, b) => b.v - a.v)[0].id;
    return { type: 'found', company: pick };
  }

  if (s.phase === 'survivor') {
    const pick = s.pending.options
      .map((id) => ({ id, v: mergerGain(s, me, s.pending.chains.filter((c) => c !== id)) + r() }))
      .sort((a, b) => b.v - a.v)[0].id;
    return { type: 'survivor', company: pick };
  }

  if (s.phase === 'dispose') {
    const m = s.merger;
    const d = m.defunct[m.step];
    const have = me.shares[d];
    const old = price(d, m.sizes[d]);
    const next = priceNow(s, m.survivor); // pre-merger size: a lower bound on what it'll be worth
    let trade = 0;
    if (next >= old * 1.4) trade = Math.min(have - (have % 2), s.bank[m.survivor] * 2);
    // Keep a couple of shares now and then in case the company is founded again; sell the rest.
    const keep = s.pile.length > 30 && r() < 0.25 ? Math.min(2, have - trade) : 0;
    return { type: 'dispose', sell: have - trade - keep, trade };
  }

  if (s.phase === 'buy') {
    const late = s.pile.length < 15;
    if (canEnd(s)) {
      const mine = worth(s, me);
      if (s.players.every((p) => p === me || worth(s, p) < mine)) return { type: 'buy', buys: {}, end: true };
    }
    const reserve = late ? 0 : 400;
    let cash = me.cash;
    const buys = {};
    const bank = { ...s.bank };
    for (let k = 0; k < MAX_BUY; k++) {
      const choices = active(s)
        .filter((id) => bank[id] > 0 && priceNow(s, id) <= cash - reserve)
        .map((id) => {
          const l = lead(s, me, id) + (buys[id] || 0);
          const size = sizeOf(s, id);
          let v = l > 4 ? 0.3 : l >= -3 ? 1.1 - Math.abs(l - 1) * 0.08 : 0.15;
          if (size >= SAFE) v *= 0.6; // safe companies won't be taken over soon, so no bonus is coming
          v *= (1 + size / 15) * (500 / priceNow(s, id));
          return { id, v: v + r() * 0.3 };
        })
        .sort((a, b) => b.v - a.v);
      if (!choices.length || choices[0].v < 0.35) break;
      const id = choices[0].id;
      buys[id] = (buys[id] || 0) + 1;
      bank[id] -= 1;
      cash -= priceNow(s, id);
    }
    return { type: 'buy', buys };
  }
  return null;
}

export function bot(s, playerId) {
  const i = actorIndex(s);
  if (i < 0 || s.players[i].id !== playerId) return null;
  return decide(s, i);
}
