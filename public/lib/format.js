// Number formatting shared by the game clients (as /lib/format.js) and the servers' game code (by relative path),
// so a log line and the screen show amounts the same way. Negatives get a real minus sign: −$1,200.

/** 12345 → "12,345" */
export const count = (n) => Math.round(n).toLocaleString('en-US');

/** 1200 → "$1,200"; −50 → "−$50". `symbol` is the currency sign ("$", "€", ...). */
export const money = (n, symbol = '$') => `${n < 0 ? '−' : ''}${symbol}${count(Math.abs(n))}`;

/** A monthly flow, always signed: 300 → "+$300", −50 → "−$50". */
export const flow = (n, symbol = '$') => `${n < 0 ? '−' : '+'}${symbol}${count(Math.abs(n))}`;
