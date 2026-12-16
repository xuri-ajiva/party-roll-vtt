// Lobby: Karten ausfüllen, beitreten, bereit melden
import * as G from './game.mjs';
import { aims } from './optimizer.mjs';
import { bindField, COLORS, make, num, setText, store } from './ui.mjs';
const $ = id => document.getElementById(id);
const PROFILE = 'party-roll-card', RULES = Object.keys(G.RULES);

let g, act, you, online = new Set(), tiles, draft, extra = false, watching = false, startsAt = 0;

function tile(p) { // p = null: die eigene, noch nicht beigetretene Karte
  const t = { el: make('article', 'card'), goals: [] };
  const save = (op, key) => value => (p ? act({ p, ...op, ...(key ? { [key]: value } : { value }) }) : refreshDraft());
  t.el.style.setProperty('--c', p ? COLORS[p] : '#45666d');
  const head = make('div', 'cardhead');
  t.badge = make('b', '', p ?? '+');
  t.name = bindField(make('input'), save({ t: 'text', field: 'name' }));
  Object.assign(t.name, { placeholder: 'Name', maxLength: 24, ariaLabel: 'Name' });
  head.append(t.badge, t.name);
  t.klasse = bindField(make('input', 'klasse'), save({ t: 'text', field: 'klasse' }));
  Object.assign(t.klasse, { placeholder: 'Klasse', maxLength: 24, ariaLabel: 'Klasse' });
  const goals = make('div', 'goals');
  G.STATS.forEach((s, r) => {
    const l = make('label', '', s), e = bindField(make('input'), save({ t: 'target', r }));
    Object.assign(e, { maxLength: 8, ariaLabel: `Wunschwert ${s}` });
    l.append(e);
    goals.append(l);
    t.goals.push(e);
  });
  t.sum = make('p', 'cardsum');
  t.aim = make('p', 'cardaim');
  t.foot = make('div', 'cardfoot');
  t.state = make('span', 'state');
  t.main = make('button', 'primary');
  t.side = make('button');
  t.foot.append(t.state, t.side, t.main);
  t.el.append(head, t.klasse, goals, t.sum, t.aim, t.foot);
  $('cards').append(t.el);
  return t;
}
const sumText = (state, p) => {
  const goals = G.STATS.map((s, r) => G.wanted(state, p, r)).filter(v => v !== null);
  return goals.length ? `Wunsch zusammen ${goals.reduce((a, v) => a + v, 0)}, das sind ${num(G.wishes(state, [p]).perDie)} pro Würfel` : 'Keine Wunschwerte';
};
const draftCard = () => ({ name: draft.name.value, klasse: draft.klasse.value, targets: draft.goals.map(e => e.value) });
function refreshDraft() { draft.sum.textContent = sumText({ info: { X: draftCard() } }, 'X'); }

export function initLobby(actions) {
  act = actions.act;
  tiles = Object.fromEntries(G.LETTERS.map(p => [p, tile(p)]));
  for (const p of G.LETTERS) {
    const t = tiles[p];
    t.main.onclick = () => act({ t: 'ready', p, value: !g.info[p].ready });
    t.side.onclick = () => act({ t: t.side.dataset.t, p });
  }
  draft = tile(null);
  let saved = {};
  try { saved = JSON.parse(store.get(PROFILE)) ?? {}; } catch { /* erster Besuch */ }
  draft.name.value = saved.name ?? '';
  draft.klasse.value = saved.klasse ?? '';
  draft.goals.forEach((e, r) => { e.value = saved.targets?.[r] ?? '10'; });
  draft.main.textContent = 'Beitreten';
  draft.side.onclick = () => { if (extra) extra = false; else watching = true; renderLobby(); };
  $('play').onclick = () => { watching = false; renderLobby(); draft.name.focus(); };
  draft.main.onclick = async () => {
    const card = draftCard();
    draft.main.disabled = true;
    if (!extra) store.set(PROFILE, JSON.stringify(card));
    if (await act({ t: 'join', ...card })) extra = false;
    draft.main.disabled = false;
    renderLobby();
  };
  refreshDraft();
  $('addCard').onclick = () => {
    extra = true;
    draft.name.value = draft.klasse.value = '';
    for (const e of draft.goals) e.value = '10';
    refreshDraft();
    renderLobby();
    draft.name.focus();
  };
  for (const what of RULES) $(`rule-${what}`).onchange = e => act({ t: 'rule', what, value: e.target.checked });
  setInterval(() => { if (startsAt && g?.phase === 'lobby') showStatus(); }, 200);
}
export function resetLobby() { extra = watching = false; } // anderer Tisch
export function setCountdown(ms) { startsAt = ms ? performance.now() + ms : 0; if (g?.phase === 'lobby') showStatus(); }

function showStatus() {
  const ready = g.players.filter(p => g.info[p].ready).length, n = g.players.length;
  $('lobbyStatus').textContent = startsAt ? `Los geht's in ${Math.max(1, Math.ceil((startsAt - performance.now()) / 1000))} …`
    : n < G.MIN_PLAYERS ? 'Schick den Link an deine Runde. Ab 2 Spielern kann es losgehen.'
    : `${ready} von ${n} bereit. Es geht los, sobald alle bereit sind.`;
}
export function renderLobby(state = g, id = you, ids = online) {
  g = state; you = id; online = ids;
  if (g?.phase !== 'lobby') return;
  const mine = g.players.filter(p => g.info[p].owner === you);
  for (const p of G.LETTERS) {
    const t = tiles[p], i = g.info[p];
    t.el.hidden = !i;
    if (!i) continue;
    const own = i.owner === you, here = online.has(i.owner), locked = !own || i.ready;
    if (t.owner !== i.owner) { t.owner = i.owner; if (t.el.contains(document.activeElement)) document.activeElement.blur(); }
    t.el.classList.toggle('mine', own);
    t.el.classList.toggle('ready', i.ready);
    for (const e of [t.name, t.klasse, ...t.goals]) e.disabled = locked;
    setText(t.name, i.name);
    setText(t.klasse, i.klasse);
    t.name.placeholder = own ? 'Name' : `Spieler ${p}`;
    t.klasse.placeholder = own ? 'Klasse' : 'Klasse offen';
    t.goals.forEach((e, r) => setText(e, i.targets[r]));
    t.sum.textContent = sumText(g, p);
    const main = g.rules.auto && G.STATS.filter((s, r) => aims(g, p)[r].main);
    t.aim.textContent = main ? (main.length ? `Automatik zielt auf 18 bei ${main.join(' und ')}` : 'Automatik: kein Hauptwert erkannt') : '';
    t.state.textContent = !here ? 'Offline' : i.ready ? 'Bereit' : own ? '' : 'Füllt noch aus';
    t.main.hidden = !own;
    t.main.textContent = i.ready ? 'Doch nicht bereit' : 'Bereit';
    t.main.classList.toggle('primary', !i.ready);
    // Eigene Karte zurückziehen; verwaiste Karte übernehmen (ohne eigene Karte) oder entfernen
    t.side.hidden = own ? i.ready : here;
    t.side.dataset.t = !own && !mine.length ? 'claim' : 'leave';
    t.side.textContent = own ? 'Verlassen' : mine.length ? 'Entfernen' : 'Übernehmen';
  }
  for (const what of RULES) {
    $(`rule-${what}`).checked = g.rules[what];
    $(`rule-${what}`).disabled = !mine.length;
  }
  $('cards').classList.toggle('nogoals', !g.rules.targets);
  const full = g.players.length >= G.LETTERS.length;
  if (mine.length) watching = false;
  draft.el.hidden = full || watching || (mine.length > 0 && !extra);
  draft.side.textContent = extra ? 'Abbrechen' : 'Nur zuschauen';
  $('watch').hidden = !watching && !(full && !mine.length);
  $('play').hidden = full;
  $('watchText').textContent = `${full && !watching ? 'Der Tisch ist voll. ' : ''}Du schaust ${g.rules.ghosts ? 'als Geist ' : ''}zu, sobald es losgeht.`;
  $('addCard').hidden = full || !mine.length || extra;
  const w = G.wishes(g);
  $('team').textContent = w.slots ? `Alle zusammen wünschen sich ${num(w.perDie)} pro Würfel. Realistisch sind im Schnitt etwa 3,7.` : '';
  showStatus();
}
