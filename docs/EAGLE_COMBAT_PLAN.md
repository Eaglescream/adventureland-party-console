# Combat-Plan Eagle Console (Stand 01.11.2026)

## Befund (gemessen, nicht geschaetzt)
- Auslastung bei richtiger Position: Angriff 81-86 %, Lauf 8-11 %, Mana kein Engpass. Kills 4,1-4,7/min.
- Groesste Verluste waren Fehlzustaende, nicht Kampflogik: 10 min falsches Gebiet (Recovery), 7 h Konvoi-Haenger (shared-hold), Event-Reise durch level1 (Tod von Warri/Mage).
- Fork hat bereits eine Skill-Engine (runtime/characters/skills/*): Budget/Mana-Reserve, Schadensvergleich, Ziel-Autorisierung. Offensiv-Skills nur fuer Ranger/Rogue/Paladin und Warrior-Cleave (>=2 Ziele). KEINE Offensivlogik fuer Mage (burst, cburst) und Priest (curse), Warrior-Buffs nur Warcry.
- Cleave steht im Code (offense.ts, scatter-Modus, ab 2 Zielen in Reichweite), wurde aber nie gemessen: bis heute keine Axt.

## Stufe 1 - Minimum (jetzt, kleine Eingriffe)
1. Cleave verifizieren: Metrik 'cleave' nach Axt-Ausruestung auswerten (Treffer, Ziele je Einsatz, MP-Verbrauch, Kills/min vorher/nachher).
2. Event-Sicherheit: Auto-Event-Reisen (Halloween/slenderman) fuer Gruppe Lv 52-57 abschalten (eventSelectionsByCharacter) - Tod in level1 belegt.
3. XP-Regler: Wachposten fuer 'failed'-Konvoi und tote Mitglieder; Zurueckholen ohne 20-min-Wartezeit.

## Stufe 2 - Messen statt raten (A/B)
- 2 x 30 min je Variante, gleiches Ziel (Croc), Metrik /party-api/metrics: Kills/min, XP/h, Tode, Mana-Min.
- Varianten: (a) Basis, (b) Warrior-Cleave an, (c) Mage-Burst-Regel (nur wenn Mana > 70 % und >= 3 Ziele).
- Abbruch bei Tod oder HP-Min < 50 %.

## Stufe 3 - Levelabhaengige Logik (Endgame)
- Skill-Katalog aus G.skills mit Freischaltlevel: cburst (Mage L75), 5shot/3shot (Ranger), curse (Priest), cleave/Axt (Warrior L52).
- Entscheidung je Tick: erwarteter Schaden pro MP und pro Sekunde (vorhandenes damage.ts), nur wenn Reserve fuer Heilung bleibt.
- Zielwahl: Rudelgroesse (Spawn-Dichte) als Faktor im XP-Modell -> AoE-Ziele werden hoeher gerankt, sobald AoE verfuegbar ist.
- Ranger ist KEINE Option (Nutzer: 3er-Gruppe wird gelevelt/ausgeruestet).

## Offene Fragen
- Reicht Cleave (720 von 830 MP) wirtschaftlich? Nur Messung entscheidet.
- Wie fruehe AoE: cburst erst Mage L75 (aktuell 54).
