# Party Roll

Attributswerte für Rollenspiel-Charaktere gemeinsam auswürfeln: Alle werfen ihre Würfel in einen Pool und suchen sie sich reihum aus. Als Webseite zum Selbsthosten für 2 bis 8 Spieler und als Bildvorlagen für Roll20 und andere virtuelle Tische.

*A self-hosted web table for rolling ability scores as a group, plus image templates for virtual tabletops. The interface is in German.*

![Ein Tisch mitten im Spiel](web/public/img/start.svg)

## So geht's

1. Neben jedem der sechs Werte liegen schon eine 2 und eine 3.
2. Jeder würfelt 13W6. Alle Würfel landen nach Augenzahl in gemeinsamen Pools, die schlechtesten fallen weg, einer pro Spieler.
3. Wert für Wert nimmt sich jeder einen Würfel. Auf Platz 2, 4 und 6 wählt der letzte Spieler zuerst.
4. In der zweiten Runde geht es die Werte rückwärts durch.
5. Wer mag, tauscht einmal zwei eigene Ziffern und einmal eine Ziffer mit einem Mitspieler.
6. Die vier Ziffern eines Werts ergeben zusammen das Ergebnis.

## Webseite

Du brauchst nur [Node.js](https://nodejs.org) ab Version 22, sonst nichts:

```sh
npm start
```

Dann <http://localhost:8080> öffnen, auf „Tisch öffnen“ klicken und den Link an die Runde schicken.

- **Lobby:** Jeder füllt seine Karte mit Name, Klasse und Wunschwerten aus. Sind alle bereit, geht es los.
- **Schalter in der Lobby:** Ihr entscheidet pro Tisch, ob es Wunschwerte gibt (an), ob automatisch gewählt werden darf (aus) und ob Geister erlaubt sind (an).
- **Am Tisch:** Würfel ziehen oder antippen, auch auf dem Handy. Die Mauszeiger der anderen sind live zu sehen.
- **Geister:** Wer den Link ohne eigene Karte öffnet, spukt als Geist mit. Er hat einen durchsichtigen Zeiger und kann blasse Kopien der Würfel anheben und Pfeile zeichnen, aber nichts verändern.
- **Pfeile:** Rechtsklick auf ein Teil (auf dem Handy lang drücken) und zu einem anderen Teil oder freien Feld ziehen. Den Pfeil sehen alle. Er verschwindet nach 15 Sekunden, beim Anklicken oder sobald sich eines der Teile bewegt.
- **Hilfen:** Die Seite zeigt, ob deine Ziele noch erreichbar sind, ob der Pool für alle reicht und wie viel Glück jeder hatte.
- **Automatisch wählen:** Wenn ihr es in der Lobby einschaltet, verteilt die Seite den Pool selbst, Zug für Zug und so, dass möglichst alle Wünsche aufgehen. Dabei rechnet sie ein, dass jeder +2 und +1 frei auf zwei Werte legen darf, und zieht Hauptwerte Richtung 18.
- **Verbindung weg?** Die Karte bleibt erhalten. Bis jemand zurück ist, können die anderen für ihn weiterspielen.

| Variable | Standard | Bedeutung |
| --- | --- | --- |
| `PORT` | `8080` | Port des Servers |
| `HOST` | `127.0.0.1` | Adresse, auf der er hört |
| `DATA_DIR` | `web/data` | Ordner für gespeicherte Tische |

### Für andere freigeben

Der Server ist zunächst nur auf deinem Rechner erreichbar. Mit [Tailscale](https://tailscale.com) gibst du ihn frei:

```sh
tailscale serve --bg 8080    # nur für Geräte in deinem Tailnet
tailscale funnel --bg 8080   # für alle im Internet, die den Link haben
```

Es gibt keine Konten: Wer den Link eines Tischs kennt, kann mitspielen. Unbenutzte Tische werden nach 30 Tagen gelöscht, sobald der Server aufräumt.

## Bildvorlagen für Roll20 und Co.

Die fertigen Bilder liegen in [`png`](png) und als Vektoren in [`svg`](svg). Roll20 braucht die PNGs.

1. Seite in der Größe des Tischs anlegen. Sie steht im Dateinamen, `tisch_4_spieler_40x23` ist 40 × 23 Felder groß.
2. Das Bild aus `tisch` auf die Karten-Ebene legen.
3. Würfel, Karten und Marken aus `zahlen`, `karten` und `marker` als Tokens darauflegen. Wie der fertige Aufbau aussieht, zeigen die Bilder in `vorschau`.

Ab 7 Spielern passen die Karten mit `schmal` im Namen in die Zugreihenfolge.

## Entwicklung

```sh
npm run dev   # startet bei Änderungen neu
npm test
```

Die Grafiken erzeugt `build.py` für beide Varianten. Das Skript erwartet die Schriften Bahnschrift und Noto Serif Bold in `C:\Windows\Fonts`:

```sh
pip install fonttools resvg_py
python build.py
```

## Herkunft und Lizenz

Der Code und die Grafiken stehen unter der [MIT-Lizenz](LICENSE).

Die Würfelmethode habe ich mir nicht ausgedacht. Sie kam über einen Freund zu mir, und wer sie zuerst aufgeschrieben hat, weiß ich nicht. Die Regeln sind hier in eigenen Worten beschrieben und etwas erweitert. Kennst du die Quelle? Dann öffne gern ein Issue, ich nenne sie dann hier.

Die Schriften selbst liegen nicht bei, die Grafiken enthalten nur damit gezeichnete Texte. Noto Serif steht unter der SIL Open Font License, Bahnschrift gehört Microsoft.

Das ist ein inoffizielles Fanprojekt. Es steht in keiner Verbindung zu Wizards of the Coast, Roll20 oder Tailscale. Die Namen gehören ihren jeweiligen Inhabern.
