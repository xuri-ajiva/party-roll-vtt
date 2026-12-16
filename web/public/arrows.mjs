// Pfeile als Vorschlag: von einem Teil zu einem anderen Teil oder einem freien Feld.
// Sie hängen an den Teilen, nicht an Koordinaten. Bewegt sich eines davon, ist der Vorschlag erledigt.
const STAY = 15000, MAX = 8; // ms, Pfeile je Gerät
const NS = 'http://www.w3.org/2000/svg';
const near = (a, b) => Math.abs(a.x - b.x) < .02 && Math.abs(a.y - b.y) < .02;

// Länge len und Maße in Tischpixeln, die Spitze zeigt nach rechts
function shape(len) {
  const head = Math.min(64, len * .6), neck = len - head;
  return `M4 28H${neck}V4L${len - 4} 40L${neck} 76V52H4Z`;
}

// stage: Tisch, unit: Pixel je Feld, center(ziel): Mitte eines Teils oder Felds oder null, wenn es das Ziel nicht mehr gibt
export function makeArrows({ stage, unit, center }) {
  const list = new Map(); // "Gerät Teil" -> { by, from, to, a, b, el, timer }
  const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);

  function aim(el, a, b) {
    const dx = (b.x - a.x) * unit, dy = (b.y - a.y) * unit, far = Math.hypot(dx, dy) || 1;
    const start = Math.min(36, far * .3), len = Math.max(20, far - start - Math.min(14, far * .1));
    el.style.width = `${len}px`;
    el.style.translate = `${a.x * unit + dx / far * start}px ${a.y * unit + dy / far * start - 40}px`;
    el.style.rotate = `${Math.atan2(dy, dx)}rad`;
    el.firstChild.setAttribute('d', shape(len));
  }
  function make(color, cls = '') {
    const el = document.createElementNS(NS, 'svg');
    el.setAttribute('class', `arrow ${cls}`);
    el.setAttribute('height', 80);
    el.setAttribute('aria-hidden', 'true');
    if (color) el.style.setProperty('--c', color);
    el.append(document.createElementNS(NS, 'path'));
    stage.append(el);
    return el;
  }
  function remove(id) {
    const r = list.get(id);
    if (!r) return;
    list.delete(id);
    clearTimeout(r.timer);
    r.el.classList.add('fading');
    setTimeout(() => r.el.remove(), 350);
  }
  function show({ by, from, to }, color) { // color fehlt: Geist
    const a = center(from), b = center(to), id = `${by} ${from}`;
    remove(id);
    if (!a || !b) return;
    const mine = [...list].filter(([, r]) => r.by === by);
    if (mine.length >= MAX) remove(mine[0][0]);
    const el = make(color, color ? 'drawn' : 'drawn pale');
    aim(el, a, b);
    list.set(id, { by, from, to, a, b, el, timer: setTimeout(remove, STAY, id) });
  }
  const matches = (key, of) => r => (!of || r.by === of) && (r.from === key || r.to === key);
  let draft = null;
  return {
    show,
    has: (by, from, to) => { const r = list.get(`${by} ${from}`); return !!r && same(r.to, to); },
    touching: (key, of) => [...list.values()].some(matches(key, of)),
    clearAt(key, of) { for (const [id, r] of list) if (matches(key, of)(r)) remove(id); },
    // Pfeil unter einem Punkt, zum Wegklicken
    at(x, y, of) {
      return [...list.values()].reverse().find(({ by, a, b }) => {
        if (of && by !== of) return false;
        const dx = b.x - a.x, dy = b.y - a.y, f = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1)));
        return Math.hypot(a.x + dx * f - x, a.y + dy * f - y) < .35;
      });
    },
    check() { // nach jeder Änderung am Tisch
      for (const [id, r] of list) {
        const a = center(r.from), b = center(r.to);
        if (!a || !b || !near(a, r.a) || !near(b, r.b)) remove(id);
      }
    },
    preview(from, to, point, color) { // eigener Pfeil beim Ziehen, blass ohne gültiges Ziel
      const a = center(from), b = (to && center(to)) || point;
      if (!a) return;
      draft ??= make(color, color ? '' : 'pale');
      draft.classList.toggle('loose', !to);
      aim(draft, a, b);
    },
    endPreview() { draft?.remove(); draft = null; },
    clear() { for (const r of list.values()) { clearTimeout(r.timer); r.el.remove(); } list.clear(); draft?.remove(); draft = null; },
  };
}
