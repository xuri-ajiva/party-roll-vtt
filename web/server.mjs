// Party Roll: ein Server ohne Abhängigkeiten.   node server.mjs   (PORT, HOST, DATA_DIR optional)
// Hört nur auf diesem Rechner. Freigabe z. B. mit: tailscale serve --bg 8080
import { createServer } from 'node:http';
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { extname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { apply, arrowOk, canStart, GHOST_RANGE, homePos, newGame, Refused, seated, start, target, upgrade, waiting } from './public/game.mjs';
import { plan } from './public/optimizer.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const PUBLIC = join(HERE, 'public');
const DATA = process.env.DATA_DIR || join(HERE, 'data');
const PORT = Number(process.env.PORT || 8080), HOST = process.env.HOST || '127.0.0.1';
const DAY = 864e5, KEEP = 30 * DAY, MAX_ROOMS = 500, COUNTDOWN = 3000;
const MIME = { '.html': 'text/html', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

// ---------- Dateien (einmal beim Start geladen, dadurch keine Pfade aus Anfragen) ----------
const files = new Map();
for (const e of readdirSync(PUBLIC, { recursive: true, withFileTypes: true })) {
  if (!e.isFile() || !MIME[extname(e.name)]) continue;
  const f = join(e.parentPath, e.name), raw = readFileSync(f);
  files.set('/' + relative(PUBLIC, f).split(sep).join('/'), { raw, gz: gzipSync(raw), type: MIME[extname(f)] + '; charset=utf-8' });
}
files.set('/', files.get('/index.html'));

// ---------- Tische ----------
const rooms = new Map(); // code -> { game, used, clients, timer, startTimer, auto }
const CODE = /^[\w-]{8}$/;
mkdirSync(DATA, { recursive: true });
for (const f of readdirSync(DATA)) {
  const code = f.replace(/\.json$/, '');
  if (!f.endsWith('.json') || !CODE.test(code)) continue;
  try {
    const { game, used } = JSON.parse(readFileSync(join(DATA, f), 'utf8'));
    rooms.set(code, { game: upgrade(game), used, clients: new Set() });
  }
  catch (e) { console.error(`Tisch ${code} ist nicht lesbar: ${e.message}`); }
}
function save(code, room) {
  clearTimeout(room.timer);
  room.timer = null;
  const f = join(DATA, `${code}.json`);
  writeFileSync(f + '.tmp', JSON.stringify({ game: room.game, used: room.used }));
  renameSync(f + '.tmp', f);
}
function cleanup() {
  for (const [code, r] of rooms) if (!r.clients.size && Date.now() - r.used > KEEP) {
    clearTimeout(r.timer);
    rooms.delete(code);
    rmSync(join(DATA, `${code}.json`), { force: true });
  }
}
cleanup();
setInterval(cleanup, DAY).unref();

const send = (room, msg) => { const s = `data: ${JSON.stringify(msg)}\n\n`; for (const c of room.clients) c.write(s); };
setInterval(() => { for (const r of rooms.values()) for (const c of r.clients) c.write(':\n\n'); }, 25e3).unref();

// Jedes Gerät hat ein geheimes Token. Alle anderen sehen nur diese daraus berechnete Kennung.
const publicId = me => (typeof me === 'string' && /^\w{16,64}$/.test(me) ? createHash('sha256').update(me).digest('hex').slice(0, 12) : null);
const online = room => new Set([...room.clients].map(c => c.id).filter(Boolean));
const sendOnline = room => send(room, { t: 'online', ids: [...online(room)] });

function changed(code, room) {
  room.used = Date.now();
  room.timer ??= setTimeout(save, 500, code, room);
  send(room, { t: 'state', game: room.game });
  checkStart(code, room);
}
// Sind alle bereit, läuft ein kurzer Countdown. Wer beitritt oder doch nicht bereit ist, bricht ihn ab.
function checkStart(code, room) {
  if (canStart(room.game) === !!room.startTimer) return;
  clearTimeout(room.startTimer);
  room.startTimer = null;
  if (canStart(room.game)) room.startTimer = setTimeout(() => {
    room.startTimer = null;
    if (start(room.game)) changed(code, room);
  }, COUNTDOWN);
  send(room, { t: 'starting', ms: room.startTimer ? COUNTDOWN : 0 });
}

// Zuschauer spuken als Geister am Tisch. Sie ändern nichts, und was sie anheben, bleibt nah am Original.
function haunt(room, msg, name) {
  const g = room.game, client = [...room.clients].find(c => c.id === msg.by), now = Date.now();
  if (g.phase !== 'play' || !g.rules.ghosts || !client || now - (client.haunted ?? 0) < 30) return;
  client.haunted = now;
  const home = msg.key ? homePos(g, msg.key) : null;
  if (!home || msg.path.some(p => Math.hypot(p[3] - home.x, p[4] - home.y) > GHOST_RANGE + 1)) msg.key = null;
  send(room, { ...msg, ghost: true, name: typeof name === 'string' ? name.trim().slice(0, 24) : '' });
}

// Pfeile sind wie Zeiger nur Anzeige und werden nicht gespeichert. Geister räumen nur ihre eigenen weg.
function arrow(room, by, op) {
  const g = room.game, client = [...room.clients].find(c => c.id === by), ghost = !seated(g, by), now = Date.now();
  if (g.phase !== 'play' || !client || (ghost && !g.rules.ghosts)) return;
  if (op.t === 'unarrow') {
    if (typeof op.key !== 'string' || !homePos(g, op.key)) return;
    const of = ghost ? by : /^[0-9a-f]{12}$/.exec(op.of)?.[0];
    return send(room, { t: 'unarrow', by, key: op.key, of });
  }
  if (!arrowOk(g, op.from, op.to) || now - (client.drew ?? 0) < 100) return;
  client.drew = now;
  const { from, to } = op;
  send(room, { t: 'arrow', by, from, to: typeof to === 'string' ? to : { p: to.p, r: to.r, c: to.c } });
}

// ---------- Automatik: verteilt die restlichen Würfel nach Plan, Zug für Zug ----------
const playing = g => g.phase === 'play' && !waiting(g).length;
function startAuto(code, room, by) {
  if (room.auto) return;
  if (!room.game.rules.auto) throw new Refused('Automatisches Wählen ist an diesem Tisch aus. Einschalten könnt ihr es in der Lobby.');
  if (!playing(room.game)) throw new Refused('Dafür müssen erst alle würfeln.');
  const todo = plan(room.game);
  if (!todo.length) throw new Refused('Es sind schon alle Würfel verteilt.');
  room.auto = { by, todo, rev: room.game.rev, delay: Math.max(180, Math.min(450, 22000 / todo.length)) };
  send(room, { t: 'auto', on: true });
  room.auto.timer = setTimeout(autoStep, 600, code, room);
}
function stopAuto(room, finished = false) {
  if (!room.auto) return;
  clearTimeout(room.auto.timer);
  room.auto = null;
  send(room, { t: 'auto', on: false, finished });
}
function autoStep(code, room) {
  const { game: g, auto } = room, act = op => apply(g, op, { by: auto.by });
  if (!playing(g)) return stopAuto(room);
  if (auto.rev !== g.rev) auto.todo = plan(g); // jemand hat dazwischen etwas geändert
  if (!auto.todo.length) return stopAuto(room, true);
  try {
    const t = target(g), next = g.done ? auto.todo[0] : auto.todo.find(s => s.p === t?.p && s.r === t.r && s.c === t.c);
    if (next) {
      const die = g.pieces.filter(d => !d.p && !d.locked && d.v === next.v).reduce((a, d) => (d.i > a.i ? d : a)); // oberster im Pool
      act({ t: 'move', id: die.id, from: 'pool', to: { p: next.p, r: next.r, c: next.c } });
      auto.todo = auto.todo.filter(s => s !== next);
    } else act({ t: 'next' });
  } catch (e) {
    if (!(e instanceof Refused)) console.error(e);
    return stopAuto(room);
  }
  auto.rev = g.rev;
  changed(code, room);
  if (!auto.todo.length) return stopAuto(room, true);
  auto.timer = setTimeout(autoStep, auto.delay, code, room);
}

// ---------- HTTP ----------
const json = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
};
async function body(req) {
  let s = '';
  for await (const chunk of req) { s += chunk; if (s.length > 4096) throw new Refused('Anfrage zu groß.'); }
  try { return JSON.parse(s); } catch { throw new Refused('Ungültige Anfrage.'); }
}

async function handle(req, res) {
  const { pathname: path, searchParams } = new URL(req.url, 'http://x');
  if (req.method === 'GET' && files.has(path)) {
    const f = files.get(path), gz = /\bgzip\b/.test(req.headers['accept-encoding'] || '');
    res.writeHead(200, {
      'content-type': f.type, 'cache-control': 'no-cache', vary: 'accept-encoding', 'x-content-type-options': 'nosniff',
      ...(gz && { 'content-encoding': 'gzip' }),
    });
    return res.end(gz ? f.gz : f.raw);
  }
  if (path === '/api/rooms' && req.method === 'POST') {
    if (rooms.size >= MAX_ROOMS) return json(res, 503, { error: 'Zu viele offene Tische.' });
    const code = randomBytes(6).toString('base64url'), room = { game: newGame(), used: Date.now(), clients: new Set() };
    rooms.set(code, room);
    save(code, room);
    return json(res, 201, { code });
  }
  const [, code, sub] = path.match(/^\/api\/rooms\/([\w-]{8})(\/events)?$/) ?? [];
  const room = code && rooms.get(code);
  if (!room) return json(res, 404, { error: 'Diesen Tisch gibt es nicht (mehr).' });

  if (sub && req.method === 'GET') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
    res.write(`retry: 1500\ndata: ${JSON.stringify({ t: 'state', game: room.game })}\n\n`);
    res.id = /^[0-9a-f]{12}$/.exec(searchParams.get('id'))?.[0];
    res.write(`data: ${JSON.stringify({ t: 'auto', on: !!room.auto })}\n\n`);
    room.clients.add(res);
    sendOnline(room);
    checkStart(code, room);
    res.on('close', () => { room.clients.delete(res); sendOnline(room); });
    return;
  }
  if (!sub && req.method === 'POST') {
    const op = await body(req), by = publicId(op?.me);
    if (op?.t === 'hello') return json(res, 200, { you: by });
    if (op?.t === 'ptr') { // Weg des Mauszeigers und des gezogenen Teils, nur Vorschau für die anderen
      const num = v => (Number.isFinite(v) ? Math.round(v * 100) / 100 : null);
      if (!Array.isArray(op.path)) return json(res, 200, {});
      const path = op.path.slice(0, 24).filter(p => Array.isArray(p) && Number.isFinite(p[0])).map(p => [0, 1, 2, 3, 4].map(i => num(p[i])));
      const key = typeof op.key === 'string' && op.key.length < 12 && path.every(p => p[3] !== null && p[4] !== null) ? op.key : null;
      const msg = { t: 'ptr', by, key, at: Array.isArray(op.at) ? [num(op.at[0]), num(op.at[1])] : null, path };
      if (!path.length) return json(res, 200, {});
      if (seated(room.game, by)) send(room, msg);
      else haunt(room, msg, op.name);
      return json(res, 200, {});
    }
    if (op?.t === 'arrow' || op?.t === 'unarrow') { arrow(room, by, op); return json(res, 200, {}); }
    if (op?.t === 'auto') {
      if (!seated(room.game, by)) throw new Refused('Du schaust nur zu.');
      if (op.value === true) startAuto(code, room, by);
      else stopAuto(room);
      return json(res, 200, {});
    }
    apply(room.game, op, { by, online: online(room), rand: () => randomInt(1, 7) });
    if (['recall', 'reset', 'lobby'].includes(op.t)) stopAuto(room); // neu gestartet wird von Hand
    changed(code, room);
    return json(res, 200, {});
  }
  json(res, 405, { error: 'Nicht erlaubt.' });
}

const server = createServer((req, res) => handle(req, res).catch(e => {
  if (!(e instanceof Refused)) console.error(e);
  if (res.headersSent) res.end();
  else json(res, e instanceof Refused ? 400 : 500, { error: e instanceof Refused ? e.message : 'Serverfehler.' });
}));
server.listen(PORT, HOST, () => console.log(`Party Roll läuft auf http://localhost:${server.address().port}`));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => {
  for (const [code, r] of rooms) if (r.timer) save(code, r);
  process.exit(0);
});
