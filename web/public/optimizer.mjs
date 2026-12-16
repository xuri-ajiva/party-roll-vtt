// Verteilt die Würfel im Pool so auf die freien Felder, dass möglichst alle Wünsche aufgehen.
// Nach dem Auswürfeln darf jeder +2 und +1 auf zwei beliebige Werte legen. Das ist hier eingerechnet:
// Ein Wunsch gilt als erfüllt, wenn er mit diesem Bonus erreicht wird.
import { STATS, at, grandTotal, total, wanted } from './game.mjs';

// Hauptwerte je Klasse, deutsch, englisch und gängige Kurzformen (ohne Umlautpunkte)
const CLASSES = Object.entries({
  STR: 'barbar barbarian barb kampfer fighter krieger warrior',
  'STR CHA': 'paladin pala',
  CHA: 'barde bard hexenmeister warlock lock zauberer sorcerer sorc',
  DEX: 'schurke rogue dieb thief assassine assassin',
  'DEX WIS': 'waldlaufer ranger jager monch monk',
  WIS: 'kleriker cleric priester priest druide druid',
  INT: 'magier wizard wiz mage artificer artificier erfinder magieschmied',
}).flatMap(([stats, names]) => names.split(' ').map(name => ({ name, stats: stats.split(' ') })));
function typos(a, b) { // Abstand zweier Wörter: Buchstaben ändern, einfügen, weglassen oder zwei Nachbarn vertauschen
  const d = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, k) => i || k));
  for (let i = 1; i <= a.length; i++) for (let k = 1; k <= b.length; k++) {
    d[i][k] = Math.min(d[i - 1][k] + 1, d[i][k - 1] + 1, d[i - 1][k - 1] + (a[i - 1] !== b[k - 1]));
    if (i > 1 && k > 1 && a[i - 1] === b[k - 2] && a[i - 2] === b[k - 1]) d[i][k] = Math.min(d[i][k], d[i - 2][k - 2] + 1);
  }
  return d[a.length][b.length];
}
// Sucht in jedem Wort die ähnlichste Klasse: erst genau, dann als Anfang ("Druidin", "Barb"), dann mit Tippfehlern
// (einer je drei Buchstaben, also "Wizzard" oder "Palladin"). Steht nichts Bekanntes da, kommt [] zurück.
export function mainStats(klasse) {
  const words = klasse.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').split(/[^a-z]+/).filter(w => w.length > 2);
  let best = { cost: Infinity, stats: [] };
  for (const w of words) for (const { name, stats } of CLASSES) {
    const near = typos(w, name), cost = !near ? 0 : name.length > 3 && w.length > 3 && (w.startsWith(name) || name.startsWith(w)) ? 0.5
      : near <= Math.floor(Math.min(w.length, name.length) / 3) && w.length > 3 ? near : Infinity;
    if (cost < best.cost) best = { cost, stats };
  }
  return best.stats;
}
const MAIN_GOAL = 18, EVERYDAY = 10;

// Je Wert: goal ist der Wunsch, main heißt "am liebsten auf 18". Hauptwerte sind die höchsten Wünsche ab 15,
// sonst die der Klasse, sonst die höchsten Wünsche ab 13. Mehr als drei gleich hohe zählen nicht als Hauptwerte.
export function aims(g, p) {
  const goals = STATS.map((s, r) => wanted(g, p, r) ?? EVERYDAY), top = Math.max(...goals);
  const known = mainStats(g.info[p].klasse), highest = goals.filter(v => v === top).length <= 3;
  const main = highest && (top >= 15 || (top >= 13 && !known.length)) ? goals.map(v => v === top) : STATS.map(s => known.includes(s));
  return goals.map((goal, r) => ({ goal, main: main[r] }));
}
// Nutzen eines fertigen Werts x. Große Lücken tun überproportional weh, darüber hinaus zählt nur
// der Modifikator, und der umso mehr, je höher der Wunsch war.
const worth = ({ goal, main }, x) => -2 * Math.max(0, goal - x) ** 2 - (main ? 1.5 * Math.max(0, MAIN_GOAL - x) ** 2 : 0)
  + (Math.min(goal, 20) / 10) * Math.floor((Math.min(x, MAIN_GOAL) - 10) / 2);

// Bester Platz für +2 und +1 zu den sechs Summen
export function bestBonus(aim, sums) {
  const base = sums.map((x, r) => worth(aim[r], x)), two = base.map((b, r) => worth(aim[r], sums[r] + 2) - b), one = base.map((b, r) => worth(aim[r], sums[r] + 1) - b);
  let best = { gain: -Infinity };
  for (let i = 0; i < 6; i++) for (let k = 0; k < 6; k++) if (i !== k && two[i] + one[k] > best.gain) best = { gain: two[i] + one[k], two: i, one: k };
  return { ...best, score: base.reduce((a, b) => a + b, 0) + best.gain };
}
// Bonus für einen fertigen Bogen als Liste wie [0, 2, 0, 1, 0, 0], sonst null
export function bonusFor(g, p) {
  const t = STATS.map((s, r) => total(g, p, r));
  if (t.some(x => !x.full)) return null;
  const { two, one } = bestBonus(aims(g, p), t.map(x => x.sum));
  return STATS.map((s, r) => (r === two ? 2 : r === one ? 1 : 0));
}

// Ergibt [{ p, r, c, v }] für alle freien Felder. Zufällige Tausche mit langsam sinkender Temperatur:
// anfangs sind auch schlechtere Verteilungen erlaubt, am Ende nur noch Verbesserungen.
export function plan(g, rand = Math.random) {
  const free = g.players.flatMap(p => STATS.flatMap((s, r) => [2, 3, 0, 1].filter(c => !at(g, p, r, c)).map(c => ({ p, r, c }))));
  const dice = g.pieces.filter(d => !d.p && !d.locked).map(d => d.v).sort((a, b) => b - a);
  const slots = free.slice(0, dice.length);
  if (!slots.length) return [];
  const aim = {}, sums = {}, all = {}, score = {};
  for (const p of g.players) { aim[p] = aims(g, p); sums[p] = STATS.map((s, r) => total(g, p, r).sum); all[p] = grandTotal(g, p); }
  const v = slots.map((s, i) => dice[i]);
  slots.forEach((s, i) => { sums[s.p][s.r] += v[i]; all[s.p] += v[i]; });
  // Das Quadrat der Gesamtsumme bremst, dass einer alle guten Würfel bekommt
  const rate = p => bestBonus(aim[p], sums[p]).score - 0.05 * all[p] ** 2;
  for (const p of g.players) score[p] = rate(p);
  const put = (i, value) => { const { p, r } = slots[i]; sums[p][r] += value - v[i]; all[p] += value - v[i]; v[i] = value; };
  const steps = 600 * slots.length;
  let now = g.players.reduce((a, p) => a + score[p], 0), best = now, keep = [...v];
  for (let n = 0; n < steps; n++) {
    const i = Math.floor(rand() * slots.length), k = Math.floor(rand() * slots.length), a = slots[i], b = slots[k], vi = v[i], vk = v[k];
    if (vi === vk || (a.p === b.p && a.r === b.r)) continue;
    put(i, vk); put(k, vi);
    const sa = rate(a.p), sb = a.p === b.p ? sa : rate(b.p);
    const diff = sa - score[a.p] + (a.p === b.p ? 0 : sb - score[b.p]), heat = 12 * (1 - n / steps) ** 2;
    if (diff >= 0 || rand() < Math.exp(diff / (heat + 1e-9))) {
      score[a.p] = sa; score[b.p] = sb; now += diff;
      if (now > best + 1e-9) { best = now; keep = [...v]; }
    } else { put(i, vi); put(k, vk); }
  }
  // Innerhalb eines Werts kommt der bessere Würfel zuerst
  const pairs = Map.groupBy(slots.map((s, i) => ({ ...s, v: keep[i] })), s => s.p + s.r);
  for (const row of pairs.values()) { const high = row.map(s => s.v).sort((x, y) => y - x); row.forEach((s, i) => { s.v = high[i]; }); }
  return Object.assign([...pairs.values()].flat(), { score: best });
}
