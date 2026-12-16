// Party Roll: ein Server ohne Abhängigkeiten.   node server.mjs   (PORT, HOST, DATA_DIR optional)
// Hört nur auf diesem Rechner. Freigabe z. B. mit: tailscale serve --bg 8080
import { createServer } from 'node:http';
import { randomBytes, randomInt } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { extname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { apply, newGame, Refused, upgrade } from './public/game.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const PUBLIC = join(HERE, 'public');
const DATA = process.env.DATA_DIR || join(HERE, 'data');
const PORT = Number(process.env.PORT || 8080), HOST = process.env.HOST || '127.0.0.1';
const DAY = 864e5, KEEP = 30 * DAY, MAX_ROOMS = 500;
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
const rooms = new Map(); // code -> { game, used, clients, timer }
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
  const path = new URL(req.url, 'http://x').pathname;
  if (req.method === 'GET' && files.has(path)) {
    const f = files.get(path), gz = /\bgzip\b/.test(req.headers['accept-encoding'] || '');
    res.writeHead(200, {
      'content-type': f.type, 'cache-control': 'no-cache', vary: 'accept-encoding', 'x-content-type-options': 'nosniff',
      ...(gz && { 'content-encoding': 'gzip' }),
    });
    return res.end(gz ? f.gz : f.raw);
  }
  if (path === '/api/rooms' && req.method === 'POST') {
    const { n } = await body(req) ?? {};
    if (![3, 4, 5, 6].includes(n)) throw new Refused('Ein Tisch hat 3 bis 6 Spieler.');
    if (rooms.size >= MAX_ROOMS) return json(res, 503, { error: 'Zu viele offene Tische.' });
    const code = randomBytes(6).toString('base64url'), room = { game: newGame(n), used: Date.now(), clients: new Set() };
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
    room.clients.add(res);
    res.on('close', () => room.clients.delete(res));
    return;
  }
  if (!sub && req.method === 'GET') return json(res, 200, { n: room.game.n });
  if (!sub && req.method === 'POST') {
    const op = await body(req);
    if (op?.t === 'drag') { // nur Vorschau für die anderen, wird nicht gespeichert
      const { by, key, x, y } = op;
      if ([by, key].every(s => typeof s === 'string' && s.length < 24) && Number.isFinite(x) && Number.isFinite(y)) send(room, { t: 'drag', by, key, x, y });
      return json(res, 200, {});
    }
    apply(room.game, op, () => randomInt(1, 7));
    room.used = Date.now();
    room.timer ??= setTimeout(save, 500, code, room);
    send(room, { t: 'state', game: room.game });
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
