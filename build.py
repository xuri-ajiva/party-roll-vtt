"""Party Roll: erzeugt alle SVG-Vorlagen (und PNG-Kopien, falls resvg_py installiert ist).

    pip install fonttools resvg_py
    python build.py

1 Rasterfeld = 100 px. Texte werden in Pfade umgewandelt, damit sie überall gleich aussehen.
"""

import random
from math import atan2, degrees, hypot
from pathlib import Path
from statistics import NormalDist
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
PLAYERS = {"A": "#b8452f", "B": "#2f6f9f", "C": "#4b7f30", "D": "#82509c", "E": "#a3680c", "F": "#1f7d7d", "G": "#ad3f6f", "H": "#586577"}
MIN_PLAYERS, MAX_PLAYERS = 2, len(PLAYERS)
SIZES = range(MIN_PLAYERS, MAX_PLAYERS + 1)
def pitch(n): return 3 if n <= 6 else 2  # Breite einer Spielerkarte in der Zugreihenfolge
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
def player_card_small(p):
    return (rect(5, 11, 190, 84, 16, "#0b1518") + rect(5, 6, 190, 84, 16, PLAYERS[p]) + circ(38, 48, 25, "#f7f4e6")
            + centered(p, 38, 48, 34, INK) + ("" if WEB else text(f"Spieler {p}", 70, 57, 25, "#fff", "bold")))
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
    b = [rect(4, 4, 1992, 1592, 28, PANEL), text("Party Roll", 104, 78, 58, TEXT, "serif")]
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
            if k % 2: # auf diesen Plätzen wählt der letzte Spieler zuerst
                ty = y - 3 if y < 1000 else y + 112
                b += [path(f"M{x + 102} {ty - 16}V{ty}L{x + 88} {ty - 8}Z", fill=AMBER), text("rückwärts", x + 110, ty, 22, AMBER, "bold")]
        if k < 5: b += [arrow(x + 204, x + 396, 848), arrow(x + 396, x + 204, 1148)]
    b += [path("M1804 848H1920A30 30 0 0 1 1950 878V1118A30 30 0 0 1 1920 1148H1804M1814 1139L1804 1148L1814 1157", AMBER, 4),
          text("Zugreihenfolge", 104, 1268, 34, TEXT, "bold"),
          text("Spielerkarten sortieren, z. B. nach Initiative", 1896, 1266, 25, MUTED, anchor="end")]
    for k in range(n):
        w = pitch(n) * C
        x, m = 100 + w * k, 100 + w * k + w // 2
        b += [path(f"M{m - 30} 1330H{m + 30}L{m} 1380Z", LINE, 2, WELL), rect(x + 6, 1406, w - 12, 86, 16, WELL, LINE, 2, "10 8")]
    return "".join(b)

# ---------- Ablauf 20 x 4 ----------
STEPS = [("Bogen nehmen", "Jeder nimmt einen Bogen und trägt Name und Klasse ein."),
         ("Startziffern", "Neben jedem Wert liegen schon eine 2 und eine 3."),
         ("Würfeln", "Jeder würfelt 13W6 in die Pools. Dann kommen die schlechtesten Würfel weg, einer pro Spieler."),
         ("Reihenfolge", "Spielerkarten in die Zugreihenfolge legen."),
         ("Wählen", "Reihum einen Würfel zum markierten Wert. Auf Platz 2, 4 und 6 in umgekehrter Reihenfolge."),
         ("Eigener Tausch", "Optional: eine Ziffer gegen die eines anderen eigenen Werts."),
         ("Mitspieler-Tausch", "Optional: eine Ziffer gegen die eines Mitspielers."),
         ("Zusammenrechnen", "Alle vier Ziffern eines Werts addieren.")]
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
        w = pitch(n)
        out.append((f"karten/spieler_{p.lower()}" + ("" if w == 3 else "_schmal"), 2 + w * k, 15, w, 1))
        for r in range(6): out += [("zahlen/start_2", x + 2, y + 2 + r, 1, 1), ("zahlen/start_3", x + 3, y + 2 + r, 1, 1)]
        out += [("marker/tausch", x, y + 8, 1, 1), ("marker/tausch", x, y + 9, 1, 1)]
    return out + [("marker/schritt", 3, 9, 1, 1), ("marker/am_zug", 2 + (pitch(n) - 1) / 2, 14, 1, 1)]

# ---------- Startbild: ein Tisch mitten im Spiel ----------
HEROES = [("Mira", "Magierin", (8, 14, 14, 17, 12, 8)), ("Bo", "Barde", (8, 14, 12, 10, 12, 16)),
          ("Tarek", "Paladin", (16, 8, 14, 8, 10, 15)), ("Juno", "Druidin", (10, 14, 14, 8, 17, 10))]
def lock(x, y):
    """Geschlossenes Schloss neben einer Reihenfolge, wie auf der Webseite."""
    return at(x, y, rect(0.5, 0.5, 54 + width("gesperrt", 22), 43, 8, "none", LINE, 1) + at(12, 9, path("M6 12V7.5A5 5 0 0 1 16 7.5V12", MUTED, 3) + rect(2, 12, 18, 12, 2.5, MUTED))
              + text("gesperrt", 42, 30, 22, MUTED))
def bar(w, share, x=0, y=0):
    return rect(x, y, w, 14, 7, "#0f1c21", LINE, 1) + rect(x, y, round(w * min(1, share)), 14, 7, AMBER)
def cursor(p, name):
    return ('<g transform="scale(2.6)">' + path("M2 2V21L7.5 16L11 24L15 22L11.5 14.5H19Z", "#fff", 2, PLAYERS[p])
            + rect(18, 20, width(name, 14) + 16, 22, 8, PLAYERS[p]) + text(name, 26, 36, 14, "#fff") + "</g>")
def ghost(name):
    return ('<g transform="scale(2.6)"><g class="float">' + path("M3 31V15A12 12 0 0 1 27 15V31L23 27L19 31L15 27L11 31L7 27Z", "#29434c", 2, "#e8f3f5") + circ(11, 15, 2.4, INK) + circ(19, 15, 2.4, INK) + "</g>"
            + rect(34, 12, width(name, 14) + 16, 22, 8, "#29434c") + text(name, 42, 28, 14, "#e8f3f5") + "</g>")
def hint(a, z, color):
    """Pfeil von Feldmitte a zu Feldmitte z wie auf der Webseite. Schaft und Spitze sind getrennt, damit er beim Zeichnen wachsen kann."""
    dx, dy = (z[0] - a[0]) * C, (z[1] - a[1]) * C
    far = hypot(dx, dy)
    tip = far - 50 - 64
    shaft = lambda c, w, x: f'<path class="shaft" d="M0 0H{x:.1f}" pathLength="1" fill="none" stroke="{c}" stroke-width="{w}"/>'
    return (f'<g transform="translate({a[0] * C:g} {a[1] * C:g}) rotate({degrees(atan2(dy, dx)):.2f}) translate(36 0)" opacity=".92"><g class="hint">' + shaft("#fff", 29, tip)
            + f'<g class="head" transform="translate({tip:.1f} 0)">' + path("M0 -36L60 0L0 36Z", "#fff", 5, color) + "</g>" + shaft(color, 24, tip + 4) + "</g></g>"), tip
# Ablauf: Bo zeigt mit einem Pfeil auf den passenden Würfel, Mira nimmt ihn und der Pfeil verschwindet. Danach hebt
# ein Geist eine Kopie an, die zurückschnappt. Juno wandert vom Bogen zu den Einsern und zurück. Dann beginnt es von vorn.
# Ohne Animation (PNG, weniger Bewegung gewünscht) zeigt das Bild den fertigen Pfeil und den Geist mit seiner Kopie.
MOVIE = """<style>
.after{opacity:0}
@media (prefers-reduced-motion:no-preference){
.bo,.mira,.juno,.spook,.die,.lift,.hint,.shaft,.head,.copy,.before,.after{animation:13s cubic-bezier(.45,0,.25,1) infinite}
.bo{animation-name:bo}.mira{animation-name:mira}.juno{animation-name:juno}.spook{animation-name:spook}
.die{animation-name:die}.lift{animation-name:lift;transform-origin:50px 48px}.copy{animation-name:copy}
.hint{animation-name:hint}.shaft{animation-name:shaft;stroke-dasharray:1}.head{animation-name:head}
.before{animation-name:before}.after{animation-name:after}
.float{animation:float 1.4s ease-in-out infinite alternate}
}
@keyframes bo{0%{transform:translate(BO)}8%,10%{transform:translate(FROM)}23%,27%{transform:translate(TO)}42%,100%{transform:translate(BO)}}
@keyframes hint{0%,10%{opacity:0}10.1%,35%{opacity:1}38%,100%{opacity:0}}
@keyframes shaft{0%,10%{stroke-dashoffset:1}23%,100%{stroke-dashoffset:0}}
@keyframes head{0%,10%{transform:translate(0,0)}23%,100%{transform:translate(TIPpx,0)}}
@keyframes mira{0%,21%{transform:translate(MIRA)}32%,35%{transform:translate(FROM)}54%,58%{transform:translate(TO)}72%,100%{transform:translate(MIRA)}}
@keyframes die{0%,35%{transform:translate(FROM);opacity:1}54%,94%{transform:translate(TO);opacity:1}96%{transform:translate(TO);opacity:0}96.1%{transform:translate(FROM);opacity:0}99%,100%{transform:translate(FROM);opacity:1}}
@keyframes lift{0%,33%{transform:scale(1)}37%,52%{transform:scale(1.22);filter:drop-shadow(0 16px 10px #0009)}56%{transform:scale(.94)}59%,100%{transform:scale(1)}}
@keyframes before{0%,56%{opacity:1}59%,94%{opacity:0}98%,100%{opacity:1}}
@keyframes after{0%,56%{opacity:0}59%,94%{opacity:1}98%,100%{opacity:0}}
@keyframes spook{0%{transform:translate(SPOOK)}30%{transform:translate(NEAR)}52%,61%{transform:translate(PALE)}74%{transform:translate(AWAY)}80%{transform:translate(SHAKE)}85%{transform:translate(AWAY)}100%{transform:translate(SPOOK)}}
@keyframes copy{0%,58%{transform:translate(PALE);opacity:0}60%,61%{transform:translate(PALE);opacity:.7}74%{transform:translate(AWAY);opacity:.7}80%{transform:translate(SHAKE);opacity:.7}85%{transform:translate(AWAY);opacity:.7}88.5%{transform:translate(PALE);opacity:.5}90%,100%{transform:translate(PALE);opacity:0}}
@keyframes juno{0%,6%{transform:translate(CARD)}36%,46%{transform:translate(ONES)}52%{transform:translate(ONES2)}58%,62%{transform:translate(ONES)}93%,100%{transform:translate(CARD)}}
@keyframes float{from{transform:translateY(-2px)}to{transform:translateY(3px)}}
</style>"""
def demo(picks=27, seed=233):
    """Spielt die ersten Züge nach den Regeln der Webseite und zeichnet den Tisch. Der nächste Zug ist animiert.
    Mit seed 233 nimmt Mira dabei die letzte 6 und trifft ihren Wunsch genau."""
    rnd, n, ps = random.Random(seed), len(HEROES), list(PLAYERS)[:len(HEROES)]
    w, h, body = table(n)
    rolls = {p: [rnd.randint(1, 6) for _ in range(13)] for p in ps}
    dice = sorted(v for r in rolls.values() for v in r)
    locked, pool = dice[:n], dice[n:]
    slots, goal = {(p, r, c): c + 2 for p in ps for r in range(6) for c in (0, 1)}, {p: t for p, (_, _, t) in zip(ps, HEROES)}
    turns = [(s, p) for s in range(12) for p in (ps[::-1] if min(s, 11 - s) % 2 else ps)]
    place = lambda s, p: (p, [k for k, _ in STATS].index(ORDER[min(s, 11 - s)]), 2 if s < 6 else 3)
    def pick(s, p):
        key = place(s, p)
        want = goal[p][key[1]] - sum(v for (q, r, _), v in slots.items() if (q, r) == key[:2])
        want -= 0 if s >= 6 else 3  # in Runde 1 noch Platz für einen zweiten Würfel lassen
        slots[key] = pool.pop(min(range(len(pool)), key=lambda i: (abs(pool[i] - want), -pool[i])))
        return key
    for s, p in turns[:picks]: pick(s, p)
    _, _, pos = layout(n)
    sheet_at = dict(zip(ps, pos))
    spot = lambda p, r, c: (sheet_at[p][0] + 2 + c, sheet_at[p][1] + 2 + r)
    put = lambda x, y, g, o=None: f'<g transform="translate({x * C:g} {y * C:g})"' + (f' opacity="{o}"' if o else "") + f">{g}</g>"

    def state(turn):
        """Alles, was sich durch einen Zug ändert, als {Name: Grafik}."""
        step, who = turns[turn]
        d, need, count = {}, 0, 0
        for v in range(1, 7):
            if pool.count(v): d["n", v] = text(f"×{pool.count(v)}", 300 * v + 185, 268, 30, DICE[v][1], "reg", "end")
        d["step"] = put(3 + 3 * min(step, 11 - step), 9 if step < 6 else 12, step_marker())
        d["turn"] = put(3 + 3 * ps.index(who), 14, turn_marker())
        for p, (x, y) in zip(ps, pos):
            sums = [sum(v for (q, r, _), v in slots.items() if (q, r) == (p, i)) for i in range(6)]
            d["all", p] = put(x, y, text(f"Gesamt {sum(sums)}, Ziel {sum(goal[p])}", 780, 134, 29, INK, anchor="end"))
            for i, (total_, want) in enumerate(zip(sums, goal[p])):
                free, diff = sum((p, i, c) not in slots for c in (2, 3)), want - total_
                if free and diff > 0: need += diff; count += free
                word = (f"noch {diff}" if diff >= free else f"{free - diff} zu viel") if free else f"{diff} zu wenig" if diff > 0 else f"{-diff} zu viel" if diff else "passt"
                color = (INK2 if free <= diff <= 6 * free else "#a8321f") if free else "#a8321f" if diff > 0 else "#1f5f93" if diff else "#26703a"
                d["sum", p, i] = put(x + 6.1, y + 2 + i, (text(str(total_), 46, 64, 44, "#8ba19a", anchor="middle") if free else at(4, 8, f'<g transform="scale(.84)">{total(total_)}</g>')) + text(word, 138, 81, 19, color, anchor="middle"))
        have = sum(sorted(pool)[-count:])
        d["need"] = put(13, 1.17, text(f"Gewünscht {need}, da {have}: " + (f"{have - need} übrig" if have >= need else f"{need - have} zu viel"), 12, 30, 30) + bar(676, need / have, 12, 46))
        gx, gy = spot(*place(step, who))
        d["glow"] = put(gx, gy, rect(0, 0, 100, 100, 18, "none", INK, 16) + rect(0, 0, 100, 100, 18, "none", AMBER, 7))
        return d

    before = state(picks)
    full = list(pool)
    key = pick(*turns[picks])
    value = slots[key]
    after = state(picks + 1)
    b = [MOVIE, body]
    moving = None
    for v in range(1, 7):
        for i in range(locked.count(v) + full.count(v)):
            x, y = 2 + 3 * (v - 1) + i % 3, 3 + i // 3
            if v == value and i == locked.count(v) + full.count(v) - 1: moving = x, y
            else: b.append(put(x, y, die(v), .25 if i < locked.count(v) else None))
    b += [lock(560, 827), lock(450, 1327)]
    everything = [v for r in rolls.values() for v in r]
    luck = lambda vs: NormalDist(3.5 * len(vs), (35 / 12 * len(vs)) ** .5).cdf(sum(vs))
    b.append(put(6.6, 1.17, text(f"Alle Würfe {sum(everything)}, Glück {luck(everything):.0%}".replace("%", " %"), 12, 30, 30) + bar(536, luck(everything), 12, 46)))
    for k, s in enumerate(ORDER): b.append(put(2 + 3 * k, 10, stat_card(s)))
    for k, (p, (name, job, want), (x, y)) in enumerate(zip(ps, HEROES, pos)):
        b.append(put(2 + 3 * k, 15, player_card(p) + text(name, 96, 59, 32, "#fff")))
        b.append(put(2 + 3 * k, 16, text(f"Wurf {sum(rolls[p])}, Glück {luck(rolls[p]):.0%}".replace("%", " %"), 12, 32, 28) + bar(276, luck(rolls[p]), 12, 46)))
        b.append(put(x, y, text(name, 114, 75, 30, INK) + text(job, 522, 75, 30, INK)
                     + "".join(text(f"{rolls[p].count(v)}×", 48 + 62 * (v - 1), 131, 20, INK2, anchor="end") + at(50 + 62 * (v - 1), 108, f'<g transform="scale(.31)">{die(v)}</g>') for v in DICE)))
        for i in range(6): b.append(put(x + 7.02, y + 2 + i, text(str(want[i]), 46, 45, 28, INK, anchor="middle") + path("M6 57H86", RULE, 2)))
        for i in range(2): b.append(put(x, y + 8 + i, swap_marker()))
    for k, v in slots.items():
        if k != key: b.append(put(*spot(*k), coin(v) if k[2] < 2 else die(v)))
    mine = sheet_at["C"]  # der Bogen, vor dem man selbst sitzt
    b.append(rect(mine[0] * C - 7, mine[1] * C - 7, 814, 1014, 26, "none", AMBER, 7))
    b += [g for k, g in before.items() if after.get(k) == g]
    b.append('<g class="before">' + "".join(g for k, g in before.items() if after.get(k) != g) + "</g>")
    b.append('<g class="after">' + "".join(g for k, g in after.items() if before.get(k) != g) + "</g>")
    # Alle Orte sind Mitten von Feldern, Zeiger zeigen mit der Spitze darauf
    mitte = lambda q: (q[0] + .5, q[1] + .5)
    start, end, pale, ones = mitte(moving), mitte(spot(*key)), mitte(spot("C", 1, 2)), (3.6, 4.6)
    away = pale[0] + 1.2, pale[1] + 3.3
    card = sheet_at["D"][0] + 4.4, sheet_at["D"][1] + 5.6
    way = {"FROM": start, "TO": end, "BO": (12.6, 7.1), "MIRA": (sheet_at["A"][0] + 1.6, sheet_at["A"][1] + 8.6), "CARD": card, "ONES": ones, "ONES2": (ones[0] + 1, ones[1] - .9),
           "SPOOK": (9.6, 12.9), "NEAR": (sheet_at["C"][0] - 2, sheet_at["C"][1] + 1), "PALE": pale, "AWAY": away, "SHAKE": (away[0] + .5, away[1] - .35)}
    arrow_, tip = hint(start, end, PLAYERS["B"])
    b[0] = b[0].replace("TIPpx", f"{tip:.1f}px")
    for k, (x, y) in way.items(): b[0] = b[0].replace(f"({k})", f"({x * C:g}px,{y * C:g}px)")
    who = lambda cls, x, y, g: b.append(f'<g class="{cls}" transform="translate({x * C:g} {y * C:g})">{g}</g>')
    who("die", *start, at(-50, -50, f'<g class="lift">{die(value)}</g>'))
    b.append(arrow_)
    b.append(f'<g class="copy" opacity=".7" transform="translate({away[0] * C:g} {away[1] * C:g})"><g transform="scale(1.12) translate(-50 -50)">{die(slots["C", 1, 2])}{rect(-2, -2, 104, 104, 20, "none", "#e8f3f5", 5)}</g></g>')
    name = lambda p: HEROES[ps.index(p)][0]
    who("juno", (card[0] + ones[0]) / 2, (card[1] + ones[1]) / 2, cursor("D", name("D")))
    who("bo", *end, cursor("B", name("B")))
    who("mira", *way["MIRA"], cursor("A", name("A")))
    who("spook", *away, ghost("Geist"))
    return w, h, "".join(b)

# ---------- Ausgabe ----------
def main():
    parts = {}
    for n in DICE: parts[f"zahlen/wuerfel_{n}"] = (1, 1, die(n))
    for n in (2, 3): parts[f"zahlen/start_{n}"] = (1, 1, coin(n))
    for n in range(4, 25): parts[f"zahlen/summe_{n:02}"] = (1, 1, total(n))
    for s in ORDER: parts[f"karten/wert_{s.lower()}"] = (3, 2, stat_card(s))
    for p in PLAYERS:
        parts[f"karten/spieler_{p.lower()}"] = (3, 1, player_card(p))
        parts[f"karten/spieler_{p.lower()}_schmal"] = (2, 1, player_card_small(p))
        parts[f"vorlagen/bogen_{p.lower()}"] = (8, 10, sheet(p))
    parts |= {"marker/schritt": (1, 1, step_marker()), "marker/am_zug": (1, 1, turn_marker()), "marker/tausch": (1, 1, swap_marker()),
              "vorlagen/pool_tafel": (20, 16, board()), "vorlagen/pool_tafel_7_bis_8_spieler": (20, 16, board(8)), "vorlagen/ablauf": (20, 4, steps())}
    for n in SIZES:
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
    parts = {f"tisch_{n}": table(n) for n in SIZES} | {"start": demo()}
    parts |= {f"wuerfel_{n}": (1, 1, die(n)) for n in DICE} | {f"start_{n}": (1, 1, coin(n)) for n in (2, 3)}
    parts |= {f"summe_{n}": (1, 1, total(n)) for n in range(4, 25)} | {f"wert_{s}": (3, 2, stat_card(s)) for s in ORDER}
    parts |= {f"spieler_{p}": (3, 1, player_card(p)) for p in PLAYERS} | {f"spieler_{p}_schmal": (2, 1, player_card_small(p)) for p in PLAYERS}
    parts |= {"schritt": (1, 1, step_marker()), "am_zug": (1, 1, turn_marker()), "tausch": (1, 1, swap_marker())}
    out = ROOT / "web" / "public" / "img"; out.mkdir(parents=True, exist_ok=True)
    for name, (w, h, body) in parts.items():
        (out / f"{name}.svg").write_text(f'<svg xmlns="http://www.w3.org/2000/svg" width="{w*C}" height="{h*C}" viewBox="0 0 {w*C} {h*C}">{body}</svg>\n', encoding="utf8")
    print(len(parts), "Web-Grafiken")

if __name__ == "__main__":
    main()
    web()
