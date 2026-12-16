// Bewegungen über das Netz: Der Sender sammelt den ganzen Weg und schickt ihn in Stücken,
// der Empfänger spielt ihn leicht verzögert und gleichmäßig ab. So ruckelt es auch bei langsamer Leitung nicht.
const SAMPLE = 33, SEND = 70, MAX_PATH = 24;   // ms zwischen Messpunkten, ms zwischen Anfragen, Punkte je Anfrage
const MIN_DELAY = 40, MAX_DELAY = 800, HOLD = 80; // Puffer in ms; nach einer Pause beginnt der Weg erst kurz vor dem nächsten Punkt

// transmit({ key, at, name, path: [[t, x, y, kx, ky], ...] }) gibt ein Versprechen zurück.
// Es ist immer nur eine Anfrage unterwegs, damit nichts durcheinanderkommt.
export function makeSender(transmit) {
  let queue = [], busy = false;
  async function pump() {
    busy = true;
    while (queue.length) {
      const started = performance.now(), { key, at, name } = queue[0];
      let n = 1;
      while (n < queue.length && n < MAX_PATH && queue[n].key === key) n++;
      await transmit({ key, at, name, path: queue.splice(0, n).map(s => s.p) }).catch(() => {});
      await new Promise(r => setTimeout(r, SEND - (performance.now() - started)));
    }
    busy = false;
  }
  return {
    // x fehlt: Zeiger ist weg. key, kx, ky: gezogenes Teil. at: sein Ruheplatz, daran erkennt der Empfänger Veraltetes.
    send({ x = null, y = null, key = null, kx = null, ky = null, at = null, name }) {
      const t = performance.now(), last = queue.at(-1), before = queue.at(-2);
      const s = { key, at, name, p: [Math.round(t), x, y, kx, ky] };
      // Dichter als SAMPLE braucht es nicht, dann zählt nur die neueste Position
      if (last && before && last.key === key && before.key === key && last.p[1] !== null && t - before.p[0] < SAMPLE) queue[queue.length - 1] = s;
      else queue.push(s);
      if (queue.length > 200) queue.splice(0, queue.length - 200);
      if (!busy) pump();
    },
    forget(key) { queue = queue.filter(s => s.key !== key); }, // abgelegt: der Rest des Wegs ist überholt
  };
}

// Spielt die Punkte eines Geräts ab. Die Uhren beider Seiten müssen nicht gleich gehen.
export class Track {
  samples = [];
  offset = Infinity; // kleinster beobachteter Abstand zwischen Empfangszeit und Sendezeit
  want = MIN_DELAY; // gewünschter Puffer
  lag = null;       // now - lag ist die Stelle, die gerade abgespielt wird
  push({ key, at, name, ghost, path }, now) {
    const first = path[0][0], newest = path.at(-1)[0];
    if (this.samples.length && newest < this.samples.at(-1).t - 1000) Object.assign(this, { samples: [], offset: Infinity, lag: null }); // Seite neu geladen
    this.offset = Math.min(now - newest, this.offset + .5);
    // So spät kam der älteste Punkt. Der Puffer wächst sofort und schrumpft langsam.
    this.want = Math.min(MAX_DELAY, Math.max(MIN_DELAY, now - first - this.offset + 15, this.want * .95));
    this.lag ??= this.offset + this.want;
    // Zu spät gekommen: nicht vorspringen, sondern dort weitermachen, wo das Bild stehen geblieben ist
    const last = this.samples.at(-1), next = path.find(p => !(p[0] <= last?.t));
    if (last && next && now - this.lag > next[0] - HOLD) this.lag = Math.min(this.offset + MAX_DELAY, Math.max(this.lag, now - Math.max(last.t, next[0] - HOLD)));
    for (const [t, x, y, kx, ky] of path) if (!(t <= this.samples.at(-1)?.t)) this.samples.push({ t, x, y, kx, ky, key, at, name, ghost });
    if (this.samples.length > 300) this.samples.splice(0, this.samples.length - 300);
  }
  // Position zum Zeitpunkt now. step: ms seit dem letzten Bild. done: alles abgespielt
  play(now, step = 16) {
    this.lag += Math.max(-.1 * step, Math.min(.2 * step, this.offset + this.want - this.lag)); // Tempo nur sanft ändern
    const t = now - this.lag, s = this.samples;
    while (s.length > 1 && s[1].t <= t) s.shift();
    const [a, b] = s;
    if (!a || t < a.t) return null;
    if (!b) return { ...a, done: true };
    const from = Math.max(a.t, b.t - HOLD), f = Math.max(0, Math.min(1, (t - from) / (b.t - from || 1)));
    const mix = k => (a[k] === null || b[k] === null ? a[k] : a[k] + (b[k] - a[k]) * f), same = a.key === b.key;
    return { ...a, x: mix('x'), y: mix('y'), kx: same ? mix('kx') : a.kx, ky: same ? mix('ky') : a.ky, done: false };
  }
}
