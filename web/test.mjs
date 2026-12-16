// node --test test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { apply, newGame, target, total, at, locKey, piecePos, hit, waiting, luck, compare, demand, upgrade, STATS, Refused } from './public/game.mjs';

const seq = vals => { let i = 0; return () => vals[i++ % vals.length]; };
const rolled = (n, rand = seq([1, 2, 3, 4, 5, 6])) => {
  const g = newGame(n);
  for (const p of g.players) apply(g, { t: 'roll', p }, rand);
  return g;
};
const move = (g, d, to) => apply(g, { t: 'move', id: d.id, from: locKey(d), to });
const pool = g => g.pieces.filter(d => !d.p && !d.locked);
const locked = g => g.pieces.filter(d => d.locked);

for (const n of [3, 4, 5, 6]) test(`volle Partie mit ${n} Spielern`, () => {
  const g = rolled(n, () => 1 + Math.floor(Math.random() * 6)), seen = [];
  assert.equal(pool(g).length, 12 * n);
  assert.equal(locked(g).length, n);
  assert.ok(Math.max(...locked(g).map(d => d.v)) <= Math.min(...pool(g).map(d => d.v)), 'gesperrt sind die schlechtesten');
  while (!g.done) {
    const t = target(g);
    if (seen.at(-1)?.step !== g.step) seen.push({ step: g.step, s: STATS[t.r], who: '' });
    seen.at(-1).who += t.p;
    move(g, pool(g)[0], t);
  }
  const order = ['STR', 'CHA', 'DEX', 'WIS', 'CON', 'INT'];
  assert.deepEqual(seen.map(e => e.s), [...order, ...order.toReversed()]);
  const fwd = g.players.join(''), bwd = g.players.toReversed().join('');
  for (const e of seen) assert.equal(e.who, ['CHA', 'WIS', 'INT'].includes(e.s) ? bwd : fwd, e.s);
  assert.equal(pool(g).length, 0, 'nur gesperrte Würfel bleiben übrig');
  for (const p of g.players) for (let r = 0; r < 6; r++) assert.ok(total(g, p, r).full);
  for (let i = 0; i < 12 * n; i++) apply(g, { t: 'prev' });
  assert.deepEqual([g.done, g.step, g.turn], [false, 0, 0], 'Zurück läuft genau den gleichen Weg');
  apply(g, { t: 'reset' });
  assert.equal(g.pieces.length, 12 * n);
  assert.equal(waiting(g).length, n);
});

test('Tauschen auf und zwischen Bögen', () => {
  const g = rolled(3);
  move(g, pool(g).find(d => d.v === 6), { p: 'B', r: 0, c: 2 });
  move(g, at(g, 'A', 0, 0), { p: 'B', r: 0, c: 2 });
  assert.equal(at(g, 'A', 0, 0).v, 6);
  assert.equal(at(g, 'B', 0, 2).v, 2);
  assert.equal(total(g, 'A', 0).sum, 9);
});

test('Glück: Durchschnitt, Extreme und Gegenprobe', () => {
  assert.equal(luck([]), null);
  assert.deepEqual(luck([[1, 0, 0, 0, 0, 1]]), { dice: 2, sum: 7, avg: 3.5, pct: 50 });
  assert.equal(luck([[0, 0, 0, 0, 0, 13]]).pct, 100);
  assert.equal(luck([[13, 0, 0, 0, 0, 0]]).pct, 0);
  assert.equal(luck([[0, 0, 0, 0, 0, 1]]).pct, 92); // 5/6 schlechter + halber Gleichstand
});

test('Ziele: Hinweis je Wert und Bedarf gegen Pool', () => {
  const g = newGame(3), goal = (p, r, value) => apply(g, { t: 'target', p, r, value });
  assert.equal(demand(g).need, 18 * 5, 'alle starten mit Ziel 10');
  for (const p of g.players) for (let r = 0; r < 6; r++) goal(p, r, '');
  assert.equal(demand(g), null);
  goal('A', 0, 'min 14'); goal('A', 1, 'egal'); goal('A', 2, '20'); goal('B', 0, '6');
  assert.deepEqual(compare(g, 'A', 0), { want: 14, free: 2, diff: 9, state: 'open' });
  assert.equal(compare(g, 'A', 1), null);
  assert.equal(compare(g, 'A', 2).state, 'hard'); // 15 mit zwei Würfeln geht nicht
  assert.equal(compare(g, 'B', 0).state, 'hard'); // 1 mit zwei Würfeln auch nicht
  assert.deepEqual(demand(g), { need: 25, slots: 6, open: 15, have: null });
  for (const p of g.players) apply(g, { t: 'roll', p }, seq([1, 2, 3, 4, 5, 6]));
  assert.equal(demand(g).have, 36); // die sechs besten Würfel: lauter Sechser
  const take = (v, c) => move(g, pool(g).find(d => d.v === v), { p: 'A', r: 0, c });
  take(5, 2); take(4, 3);
  assert.equal(compare(g, 'A', 0).state, 'ok');
  goal('A', 0, '15'); assert.deepEqual([compare(g, 'A', 0).state, compare(g, 'A', 0).diff], ['low', 1]);
  goal('A', 0, '12'); assert.deepEqual([compare(g, 'A', 0).state, compare(g, 'A', 0).diff], ['high', -2]);
  apply(g, { t: 'reset' });
  assert.equal(g.info.A.targets[0], '12', 'Ziele überleben den Neustart');
});

test('alte Tische ohne Ziele lassen sich laden', () => {
  const g = newGame(3);
  for (const i of Object.values(g.info)) delete i.targets;
  assert.equal(upgrade(g).info.A.targets[5], '10');
});

test('ungültige Züge werden abgelehnt und ändern nichts', () => {
  const g = rolled(3), coin = at(g, 'A', 0, 0), die = pool(g)[0], dead = locked(g)[0], before = JSON.stringify(g);
  for (const op of [
    null, { t: 'constructor' }, { t: 'roll', p: 'A' }, { t: 'roll', p: '__proto__' }, { t: 'step', to: 12 }, { t: 'max', value: 9 },
    { t: 'move', id: coin.id, from: 'A00', to: 'pool' },
    { t: 'move', id: die.id, from: 'A00', to: { p: 'A', r: 0, c: 2 } },
    { t: 'move', id: die.id, from: 'pool', to: { p: 'A', r: 0, c: 0 } },
    { t: 'move', id: die.id, from: 'pool', to: { p: 'D', r: 0, c: 2 } },
    { t: 'move', id: die.id, from: 'pool', to: null },
    { t: 'move', id: dead.id, from: 'pool', to: { p: 'A', r: 0, c: 2 } },
    { t: 'text', p: 'A', field: 'roll', value: '' }, { t: 'swapMark', p: 'A', i: 2 },
    { t: 'target', p: 'A', r: 6, value: '1' }, { t: 'target', p: 'A', r: 0, value: 5 },
  ]) assert.throws(() => apply(g, op, () => 1), Refused, JSON.stringify(op));
  assert.equal(JSON.stringify(g), before);
});

test('Geometrie: jede Position trifft ihr eigenes Feld', () => {
  for (const n of [3, 4, 5, 6]) {
    const g = rolled(n, () => 6); // alle Sechser, der Pool läuft über
    for (const d of g.pieces) {
      const { x, y } = piecePos(n, d), h = hit(n, x + .5, y + .5);
      if (d.p) assert.deepEqual(h, { p: d.p, r: d.r, c: d.c });
      else assert.equal(h, 'pool');
    }
  }
});
