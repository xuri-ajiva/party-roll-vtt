// Kleine Helfer für Tisch und Lobby
export const make = (tag, cls = '', text = '') => Object.assign(document.createElement(tag), { className: cls, textContent: text });
export const num = v => v.toFixed(1).replace('.', ',');
export const COLORS = { A: '#b8452f', B: '#2f6f9f', C: '#4b7f30', D: '#82509c', E: '#a3680c', F: '#1f7d7d', G: '#ad3f6f', H: '#586577' };

// Setzt den Wert nur, wenn hier gerade niemand tippt
export const setText = (e, v) => { if (document.activeElement !== e && !e.pending && e.value !== v) e.value = v; };

// Textfeld, das beim Tippen leicht verzögert und beim Verlassen sofort speichert
export function bindField(e, save) {
  const flush = () => {
    if (!e.pending) return;
    clearTimeout(e.pending);
    e.pending = 0;
    save(e.value);
  };
  e.autocomplete = 'off';
  e.oninput = () => { clearTimeout(e.pending); e.pending = setTimeout(flush, 250); };
  e.onblur = flush;
  // Klammern nötig: gibt ein on...-Handler false zurück, verwirft der Browser den Tastendruck
  e.onkeydown = k => { if (k.key === 'Enter') e.blur(); };
  return e;
}

// localStorage kann gesperrt sein, dann gilt der Wert nur für diesen Besuch
const memory = {};
export const store = {
  get(k) { try { return localStorage.getItem(k) ?? memory[k]; } catch { return memory[k]; } },
  set(k, v) { memory[k] = v; try { localStorage.setItem(k, v); } catch { /* nur im Speicher */ } },
};
