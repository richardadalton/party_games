// Generates games/<id>/client/cover.svg for each game (the pictures on the hub's game cards).
// Run with `npm run covers`. Dice are drawn inline so each SVG is self-contained.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const ROOT = fileURLToPath(new URL('../games', import.meta.url));
const P = { TL: [28, 28], TR: [72, 28], ML: [28, 50], MR: [72, 50], BL: [28, 72], BR: [72, 72], C: [50, 50] };
const FACES = { 1: ['C'], 2: ['TL', 'BR'], 3: ['TL', 'C', 'BR'], 4: ['TL', 'TR', 'BL', 'BR'], 5: ['TL', 'TR', 'C', 'BL', 'BR'], 6: ['TL', 'TR', 'ML', 'MR', 'BL', 'BR'] };
function die(x, y, s, face, rot = 0, { fill = '#fffdf7', pip = '#1f2937', shadow = true } = {}) {
  const k = s / 100;
  const pips = FACES[face].map((p) => `<circle cx="${P[p][0]}" cy="${P[p][1]}" r="9"/>`).join('');
  return `<g transform="translate(${x} ${y}) rotate(${rot} ${s / 2} ${s / 2}) scale(${k})">` +
    (shadow ? `<rect x="8" y="12" width="92" height="92" rx="18" fill="#000" opacity=".25"/>` : '') +
    `<rect x="4" y="4" width="92" height="92" rx="18" fill="${fill}"/><rect x="4" y="4" width="92" height="92" rx="18" fill="none" stroke="#000" stroke-opacity=".12" stroke-width="3"/>` +
    `<g fill="${pip}">${pips}</g></g>`;
}
const svg = (defs, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180" preserveAspectRatio="xMidYMid slice"><defs>${defs}</defs>${body}</svg>\n`;

// Market Day: rising candlesticks over a green trading screen
{
  const candles = [[30, 120, 30, 'r'], [58, 112, 24, 'g'], [86, 98, 30, 'g'], [114, 104, 22, 'r'], [142, 84, 34, 'g'], [170, 90, 20, 'r'], [198, 66, 36, 'g'], [226, 58, 22, 'g'], [254, 40, 30, 'g']]
    .map(([x, y, h, c]) => `<line x1="${x + 8}" y1="${y - 10}" x2="${x + 8}" y2="${y + h + 10}" stroke="${c === 'g' ? '#86efac' : '#fca5a5'}" stroke-width="2"/><rect x="${x}" y="${y}" width="16" height="${h}" rx="3" fill="${c === 'g' ? '#4ade80' : '#f87171'}"/>`).join('');
  const grid = [40, 80, 120, 160].map((y) => `<line x1="0" y1="${y}" x2="320" y2="${y}" stroke="#fff" stroke-opacity=".07"/>`).join('');
  fs.writeFileSync(`${ROOT}/market-day/client/cover.svg`, svg(
    `<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0d9488"/><stop offset="1" stop-color="#064e3b"/></linearGradient>`,
    `<rect width="320" height="180" fill="url(#bg)"/>${grid}${candles}
    <polyline points="20,140 70,126 110,118 150,96 200,80 240,62 290,32" fill="none" stroke="#fde047" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
    <polygon points="300,22 280,28 294,42" fill="#fde047"/>
    <g transform="translate(250 130)"><circle r="30" fill="#b45309"/><circle r="26" fill="#fbbf24"/><circle r="19" fill="none" stroke="#b45309" stroke-width="3"/><text y="9" text-anchor="middle" font-family="Georgia,serif" font-weight="700" font-size="26" fill="#92400e">$</text></g>
    ${die(26, 118, 48, 5, -14)}`));
}

// Perudo: a lifted leather cup, dice on the felt, and a "Dudo!" call
{
  fs.writeFileSync(`${ROOT}/perudo/client/cover.svg`, svg(
    `<radialGradient id="bg" cx=".35" cy=".4" r=".9"><stop offset="0" stop-color="#dc2626"/><stop offset="1" stop-color="#3b0764"/></radialGradient>
     <linearGradient id="cup" x1="0" x2="1"><stop offset="0" stop-color="#92400e"/><stop offset=".5" stop-color="#b45309"/><stop offset="1" stop-color="#78350f"/></linearGradient>`,
    `<rect width="320" height="180" fill="url(#bg)"/>
    <ellipse cx="120" cy="160" rx="100" ry="16" fill="#000" opacity=".25"/>
    <g transform="rotate(-18 110 70)"><path d="M70 20 H150 L166 110 H54 Z" fill="url(#cup)"/><path d="M60 78 H160" stroke="#fde68a" stroke-width="5" opacity=".7"/><path d="M64 92 H162" stroke="#fde68a" stroke-width="3" opacity=".5"/><ellipse cx="110" cy="110" rx="56" ry="10" fill="#451a03"/></g>
    ${die(70, 118, 40, 6, 10)}${die(112, 126, 36, 1, -8)}${die(150, 116, 40, 3, 18)}
    <g transform="translate(204 20)"><path d="M0 18 Q0 0 18 0 H92 Q110 0 110 18 V48 Q110 66 92 66 H40 L18 84 L24 66 H18 Q0 66 0 48 Z" fill="#fff"/><text x="55" y="44" text-anchor="middle" font-family="ui-rounded,system-ui,sans-serif" font-weight="900" font-size="26" fill="#b91c1c">Dudo!</text></g>
    ${die(236, 110, 46, 4, -12)}`));
}

// Shut The Box: wooden box, tiles 1-9 with some shut, two dice making seven
{
  const shut = new Set([2, 5, 6, 9]);
  const tiles = [...Array(9)].map((_, i) => {
    const n = i + 1, x = 22 + i * 31;
    return shut.has(n)
      ? `<rect x="${x}" y="52" width="27" height="14" rx="3" fill="#78350f"/><rect x="${x}" y="52" width="27" height="5" rx="2" fill="#000" opacity=".25"/>`
      : `<rect x="${x}" y="18" width="27" height="48" rx="4" fill="#fef3c7"/><rect x="${x}" y="58" width="27" height="8" rx="3" fill="#d6b07a"/><text x="${x + 13.5}" y="48" text-anchor="middle" font-family="Georgia,serif" font-weight="700" font-size="22" fill="#7c2d12">${n}</text>`;
  }).join('');
  fs.writeFileSync(`${ROOT}/shut-the-box/client/cover.svg`, svg(
    `<linearGradient id="wood" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#c2410c"/><stop offset="1" stop-color="#7c2d12"/></linearGradient>
     <radialGradient id="felt" cx=".5" cy=".4" r=".8"><stop offset="0" stop-color="#16a34a"/><stop offset="1" stop-color="#14532d"/></radialGradient>`,
    `<rect width="320" height="180" fill="url(#wood)"/>
    <g stroke="#000" stroke-opacity=".12" fill="none"><path d="M0 8 Q160 14 320 6"/><path d="M0 174 Q160 168 320 176"/></g>
    <rect x="12" y="10" width="296" height="64" rx="8" fill="#9a3412"/>${tiles}
    <rect x="12" y="80" width="296" height="90" rx="10" fill="url(#felt)"/>
    ${die(108, 94, 56, 3, -12)}${die(170, 98, 56, 4, 16)}`));
}

// Yacht: five of a kind riding the waves
{
  fs.writeFileSync(`${ROOT}/yacht/client/cover.svg`, svg(
    `<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#38bdf8"/><stop offset=".55" stop-color="#7dd3fc"/><stop offset=".56" stop-color="#2563eb"/><stop offset="1" stop-color="#1e3a8a"/></linearGradient>`,
    `<rect width="320" height="180" fill="url(#sky)"/>
    <circle cx="270" cy="34" r="20" fill="#fde047"/><circle cx="270" cy="34" r="28" fill="#fde047" opacity=".25"/>
    <g transform="translate(70 30)"><path d="M30 0 V62 H0 Z" fill="#fff"/><path d="M34 8 V62 H60 Z" fill="#fca5a5"/><line x1="32" y1="0" x2="32" y2="66" stroke="#334155" stroke-width="3"/><path d="M-6 66 H70 L58 80 H6 Z" fill="#b91c1c"/></g>
    <path d="M0 112 Q20 104 40 112 T80 112 T120 112 T160 112 T200 112 T240 112 T280 112 T320 112 V180 H0 Z" fill="#1d4ed8" opacity=".7"/>
    ${[0, 1, 2, 3, 4].map((i) => die(24 + i * 56, 116 + (i % 2 ? -6 : 4), 48, 6, [-10, 6, -4, 12, -8][i])).join('')}
    <path d="M0 164 Q20 156 40 164 T80 164 T120 164 T160 164 T200 164 T240 164 T280 164 T320 164 V180 H0 Z" fill="#93c5fd" opacity=".55"/>`));
}
// Word Spy: everyone's card says the same word, except one, with a spy peeking over the top
{
  const card = (x, rot, text, spy) => `<g transform="translate(${x} 96) rotate(${rot})"><rect x="-34" y="-46" width="68" height="92" rx="9" fill="#000" opacity=".3" transform="translate(4 6)"/>` +
    `<rect x="-34" y="-46" width="68" height="92" rx="9" fill="${spy ? '#fee2e2' : '#f5f3ff'}" stroke="${spy ? '#dc2626' : '#a78bfa'}" stroke-width="3"/>` +
    `<text y="${spy ? 12 : 6}" text-anchor="middle" font-family="ui-rounded,system-ui,sans-serif" font-weight="900" font-size="${spy ? 34 : 17}" fill="${spy ? '#dc2626' : '#5b21b6'}">${text}</text></g>`;
  fs.writeFileSync(`${ROOT}/word-spy/client/cover.svg`, svg(
    `<radialGradient id="bg" cx=".5" cy=".3" r=".9"><stop offset="0" stop-color="#7c3aed"/><stop offset="1" stop-color="#1e1b4b"/></radialGradient>`,
    `<rect width="320" height="180" fill="url(#bg)"/>
    <g fill="#fff" opacity=".5"><circle cx="30" cy="24" r="1.5"/><circle cx="292" cy="150" r="1.5"/><circle cx="60" cy="160" r="1"/><circle cx="250" cy="20" r="1"/></g>
    <ellipse cx="160" cy="166" rx="130" ry="10" fill="#000" opacity=".25"/>
    ${card(64, -16, 'MOON')}${card(124, -5, 'MOON')}${card(256, 16, 'MOON')}${card(196, 6, '?', true)}
    <g transform="translate(196 34)">
      <ellipse cx="0" cy="-2" rx="44" ry="8" fill="#111827"/>
      <path d="M-26 -4 Q-26 -30 0 -30 Q26 -30 26 -4 Z" fill="#1f2937"/><rect x="-26" y="-12" width="52" height="7" fill="#7c3aed"/>
      <rect x="-30" y="4" width="26" height="13" rx="6" fill="#111827"/><rect x="4" y="4" width="26" height="13" rx="6" fill="#111827"/>
      <rect x="-5" y="8" width="10" height="3" fill="#111827"/>
      <rect x="-25" y="6" width="8" height="3" rx="1.5" fill="#fff" opacity=".5"/><rect x="9" y="6" width="8" height="3" rx="1.5" fill="#fff" opacity=".5"/>
    </g>`));
}
// Goofspiel: a diamond prize card on the felt, with bids coming in face down and one turned up
{
  const face = (x, y, rot, r, color, suit, w = 58) => `<g transform="translate(${x} ${y}) rotate(${rot})"><rect x="${-w / 2 + 3}" y="${-w * 0.7 + 5}" width="${w}" height="${w * 1.4}" rx="7" fill="#000" opacity=".3"/>` +
    `<rect x="${-w / 2}" y="${-w * 0.7}" width="${w}" height="${w * 1.4}" rx="7" fill="#fdfdfb" stroke="${color}" stroke-width="3"/>` +
    `<text x="${-w / 2 + 7}" y="${-w * 0.7 + 17}" font-family="Georgia,serif" font-weight="700" font-size="15" fill="${color}">${r}</text>` +
    `<text y="${w * 0.2}" text-anchor="middle" font-family="Georgia,serif" font-size="${w * 0.62}" fill="${color}">${suit}</text></g>`;
  const back = (x, y, rot, color) => `<g transform="translate(${x} ${y}) rotate(${rot})"><rect x="-26" y="-36" width="52" height="73" rx="6" fill="#000" opacity=".3"/>` +
    `<rect x="-29" y="-40" width="52" height="73" rx="6" fill="${color}" stroke="#fff" stroke-width="3"/><rect x="-23" y="-34" width="40" height="61" rx="3" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="2" stroke-dasharray="4 3"/></g>`;
  fs.writeFileSync(`${ROOT}/goofspiel/client/cover.svg`, svg(
    `<radialGradient id="felt" cx=".5" cy=".4" r=".8"><stop offset="0" stop-color="#22a04f"/><stop offset="1" stop-color="#0d3d20"/></radialGradient>`,
    `<rect width="320" height="180" fill="url(#felt)"/>
    <rect x="4" y="4" width="312" height="172" rx="10" fill="none" stroke="#4a2f17" stroke-width="8"/>
    ${face(160, 66, 0, 'K', '#dc2626', '♦', 64)}
    <path d="M160 18 l4 8 8 1 -6 6 2 8 -8 -4 -8 4 2 -8 -6 -6 8 -1z" fill="#fde047" transform="translate(52 6) scale(.8)"/>
    ${back(58, 132, -14, '#3b82f6')}${back(106, 140, -5, '#ec4899')}${face(214, 136, 6, 'Q', '#7c3aed', '♠', 52)}${back(262, 130, 15, '#eab308')}`));
}
// Takeover: a city grid at night, two lit-up companies about to meet at a glowing tile
{
  const pink = new Set(['1,1', '2,1', '3,1', '1,2', '2,2', '2,3', '3,2']);
  const blue = new Set(['5,1', '6,1', '7,1', '5,2', '6,2', '7,2', '8,2', '6,3', '7,3', '6,4', '7,4', '8,4', '8,3']);
  const yellow = new Set(['1,5', '2,5', '3,5', '2,4']);
  const loose = new Set(['4,4', '9,5', '5,5', '0,3']);
  const tiles = [];
  for (let r = 0; r < 6; r++) {
    for (let c = 0; c < 11; c++) {
      const k = `${c},${r}`;
      const x = 14 + c * 27, y = 12 + r * 27;
      const fill = pink.has(k) ? '#ec4899' : blue.has(k) ? '#0ea5e9' : yellow.has(k) ? '#eab308' : loose.has(k) ? '#b8c0ce' : null;
      if (k === '4,2') tiles.push(`<rect x="${x - 4}" y="${y - 4}" width="31" height="31" rx="7" fill="none" stroke="#fff" stroke-width="3"/><rect x="${x}" y="${y}" width="23" height="23" rx="4" fill="#fde047"/>`);
      else if (fill) tiles.push(`<rect x="${x}" y="${y + 2}" width="23" height="23" rx="4" fill="#000" opacity=".35"/><rect x="${x}" y="${y}" width="23" height="23" rx="4" fill="${fill}"/><rect x="${x}" y="${y}" width="23" height="8" rx="4" fill="#fff" opacity=".25"/>`);
      else tiles.push(`<rect x="${x + .5}" y="${y + .5}" width="22" height="22" rx="4" fill="none" stroke="#2a3652" stroke-dasharray="3 2"/>`);
    }
  }
  fs.writeFileSync(`${ROOT}/takeover/client/cover.svg`, svg(
    `<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#134e4a"/><stop offset="1" stop-color="#0a0f1c"/></linearGradient>`,
    `<rect width="320" height="180" fill="url(#bg)"/>${tiles.join('')}
    <g transform="translate(150 69)" fill="#fde047"><path d="M-14 0 h-8 l4 -4 M-14 0 h-8 l4 4" stroke="#fde047" stroke-width="2.5" fill="none" stroke-linecap="round"/></g>`));
}
// Breakaway: a rising stack of coins and a paper-plane payslip flying off the loop toward a sunny island
{
  const stacks = [[40, 3], [78, 5], [116, 7], [154, 10]].map(([x, n]) =>
    Array.from({ length: n }, (_, i) => `<ellipse cx="${x}" cy="${160 - i * 9}" rx="16" ry="5" fill="#b45309"/><ellipse cx="${x}" cy="${157 - i * 9}" rx="16" ry="5" fill="#fbbf24"/>`).join('')).join('');
  fs.writeFileSync(`${ROOT}/breakaway/client/cover.svg`, svg(
    `<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#16a34a"/><stop offset="1" stop-color="#052e16"/></linearGradient>
     <linearGradient id="sea" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#38bdf8"/><stop offset="1" stop-color="#0369a1"/></linearGradient>`,
    `<rect width="320" height="180" fill="url(#bg)"/>
    <circle cx="160" cy="92" r="62" fill="none" stroke="#bbf7d0" stroke-opacity=".25" stroke-width="10" stroke-dasharray="14 6"/>
    ${stacks}
    <g transform="translate(250 110)"><circle r="34" fill="#fde047" opacity=".9" cy="-40"/><ellipse rx="62" ry="22" cy="34" fill="url(#sea)"/>
      <ellipse rx="34" ry="11" cy="22" fill="#fde68a"/><path d="M4 22 Q0 -4 10 -22" stroke="#78350f" stroke-width="4" fill="none"/>
      <path d="M10 -22 q-22 -4 -30 8 M10 -22 q20 -8 30 4 M10 -22 q-6 -16 -20 -18 M10 -22 q14 -14 26 -10" stroke="#16a34a" stroke-width="6" fill="none" stroke-linecap="round"/></g>
    <path d="M150 70 Q190 30 225 40" stroke="#fff" stroke-opacity=".6" stroke-width="2.5" stroke-dasharray="5 5" fill="none"/>
    <path d="M150 74 L182 60 L160 84 Z M182 60 L166 70 L168 82" fill="#fff" stroke="#e5e7eb" stroke-linejoin="round"/>`));
}
console.log('ok');
