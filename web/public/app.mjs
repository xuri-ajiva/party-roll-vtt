import * as G from './game.mjs';
import { makeArrows } from './arrows.mjs';
import { makeGhosts } from './ghosts.mjs';
import { makeSender, Track } from './live.mjs';
import { bonusFor } from './optimizer.mjs';
import { initLobby, renderLobby, resetLobby, setCountdown } from './lobby.mjs';
import { bindField, COLORS, make, num, setText, store } from './ui.mjs';
const $ = id => document.getElementById(id), U = 100;
// Geheimes Token dieses Geräts. Der Server macht daraus die öffentliche Kennung "you".
const me = store.get('party-roll-me') ?? [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
store.set('party-roll-me', me);
const stage = $('stage'), view = $('view');
let code, g, you, online = new Set(), events, ui, wereWaiting = false, els = new Map(), sel = null, held = null, cam = { s: 1, x: 0, y: 0 }, fitted = true;

// ---------- Server ----------
async function post(path, data) {
  const r = await fetch(path, { method: 'POST', body: JSON.stringify({ ...data, me }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Der Server antwortet nicht.');
  return j;
}
const errorText = e => (e instanceof TypeError ? 'Keine Verbindung zum Server.' : e.message);
// Ergibt true, wenn der Server die Aktion angenommen hat
const act = op => post(`api/rooms/${code}`, op).then(() => true, e => { toast(errorText(e)); refresh(); return false; });
const refresh = () => { if (g) g.phase === 'lobby' ? renderLobby(g, you, online) : render(); };
const owns = p => g.info[p].owner === you;
let toastTimer;
function toast(msg) {
  $('toast').textContent = msg;
  $('toast').classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('on'), 3200);
}

// ---------- Startseite, Lobby, Tisch ----------
function show(id) { for (const e of ['start', 'lobby', 'game']) $(e).hidden = e !== id; }
function showStart(msg = '') {
  show('start');
  $('startError').textContent = msg;
}
$('create').onclick = async () => {
  $('create').disabled = true;
  try { location.hash = (await post('api/rooms', {})).code; }
  catch (e) { $('startError').textContent = errorText(e); }
  $('create').disabled = false;
};
async function open() {
  events?.close();
  events = null;
  lost = false;
  code = location.hash.slice(1);
  g = sel = held = null;
  resetLobby();
  setCountdown(0);
  if (!/^[\w-]{8}$/.test(code)) return showStart(code ? 'Der Link ist unvollständig.' : '');
  try { ({ you } = await post(`api/rooms/${code}`, { t: 'hello' })); }
  catch (e) { return showStart(errorText(e)); }
  connect();
}
function onState(game) {
  const fresh = !g || g.phase !== game.phase || g.n !== game.n, old = g;
  g = game;
  if (!fresh && g.phase === 'play') for (const p of g.players) {
    const a = old.info[p], b = g.info[p];
    if (a.roll && b.roll && b.rerolls > (a.rerolls ?? 0)) toast(`${nameOf(p)} hat neu gewürfelt: ${G.luck([a.roll]).sum} → ${G.luck([b.roll]).sum}`);
  }
  if (g.phase === 'lobby') {
    sel = held = null;
    show('lobby');
    return renderLobby(g, you, online);
  }
  if (fresh) {
    sel = held = null;
    setCountdown(0);
    build(g.n);
    show('game');
    fit();
    if (canDraw() && !store.get('party-roll-arrow-tip')) {
      store.set('party-roll-arrow-tip', '1');
      toast('Tipp: Rechtsklick auf ein Teil und ziehen zeichnet einen Pfeil. Auf dem Handy lang drücken.');
    }
  }
  render(fresh);
}
let lost = false, auto = false;
function connect() {
  auto = false;
  const es = events = new EventSource(`api/rooms/${code}/events?id=${you}`);
  events.onmessage = e => {
    const m = JSON.parse(e.data);
    if (lost) { lost = false; toast('Wieder verbunden.'); }
    if (m.t === 'state') onState(m.game);
    else if (m.t === 'online') { online = new Set(m.ids); ghosts.keep(online); dropOffline(); refresh(); }
    else if (m.t === 'starting') setCountdown(m.ms);
    else if (m.t === 'auto') {
      auto = m.on;
      if (m.finished) toast('Fertig verteilt. Tauschen könnt ihr jetzt noch selbst.');
      refresh();
    }
    else if (m.t === 'ptr' && m.by !== you && g?.phase === 'play') receive(m);
    else if (m.t === 'arrow' && m.by !== you && g?.phase === 'play') arrows.show(m, colorOf(m.by));
    else if (m.t === 'unarrow' && m.by !== you) arrows.clearAt(m.key, m.of);
  };
  events.onerror = () => {
    if (!lost) toast('Verbindung verloren. Neuer Versuch läuft.');
    lost = true;
    // Antwortet der Proxy mit einem Fehler, gibt der Browser auf. Dann selbst weiter versuchen.
    if (es.readyState === EventSource.CLOSED) setTimeout(() => es === events && connect(), 2000);
  };
}
window.onhashchange = open;

// ---------- Aufbau ----------
// translate statt left/top: Das verschiebt die Grafikkarte, ohne den Tisch neu zu zeichnen
const place = (e, x, y) => { e.style.translate = `${+(x * U).toFixed(2)}px ${+(y * U).toFixed(2)}px`; };
function img(src) {
  const e = Object.assign(new Image(), { alt: '', draggable: false });
  let tries = 0;
  e.onerror = () => { if (tries++ < 6) setTimeout(() => { e.src = `img/${src}.svg?${tries}`; }, 500 * tries); }; // wackeliges Netz
  e.src = `img/${src}.svg`;
  return e;
}
function add(tag, cls, x, y, props = {}) {
  const e = Object.assign(document.createElement(tag), { className: cls }, props);
  place(e, x, y);
  stage.append(e);
  return e;
}
function piece(key, cls, src, x, y, label) {
  const e = add('div', `piece ${cls}`, x, y);
  e.dataset.key = key;
  e.setAttribute('role', 'img');
  e.setAttribute('aria-label', label);
  e.append(img(src));
  els.set(key, e);
  return e;
}
const textField = (cls, x, y, maxLength, ariaLabel, op) => bindField(add('input', cls, x, y, { maxLength, ariaLabel }), value => act(op(value)));
function luckBox(cls, x, y) { // Text und Balken: 0 % Pech, 50 % Durchschnitt, 100 % Glück
  const e = add('div', cls, x, y), bar = make('div', 'bar');
  bar.append(make('i', ''));
  e.append(make('span', ''), bar);
  return e;
}
function showLuck(e, l, label) {
  e.hidden = !l;
  if (!l) return;
  e.firstChild.textContent = `${label} ${l.sum}, Glück\u00a0${l.pct}\u00a0%`;
  e.querySelector('i').style.width = l.pct + '%';
  e.title = `${l.dice} Würfel, Schnitt ${l.avg.toFixed(2).replace('.', ',')}. Besser als ${l.pct} % aller Würfe mit ${l.dice}W6.`;
}
function build(n) {
  stage.replaceChildren();
  els = new Map();
  cursors.clear();
  ghosts.clear();
  arrows.clear();
  tracks.clear();
  drags.clear();
  ui = {};
  const { w, h } = G.tableSize(n);
  Object.assign(stage.style, { width: w * U + 'px', height: h * U + 'px' });
  const bg = add('div', '', 0, 0);
  Object.assign(bg.style, { width: '100%', height: '100%' });
  bg.append(img(`tisch_${n}`));

  ui.demand = luckBox('luck demand', 13, 1.17);
  ui.poolLuck = luckBox('luck pool', 6.6, 1.17);
  ui.counts = [1, 2, 3, 4, 5, 6].map(v => add('div', `poolcount${v === 4 || v === 5 ? ' dark' : ''}`, 3 * v + .95, 2.06));
  for (const p of G.LETTERS.slice(0, n)) {
    const s = G.sheetPos(n, p), f = ui[p] = { sums: [], marks: [] };
    f.frame = add('div', 'mineframe', s.x, s.y);
    for (const [field, x, width, label] of [['name', 1.04, 396, 'Name'], ['klasse', 5.12, 270, 'Klasse']]) {
      f[field] = textField('field', s.x + x, s.y + .18, 24, `${label} von Spieler ${p}`, value => ({ t: 'text', p, field, value }));
      f[field].style.width = width + 'px';
    }
    f.roll = add('button', 'roll primary', s.x + .2, s.y + 1.22, { textContent: '13W6 würfeln', ariaLabel: `13W6 würfeln für Spieler ${p}` });
    f.roll.onclick = () => { f.roll.disabled = true; act({ t: 'roll', p }).then(() => { f.roll.disabled = false; }); };
    f.rolled = add('p', 'rolled', s.x + .2, s.y + 1.08);
    f.reroll = add('button', 'reroll', s.x + .2, s.y + 1.48, { textContent: 'Neu würfeln', ariaLabel: `Neu würfeln für Spieler ${p}` });
    f.reroll.onclick = () => askReroll(p);
    f.grand = add('p', 'grand', s.x + 3.9, s.y + 1.06);
    f.luck = luckBox('luck', 2, 16);
    f.targets = []; f.hints = [];
    for (let r = 0; r < 6; r++) {
      f.sums.push(add('div', 'sum', s.x + 6.1, s.y + 2 + r));
      const e = textField('goal', s.x + 7.02, s.y + 2.12 + r, 8, `Ziel für ${G.STATS[r]} von Spieler ${p}`, value => ({ t: 'target', p, r, value }));
      e.placeholder = 'Ziel';
      f.targets.push(e);
      f.hints.push(add('p', 'hint', s.x + 7.02, s.y + 2.59 + r));
    }
    for (let i = 0; i < 2; i++) {
      const m = add('button', 'mark', s.x, s.y + 8 + i, { ariaLabel: `${i ? 'Tausch mit Mitspieler' : 'Eigener Tausch'} von Spieler ${p} verbraucht` });
      m.append(img('tausch'));
      m.onclick = () => act({ t: 'swapMark', p, i });
      f.marks.push(m);
    }
  }
  for (const s of G.STATS) piece(`c:${s}`, 'wert', `wert_${s}`, 2, 10, `Karte ${s}`);
  const slim = G.playerWidth(n) < 3;
  stage.classList.toggle('slim', slim);
  for (const p of G.LETTERS.slice(0, n)) piece(`p:${p}`, 'spieler', `spieler_${p}${slim ? '_schmal' : ''}`, 2, 15, `Spielerkarte ${p}`).append(document.createElement('span'));
  ui.locks = {};
  for (const [what, x, y] of [['order', 5.6, 8.27], ['players', 4.5, 13.27]]) {
    const e = ui.locks[what] = add('button', 'lock', x, y);
    e.innerHTML = '<svg width="22" height="26" viewBox="0 0 22 26" fill="none" stroke="currentColor" stroke-width="3"><path class="shackle" d="M6 12V7.5A5 5 0 0 1 16 7.5V12"/><rect x="2" y="12" width="18" height="12" rx="2.5" fill="currentColor" stroke="none"/></svg><span></span>';
    e.onclick = () => act({ t: 'fix', what, value: !g.fixed[what] });
  }
  ui.glow = add('div', '', 0, 0, { id: 'glow', hidden: true });
  piece('m:step', '', 'schritt', 3, 9, 'Schrittmarke');
  piece('m:turn', '', 'am_zug', 3, 14, 'Zugmarke');
}

// ---------- Anzeige ----------
const nameOf = p => g.info[p].name.trim() || `Spieler ${p}`;
const isDie = key => !key.includes(':');
const dieOf = key => g.pieces.find(d => d.id === key);
const home = key => G.homePos(g, key); // Ruheposition eines Teils laut Zustand
const haunting = () => g.phase === 'play' && g.rules.ghosts && !g.players.some(owns); // ich bin ein Geist
const HINT = {
  open: c => `noch ${c.diff}`, hard: c => (c.diff < c.free ? `${c.free - c.diff} zu viel` : `noch ${c.diff}`),
  low: c => `${c.diff} zu wenig`, high: c => `${-c.diff} zu viel`, ok: () => 'passt',
};
const HINT_TITLE = {
  open: c => `Mit ${c.free} Würfeln genau erreichbar.`, hard: c => `Mit ${c.free} Würfeln nicht mehr genau erreichbar.`,
  low: () => 'Unter dem Ziel.', high: () => 'Über dem Ziel.', ok: () => 'Ziel genau erreicht.',
};
function showHint(e, c) {
  e.textContent = c ? HINT[c.state](c) : '';
  e.title = c ? HINT_TITLE[c.state](c) : '';
  e.dataset.state = c?.state ?? '';
}
// Auf einem fertigen Bogen: wohin +2 und +1 am besten passen
function showBonus(e, plus, sum, c) {
  e.textContent = `+${plus} = ${sum + plus}`;
  e.title = `Vorschlag für den frei verteilbaren Bonus: +${plus} auf diesen Wert.`;
  e.dataset.state = !c || sum + plus >= c.want ? 'ok' : 'low';
}
function showGrand(e, p) {
  const goals = G.STATS.map((s, r) => G.wanted(g, p, r)).filter(v => v !== null);
  const sum = goals.reduce((a, v) => a + v, 0), part = goals.length < 6 ? ` (${goals.length} von 6)` : '';
  e.textContent = `Gesamt ${G.grandTotal(g, p)}` + (goals.length ? `, Ziel ${sum}${part}` : '');
}
function showDemand(e, d) {
  e.hidden = !d;
  if (!d) return;
  const over = d.have !== null && d.need > d.have, gap = d.have - d.need;
  e.classList.toggle('over', over);
  e.firstChild.textContent = d.have === null ? `Gewünscht ${d.need}, das sind ${num(d.need / d.slots)} pro Würfel`
    : `Gewünscht ${d.need}, da ${d.have}: ${over ? `${-gap} zu viel` : gap ? `${gap} übrig` : 'passt genau'}`;
  e.querySelector('i').style.width = Math.min(100, (d.need / (d.have ?? d.slots * 6)) * 100) + '%';
  e.title = `Für alle Ziele fehlen noch ${d.need} Augen auf ${d.slots} Feldern.`
    + (d.have === null ? ' Realistisch sind im Schnitt etwa 3,7 pro Würfel.' : ` Die ${d.slots} besten Würfel im Pool bringen zusammen ${d.have}.`)
    + (d.open ? ` ${d.open === 1 ? 'Ein Wert ohne Ziel zählt' : `${d.open} Werte ohne Ziel zählen`} nicht mit.` : '');
}
function render(first) {
  stage.classList.toggle('nogoals', !g.rules.targets);
  stage.classList.toggle('still', !!first); // beim Laden nichts einfliegen lassen
  const ids = new Set(g.pieces.map(d => d.id));
  let fresh = 0;
  for (const d of g.pieces) {
    if (els.has(d.id)) continue;
    const pos = G.piecePos(g.n, d);
    const e = piece(d.id, '', `${d.coin ? 'start' : 'wuerfel'}_${d.v}`, pos.x, pos.y, `${d.coin ? 'Startziffer' : 'Würfel'} ${d.v}`);
    if (first || d.coin) continue;
    const s = G.sheetPos(g.n, d.id[1]); // neue Würfel fliegen vom Bogen in die Pools
    place(e, s.x + .6, s.y + 1);
    e.style.transitionDelay = fresh++ * 35 + 'ms';
    void e.offsetWidth;
    setTimeout(() => { e.style.transitionDelay = ''; }, 900);
  }
  for (const [key, e] of els) {
    if (isDie(key) && !ids.has(key)) {
      e.remove();
      els.delete(key);
      if (held?.key === key) held = null;
      if (sel === key) sel = null;
      continue;
    }
    if (held?.key === key && held.moving && !held.ghost) continue;
    const pos = home(key), drag = drags.get(key);
    if (drag && near(drag.home, pos)) continue; // zieht gerade jemand anders
    drags.delete(key);
    e.classList.remove('remote');
    const old = e.style.translate;
    place(e, pos.x, pos.y);
    if (auto && isDie(key) && e.style.translate !== old) { // Automatik: Würfel hüpft sichtbar an seinen Platz
      e.classList.add('fly');
      setTimeout(() => e.classList.remove('fly'), 430);
    }
    if (isDie(key)) {
      const { locked } = dieOf(key);
      e.classList.toggle('locked', !!locked);
      if (locked) e.setAttribute('aria-label', `Gesperrter Würfel ${dieOf(key).v}`);
    }
    e.style.zIndex = isDie(key) ? 3 + (dieOf(key).i ?? 0) : 2;
  }
  for (const p of g.players) {
    const i = g.info[p], f = ui[p];
    setText(f.name, i.name);
    setText(f.klasse, i.klasse);
    els.get(`p:${p}`).querySelector('span').textContent = nameOf(p);
    const own = g.players.some(owns) && G.mayEdit(i, you, online);
    f.frame.hidden = !owns(p);
    for (const e of [f.name, f.klasse, ...f.targets]) { e.readOnly = !own; e.tabIndex = own ? 0 : -1; }
    for (const m of f.marks) m.disabled = !g.players.some(owns);
    f.roll.hidden = !!i.roll || !own;
    f.rolled.hidden = !i.roll && own;
    f.reroll.hidden = !own || !G.canReroll(g, p);
    if (!i.roll) f.rolled.textContent = online.has(i.owner) ? 'würfelt noch' : 'Offline';
    else if (f.rolled.dataset.roll !== `${i.roll}` || !f.rolled.firstElementChild) f.rolled.replaceChildren(...i.roll.map((c, k) => {
      const e = make('span', '', `${c}×`);
      e.append(Object.assign(img(`wuerfel_${k + 1}`), { alt: k + 1 }));
      return e;
    }));
    f.rolled.dataset.roll = i.roll ?? '';
    showGrand(f.grand, p);
    const bonus = g.rules.targets && bonusFor(g, p);
    f.targets.forEach((e, r) => {
      setText(e, i.targets[r]);
      const c = G.compare(g, p, r);
      if (bonus?.[r]) showBonus(f.hints[r], bonus[r], G.total(g, p, r).sum, c);
      else showHint(f.hints[r], c);
    });
    showLuck(f.luck, i.roll && G.luck([i.roll]), i.rerolls ? `${i.rerolls + 1}. Wurf` : 'Wurf');
    place(f.luck, G.playerPos(g.n, g.players.indexOf(p)).x, 16);
    f.marks.forEach((m, k) => { m.classList.toggle('used', i.swaps[k]); m.setAttribute('aria-pressed', i.swaps[k]); });
    f.sums.forEach((e, r) => {
      const { sum, full } = G.total(g, p, r), state = `${sum}|${full}`;
      if (e.dataset.state === state) return;
      e.dataset.state = state;
      e.replaceChildren();
      if (full) {
        const pic = img(`summe_${sum}`);
        pic.alt = sum;
        e.append(pic);
      } else if (sum) e.append(Object.assign(document.createElement('i'), { textContent: sum }));
    });
  }
  ui.counts.forEach((e, k) => { const c = g.pieces.filter(d => !d.p && !d.locked && d.v === k + 1).length; e.textContent = c ? `×${c}` : ''; });
  showLuck(ui.poolLuck, G.luck(g.players.map(p => g.info[p].roll).filter(Boolean)), 'Alle Würfe');
  showDemand(ui.demand, G.demand(g));
  const waiting = G.waiting(g).length > 0;
  if (wereWaiting && !waiting && !first) toast(`Alle haben gewürfelt. Die ${g.n} schlechtesten Würfel sind gesperrt.`);
  wereWaiting = waiting;
  const t = G.target(g);
  ui.glow.hidden = !t;
  if (t) {
    const pos = G.slotPos(g.n, t.p, t.r, t.c);
    place(ui.glow, pos.x, pos.y);
  }
  arrows.check();
  showStatus();
  showSeats();
  showLocks();
  select(sel);
  if (first) { void stage.offsetWidth; stage.classList.remove('still'); }
}
function showStatus() {
  const w = G.waiting(g), b = s => Object.assign(document.createElement('b'), { textContent: s }), st = $('status');
  if (w.length) st.replaceChildren('Noch nicht gewürfelt: ', b(w.map(nameOf).join(', ')));
  else if (g.done) st.replaceChildren('Alle Werte gewählt. Jetzt darf jeder einmal bei sich und einmal mit einem Mitspieler tauschen.');
  else {
    const p = g.players[g.turn], you1 = owns(p) && g.players.filter(owns).length === 1;
    st.replaceChildren(`Runde ${g.step < 6 ? 1 : 2}: `, ...(you1 ? [b('Du bist dran'), ', wähle einen Würfel für '] : [b(nameOf(p)), ' wählt einen Würfel für ']),
      b(G.currentStat(g)), G.isBackward(g) ? ' (rückwärts)' : '');
  }
  const guest = !g.players.some(owns);
  $('reset').disabled = guest;
  $('auto').hidden = !g.rules.auto;
  $('auto').textContent = auto ? 'Automatik stoppen' : 'Automatisch wählen';
  $('auto').classList.toggle('primary', auto);
  $('auto').disabled = guest || (!auto && (!!w.length || !g.pieces.some(d => !d.p && !d.locked)));
  $('next').disabled = guest || g.done || !!w.length;
  $('prev').disabled = guest || !!w.length || (!g.done && !g.step && !g.turn);
}
const ROWS = { order: ['c:', 'Werte'], players: ['p:', 'Spieler'] };
const fixedRow = key => Object.keys(ROWS).find(w => g.fixed[w] && key.startsWith(ROWS[w][0]));
function showLocks() {
  for (const [what, e] of Object.entries(ui.locks)) {
    const on = g.fixed[what];
    e.disabled = !g.players.some(owns);
    e.classList.toggle('open', !on);
    e.lastChild.textContent = on ? 'gesperrt' : 'offen';
    e.ariaLabel = `Reihenfolge der ${ROWS[what][1]} ${on ? 'entsperren' : 'sperren'}`;
    e.title = on ? 'Entsperren, um Karten zu verschieben' : 'Sperren, damit niemand Karten verschiebt';
  }
  for (const [key, e] of els) if (!isDie(key)) e.classList.toggle('fixed', !!fixedRow(key));
}
// Für Offline-Spieler darf jeder ziehen. Wer ihre Karte behalten will, zum Beispiel an einem neuen Gerät, übernimmt sie.
function showSeats() {
  const free = g.players.filter(p => !owns(p) && !online.has(g.info[p].owner)), guest = !g.players.some(owns);
  const seats = new Set(g.players.map(p => g.info[p].owner)), others = [...online].filter(id => !seats.has(id) && id !== you).length;
  $('ghosts').hidden = !others || !g.rules.ghosts;
  $('ghosts').textContent = others === 1 ? '1 Geist schaut zu' : `${others} Geister schauen zu`;
  $('seats').hidden = !free.length && !guest;
  $('ghostField').hidden = !haunting();
  $('freeSeats').replaceChildren(guest && !haunting() ? 'Du schaust zu.' : '', free.length ? (guest ? ' Offline:' : 'Offline, jeder kann für sie spielen:') : '', ...free.map(p => {
    const e = make('button', '', `${nameOf(p)} übernehmen`);
    e.onclick = () => act({ t: 'claim', p });
    return e;
  }));
}
function select(key) {
  if (sel) els.get(sel)?.classList.remove('sel');
  sel = key;
  if (sel) els.get(sel)?.classList.add('sel');
}

// ---------- Ablegen ----------
const nearest = (n, pos, x, y) => {
  let best = 0, dist = Infinity;
  for (let i = 0; i < n; i++) {
    const p = pos(i), d = (p.x - x) ** 2 + (p.y - y) ** 2;
    if (d < dist) { dist = d; best = i; }
  }
  return best;
};
// (x, y): linke obere Ecke für Karten und Marken. (cx, cy): Punkt, der bei Würfeln das Ziel bestimmt.
// Gibt das Versprechen der Aktion zurück oder false, wenn sich nichts ändert.
function drop(key, x, y, cx, cy, grabbedFrom) {
  const index = (t, from, n, pos, extra) => { const to = nearest(n, pos, x, y); return to !== from && act({ t, to, ...extra }); };
  if (key === 'm:step') return index('step', g.step, 12, G.stepPos);
  if (key === 'm:turn') return index('turn', g.turn, g.n, i => G.turnPos(g.n, i));
  if (key.startsWith('c:')) { const from = g.order.indexOf(key.slice(2)); return index('order', from, 6, G.cardPos, { from }); }
  if (key.startsWith('p:')) { const from = g.players.indexOf(key.slice(2)); return index('players', from, g.n, i => G.playerPos(g.n, i), { from }); }
  const from = grabbedFrom ?? G.locKey(dieOf(key)), to = G.hit(g.n, cx, cy);
  return !!to && (to === 'pool' ? 'pool' : G.locKey(to)) !== from && act({ t: 'move', id: key, from, to });
}

// ---------- Zeiger: ziehen, antippen, verschieben, zoomen ----------
const toTable = e => {
  const r = view.getBoundingClientRect();
  return { x: (e.clientX - r.left - cam.x) / cam.s / U, y: (e.clientY - r.top - cam.y) / cam.s / U };
};
const pointers = new Map();
let pan = null;
view.addEventListener('pointerdown', e => {
  if (!g || e.target.closest('input, button')) return;
  if (e.button === 2) return startArrow(e, e.target.closest('.piece')?.dataset.key);
  if (e.button) return;
  document.activeElement?.blur();
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  view.setPointerCapture(e.pointerId);
  clearTimeout(pressTimer);
  if (pointers.size === 2) { if (held) cancelHeld(); endArrow(); pan = null; return; }
  const el = e.target.closest('.piece'), pt = toTable(e);
  const fixed = !!el && !haunting() && !!fixedRow(el.dataset.key); // gesperrte Karten verhalten sich wie der Tisch
  if (el && !fixed && !held && (g.players.some(owns) || haunting())) {
    const key = el.dataset.key, pos = home(key);
    held = { key, el, id: e.pointerId, dx: pt.x - pos.x, dy: pt.y - pos.y, sx: e.clientX, sy: e.clientY, moving: false, ghost: haunting(), from: isDie(key) ? G.locKey(dieOf(key)) : undefined };
  } else if (!held) pan = { id: e.pointerId, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, moved: false, fixed };
  if (el && e.pointerType === 'touch') pressTimer = setTimeout(longPress, 450, e, el.dataset.key);
});
view.addEventListener('pointermove', e => {
  const prev = pointers.get(e.pointerId), now = { x: e.clientX, y: e.clientY };
  if (!prev) return;
  if (pointers.size === 2) {
    const other = [...pointers].find(([id]) => id !== e.pointerId)[1];
    const dist = a => Math.hypot(a.x - other.x, a.y - other.y), mid = a => ({ x: (a.x + other.x) / 2, y: (a.y + other.y) / 2 });
    cam.x += mid(now).x - mid(prev).x;
    cam.y += mid(now).y - mid(prev).y;
    zoom(dist(now) / (dist(prev) || 1), mid(now).x, mid(now).y);
  } else if (held?.id === e.pointerId) {
    if (!held.moving && Math.hypot(now.x - held.sx, now.y - held.sy) < 6) return;
    if (!held.moving) {
      held.moving = true;
      select(null);
      clearArrows(held.key);
      if (!held.ghost) { held.el.classList.add('held'); held.el.style.zIndex = 999; }
    }
    const pt = toTable(e);
    held.x = pt.x - held.dx;
    held.y = pt.y - held.dy;
    if (held.ghost) {
      Object.assign(held, G.tether(home(held.key), held.x, held.y));
      ghosts.lift(you, held.key, held.x, held.y);
    } else place(held.el, held.x, held.y);
  } else if (pan?.id === e.pointerId) {
    if (Math.hypot(now.x - pan.sx, now.y - pan.sy) > 6) { pan.moved = true; view.classList.add('pan'); }
    cam.x += now.x - pan.x;
    cam.y += now.y - pan.y;
    Object.assign(pan, now);
    applyCam();
  }
  pointers.set(e.pointerId, now);
});
// Eigener Zeiger für die anderen
const sender = makeSender(d => post(`api/rooms/${code}`, { t: 'ptr', ...d }));
function sendPointer(p) {
  const rest = p.key && home(p.key);
  sender.send({ ...p, ...(rest && { at: [rest.x, rest.y] }) });
}
view.addEventListener('pointermove', e => {
  if (g?.phase !== 'play' || !(g.players.some(owns) || haunting())) return;
  if (haunting()) return haunt(toTable(e));
  lastAt = toTable(e);
  sendPointer({ ...lastAt, ...(held?.moving && { key: held.key, kx: held.x, ky: held.y }) });
});
view.addEventListener('pointerleave', () => { if (g?.phase === 'play' && haunting()) haunt({}); else if (g?.phase === 'play' && g.players.some(owns)) sendPointer({}); });

let lastAt = {};
function cancelHeld() {
  if (held.ghost) return letGo();
  held.el.classList.remove('held');
  held = null;
  render();
  sendPointer(lastAt);
}
// ---------- Geist: zeigt nur etwas, verändert nichts ----------
let hauntAt = {};
function haunt(pt = hauntAt) {
  hauntAt = pt;
  sendPointer({ ...pt, name: ghostName(), ...(held?.moving && { key: held.key, kx: held.x, ky: held.y }) });
}
function letGo() {
  held = null;
  ghosts.drop(you);
  haunt();
}
async function up(e) {
  if (!pointers.delete(e.pointerId)) return;
  view.classList.remove('pan');
  const pt = toTable(e);
  if (held?.id === e.pointerId) {
    const h = held;
    if (!h.moving && !sel && e.type === 'pointerup') { // Klick auf den Pfeil, auch wenn darunter ein anderes Teil liegt
      const line = !arrows.touching(h.key, haunting() ? you : undefined) && arrows.at(pt.x, pt.y, haunting() ? you : undefined);
      if (line) { held = null; return clearArrows(line.from, line.by); }
    }
    if (!h.moving) clearArrows(h.key);
    if (h.ghost) return letGo();
    if (e.type === 'pointercancel') return cancelHeld();
    if (!h.moving) { // angetippt: auswählen oder den gewählten Würfel auf dieses Feld setzen
      held = null;
      const k = sel;
      if (k && k !== h.key && isDie(k) && isDie(h.key) && G.hit(g.n, pt.x, pt.y) !== 'pool') { select(null); drop(k, 0, 0, pt.x, pt.y); }
      else select(k === h.key ? null : h.key);
      return;
    }
    const cx = h.x + h.el.offsetWidth / U / 2, cy = h.y + h.el.offsetHeight / U / 2;
    sender.forget(h.key);
    const sent = drop(h.key, h.x, h.y, cx, cy, h.from);
    if (!sent) return cancelHeld();
    await sent;
    h.el.classList.remove('held');
    if (held === h) held = null;
    render();
  } else if (pan?.id === e.pointerId) {
    const hit = !pan.moved && !sel && e.type === 'pointerup' && arrows.at(pt.x, pt.y, haunting() ? you : undefined);
    if (hit) clearArrows(hit.from, hit.by);
    else if (!pan.moved && !sel && pan.fixed) toast('Die Reihenfolge ist gesperrt. Das Schloss daneben öffnet sie.');
    if (!pan.moved && sel && e.type === 'pointerup') { const k = sel; select(null); drop(k, pt.x - .5, pt.y - .5, pt.x, pt.y); }
    pan = null;
  }
}
// ---------- Pfeile: mit der rechten Maustaste oder nach langem Drücken ----------
const arrows = makeArrows({
  stage, unit: U,
  center(to) {
    if (typeof to === 'object') { // Feld: gilt nur, solange es frei ist
      if (!g.players.includes(to.p) || G.at(g, to.p, to.r, to.c)) return null;
      const s = G.slotPos(g.n, to.p, to.r, to.c);
      return { x: s.x + .5, y: s.y + .5 };
    }
    const e = els.get(to), pos = e && home(to);
    return pos && { x: pos.x + e.offsetWidth / U / 2, y: pos.y + e.offsetHeight / U / 2 };
  },
});
const canDraw = () => g.phase === 'play' && (g.players.some(owns) || haunting());
const colorOf = by => COLORS[cardOf(by)];
function clearArrows(key, of = haunting() ? you : undefined) {
  if (!arrows.touching(key, of)) return;
  arrows.clearAt(key, of);
  post(`api/rooms/${code}`, { t: 'unarrow', key, of }).catch(() => {});
}
let drawing = null, pressTimer;
function startArrow(e, key) {
  if (drawing || held?.moving || !key || !canDraw() || dieOf(key)?.locked) return;
  view.setPointerCapture(e.pointerId);
  drawing = { key, id: e.pointerId, sx: e.clientX, sy: e.clientY, moved: false, to: null };
}
function longPress(e, key) {
  if (pointers.size !== 1 || held?.moving || pan?.moved || !canDraw()) return;
  held = pan = null;
  startArrow(e, key);
  if (!drawing) return;
  drawing.touch = true;
  navigator.vibrate?.(15);
  els.get(key)?.classList.add('sel');
}
function endArrow() {
  clearTimeout(pressTimer);
  drawing = null;
  arrows.endPreview();
}
view.addEventListener('pointermove', e => {
  if (drawing?.id !== e.pointerId) return;
  if (!drawing.moved && Math.hypot(e.clientX - drawing.sx, e.clientY - drawing.sy) < 6) return;
  drawing.moved = true;
  const pt = toTable(e), over = document.elementFromPoint(e.clientX, e.clientY)?.closest('.piece')?.dataset.key, slot = G.hit(g.n, pt.x, pt.y);
  const to = over ?? (slot?.p ? slot : null);
  drawing.to = G.arrowOk(g, drawing.key, to) ? to : null;
  arrows.preview(drawing.key, drawing.to, pt, colorOf(you));
});
function finishArrow(e) {
  if (drawing?.id !== e.pointerId) return;
  const { key, to, moved, touch } = drawing;
  endArrow();
  select(null);
  if (e.type === 'pointercancel') return;
  if (!moved) { // nur geklickt: Pfeile an diesem Teil weg, auf dem Handy wie Antippen
    clearArrows(key);
    if (touch && !haunting() && !fixedRow(key)) select(key);
  } else if (to && arrows.has(you, key, to)) clearArrows(key, you); // derselbe Pfeil noch einmal nimmt ihn zurück
  else if (to && G.arrowOk(g, key, to)) {
    arrows.show({ by: you, from: key, to }, colorOf(you));
    post(`api/rooms/${code}`, { t: 'arrow', from: key, to }).catch(() => {});
  }
}
view.addEventListener('pointerup', finishArrow);
view.addEventListener('pointercancel', finishArrow);
view.addEventListener('contextmenu', e => { if (!e.target.closest('input')) e.preventDefault(); });

view.addEventListener('pointerup', up);
view.addEventListener('pointercancel', up);
view.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(-e.deltaY * (e.deltaMode ? .05 : .0015)), e.clientX, e.clientY); }, { passive: false });

const cursors = new Map(); // Gerät -> Element
const ghosts = makeGhosts({ add, place, pieceOf: key => els.get(key), homeOf: home });
const ghostName = () => $('ghostName').value.trim();
// ---------- Bewegungen der anderen abspielen ----------
const tracks = new Map(), drags = new Map(); // Gerät -> Track, gezogenes Teil -> { by, home }
const near = (a, b) => Math.abs(a.x - b.x) < .02 && Math.abs(a.y - b.y) < .02;
let playing = 0, lastFrame = 0;
function receive(m) {
  if (!tracks.has(m.by)) tracks.set(m.by, new Track());
  tracks.get(m.by).push(m, performance.now());
  if (!playing) { lastFrame = performance.now(); playing = requestAnimationFrame(playFrame); }
}
function playFrame() {
  const now = performance.now(), step = Math.min(100, now - lastFrame);
  lastFrame = now;
  playing = 0;
  if (g?.phase !== 'play') return tracks.clear();
  let more = false;
  for (const [by, track] of tracks) {
    const s = track.play(now, step);
    if (s) s.ghost ? ghosts.point({ ...s, by }) : remotePointer({ ...s, by });
    more ||= !s?.done;
  }
  if (more) playing = requestAnimationFrame(playFrame);
}
function release(key, wait = 0) { // Teil kehrt zurück, falls es nicht gerade abgelegt wurde
  const drag = drags.get(key);
  if (!drag) return;
  clearTimeout(drag.timer);
  drag.timer = setTimeout(() => { if (drags.get(key) === drag) { drags.delete(key); if (g?.phase === 'play') render(); } }, wait);
}
function dropOffline() { for (const [key, { by }] of drags) if (!online.has(by)) release(key); }
function cardOf(by) { // Karte eines Geräts, bei mehreren die, die gerade dran ist
  const cards = g.players.filter(p => g.info[p].owner === by);
  return cards.includes(g.players[g.turn]) ? g.players[g.turn] : cards[0];
}
function remotePointer({ by, x, y, key, kx, ky, at }) {
  const e = els.get(key), rest = e && home(key);
  // Passt der Ruheplatz nicht mehr, wurde das Teil inzwischen abgelegt
  const valid = rest && at && near({ x: at[0], y: at[1] }, rest) && held?.key !== key;
  for (const [k, d] of drags) if (d.by === by && !(valid && k === key) && !d.ending) { d.ending = true; release(k, 400); }
  if (valid) {
    let d = drags.get(key);
    if (d?.by !== by || d.ending) {
      clearTimeout(d?.timer);
      d = { by, home: rest };
      drags.set(key, d);
      e.classList.add('remote');
    }
    place(e, kx, ky);
    clearTimeout(d.timer);
    d.timer = setTimeout(release, 15000, key);
  }
  const p = cardOf(by);
  if (!p) return;
  let c = cursors.get(by);
  if (!c) {
    c = add('div', 'cursor', x ?? 0, y ?? 0);
    c.innerHTML = '<svg width="22" height="26" viewBox="0 0 22 26"><path d="M2 2V21L7.5 16L11 24L15 22L11.5 14.5H19Z" fill="var(--c)" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></svg><span></span>';
    cursors.set(by, c);
  }
  c.classList.toggle('gone', x === null || y === null);
  if (x !== null && y !== null) place(c, x, y);
  if (c.dataset.p !== p) c.style.setProperty('--c', COLORS[c.dataset.p = p]);
  if (c.lastChild.textContent !== nameOf(p)) c.lastChild.textContent = nameOf(p);
  clearTimeout(c.timer);
  c.timer = setTimeout(() => c.classList.add('gone'), 15000);
}

// ---------- Kamera ----------
function applyCam() {
  fitted = false;
  stage.style.setProperty('--inv', 1 / cam.s); // Mauszeiger bleiben beim Zoomen gleich groß
  stage.style.transform = `translate(${cam.x}px, ${cam.y}px) scale(${cam.s})`;
}
function zoom(f, cx, cy) {
  const r = view.getBoundingClientRect(), s = Math.min(2.5, Math.max(.08, cam.s * f)), k = s / cam.s;
  const x = cx - r.left, y = cy - r.top;
  cam = { s, x: x - (x - cam.x) * k, y: y - (y - cam.y) * k };
  applyCam();
}
function fit() {
  const w = stage.offsetWidth, h = stage.offsetHeight, s = Math.min(view.clientWidth / w, view.clientHeight / h);
  cam = { s, x: (view.clientWidth - w * s) / 2, y: (view.clientHeight - h * s) / 2 };
  applyCam();
  fitted = true;
}
new ResizeObserver(() => fitted && !$('game').hidden && fit()).observe(view);

// ---------- Leiste ----------
$('next').onclick = () => act({ t: 'next' });
$('prev').onclick = () => act({ t: 'prev' });
$('fit').onclick = fit;
for (const b of document.querySelectorAll('.link')) b.onclick = () => (navigator.clipboard?.writeText(location.href) ?? Promise.reject())
  .then(() => toast('Link kopiert. Schick ihn deiner Runde.'), () => prompt('Link für deine Runde:', location.href));
$('reset').onclick = () => { $('confirm').returnValue = ''; $('confirm').showModal(); };
$('confirm').onclose = () => { const t = $('confirm').returnValue; if (['recall', 'reset', 'lobby'].includes(t)) act({ t }); };
$('auto').onclick = () => {
  if (auto) return act({ t: 'auto', value: false });
  const d = $('confirmAuto');
  d.returnValue = '';
  d.showModal();
};
$('confirmAuto').onclose = () => { if ($('confirmAuto').returnValue === 'auto') act({ t: 'auto', value: true }); };
function askReroll(p) {
  const l = G.luck([g.info[p].roll]), d = $('confirmReroll');
  $('rerollText').textContent = `${nameOf(p)} hat ${l.sum} gewürfelt (Glück ${l.pct} %). Alle 13 Würfel kommen weg und werden neu geworfen. Der neue Wurf zählt, auch wenn er schlechter ist.`;
  d.returnValue = '';
  d.onclose = () => { if (d.returnValue === 'reroll') act({ t: 'reroll', p }); };
  d.showModal();
}
addEventListener('keydown', e => { if (e.key === 'Escape') select(null); });

$('ghostName').value = store.get('party-roll-ghost') ?? '';
$('ghostName').onchange = () => store.set('party-roll-ghost', ghostName());
$('ghostName').onkeydown = e => { if (e.key === 'Enter') e.target.blur(); };
initLobby({ act });
open();
