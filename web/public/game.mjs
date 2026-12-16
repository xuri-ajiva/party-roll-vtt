// Spielregeln und Geometrie. Wird vom Server und von der Seite benutzt.
// Einheit: 1 Rasterfeld. Alle Positionen passen zu img/tisch_N.svg.
export const STATS = ['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA'];
export const ORDER = ['STR', 'CHA', 'DEX', 'WIS', 'CON', 'INT'];
export const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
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
// Ab 7 Spielern sind die Spielerkarten schmaler, damit alle in eine Reihe passen
export const playerWidth = n => (n > 6 ? 2 : 3);
export const playerPos = (n, i) => ({ x: 2 + playerWidth(n) * i, y: 15 });
export const stepPos = s => (s < 6 ? { x: 3 + 3 * s, y: 9 } : { x: 3 + 3 * (11 - s), y: 12 });
export const turnPos = (n, i) => ({ x: playerPos(n, i).x + (playerWidth(n) - 1) / 2, y: 14 });

// Ruheposition eines Teils: Würfel-ID, 'c:STR', 'p:A', 'm:step' oder 'm:turn'. Unbekannte Teile ergeben null.
export function homePos(g, key) {
  if (key === 'm:step') return stepPos(g.step);
  if (key === 'm:turn') return turnPos(g.n, g.turn);
  const [kind, name] = key.split(':'), list = kind === 'c' ? g.order : g.players;
  if (name !== undefined) return list.includes(name) ? (kind === 'c' ? cardPos(list.indexOf(name)) : playerPos(g.n, list.indexOf(name))) : null;
  const d = g.pieces.find(e => e.id === key);
  return d ? piecePos(g.n, d) : null;
}
// Geister heben nur eine Kopie an. Etwa eine Bogenlänge weit folgt sie frei, danach hält ein Gummiband sie fest.
const GHOST_FREE = 10;
export const GHOST_RANGE = 12;
export function tether(home, x, y) {
  const dx = x - home.x, dy = y - home.y, far = Math.hypot(dx, dy), give = GHOST_RANGE - GHOST_FREE;
  const k = far > GHOST_FREE ? (GHOST_FREE + give * (1 - Math.exp((GHOST_FREE - far) / give))) / far : 1;
  return { x: home.x + dx * k, y: home.y + dy * k };
}
// Pfeil als Vorschlag: von einem beweglichen Teil zu einem anderen Teil oder einem freien Feld auf einem Bogen
export function arrowOk(g, from, to) {
  const there = key => typeof key === 'string' && !!homePos(g, key);
  if (!there(from) || g.pieces.find(d => d.id === from)?.locked) return false;
  if (typeof to === 'string') return to !== from && there(to);
  return !!to && g.players.includes(to.p) && [0, 1, 2, 3, 4, 5].includes(to.r) && [0, 1, 2, 3].includes(to.c) && !at(g, to.p, to.r, to.c);
}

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

const newCard = () => ({ owner: null, ready: false, name: '', klasse: '', targets: Array(6).fill('10'), roll: null, swaps: [false, false] });

// Ein Tisch beginnt als Lobby. Karten heißen immer A, B, C ... ohne Lücken, info[p].owner ist das Gerät dahinter.
// Schalter des Tischs, einstellbar in der Lobby. targets: Wunschwerte eintragen,
// auto: automatisches Wählen erlauben, ghosts: Zuschauer sind als Geister zu sehen
export const RULES = { targets: true, auto: false, ghosts: true };
export const newGame = () => ({ phase: 'lobby', n: 0, rev: 0, pieces: [], order: [...ORDER], players: [], step: 0, turn: 0, done: false, info: {}, fixed: { order: true, players: true }, rules: { ...RULES } });

// Ergänzt, was älteren gespeicherten Tischen fehlt
export function upgrade(g) {
  g.phase ??= 'play';
  g.rules = { ...RULES, ...g.rules };
  g.fixed ??= { order: true, players: true };
  for (const p of g.players) g.info[p] = { ...newCard(), ready: true, ...g.info[p] };
  return g;
}
export const MIN_PLAYERS = 2;
export const canStart = g => g.phase === 'lobby' && g.players.length >= MIN_PLAYERS && g.players.every(p => g.info[p].ready);
export const seated = (g, by) => !!by && g.players.some(p => g.info[p].owner === by);
export function start(g) {
  if (!canStart(g)) return false;
  Object.assign(g, { phase: 'play', n: g.players.length, rev: g.rev + 1 });
  deal(g);
  return true;
}
function deal(g) {
  g.pieces = coins(g.n);
  Object.assign(g, { step: 0, done: false });
  g.turn = firstTurn(g);
  for (const i of Object.values(g.info)) Object.assign(i, { roll: null, rerolls: 0, swaps: [false, false] });
}
export const locKey = d => (d.p ? `${d.p}${d.r}${d.c}` : 'pool');
export const at = (g, p, r, c) => g.pieces.find(d => d.p === p && d.r === r && d.c === c);
export const waiting = g => g.players.filter(p => !g.info[p].roll).sort();
const place = g => (g.step < 6 ? g.step : 11 - g.step); // Platz 0 bis 5, Runde 2 läuft zurück
export const currentStat = g => g.order[place(g)];

// Auf Platz 2, 4 und 6 wählt der letzte Spieler zuerst, egal welcher Wert dort liegt
export const isBackward = g => place(g) % 2 === 1;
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
  return m && g.rules?.targets !== false ? +m[0] : null;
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
// Wünsche in der Lobby: Augen, die alle zusammen über die Startziffern 2 und 3 hinaus brauchen
export function wishes(g, players = g.players) {
  let need = 0, slots = 0;
  for (const p of players) for (let r = 0; r < 6; r++) {
    const want = wanted(g, p, r);
    if (want !== null) { need += Math.max(0, want - 5); slots += 2; }
  }
  return { need, slots, perDie: slots ? need / slots : 0 };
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
function rollDice(g, p, rand) {
  const info = g.info[p];
  info.roll = [0, 0, 0, 0, 0, 0];
  for (let k = 0; k < DICE_PER_PLAYER; k++) {
    const v = rand();
    info.roll[v - 1]++;
    const d = { id: `w${p}${k}${info.rerolls ? `n${info.rerolls}` : ''}`, v }; // neuer Wurf, neue Würfel
    g.pieces.push(d);
    toPool(g, d);
  }
  if (!waiting(g).length) lockWorst(g);
}
// Neu würfeln geht nur, solange noch niemand einen Würfel gewählt hat
export const canReroll = (g, p) => !!g.info[p]?.roll && !g.pieces.some(d => d.p && !d.coin);
const swap = (a, i, j) => { [a[i], a[j]] = [a[j], a[i]]; };

const card = (g, p) => (g.players.includes(p) ? g.info[p] : refuse('Unbekannter Spieler.'));
// Eine Karte ausfüllen und für sie würfeln darf ihr Spieler. Ist er offline, darf es jeder am Tisch.
export const mayEdit = (i, by, online) => i.owner === by || !online.has(i.owner);
const edit = (g, p, { by, online }) => (mayEdit(card(g, p), by, online) ? g.info[p] : refuse(`Karte ${p} füllt ihr Spieler selbst aus.`));
const own = (g, p, by) => (card(g, p).owner === by ? g.info[p] : refuse(`Karte ${p} gehört jemand anderem.`));
const text = (v, max) => (typeof v === 'string' ? v.slice(0, max) : refuse('Ungültige Eingabe.'));
const setTargets = (i, list) => { i.targets = Array.from({ length: 6 }, (_, r) => text(list?.[r], 8)); };

const ANYTIME = {
  text(g, { p, field, value }, ctx) {
    if (!['name', 'klasse'].includes(field)) refuse('Ungültige Eingabe.');
    edit(g, p, ctx)[field] = text(value, 24);
  },
  target(g, { p, r, value }, ctx) {
    if (!g.rules.targets) refuse('An diesem Tisch gibt es keine Wunschwerte.');
    edit(g, p, ctx).targets[int(r, 0, 5)] = text(value, 8);
  },
  // Verwaiste Karten lassen sich ganz übernehmen, zum Beispiel nach einem Gerätewechsel
  claim(g, { p }, { by, online }) {
    const i = card(g, p);
    if (i.owner && i.owner !== by && online.has(i.owner)) refuse('Dieser Spieler ist gerade online.');
    i.owner = by;
  },
};
const LOBBY = {
  join(g, { name, klasse, targets }, { by }) {
    if (g.players.length >= LETTERS.length) refuse('Der Tisch ist voll.');
    const i = { ...newCard(), owner: by, name: text(name, 24), klasse: text(klasse, 24) };
    setTargets(i, targets);
    const p = LETTERS[g.players.length];
    g.players.push(p);
    g.info[p] = i;
  },
  leave(g, { p }, { by, online }) {
    const { owner } = card(g, p);
    if (owner !== by && online.has(owner)) refuse('Dieser Spieler ist gerade online.');
    const rest = g.players.filter(q => q !== p).map(q => g.info[q]);
    g.players = LETTERS.slice(0, rest.length);
    g.info = Object.fromEntries(rest.map((i, k) => [LETTERS[k], i]));
  },
  ready(g, { p, value }, { by }) { own(g, p, by).ready = value === true; },
  rule(g, { what, value }) {
    if (typeof what !== 'string' || !Object.hasOwn(RULES, what) || typeof value !== 'boolean') refuse('Ungültige Eingabe.');
    g.rules[what] = value;
  },
};
const PLAY = {
  roll(g, { p }, ctx) {
    const info = edit(g, p, ctx);
    if (info.roll) refuse(`Spieler ${p} hat schon gewürfelt.`);
    rollDice(g, p, ctx.rand);
  },
  reroll(g, { p }, ctx) {
    const info = edit(g, p, ctx);
    if (!canReroll(g, p)) refuse('Neu würfeln geht nur, bevor der erste Würfel gewählt ist.');
    info.rerolls = (info.rerolls ?? 0) + 1;
    g.pieces = g.pieces.filter(d => d.coin || d.id[1] !== p);
    const rest = g.pieces.filter(d => !d.coin);
    for (const d of rest) { delete d.locked; delete d.i; } // Lücken schließen, gesperrt wird neu
    for (const d of rest) toPool(g, d);
    rollDice(g, p, ctx.rand);
  },
  // Würfel verschieben und tauschen darf jeder am Tisch überall, darauf einigt sich die Runde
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
    if (g.fixed.order) refuse('Die Reihenfolge der Werte ist gesperrt.');
    swap(g.order, int(from, 0, 5), int(to, 0, 5));
  },
  players(g, { from, to }) {
    if (g.fixed.players) refuse('Die Zugreihenfolge ist gesperrt.');
    swap(g.players, int(from, 0, g.n - 1), int(to, 0, g.n - 1));
  },
  // Schloss für die Karten einer Reihenfolge, damit niemand sie aus Versehen verschiebt
  fix(g, { what, value }) {
    if (!['order', 'players'].includes(what) || typeof value !== 'boolean') refuse('Ungültige Eingabe.');
    g.fixed[what] = value;
  },
  step(g, { to }) { g.step = int(to, 0, 11); g.turn = firstTurn(g); g.done = false; },
  turn(g, { to }) { g.turn = int(to, 0, g.n - 1); g.done = false; },
  next: advance,
  prev: back,
  swapMark(g, { p, i }) {
    const s = card(g, p).swaps;
    s[int(i, 0, 1)] = !s[i];
  },
  reset: deal,
  // Gleicher Wurf noch einmal von vorn: Startziffern an ihren Platz, alle Würfel zurück in den Pool
  recall(g) {
    const dice = g.pieces.filter(d => !d.coin).map(({ id, v }) => ({ id, v }));
    const rolls = Object.entries(g.info).map(([p, i]) => [p, i.roll, i.rerolls ?? 0]);
    deal(g);
    for (const [p, roll, rerolls] of rolls) Object.assign(g.info[p], { roll, rerolls });
    for (const d of dice) { g.pieces.push(d); toPool(g, d); }
    if (!waiting(g).length) lockWorst(g);
  },
  // Zurück in die Lobby, damit Spieler dazukommen oder gehen können
  lobby(g) {
    g.phase = 'lobby';
    g.pieces = [];
    g.players = [...g.players].sort();
    for (const i of Object.values(g.info)) Object.assign(i, { ready: false, roll: null, swaps: [false, false] });
  },
};

// by: öffentliche Kennung des Geräts, online: Set aller verbundenen Geräte, rand: würfelt 1 bis 6
export function apply(g, op, { by, online = new Set(), rand }) {
  const actions = { ...ANYTIME, ...(g.phase === 'lobby' ? LOBBY : PLAY) };
  if (!op || !Object.hasOwn(actions, op.t)) refuse('Das geht gerade nicht.');
  if (!by || (!['join', 'claim'].includes(op.t) && !seated(g, by))) refuse('Du schaust nur zu.');
  actions[op.t](g, op, { by, online, rand });
  g.rev++;
}
