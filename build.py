"""Party Roll: erzeugt alle SVG-Vorlagen (und PNG-Kopien, falls resvg_py installiert ist).

    pip install fonttools resvg_py
    python build.py

1 Rasterfeld = 100 px. Texte werden in Pfade umgewandelt, damit sie überall gleich aussehen.
"""

from pathlib import Path
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

ROOT = Path(__file__).parent
FONTS = Path("C:/Windows/Fonts")
C = 100  # px pro Rasterfeld
WEB = False  # True: Texte für die Webseite statt für das VTT

# ---------- Farben ----------
TABLE, PANEL, WELL, LINE = "#14242a", "#1d343b", "#172b31", "#45666d"
TEXT, MUTED, AMBER = "#edf2ec", "#a9c0bf", "#f0b64c"
SHEET, SLOT, INK, INK2, RULE = "#e3eae5", "#cbd7d1", "#1b2b31", "#4b6067", "#a8bab3"
DICE = {1: ("#56678f", "#fff"), 2: ("#347fa6", "#fff"), 3: ("#2d8a73", "#fff"),
        4: ("#9dba45", INK), 5: ("#eda436", INK), 6: ("#cb4a33", "#fff")}
PLAYERS = {"A": "#b8452f", "B": "#2f6f9f", "C": "#4b7f30", "D": "#82509c", "E": "#a3680c", "F": "#1f7d7d"}
STATS = [("STR", "Stärke"), ("DEX", "Geschicklichkeit"), ("CON", "Konstitution"),
         ("INT", "Intelligenz"), ("WIS", "Weisheit"), ("CHA", "Charisma")]
ORDER = ["STR", "CHA", "DEX", "WIS", "CON", "INT"]
NAMES = dict(STATS)

# ---------- Text als Pfad ----------
def _bahn(w):
    return instancer.instantiateVariableFont(TTFont(FONTS / "bahnschrift.ttf"), {"wght": w, "wdth": 100})
F = {"serif": TTFont(FONTS / "NotoSerif-Bold.ttf"), "reg": _bahn(400), "bold": _bahn(650)}
GS = {k: (f.getGlyphSet(), f.getBestCmap(), f["head"].unitsPerEm, f["hmtx"]) for k, f in F.items()}

def width(s, size, font="reg"):
    _, cmap, upm, hmtx = GS[font]
    return sum(hmtx[cmap[ord(c)]][0] for c in s) * size / upm

def text(s, x, y, size, fill=TEXT, font="reg", anchor="start", opacity=None):
    gs, cmap, upm, hmtx = GS[font]
    k, w = size / upm, width(s, size, font)
    x -= {"start": 0, "middle": w / 2, "end": w}[anchor]
    pen = SVGPathPen(gs, ntos=lambda v: f"{v:.1f}".rstrip("0").rstrip("."))
    for c in s:
        g = cmap[ord(c)]
        gs[g].draw(TransformPen(pen, (k, 0, 0, -k, x, y)))
        x += hmtx[g][0] * k
    o = f' opacity="{opacity}"' if opacity else ""
    return f'<path fill="{fill}"{o} d="{pen.getCommands()}"/>'

def centered(s, cx, cy, size, fill, font="serif", **kw):
    """Ziffern/Großbuchstaben optisch vertikal zentriert."""
    cap = F[font]["OS/2"].sCapHeight / GS[font][2] * size
    return text(s, cx, cy + cap / 2, size, fill, font, "middle", **kw)

def wrap(s, maxw, size, font="reg"):
    lines, cur = [], ""
    for word in s.split():
        t = f"{cur} {word}".strip()
        if width(t, size, font) <= maxw: cur = t
        else: lines.append(cur); cur = word
    return lines + [cur]

# ---------- Grundformen ----------
def rect(x, y, w, h, r=0, fill="none", stroke=None, sw=2, dash=None, opacity=None):
    a = f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" fill="{fill}"'
    if stroke: a += f' stroke="{stroke}" stroke-width="{sw}"'
    if dash: a += f' stroke-dasharray="{dash}"'
    if opacity: a += f' opacity="{opacity}"'
    return a + "/>"
def circ(x, y, r, fill="none", stroke=None, sw=2):
    return f'<circle cx="{x}" cy="{y}" r="{r}" fill="{fill}"' + (f' stroke="{stroke}" stroke-width="{sw}"' if stroke else "") + "/>"
def path(d, stroke=None, sw=3, fill="none"):
    return f'<path d="{d}" fill="{fill}"' + (f' stroke="{stroke}" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"' if stroke else "") + "/>"
def at(x, y, body, id=None):
    return f'<g{f" id={chr(34)}{id}{chr(34)}" if id else ""} transform="translate({x} {y})">{body}</g>'

# ---------- Ziehbare Teile ----------
def die(n):
    fill, ink = DICE[n]
    return (rect(9, 12, 82, 82, 16, "#0b1518") + rect(9, 7, 82, 82, 16, fill)
            + rect(14, 12, 72, 72, 12, "none", ink, 2, opacity=.35) + centered(str(n), 50, 48, 62, ink))
def coin(n):
    return circ(50, 53, 41, "#0b1518") + circ(50, 48, 41, "#2c4048") + circ(50, 48, 35, "none", AMBER, 3) + centered(str(n), 50, 48, 50, TEXT)
def total(n):
    h = "M28 7H72L94 48L72 89H28L6 48Z"
    return f'<g transform="translate(0 5)">{path(h, fill="#0b1518")}</g>' + path(h, fill="#f7f4e6") + path("M31 13H69L87 48L69 83H31L13 48Z", INK, 2) + centered(str(n), 50, 48, 46, INK)
def step_marker():
    return circ(50, 48, 42, "none", "#0b1518", 12) + circ(50, 48, 42, "none", AMBER, 8) + path("M38 2H62L50 18Z", fill=AMBER)
def turn_marker():
    return path("M14 25H86L50 88Z", "#0b1518", 12, "#0b1518") + path("M14 20H86L50 83Z", AMBER, 8, AMBER) + centered("Zug", 50, 35, 25, INK, "bold")
def swap_marker():
    return (circ(50, 53, 41, "#0b1518") + circ(50, 48, 41, AMBER) + path("M27 38H70M60 27L71 38L60 49", INK, 6)
            + path("M73 60H30M40 49L29 60L40 71", INK, 6))
ICON = {
    "STR": path("M30 78L60 42", INK, 9) + path("M44 24L78 54L68 66L34 36Z", fill=INK),
    "DEX": path("M22 78L76 24M54 24H76V46M34 66H19M34 66V81M46 54H31M46 54V69", INK, 6),
    "CON": path("M50 80C18 56 18 28 36 25C44 24 49 30 50 36C51 30 56 24 64 25C82 28 82 56 50 80Z", fill=INK),
    "INT": path("M50 32C40 24 28 23 18 26V72C28 69 40 70 50 78C60 70 72 69 82 72V26C72 23 60 24 50 32ZM50 32V78", INK, 6),
    "WIS": path("M14 50C30 24 70 24 86 50C70 76 30 76 14 50Z", INK, 6) + circ(50, 50, 12, INK),
    "CHA": path("M20 72V34L36 50L50 26L64 50L80 34V72Z", INK, 6, INK),
}
def stat_card(s):
    return (rect(8, 13, 284, 182, 18, "#0b1518") + rect(8, 8, 284, 182, 18, "#f7f4e6") + rect(16, 16, 268, 166, 12, "none", "#b9b59c", 2)
            + at(14, 48, ICON[s]) + text(s, 112, 108, 60, INK, "serif") + text(NAMES[s], 114, 144, 20, INK2))
def player_card(p):
    return (rect(6, 11, 288, 84, 16, "#0b1518") + rect(6, 6, 288, 84, 16, PLAYERS[p]) + circ(50, 48, 31, "#f7f4e6")
            + centered(p, 50, 48, 42, INK) + ("" if WEB else text(f"Spieler {p}", 96, 59, 32, "#fff", "bold")))

# ---------- Spielerbogen 8 x 10 ----------
def sheet(p):
    col = PLAYERS[p]
    b = [rect(4, 4, 792, 992, 22, SHEET), path("M4 100V26A22 22 0 0 1 26 4H774A22 22 0 0 1 796 26V100Z", fill=col),
         circ(52, 52, 33, "#f7f4e6"), centered(p, 52, 52, 44, INK),
         rect(104, 18, 396, 68, 8, "#fff", opacity=.92), text("Name", 114, 37, 17, INK2),
         rect(512, 18, 270, 68, 8, "#fff", opacity=.92), text("Klasse", 522, 37, 17, INK2)]
    for s, cx in (("Start", 300), ("Runde 1", 450), ("Runde 2", 550), ("Summe", 700)):
        b.append(text(s, cx, 180, 23, INK2, "bold", "middle"))
    b.append(path("M210 188H390", RULE, 2))
    for i, (s, name) in enumerate(STATS):
        y = 200 + i * C
        if i: b.append(path(f"M20 {y}H780", RULE, 1.5))
        b += [text(s, 22, y + 56, 44, INK, "serif"), text(name, 24, y + 82, 20, INK2)]
        for k in range(4):
            x = 200 + k * C
            b.append(rect(x + 5, y + 5, 90, 90, 12, SLOT, "#8ba19a", 2))
            if k < 2: b.append(centered(str(k + 2), x + 50, y + 48, 44, INK2, opacity=.4))
        b.append(rect(608, y + 5, 184, 90, 12, "#fff", INK, 3))
    for i, (h, d) in enumerate((("Eigener Tausch", "Ziffer gegen Ziffer eines anderen eigenen Werts"),
                                ("Tausch mit Mitspieler", "Ziffer gegen Ziffer eines Mitspielers"))):
        y = 800 + i * C
        b += [path(f"M20 {y}H780", INK2 if not i else RULE, 2), circ(50, y + 48, 40, SLOT, "#8ba19a"),
              text(h, 112, y + 44, 27, INK, "bold"), text("optional, Marke antippen = verbraucht" if WEB else "optional, Marke weg = verbraucht", 780, y + 44, 18, INK2, anchor="end"),
              text(d, 112, y + 74, 21, INK2)]
    return "".join(b)

# ---------- Pool-Tafel 20 x 16 ----------
SUITS = ["Einser", "Zweier", "Dreier", "Vierer", "Fünfer", "Sechser"]
def arrow(x1, x2, y):
    d = 10 if x2 > x1 else -10
    return path(f"M{x1} {y}H{x2}M{x2 - d} {y - 9}L{x2} {y}L{x2 - d} {y + 9}", AMBER, 4)
def board(n=6):
    b = [rect(4, 4, 1992, 1592, 28, PANEL), text("Party Roll", 104, 78, 58, TEXT, "serif"),
         *([] if WEB else [text("Maximalwert vor Background", 1782, 60, 25, MUTED, anchor="end"), rect(1805, 8, 90, 90, 12, WELL, LINE, 2, "8 6")])]
    for k in range(6):
        x, (fill, ink) = 100 + 300 * k, DICE[k + 1]
        b += [rect(x + 6, 106, 288, 590, 18, WELL, LINE, 2), path(f"M{x+6} 196V124A18 18 0 0 1 {x+24} 106H{x+276}A18 18 0 0 1 {x+294} 124V196Z", fill=fill),
              centered(str(k + 1), x + 56, 151, 62, ink), text(SUITS[k], x + 100, 163, 34, ink, "bold")]
        for r in range(5):
            for c in range(3): b.append(rect(x + c * 100 + 14, 214 + r * 100 - 4, 72, 72, 12, "none", "#2b474e", 2))
    b += [text("Reihenfolge der Werte", 104, 768, 34, TEXT, "bold"),
          text("Runde 1 nach rechts, Runde 2 wieder zurück. Pro Schritt nimmt jeder Spieler einen Würfel.", 1896, 766, 25, MUTED, anchor="end"),
          text("Runde 1", 106, 857, 23, MUTED, "bold"), text("Runde 2", 106, 1157, 23, MUTED, "bold")]
    for k in range(6):
        x = 100 + 300 * k
        b.append(rect(x + 8, 908, 284, 182, 18, WELL, LINE, 2, "10 8"))
        for y, num in ((800, k + 1), (1100, 12 - k)):
            b += [circ(x + 150, y + 48, 40, WELL, LINE), centered(str(num), x + 150, y + 48, 36, MUTED)]
            if WEB and k % 2: # auf diesen Plätzen wählt der letzte Spieler zuerst
                ty = y - 3 if y < 1000 else y + 112
                b += [path(f"M{x + 102} {ty - 16}V{ty}L{x + 88} {ty - 8}Z", fill=AMBER), text("rückwärts", x + 110, ty, 22, AMBER, "bold")]
        if k < 5: b += [arrow(x + 204, x + 396, 848), arrow(x + 396, x + 204, 1148)]
    b += [path("M1804 848H1920A30 30 0 0 1 1950 878V1118A30 30 0 0 1 1920 1148H1804M1814 1139L1804 1148L1814 1157", AMBER, 4),
          text("Zugreihenfolge", 104, 1268, 34, TEXT, "bold"),
          text("Spielerkarten sortieren, z. B. nach Initiative", 1896, 1266, 25, MUTED, anchor="end")]
    for k in range(n):
        x = 100 + 300 * k
        b += [path(f"M{x+120} 1330H{x+180}L{x+150} 1380Z", LINE, 2, WELL), rect(x + 6, 1406, 288, 86, 16, WELL, LINE, 2, "10 8")]
    return "".join(b)

# ---------- Ablauf 20 x 4 ----------
STEPS = [("Bogen nehmen", "Jeder nimmt einen Bogen und trägt Name und Klasse ein."),
         ("Startziffern", "Neben jedem Wert liegen schon eine 2 und eine 3."),
         ("Würfeln", "Jeder würfelt 13W6. Alle Würfel kommen nach Augenzahl in die sechs Pools."),
         ("Reihenfolge", "Spielerkarten in die Zugreihenfolge legen."),
         ("Wählen", "Reihum je einen Würfel zum markierten Wert. Am Ende bleibt einer pro Spieler übrig."),
         ("Eigener Tausch", "Optional: eine Ziffer gegen die eines anderen eigenen Werts."),
         ("Mitspieler-Tausch", "Optional: eine Ziffer gegen die eines Mitspielers."),
         ("Zusammenrechnen", "Alle vier Ziffern eines Werts addieren, Maximalwert beachten.")]
STEPS_WEB = {2: "Jeder klickt auf 13W6. Danach werden die schlechtesten Würfel gesperrt, einer pro Spieler.",
             3: "Spielerkarten in die Zugreihenfolge ziehen.",
             4: "Reihum einen Würfel ins markierte Feld ziehen. Auf Platz 2, 4 und 6 in umgekehrter Reihenfolge.",
             5: "Optional: eine Ziffer auf die eines anderen eigenen Werts ziehen.",
             6: "Optional: eine Ziffer auf die eines Mitspielers ziehen.",
             7: "Der Tisch addiert die vier Ziffern jedes Werts selbst."}
def steps():
    b = [rect(4, 4, 1992, 392, 28, PANEL)]
    for i, (h, d) in enumerate(STEPS):
        if WEB: d = STEPS_WEB.get(i, d)
        x, y = 60 + (i % 4) * 480, 36 + (i // 4) * 180
        b += [circ(x + 26, y + 26, 26, AMBER), centered(str(i + 1), x + 26, y + 26, 32, INK), text(h, x + 68, y + 36, 29, TEXT, "bold")]
        b += [text(l, x + 68, y + 72 + j * 30, 23, MUTED) for j, l in enumerate(wrap(d, 380, 23))]
    return "".join(b)

# ---------- Tisch ----------
def layout(n):
    cols = -(-n // 2)
    pos = [(22 + (i % cols) * 9, 1 + (i // cols) * 11) for i in range(n)]
    return 22 + cols * 9, 23, pos
def table(n):
    w, h, pos = layout(n)
    b = [rect(0, 0, w * C, h * C, 0, TABLE), at(C, C, board(n)), at(C, 18 * C, steps())]
    b += [at(x * C, y * C, sheet(p)) for (x, y), p in zip(pos, PLAYERS)]
    if n % 2 and not WEB:
        x, y = 22 + (n // 2) * 9, 12
        b.append(at(x * C, y * C, rect(6, 6, 788, 988, 22, "none", LINE, 3, "14 12") + text("Ablage", 400, 60, 34, MUTED, "bold", "middle")))
    return w, h, "".join(b)
def pieces(n, counts=None):
    """Startposition aller ziehbaren Teile: (Datei, x, y, Breite, Höhe) in Rasterfeldern."""
    out = []
    for v in range(1, 7):
        for i in range((counts or {}).get(v, 15)):
            out.append((f"zahlen/wuerfel_{v}", 2 + 3 * (v - 1) + i % 3, 3 + (i // 3) % 5, 1, 1))
    out += [(f"karten/wert_{s.lower()}", 2 + 3 * k, 10, 3, 2) for k, s in enumerate(ORDER)]
    _, _, pos = layout(n)
    for k, (p, (x, y)) in enumerate(zip(PLAYERS, pos)):
        out.append((f"karten/spieler_{p.lower()}", 2 + 3 * k, 15, 3, 1))
        for r in range(6): out += [("zahlen/start_2", x + 2, y + 2 + r, 1, 1), ("zahlen/start_3", x + 3, y + 2 + r, 1, 1)]
        out += [("marker/tausch", x, y + 8, 1, 1), ("marker/tausch", x, y + 9, 1, 1)]
    return out + [("marker/schritt", 3, 9, 1, 1), ("marker/am_zug", 3, 14, 1, 1)]

# ---------- Ausgabe ----------
def main():
    parts = {}
    for n in DICE: parts[f"zahlen/wuerfel_{n}"] = (1, 1, die(n))
    for n in (2, 3): parts[f"zahlen/start_{n}"] = (1, 1, coin(n))
    for n in range(4, 25): parts[f"zahlen/summe_{n:02}"] = (1, 1, total(n))
    for s in ORDER: parts[f"karten/wert_{s.lower()}"] = (3, 2, stat_card(s))
    for p in PLAYERS:
        parts[f"karten/spieler_{p.lower()}"] = (3, 1, player_card(p))
        parts[f"vorlagen/bogen_{p.lower()}"] = (8, 10, sheet(p))
    parts |= {"marker/schritt": (1, 1, step_marker()), "marker/am_zug": (1, 1, turn_marker()), "marker/tausch": (1, 1, swap_marker()),
              "vorlagen/pool_tafel": (20, 16, board()), "vorlagen/ablauf": (20, 4, steps())}
    for n in range(3, 7):
        w, h, body = table(n)
        parts[f"tisch/tisch_{n}_spieler"] = (w, h, body)
        seen, tok = {}, []
        for f, x, y, *_ in pieces(n):
            k = f.split("/")[1]; seen[k] = seen.get(k, 0) + 1
            tok.append(at(x * C, y * C, parts[f][2], f"{k}-{seen[k]:02}"))
        parts[f"vorschau/aufbau_{n}_spieler"] = (w, h, f'<g id="hintergrund">{body}</g>' + "".join(tok))
    try: import resvg_py
    except ImportError: resvg_py = None
    for name, (w, h, body) in parts.items():
        if w * h > 1: name += f"_{w}x{h}"  # Größe in Rasterfeldern
        svg = f'<svg xmlns="http://www.w3.org/2000/svg" width="{w*C}" height="{h*C}" viewBox="0 0 {w*C} {h*C}">{body}</svg>\n'
        f = ROOT / "svg" / f"{name}.svg"; f.parent.mkdir(parents=True, exist_ok=True); f.write_text(svg, encoding="utf8")
        if resvg_py:
            g = ROOT / "png" / f"{name}.png"; g.parent.mkdir(parents=True, exist_ok=True)
            g.write_bytes(bytes(resvg_py.svg_to_bytes(svg_string=svg, width=w * C * (1 if name.startswith(("tisch", "vorschau")) else 2))))
    print(len(parts), "Dateien", "mit PNG" if resvg_py else "ohne PNG (resvg_py fehlt)")

def web():
    """Grafiken für web/public/img."""
    global WEB
    WEB = True
    parts = {f"tisch_{n}": table(n) for n in range(2, 7)}
    parts |= {f"wuerfel_{n}": (1, 1, die(n)) for n in DICE} | {f"start_{n}": (1, 1, coin(n)) for n in (2, 3)}
    parts |= {f"summe_{n}": (1, 1, total(n)) for n in range(4, 25)} | {f"wert_{s}": (3, 2, stat_card(s)) for s in ORDER}
    parts |= {f"spieler_{p}": (3, 1, player_card(p)) for p in PLAYERS}
    parts |= {"schritt": (1, 1, step_marker()), "am_zug": (1, 1, turn_marker()), "tausch": (1, 1, swap_marker())}
    out = ROOT / "web" / "public" / "img"; out.mkdir(parents=True, exist_ok=True)
    for name, (w, h, body) in parts.items():
        (out / f"{name}.svg").write_text(f'<svg xmlns="http://www.w3.org/2000/svg" width="{w*C}" height="{h*C}" viewBox="0 0 {w*C} {h*C}">{body}</svg>\n', encoding="utf8")
    print(len(parts), "Web-Grafiken")

if __name__ == "__main__":
    main()
    web()
