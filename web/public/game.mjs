// Spielregeln und Geometrie. Wird vom Server und von der Seite benutzt.
// Einheit: 1 Rasterfeld. Alle Positionen passen zu img/tisch_N.svg.
export const STATS = ['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA'];
export const ORDER = ['STR', 'CHA', 'DEX', 'WIS', 'CON', 'INT'];
export const BACKWARD = ['CHA', 'WIS', 'INT']; // hier wählt der letzte Spieler zuerst
export const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
export const DICE_PER_PLAYER = 13;

// ---------- Geometrie ----------
export const tableSize = n => ({ w: 22 + Math.ceil(n / 2) * 9, h: 23 });
export const sheetPos = (n, p) => {
  const i = LETTERS.indexOf(p), cols = Math.ceil(n / 2);
  return { x: 22 + (i % cols) * 9, y: 1 + Math.floor(i / cols) * 11 };
};
export const slotPos = (n, p, r, c) => {
  const s = sheetPos(n, p);
  return { x: s.x + 2 + c, y: s.y + 2 + r };
};
export const piecePos = (n, d) => {
  if (d.p) return slotPos(n, d.p, d.r, d.c);
  // 15 liegen nebeneinander, alle weiteren stapeln sich nach oben versetzt, von der untersten Reihe an
  const layer = Math.floor(d.i / 15), i = d.i % 15, row = Math.floor(i / 3);
  return { x: 2 + 3 * (d.v - 1) + (i % 3), y: 3 + (layer ? 4 - row : row) - layer * 0.09 };
};
export const cardPos = i => ({ x: 2 + 3 * i, y: 10 });
export const playerPos = i => ({ x: 2 + 3 * i, y: 15 });
export const stepPos = s => (s < 6 ? { x: 3 + 3 * s, y: 9 } : { x: 3 + 3 * (11 - s), y: 12 });
export const turnPos = i => ({ x: 3 + 3 * i, y: 14 });

// Welches Ziel liegt unter dem Punkt? 'pool', {p, r, c} oder null
export function hit(n, x, y) {
  if (x >= 2 && x < 20 && y >= 2 && y < 8) return 'pool';
  for (const p of LETTERS.slice(0, n)) {
    const s = slotPos(n, p, 0, 0), c = Math.floor(x - s.x), r = Math.floor(y - s.y);
    if (c >= 0 && c < 4 && r >= 0 && r < 6) return { p, r, c };
  }
  return null;
}

// ---------- Zustand ----------
const coins = n => LETTERS.slice(0, n).flatMap(p => STATS.flatMap((s, r) =>
  [2, 3].map((v, c) => ({ id: `s${p}${r}${c}`, v, coin: true, p, r, c }))));

const startTargets = () => Array(6).fill('10');
// Ergänzt, was älteren gespeicherten Tischen fehlt
export function upgrade(g) {
  for (const i of Object.values(g.info)) i.targets ??= startTargets();
  return g;
}
export function newGame(n) {
  const ps = LETTERS.slice(0, n);
  return {
    n, rev: 0, pieces: coins(n), order: [...ORDER], players: ps, step: 0, turn: 0, done: false,
    info: Object.fromEntries(ps.map(p => [p, { name: '', klasse: '', targets: startTargets(), roll: null, swaps: [false, false] }])),
  };
}
export const locKey = d => (d.p ? `${d.p}${d.r}${d.c}` : 'pool');
export const at = (g, p, r, c) => g.pieces.find(d => d.p === p && d.r === r && d.c === c);
export const waiting = g => g.players.filter(p => !g.info[p].roll).sort();
export const currentStat = g => g.order[g.step < 6 ? g.step : 11 - g.step];

export const isBackward = g => BACKWARD.includes(currentStat(g));
const firstTurn = g => (isBackward(g) ? g.n - 1 : 0);
const lastTurn = g => g.n - 1 - firstTurn(g);

// Feld, das gerade gefüllt werden soll, oder null
export function target(g) {
  if (g.done || waiting(g).length) return null;
  const p = g.players[g.turn], r = STATS.indexOf(currentStat(g));
  const c = (g.step < 6 ? [2, 3] : [3, 2]).find(c => !at(g, p, r, c));
  return c === undefined ? null : { p, r, c }; // Zeile schon voll: mit "Weiter" überspringen
}
export function total(g, p, r) {
  const row = g.pieces.filter(d => d.p === p && d.r === r);
  return { sum: row.reduce((a, d) => a + d.v, 0), full: row.length === 4 };
}

// ---------- Statistik ----------
const dists = [[1]]; // dists[k][s]: Wahrscheinlichkeit, mit k Würfeln die Summe s zu würfeln
function dist(k) {
  while (dists.length <= k) {
    const prev = dists.at(-1), next = Array(prev.length + 6).fill(0);
    prev.forEach((w, s) => { for (let v = 1; v <= 6; v++) next[s + v] += w / 6; });
    dists.push(next);
  }
  return dists[k];
}
// Glück in Prozent: so viele zufällige Würfe wären schlechter (Gleichstand zählt halb), 50 = Durchschnitt
export function luck(rolls) {
  const counts = [0, 1, 2, 3, 4, 5].map(i => rolls.reduce((a, r) => a + r[i], 0));
  const dice = counts.reduce((a, c) => a + c, 0), sum = counts.reduce((a, c, i) => a + c * (i + 1), 0);
  if (!dice) return null;
  const d = dist(dice);
  let p = d[sum] / 2;
  for (let s = 0; s < sum; s++) p += d[s];
  return { dice, sum, avg: sum / dice, pct: Math.round(p * 100) };
}
export const grandTotal = (g, p) => g.pieces.reduce((a, d) => a + (d.p === p ? d.v : 0), 0);

// ---------- Ziele ----------
// Das Feld ist frei beschreibbar ("14", "min 12", "egal"). Die erste Zahl darin zählt als Ziel.
export const wanted = (g, p, r) => {
  const m = g.info[p].targets[r].match(/\d+/);
  return m ? +m[0] : null;
};
// Vergleich für einen Wert: state 'open' (noch Felder frei), 'hard' (frei, aber nicht mehr genau erreichbar),
// 'low', 'ok' oder 'high'; diff: was noch fehlt bzw. wie weit die Summe daneben liegt
export function compare(g, p, r) {
  const want = wanted(g, p, r);
  if (want === null) return null;
  const row = g.pieces.filter(d => d.p === p && d.r === r), free = 4 - row.length;
  const diff = want - row.reduce((a, d) => a + d.v, 0);
  if (free) return { want, free, diff, state: diff >= free && diff <= 6 * free ? 'open' : 'hard' };
  return { want, free, diff, state: diff > 0 ? 'low' : diff < 0 ? 'high' : 'ok' };
}
// Was alle zusammen noch aus dem Pool brauchen, gegen die besten Würfel, die dafür da sind
export function demand(g) {
  let need = 0, slots = 0, open = 0;
  for (const p of g.players) for (let r = 0; r < 6; r++) {
    const c = compare(g, p, r);
    if (!c) open += total(g, p, r).full ? 0 : 1;
    else if (c.free && c.diff > 0) { need += c.diff; slots += c.free; }
  }
  if (!slots) return null;
  const best = g.pieces.filter(d => !d.p && !d.locked).map(d => d.v).sort((a, b) => b - a).slice(0, slots);
  return { need, slots, open, have: waiting(g).length ? null : best.reduce((a, v) => a + v, 0) };
}

// ---------- Aktionen ----------
class Refused extends Error {}
export { Refused };
const refuse = msg => { throw new Refused(msg); };
const int = (v, lo, hi) => (Number.isInteger(v) && v >= lo && v <= hi ? v : refuse('Ungültige Eingabe.'));

function toPool(g, d) {
  delete d.p; delete d.r; delete d.c; delete d.i;
  const used = new Set(g.pieces.filter(e => !e.p && e.v === d.v && e !== d).map(e => e.i));
  let i = 0;
  while (used.has(i)) i++;
  d.i = i;
}
const toSlot = (d, p, r, c) => { delete d.i; Object.assign(d, { p, r, c }); };

function advance(g) {
  if (g.done) return;
  if (g.turn !== lastTurn(g)) g.turn += isBackward(g) ? -1 : 1;
  else if (g.step < 11) { g.step++; g.turn = firstTurn(g); }
  else g.done = true;
}
function back(g) {
  if (g.done) g.done = false;
  else if (g.turn !== firstTurn(g)) g.turn -= isBackward(g) ? -1 : 1;
  else if (g.step > 0) { g.step--; g.turn = lastTurn(g); }
}
// Die schlechtesten Würfel, einer pro Spieler, sind aus dem Spiel.
// Bei Gleichstand die untersten im Pool, damit kein gesperrter Würfel auf einem Stapel liegt.
function lockWorst(g) {
  const worst = g.pieces.filter(d => !d.p).sort((a, b) => a.v - b.v || a.i - b.i).slice(0, g.n);
  for (const d of worst) d.locked = true;
}
const swap = (a, i, j) => { [a[i], a[j]] = [a[j], a[i]]; };

const ACTIONS = {
  roll(g, { p }, rand) {
    const info = g.players.includes(p) ? g.info[p] : refuse('Unbekannter Spieler.');
    if (info.roll) refuse(`Spieler ${p} hat schon gewürfelt.`);
    info.roll = [0, 0, 0, 0, 0, 0];
    for (let k = 0; k < DICE_PER_PLAYER; k++) {
      const v = rand();
      info.roll[v - 1]++;
      const d = { id: `w${p}${k}`, v };
      g.pieces.push(d);
      toPool(g, d);
    }
    if (!waiting(g).length) lockWorst(g);
  },
  move(g, { id, from, to }) {
    const d = g.pieces.find(e => e.id === id) ?? refuse('Dieser Würfel ist nicht mehr da.');
    if (d.locked) refuse('Dieser Würfel ist gesperrt.');
    if (locKey(d) !== from) refuse('Der Würfel wurde gerade schon bewegt.');
    if (to === 'pool') {
      if (d.coin) refuse('Startziffern bleiben auf den Bögen.');
      if (d.p) toPool(g, d);
      return;
    }
    const p = g.players.includes(to?.p) ? to.p : refuse('Unbekannter Spieler.');
    const r = int(to.r, 0, 5), c = int(to.c, 0, 3), other = at(g, p, r, c), t = target(g);
    if (other === d) return;
    if (!other) {
      const pick = !d.p && t && t.p === p && t.r === r && c >= 2;
      toSlot(d, p, r, c);
      if (pick) advance(g);
    } else if (d.p) {
      toSlot(other, d.p, d.r, d.c);
      toSlot(d, p, r, c);
    } else {
      if (other.coin) refuse('Startziffern lassen sich nur gegen Ziffern auf Bögen tauschen.');
      toPool(g, other);
      toSlot(d, p, r, c);
    }
  },
  order(g, { from, to }) {
    const fresh = g.turn === firstTurn(g);
    swap(g.order, int(from, 0, 5), int(to, 0, 5));
    if (fresh) g.turn = firstTurn(g);
  },
  players(g, { from, to }) { swap(g.players, int(from, 0, g.n - 1), int(to, 0, g.n - 1)); },
  step(g, { to }) { g.step = int(to, 0, 11); g.turn = firstTurn(g); g.done = false; },
  turn(g, { to }) { g.turn = int(to, 0, g.n - 1); g.done = false; },
  next: advance,
  prev: back,
  swapMark(g, { p, i }) {
    const s = (g.players.includes(p) ? g.info[p] : refuse('Unbekannter Spieler.')).swaps;
    s[int(i, 0, 1)] = !s[i];
  },
  text(g, { p, field, value }) {
    if (!g.players.includes(p) || !['name', 'klasse'].includes(field) || typeof value !== 'string') refuse('Ungültige Eingabe.');
    g.info[p][field] = value.slice(0, 24);
  },
  target(g, { p, r, value }) {
    if (!g.players.includes(p) || typeof value !== 'string') refuse('Ungültige Eingabe.');
    g.info[p].targets[int(r, 0, 5)] = value.slice(0, 8);
  },
  reset(g) {
    g.pieces = coins(g.n);
    Object.assign(g, { step: 0, done: false });
    g.turn = firstTurn(g);
    for (const i of Object.values(g.info)) Object.assign(i, { roll: null, swaps: [false, false] });
  },
};

export function apply(g, op, rand) {
  if (!op || !Object.hasOwn(ACTIONS, op.t)) refuse('Unbekannte Aktion.');
  ACTIONS[op.t](g, op, rand);
  g.rev++;
}
