import * as G from './game.mjs';
const $ = id => document.getElementById(id), U = 100;
const me = Math.random().toString(36).slice(2, 12);
const stage = $('stage'), view = $('view');
let code, g, events, ui, wereWaiting = false, els = new Map(), sel = null, held = null, cam = { s: 1, x: 0, y: 0 }, fitted = true;

// ---------- Server ----------
async function post(path, data) {
  const r = await fetch(path, { method: 'POST', body: JSON.stringify(data) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Der Server antwortet nicht.');
  return j;
}
const errorText = e => (e instanceof TypeError ? 'Keine Verbindung zum Server.' : e.message);
const act = op => post(`api/rooms/${code}`, op).catch(e => { toast(errorText(e)); if (g) render(); });
let toastTimer;
function toast(msg) {
  $('toast').textContent = msg;
  $('toast').classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('on'), 3200);
}

// ---------- Startseite ----------
function showStart(msg = '') {
  $('game').hidden = true;
  $('start').hidden = false;
  $('startError').textContent = msg;
}
for (const r of document.querySelectorAll('[name=n]')) r.onchange = () => { $('preview').src = `img/tisch_${r.value}.svg`; };
$('create').onclick = async () => {
  $('create').disabled = true;
  try { location.hash = (await post('api/rooms', { n: +document.querySelector('[name=n]:checked').value })).code; }
  catch (e) { $('startError').textContent = errorText(e); }
  $('create').disabled = false;
};
async function open() {
  events?.close();
  events = null;
  lost = false;
  code = location.hash.slice(1);
  g = sel = held = null;
  if (!/^[\w-]{8}$/.test(code)) return showStart(code ? 'Der Link ist unvollständig.' : '');
  const r = await fetch(`api/rooms/${code}`).catch(() => null);
  if (!r?.ok) return showStart(r?.status === 404 ? 'Diesen Tisch gibt es nicht (mehr).' : 'Keine Verbindung zum Server.');
  build((await r.json()).n);
  $('start').hidden = true;
  $('game').hidden = false;
  fit();
  connect();
}
let lost = false;
function connect() {
  const es = events = new EventSource(`api/rooms/${code}/events`);
  events.onmessage = e => {
    const m = JSON.parse(e.data);
    if (lost) { lost = false; toast('Wieder verbunden.'); }
    if (m.t === 'state') { const first = !g; g = m.game; render(first); }
    else if (m.by !== me) remoteDrag(m);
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
const place = (e, x, y) => { e.style.left = x * U + 'px'; e.style.top = y * U + 'px'; };
const img = src => Object.assign(new Image(), { src: `img/${src}.svg`, alt: '', draggable: false });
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
// Klammern nötig: gibt ein on...-Handler false zurück, verwirft der Browser den Tastendruck
const blurOnEnter = e => { if (e.key === 'Enter') e.target.blur(); };
// Textfeld, das beim Tippen leicht verzögert und beim Verlassen sofort sendet
function textField(cls, x, y, maxLength, ariaLabel, op) {
  const e = add('input', cls, x, y, { maxLength, ariaLabel, autocomplete: 'off' });
  const flush = () => {
    if (!e.pending) return;
    clearTimeout(e.pending);
    e.pending = 0;
    act(op(e.value));
  };
  e.oninput = () => { clearTimeout(e.pending); e.pending = setTimeout(flush, 250); };
  e.onblur = flush;
  e.onkeydown = blurOnEnter;
  return e;
}
const make = (tag, cls, text = '') => Object.assign(document.createElement(tag), { className: cls, textContent: text });
function luckBox(cls, x, y) { // Text und Balken: 0 % Pech, 50 % Durchschnitt, 100 % Glück
  const e = add('div', cls, x, y), bar = make('div', 'bar');
  bar.append(make('i', ''));
  e.append(make('span', ''), bar);
  return e;
}
function showLuck(e, l, label) {
  e.hidden = !l;
  if (!l) return;
  e.firstChild.textContent = `${label} ${l.sum}, Glück ${l.pct} %`;
  e.querySelector('i').style.width = l.pct + '%';
  e.title = `${l.dice} Würfel, Schnitt ${l.avg.toFixed(2).replace('.', ',')}. Besser als ${l.pct} % aller Würfe mit ${l.dice}W6.`;
}
function build(n) {
  stage.replaceChildren();
  els = new Map();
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
    for (const [field, x, width, label] of [['name', 1.04, 396, 'Name'], ['klasse', 5.12, 270, 'Klasse']]) {
      f[field] = textField('field', s.x + x, s.y + .18, 24, `${label} von Spieler ${p}`, value => ({ t: 'text', p, field, value }));
      f[field].style.width = width + 'px';
    }
    f.roll = add('button', 'roll primary', s.x + .2, s.y + 1.22, { textContent: '13W6 würfeln', ariaLabel: `13W6 würfeln für Spieler ${p}` });
    f.roll.onclick = () => { f.roll.disabled = true; act({ t: 'roll', p }).then(() => { f.roll.disabled = false; }); };
    f.rolled = add('p', 'rolled', s.x + .2, s.y + 1.26);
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
  for (const s of G.STATS) {
    const c = piece(`c:${s}`, 'wert', `wert_${s}`, 2, 10, `Karte ${s}`);
    if (G.BACKWARD.includes(s)) c.append(make('span', 'back', '◀ rückwärts'));
  }
  for (const p of G.LETTERS.slice(0, n)) piece(`p:${p}`, 'spieler', `spieler_${p}`, 2, 15, `Spielerkarte ${p}`).append(document.createElement('span'));
  ui.glow = add('div', '', 0, 0, { id: 'glow', hidden: true });
  piece('m:step', '', 'schritt', 3, 9, 'Schrittmarke');
  piece('m:turn', '', 'am_zug', 3, 14, 'Zugmarke');
}

// ---------- Anzeige ----------
const nameOf = p => g.info[p].name.trim() || `Spieler ${p}`;
const setText = (e, v) => { if (document.activeElement !== e && !e.pending && e.value !== v) e.value = v; };
const isDie = key => !key.includes(':');
const dieOf = key => g.pieces.find(d => d.id === key);
function home(key) { // Ruheposition eines Teils laut Zustand
  if (key === 'm:step') return G.stepPos(g.step);
  if (key === 'm:turn') return G.turnPos(g.turn);
  if (key.startsWith('c:')) return G.cardPos(g.order.indexOf(key.slice(2)));
  if (key.startsWith('p:')) return G.playerPos(g.players.indexOf(key.slice(2)));
  return G.piecePos(g.n, dieOf(key));
}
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
  e.firstChild.textContent = d.have === null ? `Gewünscht ${d.need}, das sind ${(d.need / d.slots).toFixed(1).replace('.', ',')} pro Würfel`
    : `Gewünscht ${d.need}, da ${d.have}: ${over ? `${-gap} zu viel` : gap ? `${gap} übrig` : 'passt genau'}`;
  e.querySelector('i').style.width = Math.min(100, (d.need / (d.have ?? d.slots * 6)) * 100) + '%';
  e.title = `Für alle Ziele fehlen noch ${d.need} Augen auf ${d.slots} Feldern.`
    + (d.have === null ? ' Ein Würfel bringt im Schnitt 3,5.' : ` Die ${d.slots} besten Würfel im Pool bringen zusammen ${d.have}.`)
    + (d.open ? ` ${d.open === 1 ? 'Ein Wert ohne Ziel zählt' : `${d.open} Werte ohne Ziel zählen`} nicht mit.` : '');
}
function render(first) {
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
    if (held?.key === key && held.moving) continue;
    e.classList.remove('remote');
    const pos = home(key);
    place(e, pos.x, pos.y);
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
    f.roll.hidden = !!i.roll;
    f.rolled.hidden = !i.roll;
    if (i.roll) f.rolled.replaceChildren(...i.roll.map((c, k) => Object.assign(document.createElement('span'), { textContent: `${c}×${k + 1}` })));
    showGrand(f.grand, p);
    f.targets.forEach((e, r) => { setText(e, i.targets[r]); showHint(f.hints[r], G.compare(g, p, r)); });
    showLuck(f.luck, i.roll && G.luck([i.roll]), 'Wurf');
    place(f.luck, 2 + 3 * g.players.indexOf(p), 16);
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
  showStatus();
  select(sel);
  if (first) { void stage.offsetWidth; stage.classList.remove('still'); }
}
function showStatus() {
  const w = G.waiting(g), b = s => Object.assign(document.createElement('b'), { textContent: s }), st = $('status');
  if (w.length) st.replaceChildren('Noch nicht gewürfelt: ', b(w.map(nameOf).join(', ')));
  else if (g.done) st.replaceChildren('Alle Werte gewählt. Jetzt darf jeder einmal bei sich und einmal mit einem Mitspieler tauschen.');
  else st.replaceChildren(`Runde ${g.step < 6 ? 1 : 2}: `, b(nameOf(g.players[g.turn])), ' wählt einen Würfel für ', b(G.currentStat(g)), G.isBackward(g) ? ' (rückwärts)' : '');
  $('next').disabled = g.done || !!w.length;
  $('prev').disabled = !!w.length || (!g.done && !g.step && !g.turn);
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
  if (key === 'm:turn') return index('turn', g.turn, g.n, G.turnPos);
  if (key.startsWith('c:')) { const from = g.order.indexOf(key.slice(2)); return index('order', from, 6, G.cardPos, { from }); }
  if (key.startsWith('p:')) { const from = g.players.indexOf(key.slice(2)); return index('players', from, g.n, G.playerPos, { from }); }
  const from = grabbedFrom ?? G.locKey(dieOf(key)), to = G.hit(g.n, cx, cy);
  return !!to && (to === 'pool' ? 'pool' : G.locKey(to)) !== from && act({ t: 'move', id: key, from, to });
}

// ---------- Zeiger: ziehen, antippen, verschieben, zoomen ----------
const toTable = e => {
  const r = view.getBoundingClientRect();
  return { x: (e.clientX - r.left - cam.x) / cam.s / U, y: (e.clientY - r.top - cam.y) / cam.s / U };
};
const pointers = new Map();
let pan = null, busy = null, lastSent = 0;
view.addEventListener('pointerdown', e => {
  if (!g || e.button || e.target.closest('input, button')) return;
  document.activeElement?.blur();
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  view.setPointerCapture(e.pointerId);
  if (pointers.size === 2) { if (held) cancelHeld(); pan = null; return; }
  const el = e.target.closest('.piece'), pt = toTable(e);
  if (el && !held) {
    const key = el.dataset.key, pos = home(key);
    held = { key, el, id: e.pointerId, dx: pt.x - pos.x, dy: pt.y - pos.y, sx: e.clientX, sy: e.clientY, moving: false, from: isDie(key) ? G.locKey(dieOf(key)) : undefined };
  } else if (!el) pan = { id: e.pointerId, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, moved: false };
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
      held.el.classList.add('held');
      held.el.style.zIndex = 999;
    }
    const pt = toTable(e);
    held.x = pt.x - held.dx;
    held.y = pt.y - held.dy;
    place(held.el, held.x, held.y);
    if (!busy && performance.now() - lastSent > 60) {
      lastSent = performance.now();
      busy = showDrag(held.key, held).finally(() => { busy = null; });
    }
  } else if (pan?.id === e.pointerId) {
    if (Math.hypot(now.x - pan.sx, now.y - pan.sy) > 6) { pan.moved = true; view.classList.add('pan'); }
    cam.x += now.x - pan.x;
    cam.y += now.y - pan.y;
    Object.assign(pan, now);
    applyCam();
  }
  pointers.set(e.pointerId, now);
});
const showDrag = (key, { x, y }) => post(`api/rooms/${code}`, { t: 'drag', by: me, key, x, y }).catch(() => {});
function cancelHeld() {
  const { key, el } = held;
  el.classList.remove('held');
  held = null;
  render();
  showDrag(key, home(key));
}
async function up(e) {
  if (!pointers.delete(e.pointerId)) return;
  view.classList.remove('pan');
  const pt = toTable(e);
  if (held?.id === e.pointerId) {
    const h = held;
    if (e.type === 'pointercancel') return cancelHeld();
    if (!h.moving) { // angetippt: auswählen oder den gewählten Würfel auf dieses Feld setzen
      held = null;
      const k = sel;
      if (k && k !== h.key && isDie(k) && isDie(h.key) && G.hit(g.n, pt.x, pt.y) !== 'pool') { select(null); drop(k, 0, 0, pt.x, pt.y); }
      else select(k === h.key ? null : h.key);
      return;
    }
    const cx = h.x + h.el.offsetWidth / U / 2, cy = h.y + h.el.offsetHeight / U / 2;
    if (busy) await busy; // damit keine Vorschau nach dem Ablegen ankommt
    if (held !== h) return;
    const sent = drop(h.key, h.x, h.y, cx, cy, h.from);
    if (!sent) return cancelHeld();
    await sent;
    h.el.classList.remove('held');
    if (held === h) held = null;
    render();
  } else if (pan?.id === e.pointerId) {
    if (!pan.moved && sel && e.type === 'pointerup') { const k = sel; select(null); drop(k, pt.x - .5, pt.y - .5, pt.x, pt.y); }
    pan = null;
  }
}
view.addEventListener('pointerup', up);
view.addEventListener('pointercancel', up);
view.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(-e.deltaY * (e.deltaMode ? .05 : .0015)), e.clientX, e.clientY); }, { passive: false });

const remoteTimers = new Map();
function remoteDrag({ key, x, y }) {
  const e = els.get(key);
  if (!e || !g || held?.key === key) return;
  e.classList.add('remote');
  e.style.zIndex = 998;
  place(e, x, y);
  clearTimeout(remoteTimers.get(key)); // bricht der andere ab, kehrt das Teil zurück
  remoteTimers.set(key, setTimeout(() => g && e.classList.contains('remote') && render(), 1500));
}

// ---------- Kamera ----------
function applyCam() {
  fitted = false;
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
$('link').onclick = () => (navigator.clipboard?.writeText(location.href) ?? Promise.reject())
  .then(() => toast('Link kopiert. Schick ihn deiner Runde.'), () => prompt('Link für deine Runde:', location.href));
$('reset').onclick = () => { $('confirm').returnValue = ''; $('confirm').showModal(); };
$('confirm').onclose = () => { if ($('confirm').returnValue === 'yes') act({ t: 'reset' }); };
addEventListener('keydown', e => { if (e.key === 'Escape') select(null); });

open();
