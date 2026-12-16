// Geister: Zuschauer mit durchsichtigem Zeiger. Sie heben Kopien von Teilen an, die echten bleiben liegen.
const SHAPE = '<svg width="30" height="33" viewBox="0 0 30 33"><path d="M3 31V15A12 12 0 0 1 27 15V31L23 27L19 31L15 27L11 31L7 27Z" fill="#e8f3f5" stroke="#29434c" stroke-width="2" stroke-linejoin="round"/>'
  + '<circle cx="11" cy="15" r="2.4" fill="#1b2b31"/><circle cx="19" cy="15" r="2.4" fill="#1b2b31"/></svg><span></span>';

// add, place: bauen und setzen Elemente auf dem Tisch. pieceOf(key): das echte Teil, homeOf(key): sein Platz
export function makeGhosts({ add, place, pieceOf, homeOf }) {
  const cursors = new Map(), copies = new Map(); // Gerät -> Zeiger bzw. { key, el, home }

  function lift(id, key, x, y) {
    let c = copies.get(id);
    if (c && c.key !== key) { drop(id); c = null; }
    const real = pieceOf(key), home = homeOf(key);
    if (!real || !home) return;
    if (!c) {
      c = { key, el: real.cloneNode(true) };
      c.el.className = `${real.className.replace(/\b(sel|held|remote|fly|locked|fixed|piece)\b/g, '')} ghostly`;
      c.el.style.zIndex = '';
      c.el.removeAttribute('data-key');
      c.el.setAttribute('aria-hidden', 'true');
      real.after(c.el);
      copies.set(id, c);
    }
    c.home = home;
    place(c.el, x, y);
  }
  function drop(id) { // Kopie schnappt zurück und löst sich auf
    const c = copies.get(id);
    if (!c) return;
    copies.delete(id);
    c.el.classList.add('fading');
    place(c.el, c.home.x, c.home.y);
    setTimeout(() => c.el.remove(), 350);
  }
  function leave(id) {
    drop(id);
    cursors.get(id)?.classList.add('gone');
  }
  function point({ by, x, y, key, kx, ky, name }) {
    if (key) lift(by, key, kx, ky);
    else drop(by);
    let c = cursors.get(by);
    if (x === null || y === null) { c?.classList.add('gone'); return; }
    if (!c) {
      c = add('div', 'cursor ghost', x, y);
      c.innerHTML = SHAPE;
      cursors.set(by, c);
    }
    c.classList.remove('gone');
    if (c.lastChild.textContent !== (name || 'Geist')) c.lastChild.textContent = name || 'Geist';
    place(c, x, y);
    clearTimeout(c.timer);
    c.timer = setTimeout(leave, 15000, by);
  }
  return {
    lift, drop, point,
    keep(online) { for (const id of new Set([...cursors.keys(), ...copies.keys()])) if (!online.has(id)) leave(id); },
    clear() { cursors.clear(); copies.clear(); },
  };
}
