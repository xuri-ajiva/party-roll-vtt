// node --test test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { arrowOk, GHOST_RANGE, homePos, tether, apply as applyAs, newGame, start, canStart, wishes, target, total, at, locKey, piecePos, hit, waiting, luck, compare, demand, upgrade, STATS, Refused } from './public/game.mjs';
import { aims, bestBonus, bonusFor, mainStats, plan } from './public/optimizer.mjs';

import { Track } from './public/live.mjs';

const seq = vals => { let i = 0; return () => vals[i++ % vals.length]; };
// Spieler A gehört Gerät "uA" und so weiter. Ohne Angabe handelt das passende Gerät.
const ALL = new Set(['uA', 'uB', 'uC', 'uD', 'uE', 'uF', 'uG', 'uH', 'x', 'y', 'z']);
const apply = (g, op, rand, by = `u${op?.p ?? 'A'}`, online = ALL) => applyAs(g, op, { by, rand, online });
const card = { name: '', klasse: '', targets: Array(6).fill('10') };
const table = n => {
  const g = newGame();
  for (const p of ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].slice(0, n)) { apply(g, { t: 'join', ...card }, null, `u${p}`); apply(g, { t: 'ready', p, value: true }); }
  assert.ok(start(g));
  return g;
};
const rolled = (n, rand = seq([1, 2, 3, 4, 5, 6])) => {
  const g = table(n);
  for (const p of g.players) apply(g, { t: 'roll', p }, rand);
  return g;
};
const move = (g, d, to) => apply(g, { t: 'move', id: d.id, from: locKey(d), to });
const pool = g => g.pieces.filter(d => !d.p && !d.locked);
const locked = g => g.pieces.filter(d => d.locked);

for (const n of [2, 3, 4, 5, 6, 7, 8]) test(`volle Partie mit ${n} Spielern`, () => {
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
  for (const e of seen) assert.equal(e.who, [1, 3, 5, 6, 8, 10].includes(e.step) ? bwd : fwd, `Schritt ${e.step + 1}`);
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
  const g = table(3), goal = (p, r, value) => apply(g, { t: 'target', p, r, value });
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
  const g = table(3);
  delete g.phase;
  for (const i of Object.values(g.info)) for (const k of ['targets', 'owner', 'ready']) delete i[k];
  upgrade(g);
  assert.deepEqual([g.phase, g.info.A.targets[5], g.info.A.owner], ['play', '10', null]);
  assert.throws(() => apply(g, { t: 'roll', p: 'A' }, () => 1), Refused);
  apply(g, { t: 'claim', p: 'A' });
  apply(g, { t: 'roll', p: 'A' }, () => 1);
});

test('Lobby: beitreten, bereit, gehen, starten', () => {
  const g = newGame(), join = (by, name) => apply(g, { t: 'join', ...card, name }, null, by);
  join('x', 'Mira');
  apply(g, { t: 'ready', p: 'A', value: true }, null, 'x');
  assert.equal(canStart(g), false, 'allein geht es nicht los');
  join('y', 'Bo'); join('x', 'Zweitkarte');
  assert.equal(canStart(g), false);
  assert.throws(() => apply(g, { t: 'ready', p: 'B', value: true }, null, 'x'), Refused);
  assert.throws(() => apply(g, { t: 'text', p: 'B', field: 'name', value: 'x' }, null, 'x'), Refused);
  assert.throws(() => apply(g, { t: 'leave', p: 'A' }, null, 'y', new Set(['x'])), Refused, 'wer online ist, fliegt nicht raus');
  assert.throws(() => apply(g, { t: 'roll', p: 'A' }, () => 1, 'x'), Refused, 'in der Lobby wird nicht gewürfelt');
  assert.deepEqual(wishes(g), { need: 90, slots: 36, perDie: 2.5 });
  apply(g, { t: 'leave', p: 'A' }, null, 'x');
  assert.deepEqual(g.players.map(p => p + g.info[p].name), ['ABo', 'BZweitkarte'], 'Karten rücken auf');
  assert.equal(start(g), false);
  apply(g, { t: 'ready', p: 'A', value: true }, null, 'y'); apply(g, { t: 'ready', p: 'B', value: true }, null, 'x');
  assert.equal(start(g), true);
  assert.equal(g.pieces.length, 24);
  assert.throws(() => join('z', 'zu spät'), Refused);
  apply(g, { t: 'lobby' }, null, 'x');
  join('z', 'Neu');
  assert.deepEqual([g.phase, g.players.length, canStart(g)], ['lobby', 3, false]);
});

test('Würfel verschiebt jeder, Karten füllt ihr Spieler aus', () => {
  const g = rolled(3), die = pool(g)[0], as = (by, op, online) => apply(g, op, () => 1, by, online);
  const pick = { t: 'move', id: die.id, from: 'pool', to: { p: 'A', r: 0, c: 2 } };
  assert.throws(() => as('fremd', pick), Refused);
  assert.throws(() => as('fremd', { t: 'next' }), Refused, 'Zuschauer ändern nichts');
  as('uB', pick); // B legt für A
  const swap = { t: 'move', id: at(g, 'B', 0, 0).id, from: 'B00', to: { p: 'A', r: 0, c: 2 } };
  as('uC', swap); // C tauscht zwischen A und B
  assert.equal(at(g, 'A', 0, 2).id, swap.id);
  const name = { t: 'text', p: 'B', field: 'name', value: 'Neu' };
  assert.throws(() => as('uA', name), Refused);
  as('uA', name, new Set(['uA'])); // B ist offline
  assert.equal(g.info.B.name, 'Neu');
  assert.throws(() => as('neu', { t: 'claim', p: 'B' }, new Set(['uB'])), Refused);
  as('neu', { t: 'claim', p: 'B' }, new Set(['uA']));
  assert.equal(g.info.B.owner, 'neu');
});

test('Neu würfeln vor dem ersten gewählten Würfel', () => {
  const g = rolled(3, () => 1), others = g.pieces.filter(d => d.id[0] === 'w' && d.id[1] !== 'B').map(d => d.id).sort();
  assert.throws(() => apply(g, { t: 'reroll', p: 'B' }, () => 6, 'uA'), Refused, 'nur für sich');
  apply(g, { t: 'reroll', p: 'B' }, () => 6);
  const dice = g.pieces.filter(d => d.id[0] === 'w');
  assert.equal(dice.length, 39);
  assert.equal(new Set(g.pieces.map(d => d.id)).size, g.pieces.length);
  assert.deepEqual(dice.filter(d => d.id[1] !== 'B').map(d => d.id).sort(), others);
  assert.equal(locked(g).length, 3);
  assert.ok(locked(g).every(d => d.v === 1));
  assert.deepEqual(g.info.B.roll, [0, 0, 0, 0, 0, 13]);
  assert.equal(new Set(dice.map(d => `${d.v}/${d.i}`)).size, 39, 'kein Platz doppelt');
  move(g, pool(g)[0], target(g));
  assert.throws(() => apply(g, { t: 'reroll', p: 'B' }, () => 6), Refused);
  const h = table(2);
  apply(h, { t: 'roll', p: 'A' }, () => 2);
  apply(h, { t: 'reroll', p: 'A' }, () => 3); // B fehlt noch, also ist nichts gesperrt
  assert.equal(locked(h).length, 0);
});

test('Schloss für die Reihenfolgen, rückwärts hängt am Platz', () => {
  const g = rolled(3), order = { t: 'order', from: 0, to: 1 }, players = { t: 'players', from: 0, to: 2 };
  assert.throws(() => apply(g, order), Refused);
  assert.throws(() => apply(g, players), Refused);
  apply(g, { t: 'fix', what: 'order', value: false });
  apply(g, order);
  assert.deepEqual(g.order.slice(0, 2), ['CHA', 'STR']);
  assert.deepEqual([target(g).p, target(g).r], ['A', STATS.indexOf('CHA')], 'Platz 1 läuft vorwärts, auch mit CHA');
  for (let i = 0; i < 3; i++) apply(g, { t: 'next' });
  assert.deepEqual([target(g).p, target(g).r], ['C', STATS.indexOf('STR')], 'Platz 2 läuft rückwärts, auch mit STR');
  assert.throws(() => apply(g, players), Refused, 'eigenes Schloss');
  apply(g, { t: 'fix', what: 'players', value: false });
  apply(g, players);
  assert.deepEqual(g.players, ['C', 'B', 'A']);
  for (const op of [{ what: 'x', value: true }, { what: 'order', value: 1 }, {}]) assert.throws(() => apply(g, { t: 'fix', ...op }), Refused);
});

test('Automatik: Plan passt auf die freien Felder und erfüllt Wünsche', () => {
  const g = rolled(4), wish = (p, list, klasse = '') => { g.info[p].targets = list.map(String); g.info[p].klasse = klasse; };
  wish('A', [16, 8, 14, 8, 10, 10]);
  wish('B', [10, 10, 10, 10, 10, 10], 'Magier');
  wish('C', [8, 17, 14, 10, 'egal', '']);
  assert.deepEqual(aims(g, 'A').map(a => a.main), [true, false, false, false, false, false]);
  assert.deepEqual(aims(g, 'B').map(a => a.main), [false, false, false, true, false, false], 'Klasse entscheidet ohne Wunsch');
  assert.equal(aims(g, 'D').some(a => a.main), false);
  move(g, pool(g).find(d => d.v === 5), target(g)); // liegende Würfel zählen mit
  const before = JSON.stringify(g), todo = plan(g);
  assert.equal(JSON.stringify(g), before, 'plan ändert nichts');
  assert.deepEqual(todo.map(s => s.v).sort(), pool(g).map(d => d.v).sort(), 'genau die Würfel aus dem Pool');
  assert.equal(new Set(todo.map(s => s.p + s.r + s.c)).size, 47);
  assert.equal(bonusFor(g, 'A'), null);
  for (const s of todo) move(g, pool(g).find(d => d.v === s.v), { p: s.p, r: s.r, c: s.c });
  for (const p of g.players) {
    const bonus = bonusFor(g, p), aim = aims(g, p);
    assert.deepEqual([...bonus].sort(), [0, 0, 0, 0, 1, 2]);
    aim.forEach((a, r) => assert.ok(total(g, p, r).sum + bonus[r] >= (a.main ? 18 : a.goal), `${p} ${STATS[r]}`));
  }
  assert.deepEqual(plan(g), [], 'nichts mehr zu tun');
  const b = bestBonus(aims(g, 'A'), [16, 10, 13, 10, 10, 10]);
  assert.deepEqual([b.two, b.one], [0, 2]);
});

test('Klassen werden auch mit Tippfehlern erkannt', () => {
  const is = { INT: ['Wizard', 'Wizzard', 'wizzrad', 'Magier', 'Magierin', 'Mager', 'Artificer', 'wiz'], CHA: ['Barde', 'Bardin', 'bard', 'Hexenmeisterin', 'Warlok', 'Zauberer', 'Sorcerer'],
    STR: ['Barbar', 'Barb', 'Kämpfer', 'Kaempfer', 'Fighter', 'Figther'], 'STR CHA': ['Paladin', 'Palladin', 'Pala'], DEX: ['Schurke', 'Rouge', 'Rogue'],
    'DEX WIS': ['Waldläufer', 'Ranger', 'Mönch', 'Monk', 'Moench'], WIS: ['Druide', 'Druidin', 'Druid', 'Kleriker', 'Klerikerin', 'Cleric', 'Light Cleric', 'Lv 3 Druide (Mond)'],
    '': ['', 'Koch', 'egal', '???', 'ka', 'Bauer'] };
  for (const [stats, names] of Object.entries(is)) for (const n of names) assert.equal(mainStats(n).join(' '), stats, n);
  const g = rolled(2), main = (klasse, goals) => { Object.assign(g.info.A, { klasse, targets: goals.map(String) }); return STATS.filter((s, r) => aims(g, 'A')[r].main).join(' '); };
  assert.equal(main('Wizzard', [10, 10, 14, 10, 10, 10]), 'INT', 'Klasse schlägt mäßige Wünsche');
  assert.equal(main('Wizzard', [10, 17, 14, 10, 10, 10]), 'DEX', 'hoher Wunsch schlägt Klasse');
  assert.equal(main('', [10, 14, 10, 10, 10, 10]), 'DEX');
});

test('Würfel zurücklegen: gleicher Wurf von vorn', () => {
  const g = rolled(3), ids = list => list.map(d => `${d.id}=${d.v}`).sort(), dice = ids(g.pieces), dead = ids(locked(g)), { roll } = g.info.B;
  for (let i = 0; i < 9; i++) move(g, pool(g)[0], target(g));
  move(g, at(g, 'A', 0, 0), { p: 'B', r: 0, c: 2 });
  apply(g, { t: 'swapMark', p: 'A', i: 1 });
  apply(g, { t: 'recall' });
  assert.deepEqual(ids(g.pieces), dice);
  assert.deepEqual(ids(locked(g)).map(s => s.split('=')[1]), dead.map(s => s.split('=')[1]));
  assert.deepEqual([g.step, g.turn, g.done, g.info.A.swaps, g.info.B.roll], [0, 0, false, [false, false], roll]);
  for (const p of g.players) for (let r = 0; r < 6; r++) assert.deepEqual([at(g, p, r, 0).v, at(g, p, r, 1).v, total(g, p, r).sum], [2, 3, 5]);
  assert.equal(pool(g).length, 36);
});

test('Schalter für Wunschwerte und Automatik', () => {
  const g = newGame();
  apply(g, { t: 'join', ...card, klasse: 'Magier' }, null, 'uA');
  apply(g, { t: 'join', ...card }, null, 'uB');
  assert.deepEqual(g.rules, { targets: true, auto: false, ghosts: true });
  assert.throws(() => apply(g, { t: 'rule', what: 'auto', value: true }, null, 'x'), Refused, 'nur mit Karte');
  for (const op of [{ what: 'x', value: true }, { what: 'auto', value: 1 }, { what: 'constructor', value: true }, {}]) assert.throws(() => apply(g, { t: 'rule', ...op }), Refused);
  apply(g, { t: 'rule', what: 'targets', value: false });
  apply(g, { t: 'rule', what: 'auto', value: true });
  assert.throws(() => apply(g, { t: 'target', p: 'A', r: 0, value: '18' }), Refused);
  assert.equal(wishes(g).slots, 0);
  for (const p of ['A', 'B']) apply(g, { t: 'ready', p, value: true });
  start(g);
  assert.throws(() => apply(g, { t: 'rule', what: 'auto', value: false }), Refused, 'nur in der Lobby');
  for (const p of ['A', 'B']) apply(g, { t: 'roll', p }, seq([1, 2, 3, 4, 5, 6]));
  assert.equal(demand(g), null);
  assert.equal(compare(g, 'A', 0), null);
  assert.deepEqual(aims(g, 'A').map(a => a.main), [false, false, false, true, false, false], 'Automatik geht dann nach der Klasse');
  const old = JSON.parse(JSON.stringify(g));
  delete old.rules;
  assert.deepEqual(upgrade(old).rules, { targets: true, auto: false, ghosts: true });
});

test('Geister: Teile finden und nur ein Stück anheben', () => {
  const g = rolled(3);
  for (const d of g.pieces) assert.deepEqual(homePos(g, d.id), piecePos(3, d));
  for (const key of ['c:STR', 'c:INT', 'p:A', 'p:C', 'm:step', 'm:turn']) assert.ok(Number.isFinite(homePos(g, key).x), key);
  for (const key of ['', 'x', 'c:XXX', 'p:H', 'm:x', 'wZ9']) assert.equal(homePos(g, key), null, key);
  const home = { x: 5, y: 5 }, far = (x, y) => { const t = tether(home, x, y); return Math.hypot(t.x - 5, t.y - 5); };
  assert.deepEqual(tether(home, 5, 5), home);
  assert.ok(Math.abs(far(5, 14) - 9) < 1e-9, 'über eine Bogenlänge frei beweglich');
  assert.ok(far(20, 5) < far(25, 5) && far(25, 5) < far(90, 60) && far(90, 60) < GHOST_RANGE + 1e-9);
});

test('Pfeile gehen von beweglichen Teilen zu Teilen oder freien Feldern', () => {
  const g = rolled(3), die = pool(g)[0].id, coin = at(g, 'A', 0, 0).id, locked = g.pieces.find(d => d.locked).id, before = JSON.stringify(g);
  for (const [from, to] of [[die, coin], [die, { p: 'B', r: 5, c: 3 }], [coin, die], ['c:STR', 'c:DEX'], ['p:A', 'p:B'], [die, 'c:STR']]) assert.ok(arrowOk(g, from, to), `${from} ${JSON.stringify(to)}`);
  for (const [from, to] of [[die, die], [die, null], [die, undefined], [die, 'x'], ['x', die], [null, die], [{}, die], [die, {}], [die, []], [locked, coin],
    [die, { p: 'H', r: 0, c: 2 }], [die, { p: 'A', r: 6, c: 2 }], [die, { p: 'A', r: '0', c: 2 }], [die, { p: 'A', r: 0, c: 0 }]]) assert.ok(!arrowOk(g, from, to), `${JSON.stringify(from)} ${JSON.stringify(to)}`);
  assert.equal(JSON.stringify(g), before);
});

test('Bewegungen laufen auch bei langsamer, ungleichmäßiger Leitung gleichmäßig', () => {
  // Der Sender bewegt sich 4 s mit 5 Feldern pro Sekunde. Anfragen dauern 150 bis 450 ms, seine Uhr geht 10000 s vor.
  let r = 7;
  const rand = () => (r = (r * 16807) % 2147483647) / 2147483647, arrivals = [];
  for (let t = 0, sent = 0; t < 4000;) {
    const rtt = 150 + rand() * 300, path = [];
    for (; sent <= t; sent += 33) path.push([1e7 + sent, sent / 200, 1, null, null]);
    if (path.length) arrivals.push({ at: t + rtt / 2, m: { key: null, path: path.slice(-24) } });
    t += rtt;
  }
  const track = new Track(), seen = [];
  for (let now = 0; now < 6000; now += 16) {
    while (arrivals[0]?.at <= now) track.push(arrivals.shift().m, now);
    const s = track.samples.length ? track.play(now) : null;
    if (s) seen.push({ now, x: s.x });
  }
  const steps = seen.slice(1).map((s, i) => s.x - seen[i].x), moving = seen.filter(s => s.now > 1200 && s.now < 3800);
  assert.ok(Math.min(...steps) >= 0, 'nie rückwärts');
  assert.ok(Math.max(...steps.slice(60)) < .2, `keine Sprünge, größter Schritt ${Math.max(...steps.slice(60))}`); // ideal .08
  assert.ok(moving.slice(1).filter((s, i) => s.x === moving[i].x).length < moving.length * .05, 'kaum Stillstand');
  assert.ok(seen.at(-1).x > 18, 'kommt am Ende an');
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
  for (const n of [2, 3, 4, 5, 6, 7, 8]) {
    const g = rolled(n, () => 6); // alle Sechser, der Pool läuft über
    for (const d of g.pieces) {
      const { x, y } = piecePos(n, d), h = hit(n, x + .5, y + .5);
      if (d.p) assert.deepEqual(h, { p: d.p, r: d.r, c: d.c });
      else assert.equal(h, 'pool');
    }
  }
});
