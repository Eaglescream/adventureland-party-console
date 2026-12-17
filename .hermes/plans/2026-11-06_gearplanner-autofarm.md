# Gearplanner + Gear-Autofarm - Implementierungsplan

> Nur Plan, nichts gebaut. Stand: 2026-11-06. Quelle der Anforderung: E4gle (Telegram).

**Ziel:** Ein neuer Dialog "Gear" im Dashboard-Kopf (neben Catalog / Bestiary / Skills) mit vorgefertigten Gearsets (Beginner, MidGame) und frei anpassbaren eigenen Plaenen. Im Monster-Focus-Popover ein Schalter "Gear farm (auto)", der fehlende Teile automatisch beschafft, die schwaechsten/sichersten Ziele zuerst.

**Architektur in drei Saetzen:** Reine, testbare Entscheidungslogik (Plan -> Bedarf -> Quellen -> Zielwahl) als eigenes Modul. Ein duenner Dienst nach dem Muster `xp-service.ts` haelt Einstellungen und bedient das Dashboard und treibt (spaeter) die Gruppe ueber die vorhandenen Befehle `POST /focus` und `POST /command party-monster-travel`. Das Dashboard bekommt Dialog und Schalter; Upgrades, Compounds und Equip bleiben bei den vorhandenen Haendler-Automatiken.

**Tech Stack:** TypeScript (`runtime/`, `tools/`), Next/React-Dashboard (`dashboard/features/party`), Tests `node --test scripts/tests/*.test.cjs`, Spieldaten `.caracal/game_files/18285/data.js` per vm.

---

## 1. Ausgangslage (belegt, nicht geraten)

### Was es schon gibt und wiederverwendet wird
- **Header-Knoepfe** Catalog / Bestiary / Skills: `dashboard/features/party/party-header.tsx` (Zeilen ~103-123, `setCatalogOpen/setBestiaryOpen/setSkillsOpen`). Die Dialoge haengen in `party-reference-panels.tsx` (lazy fuer `GearComparisonDialog`).
- **Monster-Focus-Popover:** `monster-focus-picker.tsx:172` rendert `<XpAutoToggle />` (`xp-auto-toggle.tsx`, 39 Zeilen). Das ist die direkte Vorlage fuer den neuen Schalter.
- **Dienst-Muster:** `tools/eagle/xp-service.ts` (spawnt `xp-spot.mts`, Route `/eagle/xp-auto`, Zustand `data/xp-auto.json`). Registriert in `tools/hosting/start.mts:93` (`createXpService`). Achtung: Dienstcode steckt im Host-Prozess, Aenderungen greifen erst nach Host-Neustart.
- **Treiber-Befehle:** `xp-spot.mts` setzt Ziele mit `POST /focus {character, monsterFocus:[id]}` und `POST /command {type:"party-monster-travel", location, farmingMonsterIds}`.
- **Werkzeuge:** `tools/eagle/gear-audit.mts` (Slots lesen, Statsummen, Alternativen, Setzaehlung), `tools/eagle/craft-farm.mts` (Rezept-Rekursion, Farmbarkeitsregeln, Stunden), `dashboard/features/party/gear-comparison-dialog.tsx` und `equipment-catalog-dialog.tsx` (Item-Picker, Stat-Anzeige), `dashboard/lib/xp-rank.ts` (Gefahr, Killrate), `data/xp-ranking.json` (gemessener Gruppen-DPS), Hunt-Blacklist.
- **Equip-Befehl:** `runtime/coordinator/inventory/transfer-commands.ts:68` (`type: "equip"`). Haendler-Automatiken fuer Upgrades und Auto-Compound existieren (`automatic-item-actions`, `auto-upgrade-*`).
- **Slotnamen stimmen ueberein:** Die Konsole fuehrt `helmet, chest, pants, shoes, gloves, ring1, ring2, belt, offhand, mainhand, earring1, earring2, amulet, cape, orb`. Das ist exakt das Format der Gearsets aus dem AL Data Explorer (geprueft im Vergleichslauf).

### Das gelieferte Format (AL Data Explorer, localStorage)
```
{ "<Name>": { "gear": { "<slot>": { "name": "<itemId>", "level": N, "stat_type"?: "dex" }, ... },
              "classKey": "rogue", "level": 1 } }
```
Enthalten sind Beginner fuer 5 Klassen und MidGame fuer Rogue, Ranger, Priest, Mage, Warrior. Auffaelligkeiten: Duplikat `Mage Beginner` / `Mage_Beginner`; in der ersten Fassung hatte `Priest_Beginner` `classKey: "mage"` (in der zweiten korrigiert). Das zeigt: Import muss validieren und warnen, nicht blind uebernehmen.

### Kernbefund fuer den Autofarm (gemessen am Bestand) - VORLAEUFIG, korrigiert in Abschnitt 14 (die erste Messung nutzte nur den Bestiary-Katalog und hat die Zonen-Drops uebersehen)
Von 25 geprueften Preset-Items haben nur wenige eine direkte Monsterquelle im `bestiaryCatalog`:
- Direkte Drops: `cclaw` (crabx 0,2 %, crab 0,005 %), `dexearring` (phoenix 12 % Boss/Instanz, mvampire 10 %), `firebow` (phoenix 4 % Boss).
- Craftbar (Zutaten farmbar oder kaufbar): `wcap`, `wattire`, `wbreeches`, `wshoes`, `wgloves`, `wingedboots`, `daggerofthedead`, `knifebelt`, `gloampendant`, `cave_loaded_die`, `firebow`, `cclaw`.
- NPC-Laden "basics": `coat`, `pants`.
- **Keine Quelle gefunden** (weder Drop, Craft noch Laden im Katalog): `fury`, `supermittens`, `ecape`, `t2quiver`, `talkingskull`, `dexring`, `dexamulet`, `dexbelt`, `intbelt`.
- `suckerpunch` (steht im MidGame-Preset): Weltboss-Drop, praktisch nur Markt (siehe Skill `eagle-console-fork`, Sucker-Punch-Rechnung).

Konsequenz: Der Autofarm kann nur einen Teil der Luecken ueber Monster decken. Der Rest braucht Kaufen/Markt/Tausch/Compound. Das muss der Planer ehrlich anzeigen ("unbekannte Quelle - manuell"), statt Farmen vorzutaeuschen. Ausserdem gilt die Lehre aus dem Luckbooster-Fehler: der Quellen-Index muss den GANZEN `G`-Blob und nicht nur `bestiaryCatalog` durchsuchen (Kisten-Tabellen, Tausch `e`, Quests, Shops).

Stufen (+2, +4, +9) sind Compound/Upgrade-Arbeit (Scrolls, Gold, Material-Kopien), kein Farmen eines Monsters.

### Ist-Stand eurer Charaktere gegen MidGame (zur Orientierung)
Rogue / Ranger1 / Eaglescream tragen Wanderer-Ruestung, `suckerpunch` +0, keine `fury`/`supermittens`/`wingedboots`. Material fuer Upgrades liegt teils schon in Bank/Inventar (z. B. 2x `daggerofthedead` +7, `dexbelt` +2, 2x `dexamulet` +2). Details aus dem Vergleich vom 2026-11-06.

---

## 2. Leitentscheidungen

- **D1 Format = Explorer-Format plus optionale Zusatzfelder.** Copy/Paste in beide Richtungen (dein JSON laesst sich importieren und exportieren). Zusatzfelder (siehe Datenmodell) sind optional und fuer den Explorer unschaedlich.
- **D2 Speicherort serverseitig:** `data/gear-plans.json` (ueberlebt Browser-Reset, gilt fuer alle Geraete). Presets liegen im Code (schreibgeschuetzt, versioniert); jede Anpassung entsteht als Kopie ("Mein MidGame (Rogue)").
- **D3 Plan und Farmen sind getrennt.** Der Planer beschreibt nur den Wunsch. Der Farm-Schalter ist standardmaessig AUS und hat einen Vorschau-Modus (zeigt, was er tun WUERDE).
- **D4 Alles pro Charakter anpassbar** (Plan-Zuordnung, Slot-Overrides, Ignorieren, Alternativen).
- **D5 Waehrung ist Zeit.** Gold wird ueber die gemessene Goldrate (derzeit ~3,8 Mio./h) in Stunden umgerechnet. So lassen sich Kaufen, Craften und Farmen in einer Rechnung vergleichen. Kaufen wird nie automatisch ausgefuehrt (v1), nur vorgeschlagen.
- **D6 Ein Fahrer zur Zeit.** XP-Optimizer, Gear-Farm, Hunt-Modus und Steam-Client duerfen die Gruppe nicht gleichzeitig steuern (Schalter schliessen sich gegenseitig aus).
- **D7 Phase fuer Phase ausliefern.** Zuerst Anzeige und Bearbeiten (kein Risiko fuer den Spielbetrieb), zuletzt der Treiber.

---

## 3. Datenmodell

Ablage: `runtime/gear-plan/types.ts` (neu).

```ts
export type SlotKey = "helmet"|"chest"|"pants"|"shoes"|"gloves"|"ring1"|"ring2"|"belt"
  |"offhand"|"mainhand"|"earring1"|"earring2"|"amulet"|"cape"|"orb";

export interface ItemWish { name: string; level: number; stat_type?: string }

export interface SlotWish extends ItemWish {
  any?: ItemWish[];        // gleichwertige Alternativen (z. B. fury ODER wcap); eine davon genuegt
  ignore?: boolean;        // Slot nie anfassen, nie farmen
  minCharLevel?: number;   // Wunsch gilt erst ab diesem Charakterlevel
  maxHours?: number;       // Zeitbudget fuer dieses Teil; darueber -> "nur Markt/Kauf"
  allowBuy?: boolean;      // Kaufvorschlag erlaubt (Standard: aus Einstellungen)
  note?: string;
}

export interface GearPlan {
  id: string; name: string; source: "preset" | "user";
  presetId?: string; presetVersion?: number;
  classKey: "warrior"|"paladin"|"rogue"|"ranger"|"mage"|"priest"|"merchant";
  level: number;
  gear: Partial<Record<SlotKey, SlotWish>>;
}

export interface Assignment {
  character: string; planId: string;
  overrides?: Partial<Record<SlotKey, SlotWish | null>>; // null = Slot ignorieren
}

export interface FarmSettings {
  enabled: boolean; dryRun: boolean;
  allowRisky: boolean;               // Gefahrenband erweitern
  maxHoursPerItem: number;           // Standard z. B. 24
  scope: "party" | string[];         // wer sammelt: ganze Gruppe oder bestimmte Charaktere
  characters: string[];              // fuer wen wird gefarmt
  onlySlots?: SlotKey[];
}
export interface GearSettings { plans: GearPlan[]; assignments: Assignment[]; farm: FarmSettings }
```

Validierung (`runtime/gear-plan/validate.ts`, neu): Item existiert in `G.items`; Item gehoert zum Slottyp (ring/earring/...); Klasse darf es tragen (`G.items[x].class`); Level <= `itemMaximumLevel`; `classKey` passt zu den Waffen (Warnung "Priest_Beginner traegt Mage-Klassenkey"); Duplikate bei Namen. Fehler blockieren den Import nicht, sie werden als Warnung je Slot angezeigt.

Presets (`runtime/gear-plan/presets.ts`, neu): `Beginner` und `MidGame` je Klasse aus deinen Daten, bereinigt (Duplikat entfernt, Priest-Klassenkey korrigiert), `presetVersion: 1`. Bekannte Sonderfaelle werden im Preset markiert: `suckerpunch` nur Markt (`maxHours: 0`, `note`), damit der Autofarm es nie als Farmziel versucht.

---

## 4. Oberflaeche

### 4.1 Dialog "Gear" (Header-Knopf)
Dateien: `party-header.tsx` (Knopf), `party-reference-panels.tsx` (lazy Dialog), `use-party-console.tsx` (State `gearPlannerOpen`), neu `dashboard/features/party/gear-planner-dialog.tsx` plus Unterkomponenten (`gear-plan-list.tsx`, `gear-slot-grid.tsx`, `gear-slot-picker.tsx`, `gear-missing-list.tsx`, `gear-plan-io.tsx`).

Aufbau:
1. **Links: Plan-Liste.** Presets (Beginner, MidGame je Klasse) und eigene Plaene. Knoepfe: Duplizieren, Umbenennen, Loeschen (nur eigene), Import (JSON einfuegen), Export (Explorer-kompatibel).
2. **Mitte: Slot-Raster** des gewaehlten Plans (15 Slots, Sprites wie im Rest der Oberflaeche). Klick auf einen Slot oeffnet den Picker: Item (gefiltert nach Slottyp und Klasse), Level, Stat-Scroll, Alternativen, "Ignorieren", Zeitbudget. Aenderung an einem Preset erzeugt automatisch eine Kopie.
3. **Rechts: Charakter-Ansicht.** Zuordnung Charakter -> Plan. Je Slot eine Ampel: erfuellt / im Besitz (Bank, Inventar, anderer Charakter) / craftbar / droppt bei X (ETA) / Markt / Quelle unbekannt. Darunter Stat-Vergleich Soll gegen Ist (Wiederverwendung der Stat-Logik aus `gear-audit.mts`, in ein gemeinsames Modul ziehen).
4. **Unten: Fehlteile-Liste** ("Was fehlt") mit bester Quelle und geschaetzter Zeit je Teil, Summe in Stunden, und der Hinweis, was der Autofarm davon abdecken wuerde.

### 4.2 Schalter im Monster-Focus-Popover
Datei: neu `gear-farm-toggle.tsx`, eingebaut unter `<XpAutoToggle />` in `monster-focus-picker.tsx`.
- Checkbox "Gear farm (auto)", Status running/off/dry-run, eine Zeile "naechste Aktion" ("Tiny Crab fuer cclaw, ~3,2 h") und ein Warnhinweis bei Konflikten.
- Optionen: "nur sichere Ziele" (Standard), "Trockenlauf", Auswahl der Charaktere.
- Gegenseitig exklusiv mit "XP optimized (auto)". Deaktiviert (mit Erklaerung) bei `farmingPolicy: "hunt"`, weil dort der Fokus ignoriert wird.

### 4.3 Texte
UI englisch wie der Rest. Kommentare im Code deutsch (Projektkonvention).

---

## 5. Quellen-Index (woher bekommt man ein Teil?)

Neu: `runtime/gear-plan/sources.ts`. Fuer jedes gewuenschte Item eine Liste von Quellen, jede mit `{kind, hours, gold, risk, blockers[], note}`:

| kind | Datenquelle | Hinweis |
|---|---|---|
| `owned` | Inventar, Bank (`bank.packs`), andere Charaktere, Bankboy | zuerst pruefen; Transfer statt Farmen. Stufe zaehlt (ein +2 erfuellt ein +1). |
| `npc` | `G.npcs.*.items` plus Preis `G.items[x].g` | z. B. `coat`, `pants` im Laden "basics". Preis = Nominal, kein Marktpreis. |
| `craft` | `G.craft[x]` rekursiv (Logik aus `craft-farm.mts`) | Zutaten werden selbst wieder Bedarf. Herstellkosten `cost`. |
| `drop` | `G.drops` (Monster- UND Kistentabellen) plus `bestiaryCatalog` (Spawns, `definition`) | Farmbarkeitsregeln aus `references/craft-and-drops.md`: nicht `special`/`cooperative`/`stationary`, Spawn ohne `restrictions: ignore`, `respawn > 0`, HP <= 200k. |
| `exchange` | `G.items[x].e`, Quest-NPCs | Tauschkaesten/Quests; nur anzeigen, nicht automatisch. |
| `market` | `GET /party-api/aldata/market` (WTS-Angebote) | `g` ist Nominal; nur Angebote zaehlen. Oft gibt es nur Gesuche, dann "kein Angebot". |
| `compound` | niedrigere Stufe desselben Items plus Compound-Tabelle | Material: 3 Kopien je Versuch, Scroll-Kosten; Fehlschlagswahrscheinlichkeit einrechnen (`dashboard/lib/compound-cost.ts` ist vorhanden). |
| `manual` | nichts gefunden | wird so angezeigt, nie gefarmt. |

Pflicht aus eigenen Fehlern:
- Immer den GANZEN `G`-Blob durchsuchen (Luckbooster-Lehre), nicht nur `G.items.<id>` und nicht nur den Bestiary-Katalog.
- Raten werden am eigenen Log kalibriert, nicht nur aus Basisrate x Luck gerechnet (Sucker-Punch-Lehre: jeder Kaempfer wuerfelt pro Gruppen-Kill selbst, Krabben-Drops tragen `luckMultiplier` 1,15).
- Beschaffungsurteile nach Farmbarkeit und Zeit, nicht nach Dropchance. Wenn Kaufen in Minuten geht und Farmen Wochen kostet, steht das so da.

Spielversion: Der Pfad `.caracal/game_files/18285/` ist in `gear-audit.mts`/`craft-farm.mts` fest verdrahtet. Im neuen Modul wird die aktuelle Version aus dem Konsolenzustand bzw. dem Ordner `game_files` gelesen (Spielupdates aendern die Nummer).

---

## 6. Entscheidungs-Engine

Neu: `runtime/gear-plan/needs.ts` (Bedarf), `estimate.ts` (Zeiten), `pick.ts` (Zielwahl). Alles reine Funktionen ohne Netzwerk, damit sie mit Fixtures getestet werden.

**Schritt 1 - Bedarf.** Je Charakter und Slot: Wunsch aus Plan + Overrides. Erfuellt, wenn getragenes Teil gleich oder besser ist (Name gleich und Level >= Wunsch, oder ein Eintrag aus `any`), oder `ignore`, oder `minCharLevel` noch nicht erreicht. Sonst offener Bedarf.

**Schritt 2 - Bestand zuerst.** Liegt das Teil in Bank, Inventar oder bei einem anderen Charakter, entsteht eine Transfer-/Equip-Aufgabe (Vorschlag, in Phase 6 optional automatisch), kein Farmbedarf.

**Schritt 3 - Rekursion.** Craftbare Teile werden in Basismaterial aufgeloest (wie `craft-farm.mts`). Stufenbedarf (+N) wird in Compound-/Upgrade-Aufgaben fuer den Haendler uebersetzt und nicht als Farmbedarf gefuehrt. Der Farmer liefert nur Basis-Items und Materialien.

**Schritt 4 - Quelle waehlen** je Bedarf: minimale `hours + gold / goldPerHour` unter den Grenzen `maxHours`, Risikoband und `allowBuy`. Ergebnis ist `farm`, `buy-suggestion`, `compound`, `exchange` oder `manual`.

**Schritt 5 - Spot waehlen (das "schwaechste zuerst").** Fuer jedes Monster/jeden Spawn der Farmquellen:
1. *Sicherheits-Gate:* nicht auf der Hunt-Blacklist, kein Rueckstoss-Hindernis (`definition.dreturn` bei Reichweite < 75), HP unter Deckel, Gefahr aus derselben Metrik wie `xp-rank.ts` (ok <= 2 %/s, riskant <= 4 %/s), nicht `special`/`cooperative`/`stationary`. Riskante nur mit Opt-in.
2. *Nutzen pro Stunde:* `value(monster) = Summe ueber offene Bedarfe i von (dropRate_i * luckFaktor * wuerfelndeKaempfer * killsPerHour(monster)) / Bedarf_i`. Ein Spot, der mehrere fehlende Teile liefert, gewinnt automatisch (Mehrfachnutzen).
3. *Reihenfolge:* innerhalb des sicheren Bands aufsteigend nach Gefahr (Toleranzband, damit kleine Unterschiede nicht ueberbewertet werden), dann absteigend nach Nutzen pro Stunde. Praktisch heisst das: erst die ungefaehrlichen Monster, deren Drops am schnellsten Teile liefern; riskante nur auf Wunsch.
4. *killsPerHour* kommt aus `data/xp-ranking.json` (gemessen) und faellt nur bei fehlendem Messwert auf das Modell zurueck. Gruppenbezug immer ueber `state.characters[<name>].gameParty` (Mage/Rogue-Wechsel).

**Schritt 6 - Stabilitaet.** Wie beim XP-Regler: Wechsel nur bei +20 % Nutzen, 30 min Abkuehlzeit, Leerlauf-Waechter, Event-/Konvoi-/Recovery-Zustand nur lesen wenn juenger als 20 min. Nach jedem erwarteten Drop-Zeitfenster Plan neu rechnen. Wird ein Teil im Bestand sichtbar, faellt der Bedarf weg und das naechste Ziel kommt dran.

**Schritt 7 - Selbstkalibrierung.** Der Dienst zaehlt Kills und Drops je Spot (aus `host.log`-Aequivalent bzw. `monsterAchievementKills` und Bank/Inventar-Deltas) und ersetzt die Modellrate nach ausreichend Kills durch die gemessene. Anzeige "gemessen/geschaetzt" wie bei XP.

**Nichts zu tun:** Gibt es keine sichere Farmquelle, meldet der Schalter "nothing to farm" und aendert nichts (Gruppe bleibt auf ihrem Fokus). Nie in die Stadt schicken.

---

## 7. Ausfuehrung und Sicherheitsregeln

- Treiber wie `xp-spot.mts`: `POST /focus {character, monsterFocus:[id]}` dann `POST /command {type:"party-monster-travel", location, farmingMonsterIds:[id], label:"Gear farm: ..."}`. Eigenes Skript `tools/eagle/gear-farm.mts`, gestartet von `tools/eagle/gear-service.ts`.
- **Nie handeln**, wenn: ein Cave-/Dungeon-Lauf aktiv ist, `combatRecovery.phase` nicht `complete`/`cancelled` ist, ein Event ausgewaehlt ist (`eventSelectionsByCharacter`), oder ein Charakter vom Steam-Client uebernommen wurde.
- **Exklusivitaet:** Datei `data/auto-driver.json` mit genau einem Besitzer (`xp` | `gear` | `none`). Beim Einschalten des Gear-Farms wird XP-Auto ausgeschaltet und umgekehrt. Kill-Switch: Schalter aus beendet den Prozess sofort.
- **Modus:** `farmingPolicy` `auto`, `default`, `scatter` sind ok. Bei `hunt` bleibt der Schalter gesperrt (Fokus wird dort ignoriert).
- **Keine Kaeufe in v1.** Kaufvorschlaege erscheinen nur in der Liste.
- **Trockenlauf zuerst:** Das erste Einschalten laeuft als reine Vorschau und schreibt nach `data/gear-farm.jsonl` ("wuerde X waehlen weil ..."). Erst nach Freigabe kommt der echte Betrieb.
- **Selbstende (Arbeitsstil):** Der Dienst hat ein Tageslimit der Reisebefehle und stoppt sich bei wiederholten Fehlschlaegen, statt in Dauerschleifen zu laufen (vgl. Haendler-Hang vom 5./6. November).

---

## 8. Anpassbarkeit (andere Spieler wollen andere Sets)

- Presets sind **Vorlagen**: Aenderung -> automatisch eigene Kopie.
- Je Slot: Item, Level, Stat-Scroll, `any`-Alternativen, `ignore`, `minCharLevel`, `maxHours`, `allowBuy`.
- Je Charakter: Planzuordnung + Slot-Overrides ("null" = Slot ignorieren).
- Klassen-Validierung mit Warnung statt Sperre (Beispiel Priest-Klassenkey).
- Import/Export im Explorer-Format; Zusatzfelder bleiben beim Export erhalten, stoeren den Explorer nicht.
- Optional spaeter (Phase 7): Link-Import `...gear?gear=N4Ig...` (Annahme: lz-string `compressToEncodedURIComponent`, beim Dekodieren zu bestaetigen), Stat-Gewichtung (Nutzer waehlt "Attack > Crit > Armor"), danach schlaegt der Planer bessere Alternativen vor (Basis: `betterOptions` aus `gear-audit.mts`), Set-Boni anzeigen (`G.sets`).
- Die Datei `data/gear-plans.json` ist menschenlesbar, damit man sie notfalls von Hand aendern kann.

---

## 9. Phasen und Aufgaben

Jede Aufgabe: kurzer Schritt, Test zuerst (rot ohne Aenderung, gruen mit Aenderung), danach commit. Dateien liegen meist unter `runtime/gear-plan/` (neu), `tools/eagle/`, `dashboard/features/party/`.

### Phase 0 - Machbarkeits-Spike (0,5 Sitzung, kein Eingriff)
- T0.1 `tools/eagle/gear-sources.mts`: alle Items beider Preset-Familien klassifizieren (owned, npc, craft, drop, exchange, market, manual) und als Tabelle ausgeben. Gesamtes `G` durchsuchen.
- T0.2 Ergebnis in `docs/gear-planner-sources.md`. **Entscheidungspunkt:** Wie viel deckt der Autofarm tatsaechlich ab? (Erwartung nach den ersten Messungen: weniger als die Haelfte der Luecken, siehe 1.) Danach Umfang von Phase 5 bestaetigen oder kuerzen.

### Phase 1 - Datenmodell, Presets, Speicher, Import/Export (1 Sitzung)
- T1.1 `types.ts`, `presets.ts` (aus deinen Daten, bereinigt), Test: jedes Preset-Item existiert in `G.items`, Klasse darf es tragen, Slottyp passt.
- T1.2 `validate.ts` + Tests (Duplikat, falscher classKey, unbekanntes Item, Level zu hoch).
- T1.3 `explorer-format.ts`: Import/Export + Rundlauf-Test mit EXAKT deinem eingefuegten JSON (Export(Import(x)) == x bis auf Bereinigung).
- T1.4 `tools/eagle/gear-service.ts` (Muster `xp-service.ts`): `GET/POST /eagle/gear-plan`, Datei `data/gear-plans.json`, atomares Schreiben, Backup beim Schreiben. Registrierung in `tools/hosting/start.mts` neben `createXpService`.
- Abnahme: Plaene lassen sich per curl anlegen, aendern, exportieren; kein Einfluss auf Charaktere.

### Phase 2 - Dialog (nur Anzeige und Bearbeiten) (1-2 Sitzungen)
- T2.1 Knopf "Gear" in `party-header.tsx`, State in `use-party-console.tsx`, lazy Dialog in `party-reference-panels.tsx`.
- T2.2 Planliste + Slot-Raster + Picker (Wiederverwendung `equipment-catalog-dialog.tsx`, `item-sprite.tsx`, `equipment-slots.tsx`).
- T2.3 Charakterzuordnung + Ist/Soll-Vergleich (Stat-Logik aus `gear-audit.mts` in `runtime/gear-plan/stats.ts` auslagern, CLI bleibt).
- T2.4 Import-/Export-Dialog.
- Abnahme: `tsc` ueber `dashboard`, `tools`, `runtime` ohne Fehler; Dialog im Browser mit echten Daten geprueft (Screenshot), Chunk-Nachweis ueber `/_next/static/chunks` wie im Skill beschrieben. Dashboard-Aenderungen brauchen keinen Host-Neustart.

### Phase 3 - Quellen-Index + Fehlteile-Liste (1-2 Sitzungen)
- T3.1 `sources.ts`, `needs.ts`, `estimate.ts` mit Fixtures (kleiner State-Auszug + `G`-Auszug in `scripts/tests/fixtures/`).
- T3.2 `craft-farm.mts` zerlegen: Rezept-Rekursion und Farmbarkeitsregeln in ein gemeinsames Modul, CLI bleibt als duenne Huelle (Test: Ausgabe fuer `knifebelt` unveraendert).
- T3.3 Fehlteile-Liste im Dialog (Ampel je Slot, ETA, "manuell").
- Abnahme: Liste stimmt fuer Rogue/Ranger1/Eaglescream mit dem Handvergleich vom 06.11. ueberein (z. B. `dexbelt` +2 im Bestand, `fury` unbekannt).

### Phase 4 - Zielwahl "schwaechste zuerst" + Trockenlauf (1-2 Sitzungen)
- T4.1 `pick.ts`: Sicherheits-Gate, Mehrfachnutzen, Reihenfolge, Hysterese. Tests: (a) sicheres schlaegt riskantes, (b) Mehrfachnutzen schlaegt Einzelnutzen, (c) Boss/Instanz nie, (d) Blacklist, (e) Abkuehlzeit, (f) nichts zu tun -> kein Befehl, (g) gleiche Eingabe -> gleiche Ausgabe.
- T4.2 Trockenlauf-Dienst `gear-farm.mts --dry`, Log `data/gear-farm.jsonl`, Anzeige im Dialog.
- Abnahme: Ueber mindestens einen Tag Trockenlauf laeuft die Auswahl stabil, wechselt nicht hektisch, und die Begruendung ist lesbar.

### Phase 5 - Treiber und Schalter (1 Sitzung, nur bei freier Lage ausliefern)
- T5.1 `gear-farm.mts --apply` (Befehle wie `xp-spot.mts`), Sicherheitsregeln aus Abschnitt 7, `auto-driver.json`.
- T5.2 `gear-farm-toggle.tsx` im Monster-Focus-Popover, Exklusivitaet mit `XpAutoToggle`.
- T5.3 Live-Test kurz und zielgerichtet (30-60 min), Selbstende, danach Auswertung: wurde das erwartete Ziel angefahren, kamen Drops, gab es Fehlschlaege?
- Auslieferung nur mit leerem Cave-/Event-Zustand, Steam-Client freigegeben, kein Diagnosecode im Release. Reihenfolge: Typecheck 3 Projekte, Kandidat, `grep` im Release, Deploy mit voller Build-ID, Status pollen.

### Phase 6 - Equip und Transfer (optional, nach Phase 5)
- T6.1 Fertige Teile automatisch ausruesten (`equip`-Befehl), Alt-Teil in die Bank. Nur Opt-in und nur ausserhalb von Kaempfen.
- T6.2 Craft-/Upgrade-/Compound-Auftraege an den Haendler (bestehende Automatiken ansteuern). Einzelheiten erst nach Phase 3 planen.

### Phase 7 - Komfort (optional)
Link-Import, Stat-Gewichtung, Set-Boni, gemeinsame Teile-Pools der Gruppe, Export der Fehlteile-Liste.

---

## 10. Tests und Verifikation (gesamt)
- Neue Testdateien: `scripts/tests/gear-plan-presets.test.cjs`, `gear-plan-format.test.cjs`, `gear-plan-needs.test.cjs`, `gear-plan-pick.test.cjs`, `gear-plan-service.test.cjs`.
- Gegenprobe nach Projektregel: neuer Test rot ohne Quelle (git stash der Quelldatei), gruen mit Quelle.
- Typecheck vor jeder Auslieferung: `npx tsc -p dashboard/tsconfig.json --noEmit --incremental false`, `-p tools/tsconfig.json`, `-p runtime/tsconfig.json`. Ein Typfehler in `tools/` blockiert den gesamten Kandidaten; zuerst `buildError` in `/console-build/status` lesen.
- Vollen Lauf `node --test scripts/tests/*.test.cjs` melden: derzeit 18 rote Tests aus fremden uncommitteten Aenderungen (Geometrie, Caddy, Heartbeat); neue Tests duerfen diese Zahl nicht erhoehen.
- Arbeitsbaum: vor dem Start `git status --porcelain` zeigen. Fremde, bereits vorhandene Aenderungen (`roles.js`, `xp-rank.ts`, mehrere Dashboard-Dateien) wandern sonst in jeden Kandidaten. Vorschlag: vorher committen oder auf einen Branch legen.

---

## 11. Risiken und Fallstricke
1. **Zu hohe Erwartung an den Autofarm.** Viele Teile haben keine farmbare Quelle (siehe 1). Gegenmassnahme: Phase 0 als Entscheidungspunkt und ehrliche "manuell"-Anzeige.
2. **Sucker Punch im MidGame-Preset.** Weltboss-Drop, praktisch nur Markt (1,1-1,3 Mrd.). Darf nie als Farmziel auftauchen; `maxHours: 0` im Preset.
3. **Dropraten falsch geschaetzt.** Messen statt rechnen (3 Wuerfe pro Kill, `luckMultiplier`). Selbstkalibrierung in Phase 4.
4. **Doppelte Steuerung.** XP-Optimizer, Hunt-Modus, Steam-Client-Uebernahme und der neue Fahrer duerfen nicht gleichzeitig laufen (D6, Abschnitt 7). Der gescheiterte Deploy vom 6. November mit uebernommenen Charakteren zeigt, wie schnell das kippt.
5. **Fehlbedienung mit Folgen.** Ein Planer, der automatisch farmt, kann Gruppe und Zeit binden. Deshalb Trockenlauf, Tageslimit und Kill-Switch.
6. **Spielversion.** Fest verdrahteter Pfad `game_files/18285` bricht bei Updates. Version dynamisch lesen.
7. **Gruppenwechsel.** Wenn du Charaktere tauschst (Mage/Rogue/Ranger), muss der Planer auf `gameParty` und die aktuell berichtenden Charaktere schauen, nicht auf ein festes Trio.
8. **Website-Vorbild.** Der AL Data Explorer ist eine fremde Community-Seite im Alpha-Stand. Wir uebernehmen nur das Datenformat und die Idee, bauen Oberflaeche und Logik selbst und nennen die Quelle im Hilfetext.
9. **Rote Gesamttests** und ein dreckiger Arbeitsbaum erschweren saubere Nachweise (siehe 10).

---

## 12. Entscheidungen fuer E4gle (beantwortet, siehe Abschnitt 15)
1. Soll Auto-Equip (Phase 6) ueberhaupt rein, oder reicht dir die Liste "Teil X liegt in der Bank, bitte anlegen"?
2. Darf der Planer bei Basisteilen im NPC-Laden (z. B. `coat`, `pants`) automatisch kaufen, mit Gold-Obergrenze, oder nur vorschlagen?
3. Sammelt die Gruppe gemeinsam fuer alle Charaktere (ein Spot, Teile werden verteilt) oder jeder fuer sich? Gemeinsam ist effizienter, braucht aber Transferlogik.
4. Soll `suckerpunch` im MidGame-Preset als Wunsch stehen bleiben (nur Markt-Hinweis) oder ganz raus?
5. Reihenfolge: Mir erscheint Phase 0 danach 1 -> 2 -> 3 sinnvoll, weil du schon in Phase 2 einen echten Nutzen hast (Sets verwalten, Lueckenliste), bevor der riskante Treiber dran ist. Einverstanden?

## 13. Aufwand (grob, keine Zusage)
Phase 0 ca. 0,5 Sitzung, Phase 1 ca. 1, Phase 2 ca. 1-2, Phase 3 ca. 1-2, Phase 4 ca. 1-2, Phase 5 ca. 1, danach optional. Der groesste Unsicherheitsfaktor ist Phase 3 (Qualitaet des Quellen-Index).

---

## 14. Korrektur: Quellen-Index muss die Zonen-Tabellen kennen (E4gles Hinweis, gegen aktuelle Daten geprueft)

E4gle hat zu Recht widersprochen: Amulette fallen im Spooky Forest. Die erste Messung (Abschnitt 1) hat nur `bestiaryCatalog` und `G.drops.monsters` ausgewertet. Es gibt aber **Karten-Tabellen** `G.drops.maps.<map>`: Jeder Kill auf der Karte wirft zusaetzlich auf diese Tabelle. Die Konsole rechnet das schon aus: `merchantCatalog.allItems[].meta.world.drops[]` (Felder `sourceType: "zone"|"monster"`, `mapId`, `rate`, `baseRate`, `originRate`, `threat`, `acquisitionPath`). Das ist die richtige Primaerquelle fuer den Index; `bestiaryCatalog` liefert nur Spawns, Respawn und `definition`.

### Karten-Tabellen (Version 18285, `G.drops.maps`)
- `halloween` (Spooky Forest): `wgloves`, `wbreeches`, **`open statamulet`** (0,0007 je Kill Basis) -> int/str/dexamulet
- `spookytown`: `wbreeches`, **`open statbelt`** (0,0007) -> int/str/dexbelt
- `winterland`: `wattire`, **`open statring`** (0,0005) -> int/vit/dex/strring; `winter_cave`: statring, angelwings
- `main`: `ringsj`, `hpamulet`, `hpbelt`, `gem0`, `wcap`, `wshoes`
- `cave`: `wattire`, `wgloves`, `ringsj`, `hpamulet`, `hpbelt`, `gem0`, `cryptkey`; `mansion`: `wbreeches`, `lostearring`
- Die tatsaechliche Rate je Monster skaliert mit dessen `threat` (Beispiel: Snake in halloween 1/4.200 je Kill fuer ein dexamulet, Ms. Dracul 1/18). **Starke Monster liefern deutlich oefter** - "schwaechste zuerst" und "beste Rate" sind also ein echter Zielkonflikt, den die Engine ueber Rate x Kills/h x Sicherheit loesen muss, nicht ueber Gefahr allein.

### E4gles Liste gegen die aktuellen Daten
- Boars (Wild Boar, winterland): Leder direkt 1/100 (Leder -> `cape`, 40 Stueck pro Tausch) und Ringe ueber `statring`-Tabelle der Karte. **Bestaetigt.**
- Arctic Bees (winterland): Ringe ueber `statring`. **Bestaetigt** (kein direkter Drop).
- Stone Worms (spookytown): Guertel ueber `statbelt`. **Bestaetigt.**
- Ghosts (halloween): Amulette ueber `statamulet`; direkt nur pmace/drapes. **Bestaetigt, aber:** die Amulette kommen von der KARTE, also von jedem Monster in Spooky Forest, nicht nur von Ghosts.
- Pink Pom Poms: **Abweichung.** `pppompom` ("Pom Pom") lebt in `level2n` und droppt direkt `orbofint`/`orbofvit` (je 1/1000), keine Amulette. Die Amulette gehoeren zur Karte halloween. Ob die Farbnamen der Community-Liste mit unseren IDs uebereinstimmen, ist nicht belegt.
- Green Pom Poms (Vit/Int-Orbs): in den Daten kommen die Orbs von `pppompom`; `bbpompom` (winter_cave) droppt nur essenceoffrost/lspores. **Nicht belegt** (Namensfrage).
- Fire Spirits (`fireroamer`, desertland): `orbofstr`/`orbofdex` je 1/1.442. **Bestaetigt.**
- Phoenix: Ohrringe int/str/dex/vit je 1/8, firestaff/firebow/fireblade je 1/25. **Bestaetigt**, aber `definition` markiert ihn als Weltereignis-/Sondermonster (siehe Farmbarkeitsregeln); Verfuegbarkeit pruefen.
- Bats: `wbook0` 1/250. **Bestaetigt.**
- Scorpions: `quiver` 1/1.667 (Scorpion), 1/500 (gscorpion), 1/417 (xscorpion). **Bestaetigt.**
- Tortoise: `shield` 1/5.000. Armadillo: `sshield` (Spiked Shield) 1/20.000. **Bestaetigt**, Schilder sind aber nur fuer Klassen mit Offhand relevant (Warrior/Paladin).

### Neue Abdeckung (gemessen mit `meta.world.drops`)
37 von 40 Preset-Items haben irgendeine Monster- oder Zonenquelle. Das ist ein anderes Bild als vorher. Brauchbar (realistische Rate, kein Boss) sind vor allem Stat-Amulette (halloween), Stat-Guertel (spookytown), Stat-Ringe (winterland), `wbook0`, `quiver`, Schilder, Wanderer-Teile (`wcap`/`wshoes` main, `wbreeches`/`wgloves` halloween, `wattire` winterland), Ohrringe (Phoenix/Dracul). **Praktisch nicht farmbar** bleiben: `fury` (1/22.000 ueber Cute Bee/lglitch oder Armorbox-Ketten), `supermittens`, `ecape`, `t2quiver`, `rabbitsfoot`, `suckerpunch` (Tiny Crab 1/5 Mio je Wurf), `cave_loaded_die`/`knifebelt`/`gloampendant`/`wingedboots` (nur ueber Craft; Zutaten erst aufloesen).

### Folgen fuer Plan und Engine
- Quellen-Index liest primaer `meta.world.drops` (Zone + Monster + Ketten wie `open statamulet`, `leather x40`), ergaenzt um `bestiaryCatalog` (Spawns, Respawn, `definition`) und `G.craft`. Eigene Kettenrechnung (wie `scripts` im Spike `chain.cjs`) bleibt als Gegenprobe fuer Tests.
- Die Engine vergleicht Spots als **Rate x Kills/h x Sicherheit**. Ein Spot (Spooky Forest) kann mehrere offene Teile gleichzeitig liefern: Amulett, Wanderer-Hose/-Handschuhe. Genau dort greift der Mehrfachnutzen.
- Stufenarbeit bleibt Compound/Upgrade (Haendler), z. B. +2-Amulett aus mehreren +0-Amuletten. Der Farmer liefert die +0-Kopien, deren Menge aus der Compound-Tabelle kommt.
- Phase 0 wird damit wichtiger und konkreter: Der Spike `tools/eagle/gear-sources.mts` gibt je Preset-Item die beste farmbare Zonen-/Monsterquelle mit Rate, Karte und Gefahr aus, plus "Kills pro Teil" und "Stunden bei gemessener Killrate". Er ist die Abnahme fuer den Index.

---

## 15. Entscheidungen (E4gle, 2026-11-06)
1. **Auto-Equip: ja.** Phase 6 bleibt im Plan, wird aber nach vorn gezogen (vor den Komfortfunktionen). Opt-in je Charakter, nur ausserhalb von Kaempfen; altes Teil geht in die Bank.
2. **Automatisch kaufen: ja, ohne Goldgrenze** ("wir farmen ja"). Gilt fuer NPC-Laden und Markt. Trotzdem eingebaut: nur Angebote (WTS) im ALData-Markt, Preis in der Liste sichtbar, Protokoll jeder Kaufentscheidung, ein Schalter "Kaufen erlauben" je Plan. Ein Preisausreisser-Schutz (z. B. mehr als das Zehnfache des Medians der letzten Angebote) ist als Warnung gedacht, nicht als Grenze - wird mit E4gle abgestimmt, falls er stoert.
3. **Gemeinsam sammeln:** ein Spot fuer die ganze Gruppe, Teile werden verteilt. Folge: Verteilungslogik (wer braucht was zuerst, Bank als Zwischenlager, Haendler als Transport) wird Teil von Phase 6. Der Bedarf wird dafuer ueber alle Charaktere summiert statt je Charakter gerechnet.
4. **`suckerpunch` bleibt im MidGame-Preset**, mit Farm auf Tiny Crabs (1/429.000 Party-Kills laut Messung) und ausdruecklichem Hinweis auf Markt/Handel. `maxHours` wird hier nicht auf 0 gesetzt; die Engine bewertet ihn normal. Rechnung: bei ~20.700 Kills/h dauert ein Ring im Mittel ca. 21 h Party-Kills.
5. **Reihenfolge einverstanden:** Phase 0 -> 1 -> 2 -> 3, Treiber zuletzt.

### Angepasster Ablauf
Phase 0 (Spike mit Zonen-Tabellen), 1 (Modell, Presets, Speicher, Import/Export), 2 (Dialog), 3 (Index + Fehlteile-Liste), 4 (Zielwahl im Trockenlauf), 5 (Treiber + Schalter), **6 (Equip, Transfer, Kaufen, Verteilung)**, 7 (Komfort).

---

## 16. Phase 0 - Ergebnis (2026-11-06, gebaut und gelaufen)

Neu: `tools/eagle/gear-sources.mts` (lesend) und `tools/eagle/gear-presets.json` (10 bereinigte Vorlagen). Aufruf: `node tools/eagle/gear-sources.mts [--preset Rogue_MidGame] [--json]`, Ausgabe auch in `data/gear-sources.json`. Typecheck `tsc -p tools/tsconfig.json` ohne Fehler. Craftbare Teile werden rekursiv aufgeloest (Beispiel `firebow` = `bow` + `essenceoffire` vom Fire Spirit in desertland).

49 verschiedene Items in den Vorlagen. Zeiten gelten fuer ein Stueck bei +0, mit gemessenem Gruppen-DPS (3344), Mediane-Luck der Kaempfer (144), 3 Wuerflern. Stufenarbeit (+N) ist NICHT eingerechnet.
- Leicht (unter 5 h, 28): Wanderer-Teile, Basisruestung (Laden), Stat-Amulette/-Guertel/-Ringe, Book of Knowledge, Quiver, `cclaw`, `firebow`/`fireblade`/`firestaff`, `wingedboots`, `cape`, `daggerofthedead`.
- Mittel (3): `hhelmet`, `harmor`, `knifebelt` (98 h, davon 84 h Void Thread).
- Lang (4): `gloampendant` (320 h, Void Thread), `suckerpunch` (395 h), `fury` und `starkillers` (je ~1400 h).
- Keine brauchbare Quelle (14): `cave_loaded_die` (Zutat `cave_amber` nur Cave of Many Dreams), `t2quiver`, `ecape`, `supermittens`, `rabbitsfoot`, Ohrringe (`dexearring` usw.; nur Phoenix/Dracul als Sondermonster), `cring`, `cearring`, `mmhat`, `moonshardearring`, `mshield`, `lmace`.

Offene Punkte aus dem Spike:
1. **Gefahr fehlt noch.** Die 0,1-h-Werte fuer Stat-Amulette/-Guertel/-Ringe kommen von starken Monstern (z. B. Scorpion in Spooky Forest, 140k HP, 84 Kills/h). Ob die Gruppe sie sicher legt, entscheidet das Sicherheits-Gate in Phase 4, nicht dieser Spike.
2. **Sondermonster als Hinweis:** Phoenix (Ohrringe 1 je 2 Kills) und Mr. Pumpkin stehen als "Alternative nicht automatisch". Zu klaeren: Sollen Weltereignis-Monster in einem Zeitfenster doch automatisch dran kommen (Phase 7)?
3. **cave_amber:** Der Index muss die Cave of Many Dreams als eigene Quelle kennen (Instanz, 1 Besuch pro Tag), sonst bleibt der Orb `cave_loaded_die` ungeloest.
4. **Luck:** Median 144 ist konservativ (Eaglescream/Ranger1 haben 338 inkl. Aura). In Phase 3 wird Luck je Gruppe aus `conditions[]` gelesen, nicht als Summe.
5. **Bestand zaehlt Gold-Stufen nicht:** `[Bestand N]` ist die Stueckzahl ueber alle Charaktere und die Bank, ohne Stufe. Die Stufenpruefung kommt mit dem Bedarf in Phase 3.

---

## 17. Phase 1 - Stand (2026-11-06, gebaut, noch nicht live)

Neu: `runtime/gear-plan/{types,presets,validate,explorer-format,settings}.ts`, `tools/eagle/gear-service.ts` (Route `/eagle/gear-plan`, Datei `data/gear-plans.json`, atomar mit `.bak`), Tests `scripts/tests/gear-plan.test.cjs` (14 Tests, gruen; Gegenprobe per Mutation von `validate.ts` rot). `tools/hosting/start.mts` haengt den Dienst neben den XP-Dienst; er wird erst nach dem naechsten Host-Start aktiv. Typecheck `tools`, `runtime`, `dashboard` ohne Fehler. `gear-sources.mts` nutzt jetzt die gemeinsamen Vorlagen (`gear-presets.json` entfaellt).

API: `GET /eagle/gear-plan` liefert Vorlagen und eigene Plaene samt Pruefmeldungen, Zuordnungen und Farm-Einstellungen. `POST` nimmt `{action: savePlan|deletePlan|duplicate|assign|import|export|farm, ...}`; Fehler kommen als HTTP 400 mit `{error}`. Vorlagen sind schreibgeschuetzt. Import erkennt Duplikate (auch gegen vorhandene Plaene) und vergibt bei gleichem Namen mit anderem Inhalt ein Suffix.

Befund aus den Spieldaten: `knifebelt` hat weder `upgrade` noch `compound`, das Vorlagen-Ziel +1 im Rogue-MidGame ist laut Daten (Version 18285) nicht erreichbar. Bleibt als Warnung stehen (Test haelt das fest); ob die Vorlage dort +0 sagen sollte, entscheidet E4gle.

---

## 18. Gear-Farm v2 - Lueckenanalyse und Phasen (2026-12-17, Anforderung E4gle)

**Anforderung (woertlich zusammengefasst):** Ein funktionierender Gear-Farm, der (1) Items automatisch auf die gewuenschte Stufe bringt, (2) "smart": teure und seltene Items SICHER, billige so guenstig wie moeglich, ggf. mit zwei Itemsets, (3) mit dem richtigen Stat-Scroll upgradet, (4) automatisch ausruestet, (5) auf dem Markt automatisch kauft oder vorbestellt, zu sinnvollen Preisen ("nicht pleite gehen"), (6) benoetigte Items selbst farmt, Spotwahl nach Droprate und Gruppen-Killgeschwindigkeit, AOE oder Single Target, (7) ein passendes Einstellungsmenue, (8) die Gear-Oberflaeche aufhuebscht.

### 18.1 Ist-Stand je Punkt (aus dem Code, nicht aus der Erinnerung)

Stand der Einstellungen (`data/gear-plans.json`): `farm.enabled: false`, `autoMerchant: true`, `autoEquip: true`, `allowBuy: true`, `pin: crab`. Letzter Eintrag im Auftragsbuch `data/gear-jobs.json`: 11.11.2026. Der Farm laeuft also seit Wochen nicht; die Planung (`/eagle/gear-needs`) laeuft.

| # | Punkt | Stand | Beleg |
|---|---|---|---|
| 1 | Auf Zielstufe bringen | gebaut | `merchant.ts`: `upgradeMark`, `upgradeRule` (Auto-Upgrade +0 bis Zielstufe), `compound` (Auto-Compound), bis +5 in einem Zug, darueber Stufe fuer Stufe |
| 2 | Smart / sicher | teilweise | `worth.ts` `decideStep` minimiert erwartete Kosten je Erfolg inklusive Verlustwert und waehlt je Stufe das Offering; `SAFE_CHANCE` 0,9. Es fehlt eine harte Sicherheitsklasse fuer unersetzliche Teile (nicht Erwartungswert, sondern Mindestchance) und die Nutzung des Glueckslots mit billigem Probeset |
| 3 | Stat-Scroll | gebaut | `merchant.ts` Schritt `stat` (Plan-`stat_type`, sonst Hauptattribut der Klasse), erst wenn das Teil nicht mehr hochgestuft wird |
| 4 | Ausruesten | gebaut | `equip.ts`, `autoEquip`; offen ist nur der Live-Nachweis |
| 5 | Markt kaufen / vorbestellen | teilweise | WTB-Auftraege (`bid`, `bidPrice`, `BID_MAX_QTY`) existieren; `market-buy.ts` rechnet Direktkaeufe nur als Route, "kauft nicht selbst an fremden Staenden". Es fehlt der Kauf selbst, ein Tages-Goldbudget und die Preisgrenze gegen den Medianpreis |
| 6 | Farmen, Spotwahl | teilweise | `farm.ts` waehlt "schwaechste zuerst" (Angriff, dann HP); `sources.ts`/`rates.ts`/`kills.ts` kennen Dropraten und gemessene Kills/h. Es fehlt: Spotwertung nach Teile pro Stunde, und AOE gegen Single Target (die Gruppe tauscht Skills, Fan/Cleave/Burst, das Modell kennt nur eine Killrate je Monster) |
| 7 | Einstellungen | schmal | `gear-farm-toggle.tsx` + wenige Schalter in `gear-planner-dialog.tsx`; es gibt kein eigenes Einstellungsmenue (Budgets, Sicherheitsklassen, Spotmodus) |
| 8 | Oberflaeche | offen | Dialog funktioniert, Optik nicht an den Rest angepasst |

### 18.2 Entscheidungen (selbst getroffen, von E4gle aenderbar)

- **E1 Sicherheitsklassen je Teil** statt eines Schalters: `safe` (unersetzlich oder Wert > 20 % des Tages-Goldbudgets, Mindestchance 95 %, immer bestes Offering, Fehlschlag nie durch Weiterlaufen "ausgesessen"), `normal` (Erwartungskosten minimieren, wie jetzt), `cheap` (nur ohne Offering, Mindestzahl Reserveteile). Die Klasse folgt automatisch aus Ersatzwert und Seltenheit, ist im Plan je Slot ueberschreibbar.
- **E2 Zwei Itemsets:** Ich lese E4gles Tipp als "Glueckslot-Suche mit billigem Probeteil". Das gibt es schon fuer die Auto-Upgrades (`luckyUpgradeSlots`, Log "lucky-slot search"). Hier wird nachgezogen, dass `safe`-Teile nur in einem bestaetigten Gluecksslot laufen. Rueckfrage an E4gle, ob das gemeint war.
- **E3 Kaufen:** Nur mit Tages-Goldbudget (Standard 5 % des Bankgolds), Einzelpreisgrenze Medianpreis x 1,25, Protokoll jeder Entscheidung, Trockenlauf zuerst. Kein Kauf bei Phantasiepreisen (bestehende `MAX_REAL_PRICE`).
- **E5 Spotwahl:** Wert = (Teile pro Stunde) / Bedarf, Teile pro Stunde = Droprate x Luck x Wuerfler x Kills/h; Kills/h aus Messung je Skill-Modus (AOE oder Single), Sicherheit als Tor wie bisher. "Schwaechste zuerst" bleibt als Gleichstandsregel, nicht mehr als Hauptkriterium.

### 18.3 Phasen (je Phase: Test rot ohne Aenderung, gruen mit, Commit; Auslieferung nur mit Nutzer-Okay)

- **A Sicherheitsklassen** (`worth.ts`, `merchant.ts`, Tests, Anzeige der Klasse je Zeile). Rein, kein Spieleingriff.
- **B Markt-Einkauf** (`market-buy.ts` + Dienst, Budget, Preisgrenze, Protokoll, Trockenlauf).
- **C Spotwertung** (Teile/h, AOE/Single, Messung je Skill-Modus; `farm.ts`, `rates.ts`).
- **D Einstellungsmenue** (neue Karte im Dialog, Felder in `FarmSettings`, Validierung).
- **E Oberflaeche** (Optik an Catalog/Bestiary/Skills angleichen).
- **F Scharfschalten**: Trockenlauf ueber einen Tag, dann kurzer Live-Test mit Selbstende, dann Freigabe.

Reihenfolge: A, D (damit B/C Einstellungen haben), B, C, E, F. Jede Auslieferung braucht Host-Neustart (Dienstcode) oder Dashboard-Build.

### 18.4 Stand 2026-12-17 (Commits)
- A Sicherheitsklassen: 1886404. D Backend-Einstellungen: 0490487. B Kaufauftraege mit Preisgrenze und Budget: 54a6ce0 (Direktkauf an fremden Staenden bewusst NICHT automatisiert). C Spotwahl AOE/Single: f542e6e.
- D/E Dashboard: Einstellungskarte `gear-farm-settings.tsx` im Gear-Dialog (rechte Spalte), `FarmConfig`-Typ im Modell. Typecheck und oxlint fuer die neuen Dateien sauber. NICHT im Browser geprueft; Auslieferung nur zusammen mit Host-Neustart (altes Backend kennt die neuen Felder nicht).
- Offen: Optik des Dialogs im Browser pruefen und feinschleifen; F (Trockenlauf einen Tag, dann Live-Test); Glueckslot-Pflicht fuer sichere Teile (shared.js); Direktkauf-Automatik.
