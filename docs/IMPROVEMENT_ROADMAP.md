# wAI — systematische Verbesserungs-Roadmap

Stand: 25.11.2026. Diese Roadmap ist ein Arbeitsplan, kein Nachweis, dass die
Anwendung vollständig geprüft oder startbereit ist. Sie ergänzt die historische
[ROADMAP.md](ROADMAP.md) und die verbindlichen externen
[Launch-Gates](LAUNCH_CHECKLIST.md). Bestehende ✅-Markierungen in älteren Berichten
belegen nur den jeweils beschriebenen Testumfang.

## Ziel und Regeln

wAI soll Anker zuverlässig lokal speichern und beim Wiederfinden ehrlich helfen:
**kein Konto, keine Cloud, keine Telemetrie, keine Runtime-Netzanfragen für die
Kernfunktion, DE/EN gleichwertig, keine Sicherheits- oder Navigationsgarantie.**
Nicht mehr Features um jeden Preis, sondern Datenintegrität, korrekte Zustände,
zugängliche Bedienung und verifizierbare Aussagen. Keine neue Bezahl- oder
Hostinglösung ohne ausdrückliche Produktentscheidung.

Status: **offen** = noch nicht umgesetzt; **in Arbeit** = aktuelles Paket;
**erledigt** = mit konkretem Test/Beleg, nicht automatisch auf Geräten verifiziert;
**abhängig** = Eigentümer, Rechtsberatung oder echtes Gerät erforderlich. Priorität
P0 = Datenverlust oder falsche, sicherheitsrelevante Information; P1 = zentraler
Ablauf; P2 = Qualität/Erweiterung.

Auf Wunsch des Nutzers beziehen sich künftige prozentuale Gesamtschätzungen auf
die verbleibende Entwicklungsarbeit **ohne** Geräte-, Rechts- und Release-
Prüfungen. Diese Prüfungen bleiben trotzdem als eigenständige Grenzen und
Launch-Voraussetzungen dokumentiert; ein hoher Prozentwert bedeutet daher
nicht automatisch Veröffentlichungsbereitschaft.

## Inventar und Ausgangslage

| Bereich | Implementiert | Was der bisherige Nachweis nicht zeigt |
|---|---|---|
| Anker und Suche | lokale Anker, Editor, Foto/Stimme, Filter, Archiv, Suche, Rückführung | Verhalten bei beschädigter Speicherung, vollem Speicher und echtem Neustart auf Android |
| Sensorik und Karte | GPS-Watch, simulierte Browserposition, Schrittmodell, Kompass, Offline-Kartenpaket München | reale Gerätesensoren, Signalqualität, Kalibrierung und Laufzeit ohne Netz |
| Persistenz/Teilen | localStorage, JSON-Export/Import, Link/QR, Medien in Dateien | vollständige Wiederherstellung von Medien, defekte Dateien und Speicherfehler |
| Lizenz/Zahlung | Offline-Ed25519-Prüfung, manueller Wallet-Ablauf | Betriebsbereitschaft: bisheriger Ausstellerschlüssel kompromittiert; rechtliche Prüfung offen |
| Oberfläche | DE/EN, Themes, responsive Layout, Sheets, Fokus-/Trefferflächen-Stichproben | echte Screenreader, Android-Zurück, sichtbare Pixelkontraste und vollständige Tastaturpfade |
| Infrastruktur | CI, Android-/Browserchecks, Release-Sperre, Landing-Demo | signiertes produktives Artefakt, Gerätetest, Pages/Legal-URLs; aktuelles Preview-Release gelöscht |

Ausgangslauf: `npm run verify` grün (72 Shared-Tests, 6 Release-Sicherheitstests,
Render-/Android-/Textprüfungen; Store-Checker meldet 3 Wallet-Hinweise). Ein
grüner Lauf ist kein Geräte- oder Sicherheitszertifikat.

## Befunde und Arbeitsreihenfolge

| Priorität | Thema | Evidenz / Auswirkung | Status und Abnahmekriterien |
|---|---|---|---|
| P0 | Kein erfundener Standort/Kurs | `AppStore.tsx` setzt ohne ersten Fix `{lat: 0, lng: 0}`; `advanceWalker` setzt fehlenden Kurs auf Norden; `FindScreen` ersetzt fehlenden Kurs durch die Zielpeilung und richtet die Nadel damit nach vorn. Das kann Orientierung und sogar neu gesetzte Anker verfälschen. | **In Arbeit (Teil umgesetzt)**: kein Start ohne Fix und keine Schritte ohne Kurs; kein Pfeil ohne Kurs, zweisprachiger Hinweis, relative Orientierung nicht als Kompass verwendet, statische Himmelsrichtungsbeschriftung entfernt. Grenzfälle im Shared-Test; UI-Interaktionen und physischer Sensor-Test offen. |
| P0 | Speichern darf nicht still scheitern | Ausgangsbefund: `setItem`-Fehler wurden ignoriert; ein fehlschlagender Schreibtest verdrängte lesbare Daten in flüchtigen Speicher. Bei Quota/Storage-Ausfall können Änderungen nach Neustart fehlen. | **In Arbeit (Teil umgesetzt)**: dauerhafte Warnung und Retry, Fehler pro Schlüssel, defekte/unlesbare Schlüssel gegen automatisches Überschreiben gesperrt; lesbare gesperrte Rohdaten können separat gesichert werden. Unit-, SSR- und simulierte Browserchecks. Teilweise Wiederherstellung: geprüfte Anker aus Rohdatei in Sitzung oder intakten Speicher importierbar, ohne gesperrtes Original zu überschreiben. Offen: beschädigtes JSON reparieren, Einstellungen/Lizenz/Medien wiederherstellen, vollständige Schema-/Migrationsprüfung und Android-Tests. Keine pauschale Aussage, dass Daten bereits beschädigt sind. |
| P0 | Gleichzeitige App-Ansichten | Zwei Browser-Tabs konnten ausgehend von demselben Stand unabhängig importieren und die jeweils neuere Ankerliste still ersetzen. | **Teil umgesetzt**: beobachtete Änderungen und Abweichungen beim Schreiben/Löschen sperren den betroffenen Schlüssel; getrennte Sicherung und DE/EN-Warnung. Keine atomare Transaktion: Race zwischen Prüfen und Schreiben, ABA und nicht beobachtete Schlüssel bleiben offen; robustere Koordination/Datenbankarchitektur erforderlich. |
| P0 | Backup-Import | Ausgangsbefund: `SettingsScreen.tsx` übernahm ungeprüfte Anker; defekte Koordinaten konnten `mergeImported` zum Absturz bringen. | **In Arbeit (Teil umgesetzt)**: Format/Größe/Struktur und IDs vor Import prüfen, kein Teilimport bei Fehlern, URL-Whitelist, Dateiverweise entfernen und melden; negative/positive Unit-Tests. Dateiauswahl, Abbruch, Reload und simulierte Quota während Import geprüft; Wiederherstellung auf echtem Gerät bleibt offen. |
| P1 | Standort-Frische und Unsicherheit | Ausgangsbefund: Empfangszeit statt Messzeit beim Rebase, keine Ablaufanzeige im Stillstand, willkürliche Schrittgenauigkeit und größerer Ankunftsradius bei höherer Unsicherheit. | **In Arbeit (Teil umgesetzt)**: Alter und Koordinaten werden geprüft; veraltete Positionen verschwinden auch ohne Schritte, Schätzung läuft höchstens 60 s nach Fix, ohne erfundene Genauigkeit. Bei unbekannter/hoher Unsicherheit keine Ankunftsbehauptung. Richtungswerte laufen ab. Physikalische Qualität, Uhrzeitänderungen, Hintergrundverhalten und Android-Gerätetest bleiben offen. |
| P1 | Teilen und fremde Anker | Reproduziert: Ein Query-Link ohne Zeitstempel erzeugte in wenigen Sekunden mehrfach Anker; fehlerhafte URL-Escapes konnten abstürzen. Datei und Schalter waren inhaltlich nicht konsistent. | **Teil umgesetzt**: begrenzte Validierung, einmalige URL-Verarbeitung und stabiler Listener, transparente Dateiinhalte/QR-Fehler. Native Link-Zustellung, Authentizität und portabler Medienimport offen. |
| P0 | Gespeicherter Lizenzstatus | Ausgangsbefund: `plan` wurde ohne Tokenprüfung übernommen und Ablauf nur bei Aktivierung geprüft. | **Teil umgesetzt**: signiertes Token vor Pro-Freischaltung bei Start und Änderung prüfen, Ablauf im Betrieb anhand der Geräteuhr; Schlüssel und Anker bleiben bei Fehlern erhalten und zugänglich. Migration alter Schlüssel, manipulierbare Uhr, Mehrtabzustand, Schlüsselrotation und echte Geräte bleiben offen. |
| P1 | Park-Timer und Erinnerungen | Restzeit und beantragter Systemtermin konnten auseinanderlaufen; Fehler und fehlender Benachrichtigungskanal führten zu falschen Erwartungen. | **Teil umgesetzt**: Zeitbasis korrigiert, Anfrage-/Abmeldefehler sichtbar, Kanal angelegt, ID-Kollisionen bekannter Anker blockiert. Systemzustellung, verwaiste Erinnerungen und Geräteverhalten bleiben offen. |
| P1 | Medien-Lebenszyklus und Backup | Native Fotos/Stimmen werden in `Directory.Data` gespeichert; JSON-Export enthält nur Referenzen, keine nativen Mediendateien. `file://`-Darstellung in WebView ist ebenfalls ungeprüft. | **In Arbeit**: Oberfläche nennt die Einschränkung; native Referenzen werden beim Import aus Sicherheits-/Portabilitätsgründen entfernt und gezählt. Einstellungen/Lizenz werden nicht importiert. Ein vollständiges Medien-Backup erfordert ein eigenes Format und Gerätetests; keine „vollständiges Backup“-Behauptung. |
| P1 | Verschachtelte Dialoge und Android-Zurück | Ausgangsbefund: Editor und Löschbestätigung verarbeiteten Escape gleichzeitig; Android-Zurück hatte keinen App-Handler. | **Teil umgesetzt**: Dialogstapel, Fokusfalle und simulierter Android-Back-Handler; Speicherungshinweis vor Hintergrundwechsel bei Speicherproblemen. Echtes Android-Zurück, TalkBack, ältere WebViews und weitere Kombinationen bleiben offen. |
| P1 | Lebenszyklus & Berechtigungen | asynchrone Sensor-/GPS-Subscriptions konnten nach Cleanup noch registriert werden; beim Hintergrundwechsel blieben Standort und Kompass vorübergehend sichtbar; Retry startete einen abgelehnten Watch nicht neu. | **Teil umgesetzt**: Sichtbarkeitswechsel invalidiert Messwerte und startet Subscriptions neu, verspätete Aufrufe werden abgefangen; Retry setzt Überwachung erneut auf. Tests mit simulierter Brücke; Android-Ereignisse, OS-Cleanup und Batterie auf Gerät bleiben offen. |
| P1 | Fehlende Kompass-/Höhen-/Kartenwerte | Fehlende Daten dürfen keine Richtung, Etage, 0 m Genauigkeit oder angeblich GPS-basierten Kurs erzeugen. | **Teil umgesetzt**: fehlender Kompass und Höhe werden nicht erfunden; Höhenvergleich ist als unzuverlässig markiert, Etagen werden nicht automatisch abgeleitet. Weitere Platzhalter und Karten-Zustandsübergänge in DE/EN prüfen. |
| P1 | Release & Rechtsfreigabe | Kompromittierter Lizenzschlüssel, fehlende Identitäts-/Signaturprüfung, Legal-Texte als Entwurf, derzeit kein finales Release. | **Abhängig**: Eigentümer rotiert privat, hinterlegt Secrets; anwaltliche Prüfung, Downloadpfad und echter Offline-Gerätetest. Technische Sperre auf `main` ist kein Ersatz. |
| P2 | Accessibility vertiefen | Fokusmodell prüft CSS statt Pixel; Tap-Test/Walkthrough decken nur bestimmte Ansichten ab. | **Offen**: weitere Dialogkombinationen, Zoom/Screenreader/TalkBack, Kontrast/Clipping auf echten Screens und reduzierte Bewegung systematisch prüfen. |
| P2 | Angebot und Behauptungen | Store/Website enthalten Aussagen über Offline, Schrittschätzung, Backup und Genauigkeit; Regex-Prüfungen belegen keine Gerätefunktion. | **Offen**: Claim → echte Funktion → Test → Grenze; irreführende Aussagen in beiden Sprachen und Rechtsentwürfen gemeinsam korrigieren. Keine eigenmächtige Änderung von Preisen/Wallets/Recht. |
| P2 | Performance/Verbrauch | kontinuierliche GPS-/Sensor-Abos, Kartenpakete und Medien können Akku/Speicher belasten. | **Offen**: profilieren (Kaltstart, Speicher, 30-min-Guidance, Geräte); erst nach Messung optimieren. |
| P2 | Kartenabdeckung | Offline-Paket deckt nur München Mitte; kein automatischer weltweiter Kartenbestand. | **Teil umgesetzt**: außerhalb eines simulierten Pakets sowie bei fehlenden/beschädigten lokalen Karten-Dateien sind Meldungen geprüft; weitere Pakete nur nach Umfang-, Daten-/Lizenz- und Größenentscheidung. |
| P2 | Automatisierung | Browserprüfungen haben Stichproben- und Modellgrenzen; `check:claims` sucht Code-/Textmuster. | **Offen**: negative Tests für jede kritische Prüfung, CI-Abdeckung inkl. wiederhergestellter Daten; Berichte mit Umfang/Grenzen aktualisieren. |

## Fortschritt: Standort und Kompass (erstes Paket)

- Implementiert: fehlender Fix erzeugt keinen Startpunkt (0/0); fehlender oder
  nicht endlicher Kurs verschiebt die Schrittschätzung nicht. Relativer
  Orientierungssensor allein liefert keinen Kompasswert; glatte Messung wird
  nicht als Beweis hoher magnetischer Genauigkeit interpretiert.
- Im Suchbildschirm wird ohne Kurs keine Nadel gezeichnet und ein Hinweis in
  DE/EN angezeigt; eine starre Beschriftung der Himmelsrichtungen wurde
  entfernt, weil sie nicht mit der Geräteausrichtung drehte. Distanz und
  Zielpeilung bleiben verfügbar und können bei schlechtem Standort falsch sein.
- Tests: `npm run verify` grün: 74 Shared- und 6 Release-Sicherheitstests,
  weitere Render-/Asset-/Kontrast-/Store-Checks; 3 bestehende Store-Warnungen.
  Neue Unit-Tests prüfen unbekannten Ausgangspunkt/Kurs, relative Ausrichtung
  und die Weitergabe des Messzeitpunkts. Kein Browser-Interaktionstest oder
  Android-Gerätetest für die neuen Zustände in diesem Lauf.
- **Damals noch offene Grenzen (siehe Fortschritt unten):** Schrittlänge/Unsicherheitsformel sind
  unvalidiert und verpasste Schritte bei fehlendem Kurs werden nicht nachgeholt.
  Sensorkurs kann trotz Zeitlimit falsch oder gestört sein; Bildschirmrotation, magnetischer
  Norden und Kalibrierung sind nicht verifiziert. Kein sicherer Navigationsersatz.

## Fortschritt: Persistenz und Backup

- Speicherzugriff liest auch bei voller Quota vorhandene Daten; ein Schreibfehler
  bleibt pro Schlüssel sichtbar, bis genau dieser Schlüssel erfolgreich
  gespeichert oder explizit gelöscht wird. Ein nicht lesbarer bzw. fehlerhaft
  formatierter Schlüssel wird nicht automatisch durch einen leeren Ersatz
  überschrieben. Flüchtiger Fallback, Löschfehler und der Retry sind sichtbar.
  Bei Lesefehlern bleibt der Schreibschutz auch beim Retry bestehen; der spätere
  teilumgesetzte Wiederherstellungsweg ist unten gesondert beschrieben.
- JSON-Import: maximal 25 MiB, 5.000 Anker, begrenzte Medien und Trailpunkte;
  vollständige Prüfung vor Übernahme. Doppelte oder kollidierende Anker-IDs,
  ungültige Koordinaten, unsichere Medien-URLs und unbekannte Formatversionen
  werden abgewiesen. Alte Dateien mit reinem `anchors`-Feld bleiben erlaubt.
  Inline-Bild-/Audiodaten in erlaubten Formaten werden übernommen; native
  `file://`-Referenzen werden auch auf demselben Gerät entfernt und gemeldet.
  Export enthält ggf. den Lizenzschlüssel; Import stellt nur Anker wieder her,
  keine Einstellungen, Lizenz oder nativen Mediendateien.
- Automatisch geprüft: 79 Shared-Tests, fünf separate Speicherfehler-Tests
  (u. a. Quota, Schutz alter Daten, kaputte JSON-Werte, Teil-Löschen, flüchtiger
  Modus), sechs Release-Tests und DE/EN-SSR bei ungültigen gespeicherten
  Ankern. `npm run verify` ist grün; drei frühere Store-Hinweise bleiben.
- Nicht geprüft: reale WebView-Quota, tatsächliche Interaktion beim Dateipicker
  oder Retry, Prozessabbruch beim Schreiben, Neustart nach Fehler, alle älteren
  Backupvarianten und vollständige Gerätewiederherstellung. Bestehende lokale
  Einträge werden nur in zentralen Feldern geprüft, nicht vollständig migriert.
  Die 25-MiB-Grenze kann große bestehende Web-Exporte ausschließen; sie werden
  nicht verändert, benötigen aber eine zukünftige Wiederherstellungslösung.
- Nächste Pakete: Speicher-Recovery und portables Medien-Backup spezifizieren;
  Standortfrische und Unsicherheit, insbesondere ohne Schritte/Kurs, beheben.


## Fortschritt: Standortfrische und Rohdatensicherung

- Neue Messungen mit ungültigen Koordinaten, ungültigem/zu altem oder stark
  zukünftigem Zeitstempel sowie verspätete/doppelte Updates werden nicht
  übernommen. Eine Messung gilt nach 8 s ohne Update nicht mehr als aktueller
  Standort; die Oberfläche und das Setzen von Ankern nutzen sie dann nicht mehr.
  Diese Schwelle ist eine Produktentscheidung, keine GPS-Garantie.
- Eine Schrittschätzung benötigt einen echten Ausgangspunkt und Kurs; sie ist
  höchstens 60 s nach dem letzten echten Fix und 8 s nach dem letzten Schätzwert
  verwendbar. Die bisherige 15-%-Heuristik wird nicht mehr als gemessene
  Genauigkeit in der Oberfläche/Spur ausgegeben. Bei fehlender Genauigkeit
  werden keine erfundenen 0 m oder 25 m angezeigt bzw. als Spur gespeichert.
- Unfrische Kompasswerte werden nach 3 s ohne neue Ausrichtung verworfen.
  Ankunft wird nur als mögliche Nähe bezeichnet und nur bei kleinen gemeldeten
  Unsicherheiten beider Positionen ausgegeben; bei geschätztem/ungenauem oder
  unbekanntem Standort wird das Ankunftssignal unterdrückt. Das ist kein
  Nachweis, dass die Person wirklich dort ist.
- Bei blockierten Speicherwerten können lesbare Rohwerte explizit als separate
  Datei gesichert werden, auch bei ungültigem JSON; unlesbare Werte werden
  gemeldet, Originale und Schreibschutz bleiben unverändert. Achtung: Die Datei
  ist **kein vollständiges Backup**, kann unverschlüsselte Koordinaten/
  Lizenzdaten enthalten und muss vertraulich aufbewahrt werden. Ein später
  ergänzter, begrenzter Anker-Import wird unten beschrieben; eine vollständige
  Wiederherstellung/Migration ist weiterhin offen.
- Beim Browsertest fiel ein unter React StrictMode dauerhaft stehenbleibender
  Toast auf. Der Ablauf wurde auf fristbasierte Timer umgestellt; die Warnung
  bleibt als Banner stehen, der Toast verschwindet.
- `npm run verify`: 84 Shared-, sechs Speicher- und sechs Release-Tests grün,
  DE/EN-SSR und übrige Checks grün, drei bestehende Store-Hinweise. Zusätzlich
  `npm run test:browser-safety` gegen den lokalen Dev-Server in isolierten
  Chromium-Kontexten: defekter Speicher/Rohdownload, simulierte Quota und Retry,
  ungültiger/gültiger Dateiimport, fehlender/simulierter Kompass sowie
  veraltetes/frisches simuliertes GPS geprüft. Browserparameter: `WAI_CHROMIUM`
  oder Playwright-Browser, URL optional als Argument; Test nicht Teil von verify.
- Grenzen: Browserläufe verwenden künstliche Zeit-/Sensor-/Speicherfehler,
  keine Android-Hardware. Schritt- und Kompassqualität, Schwellen, Echtzeit nach
  Systemuhränderung, Screenrotation, Berechtigungsentzug und Energieverbrauch
  sind auf Geräten nicht verifiziert. Ein backward clock jump kann Updates bis
  zur Wiederangleichung konservativ verwerfen. Portable Medien, vollständige
  Recovery und reale Android-Neustarts bleiben offen.

## Fortschritt: geprüfter Rohdaten-Import

- Eine zuvor exportierte `wAI-raw-recovery`-Datei kann über „Daten importieren“
  ausgewählt werden. Nur ein lesbarer `anchors`-Eintrag wird mit denselben
  Format-, Größen-, Koordinaten-, Medien- und ID-Prüfungen wie ein normaler
  Backup-Import verarbeitet; doppelte Schlüssel, beschädigtes JSON und
  ungültige Einträge führen zur vollständigen Ablehnung. Einstellungen und
  Lizenz-Rohwerte werden nicht übernommen. Keine Reparatur kaputter JSON-Dateien.
- Vor jeder Übernahme erklärt eine Bestätigung die Zahl der geprüften Anker,
  ausgelassene Medien und bei Rohdateien unlesbare Speicherwerte. Vorhandene
  Anker werden nicht ersetzt; bei ID-Konflikten wird der Import abgewiesen. Bei
  aktivem Speicherproblem wird ausdrücklich vor nur vorläufigen Änderungen
  gewarnt. Importierte Daten können separat als normaler JSON-Export gesichert
  werden; der ursprüngliche gesperrte Schlüssel bleibt unverändert und gesperrt.
- Der Bestätigungsdialog begrenzt seine Höhe und macht den Text scrollbar,
  damit die Aktionen auf kleinen Displays sichtbar bleiben. Der Fokus wird bei
  häufigen Sensor-Updates nicht mehr erneut auf den Dialoganfang gesetzt. Das
  löste damals noch nicht die separate Aufgabe verschachtelter Dialoge; siehe
  das folgende Paket.
- `npm run verify`: 87 Shared-, sechs Speicher- und sechs Release-Tests grün;
  drei bekannte Store-Hinweise. Sechs Browserfälle mit simulierten Daten grün,
  einschließlich Import/Abbruch/Escape, Fokus bei Sensor-Updates, 320 × 568 px,
  Lesefehler → Rohdatei → geprüfter Sitzungsimport → separater Export sowie
  Import und Reload in intaktem Browser-Speicher. Der Fokus-Stichprobentest für
  Start, Editor und Pro ist in drei Themes grün; der negative Editor-Test
  erkennt einen entfernten Ring. Kein Android-Gerätetest und kein umfassender
  Accessibility-Nachweis.
- Weiterhin offen: Reparatur wirklich beschädigter JSON-Rohwerte, native Foto-/
  Audiodateien in einem portablen Format, Wiederherstellung von Einstellungen
  und Lizenz sowie reale Quota-/Prozessabbruch-/Gerätewechsel-Tests. Die
  Rohdatei und ihre getrennte JSON-Sicherung können vertrauliche Daten enthalten.

## Fortschritt: verschachtelte Dialoge

- Reproduziert: Im Editor schloss ein Escape bei geöffneter Löschbestätigung
  vorher sowohl die Bestätigung als auch den Editor. Bestätigungen und Sheets
  teilen jetzt einen zentralen Stapel, liegen in separaten Portalen und besitzen
  eindeutige Titel-IDs. Escape/Tab gelten für das oberste Fenster, darunter
  liegende Inhalte werden inert und vor Screenreadern verborgen; beim Schließen
  wird der Fokus zum Auslöser zurückgegeben. Bei bereits entferntem Auslöser
  dient der aktive Navigationsreiter als Fallback. Rückgängig-Meldungen werden
  in das aktive Fenster verlagert, damit ihre Aktion erreichbar bleibt.
- `npm run test:modal` (optionaler laufender Dev-Server, URL als Argument,
  `WAI_CHROMIUM` oder installierter Playwright-Browser) prüft im simulierten
  Chromium: Löschbestätigung mit sicherem Anfangsfokus, Tab/Shift-Tab,
  Hintergrund-Inertheit, Escape und Fokusrückkehr; Klick auf Hintergrund,
  bestätigtes Löschen und Fallback-Fokus; Editor → Pro mit eindeutigen IDs,
  Ebenen- und Trefferprüfung; Erreichbarkeit von „Rückgängig“. Keine echten
  Nutzerdaten werden verwendet. `npm run test:browser-safety` bleibt grün.
- Fokus-Stichprobe für Start/Editor/Pro in drei Themes und negativer Test für
  entfernten Editor-Ring grün; `npm run verify` grün mit 87 Shared-, sechs
  Storage- und sechs Release-Tests und drei bekannten Store-Hinweisen.
- Grenzen zum damaligen Zeitpunkt: kein System-Zurück-Handler ergänzt oder Android-Zurück getestet
  (siehe späteres Arbeitspaket unten); keine echte TalkBack-/Screenreader-, Bildschirmtastatur-, Zoom- oder ältere
  WebView-Prüfung. Die Browserszenarien decken nicht alle Dialogkombinationen
  und keine realen Geräte ab. Eine separate Prüfung der Geräte-Back-Navigation
  und weiterer Bedienpfade bleibt nötig.

## Fortschritt: Importierbarkeit des JSON-Exports

- Ein regulärer Export konnte bisher über der 25-MiB-Importgrenze liegen oder
  an einer anderen Importregel scheitern, ohne dass beim Export darauf
  hingewiesen wurde. Vor dem Speichern prüft die App nun die UTF-8-Dateigröße
  und die vorhandenen Importregeln. Falls die Datei abgelehnt würde, erklärt
  eine Bestätigung den Grund und rät, die Originaldaten nicht zu löschen.
  Abbruch speichert nichts; auf ausdrücklichen Wunsch kann die unveränderte
  Momentaufnahme trotzdem gesichert werden. Die bestehenden Daten und Grenzen
  des Imports werden nicht automatisch verändert.
- `npm run test:backup-export` prüft mit künstlichen Browserdaten einen normalen
  Export bis zur Importvorschau, ungültige lokal lesbare Daten samt Abbruch und
  „Trotzdem speichern“ sowie einen mehrbyte-Zeichen enthaltenden Export über
  25 MiB samt tatsächlicher Import-Ablehnung. Ein englischer Warnpfad wurde
  ebenfalls getestet. Unit-Tests prüfen insbesondere exakt 25 MiB und UTF-8.
  `npm run verify`: 89 Shared-, sechs Storage- und sechs Release-Tests grün;
  sechs bestehende Browser-Sicherheitsfälle und vier Dialogstapel-Fälle grün.
- Grenzen: Eine positive Vorprüfung bedeutet nur, dass die Datei die aktuellen
  Struktur-/Größenregeln besteht; ID-Konflikte und Speicherprobleme auf dem
  Zielgerät können den Import trotzdem verhindern. Einstellungen und Lizenz
  werden nicht importiert, native Medien nicht wiederhergestellt und geplante
  Benachrichtigungen nicht übertragen. Große/fehlerhafte Exporte werden nicht
  automatisch geteilt oder repariert; der Rohdatenexport hat diese Vorprüfung
  nicht. Der Dateispeicher auf echtem Android ist nicht geprüft.

## Fortschritt: Höhenwerte und Etagenangaben

- Ausgangsfehler: Fehlende Höhenwerte wurden intern als null Meter Unterschied
  und „gleiche Ebene“ dargestellt; auch bei vorhandenen Werten wurden aus
  wenigen Metern scheinbar bestimmte Etagen und Auf-/Ab-Anweisungen berechnet.
  Die App speichert bislang keine vertikale Genauigkeit oder garantierte
  einheitliche Höhenreferenz für beide Werte. Horizontale Genauigkeit ist kein
  Ersatz für vertikale ([W3C Geolocation API](https://www.w3.org/TR/2016/REC-geolocation-API-20161108/)).
- Fehlende/ungültige Höhenwerte ergeben jetzt einen unbekannten Vergleich,
  nie eine erfundene gleiche Ebene. Bei zwei vorhandenen Werten zeigt die App
  nur deren ausdrücklich ungeprüften Unterschied in der eingestellten Einheit,
  keine Etagenzahl, Pfeilrichtung oder Gleich-Ebene-Behauptung. Die manuell
  eingetragene Etage bleibt sichtbar und ist als eigener Eintrag bezeichnet.
  Sprach-/Richtungstext macht keine Etagenansage. Bei Schrittschätzung werden
  alte Höhenwerte und ungeprüfte Genauigkeit nicht als neuer Fix übernommen;
  neue Anker aus dieser Schätzung erhalten daher keine erfundene aktuelle Höhe.
- Landing-Demo, DE/EN-Funktionsbeschreibung und Store-Entwurf wurden an die
  reduzierte Funktion angepasst. Die entsprechende Funktionszeile im zweisprachigen
  AGB-Entwurf wurde ebenfalls berichtigt und auf Version 1.1 gesetzt; das ist
  keine Rechtsprüfung. Die vorhandenen Store-Screenshots und ihre Aufnahme-
  Metadaten können veraltete Etagenaussagen enthalten; `store/README.md` markiert
  sie als vor erneuter Verwendung zu ersetzen. Andere Behauptungen bleiben
  Gegenstand der separaten Prüfung, keine Vollständigkeitsgarantie.
- `npm run test:elevation`: acht synthetische Browserfälle für fehlende,
  ähnliche und größere Höhenunterschiede in Free/Pro, DE/EN und mit imperialen
  Einheiten. Shared-Tests decken fehlende/nicht-endliche Werte, Überlauf, null
  Differenz, beide Richtungen, fehlende Etagen-Sprachausgabe und Wegfall alter
  Höhe aus Schrittpositionen ab. `npm run verify` grün: 89 Shared-, sechs
  Storage- und sechs Release-Tests; drei bekannte Store-Hinweise. Browser-
  Sicherheits-, Dialogstapel- und Exporttests ebenfalls grün.
- Grenzen: keine validierte Höhengenauigkeit, keine automatische Etagen-
  bestimmung, kein physischer Sensortest; simulierte Browserpositionen sind
  keine Hardware-Messungen. Die Karte wurde in dieser Runde nur angesehen,
  nicht vollständig geprüft: etwa fehlende/fehlerhafte Registry und Kacheln
  sowie Anzeige ohne aktuellen Standort waren zu diesem Zeitpunkt eigenständige Aufgaben;
  siehe das folgende Kartenpaket.

## Fortschritt: Offline-Karte und Datenfehler

- Paketverzeichnis, Paketindex und Kacheln werden vor der Darstellung auf
  Version, Struktur und passende Kachelkoordinaten geprüft. Fehlende, leere
  oder ungültige Paketdaten erhalten einen sichtbaren DE/EN-Hinweis statt
  einer irreführend leeren Karte. Fehlerhafte sichtbare Kacheln werden als
  möglicherweise unvollständige Karte gemeldet; erneutes Laden ist möglich.
  Fehlende Kacheln werden nicht bei jedem Sensor-Update automatisch erneut
  angefragt. Antworten eines früheren Kartenpakets können nach einem Wechsel
  nicht in den Cache des neuen Pakets gelangen.
- Ohne Standort wird kein Benutzerpunkt erfunden; ein vorhandenes Ziel dient
  stattdessen zur Paket-/Kartenwahl. Bei ganz fehlendem Ziel dient die
  Paketmitte nur als Kartenausschnitt, nicht als Standort. SSR prüft diese
  Markerfälle; der eigentliche Finden-Bildschirm zeigt ohne aktuellen Fix
  weiterhin zuerst seinen Standort-Hinweis statt der Karte.
- Der Standortkreis verwendete zuvor nur die Hälfte des gemeldeten Radius und
  wurde zusätzlich in der Größe begrenzt. Er verwendet nun den vollen
  gemeldeten Radius im Kartenmaßstab; bei unbekannter Genauigkeit entfällt er.
  Das ist weiterhin eine Schätzung des Standortanbieters, keine Garantie. Der
  Maßstabsbalken stimmt jetzt auch ohne unabhängiges Abschneiden seiner Breite
  mit seiner Beschriftung überein.
- `npm run test:map -- <URL>`: reales mitgeliefertes München-Paket im Browser
  geladen; Kreis und Maßstab mathematisch verglichen; Registry-/Indexfehler,
  leeres/kaputtes Paket, kaputte Kacheln, Retry, fehlende Abdeckung und
  verzögerte Antworten nach Paketwechsel simuliert. Die Tests verwenden
  künstliche Standorte und Netzwerkfehler für lokale Dateien. 622 mitgelieferte
  Kacheln bestehen den strukturellen Validator im Shared-Test.
- Der ältere Vite-Testserver auf Port 5174 lieferte für nach seinem Start
  bereitgestellte Kartendateien die HTML-Startseite; dadurch wurde der neue
  Fehlerzustand zutreffend sichtbar. Ein frisch gestarteter Server auf 5175
  lieferte das tatsächliche Kartenpaket. Sämtliche Browser-Sicherheits-,
  Dialog-, Export- und Höhentests wurden dort erneut erfolgreich ausgeführt.
  `npm run verify` grün: 93 Shared-, sechs Storage- und sechs Release-Tests;
  drei bekannte Store-Hinweise. `npm run build:app` erfolgreich mit einer
  Vite-Warnung über ein Bundle größer als 500 kB.
- Grenzen: Bounding-Box-Abdeckung bedeutet nicht, dass jede sichtbare Kachel
  vollständige oder aktuelle Geodaten enthält. Leere Bereiche können auch im
  Datensatz selbst liegen; Kartenrichtigkeit, Android-WebView, echte Offline-
  Installationen, ungewöhnliche Zoom-/Gerätegrößen und Screenreader sind nicht
  vollständig geprüft. Kein zusätzliches Kartenpaket erstellt.

## Fortschritt: Import bei Speicherfehler und gleiche Positionen

- Reproduziert: Zwei Anker mit unterschiedlichen IDs, aber gleicher gerundeter
  Position und gleichem Erstellungszeitpunkt wurden bei einem JSON-Backup-
  Import als Duplikat behandelt. Dabei konnte ein eigener Anker mit Notizen
  oder Medien still ausgelassen werden. Für Backup-/Rohdateien wird jetzt nach
  stabiler Anker-ID zusammengeführt, nicht nach Position und Zeit. Vorhandene
  IDs werden nicht überschrieben; widersprüchliche IDs blockieren den gesamten
  Import. Das bisherige Verhalten beim Teilen per Code bleibt gesondert bestehen,
  da diese Codes keine stabilen IDs übertragen.
- Die Importvorschau zeigt neue und bereits vorhandene IDs, kennzeichnet
  Konflikte und deaktiviert in diesem Fall die Bestätigung. Der Ergebnistext
  nennt die Anzahl und bleibt auf die Sitzung bezogen, nicht als Garantie für
  dauerhafte Speicherung. Auch die Meldung nach Export sagt nur noch, dass das
  Speichern bzw. der Download gestartet wurde und die Datei geprüft werden soll.
- `npm run test:import-storage -- <URL>` prüft mit isolierten Daten: zwei
  verschiedene Anker an gleicher Stelle, wiederholter Import ohne Überschreiben,
  entfernte native Medienverweise, Konflikt in DE/EN mit gesperrter Aktion und
  keine Teilübernahme. Separat wird ein Quota-Fehler erst nach Importvorschau
  simuliert: Original bleibt erhalten, Export enthält den Sitzungsstand und
  lässt sich nach Reload erneut importieren; ein fehlgeschlagener Retry lässt
  die Warnung stehen, ein erfolgreicher Retry übersteht den Reload.
- `npm run verify` grün: 94 Shared-, sechs Storage- und sechs Release-Tests;
  drei bekannte Store-Hinweise. Browser-Sicherheits-, Dialog-, Karten-, Höhen-
  und Exportfälle ebenfalls erfolgreich. Ein paralleler Browser-Testlauf lief
  einmal in ein Timeout; nach separater Prüfung des betroffenen ersten Falls
  und Beenden des hängenden Prozesses lief er einzeln vollständig durch. Der
  Kartenmaßstabstest verwendet jetzt eine Toleranz für gerundete CSS-Werte.
- Grenzen: Export ist keine vollständige Sicherung; Einstellungen, Lizenz und
  native Dateien werden nicht importiert. Bereits vorhandene gleiche IDs werden
  nicht aktualisiert; die Vorschau ist keine Inhalts-Diff-Prüfung. Ein echter
  Prozessabbruch oder System-Quota auf Android wurde nicht simuliert, und die
  Zusammenarbeit mehrerer gleichzeitig geöffneter App-Instanzen war zum
  Zeitpunkt dieses Abschnitts offen; Teilverbesserung siehe unten.

## Fortschritt: Schutz bei mehreren Ansichten (Teilmaßnahme)

- Reproduziert: Zwei Tabs luden dieselbe leere Liste; nach getrennten Importen
  ersetzte die zweite Ansicht den ersten gespeicherten Anker ohne Hinweis.
  Der lokale Store merkt sich jetzt pro gelesenem Schlüssel den Rohwert. Ein
  Storage-Ereignis oder ein abweichender Wert bei späterem Schreiben/Löschen
  löst eine dauerhafte Warnung aus und sperrt den betroffenen Schlüssel. Ein
  Retry hebt die Konfliktsperre nicht auf. Bei „alle Daten löschen“ werden
  bekannte Werte vorab geprüft, sodass ein erkannter Konflikt nicht zunächst
  andere Schlüssel entfernt. Beschädigte, unveränderte Werte bleiben nach
  ausdrücklicher Löschbestätigung weiterhin löschbar.
- Das Banner erklärt in DE/EN die getrennte Sicherung des sichtbaren
  Sitzungsstands und der aktuell lesbaren gesperrten Rohwerte. Die Dateien
  können private Standortdaten und Lizenzschlüssel enthalten; die Sicherung
  muss selbst geprüft werden. Ein Import stellt weiterhin nur Anker wieder her,
  keine Einstellungen, Lizenz oder nativen Medien. Konflikte werden nicht
  automatisch zusammengeführt; eine frische Ansicht liest den Speicherstand.
- `npm run verify` grün: 94 Shared-, 11 Storage- und sechs Release-Tests;
  drei bekannte Store-Hinweise. `npm run test:multitab-storage -- <URL>` prüft
  vier Chromium-Gruppen mit je zwei echten Seiten im selben Browserprofil:
  konkurrierende Importe, Retry, getrennte Downloads, blockiertes Löschen und
  Reload, geänderte Einstellungen, Löschung in anderer Ansicht und englische
  Warnung. Auch die bisherigen Import-/Quota- und Browser-Sicherheitsfälle
  liefen erfolgreich. Die Tests simulieren keine echte Hardware.
- **Wichtige Grenzen:** `localStorage` bietet hier kein atomares Vergleichen und
  Schreiben. Zwei Prozesse können zwischen Prüfung und Änderung gleichzeitig
  schreiben oder löschen; auch eine Änderung zurück auf denselben Rohwert (ABA)
  bleibt ggf. unentdeckt. Ereignisse können verzögert sein; Schlüssel, die eine
  Ansicht nie gelesen hat, sind nicht lückenlos überwacht. Ein explizites
  Gesamtlöschen umfasst auch solche vorhandenen Schlüssel. Daher ist dies kein
  vollständiger Mehrinstanzen- oder Prozessabbruchschutz. Eine robuste Lösung
  benötigt gesonderte Architekturarbeit (transaktionaler Speicher oder
  kooperative Sperren mit verlässlichem Fallback), Migration und Race-Tests.
  Der reguläre Export war damals im Onboarding nicht direkt erreichbar;
  Teilverbesserung siehe unten. Quota, echte Android-WebViews und parallele
  Prozesse sind nicht vollständig verifiziert.

## Fortschritt: Wiederherstellung während der Einrichtung und Export-Hinweise

- Das Speicherwarnbanner bietet jetzt „Sitzungsstand sichern“ auch vor Abschluss
  der Einrichtung; die Aktion verwendet dieselbe Exportprüfung, denselben
  Abbruch und dieselbe unveränderte Momentaufnahme wie der Export in den
  Einstellungen. Lesbare blockierte Rohdaten sind separat sicherbar. Die
  Sitzungsdatei ist nicht gleichbedeutend mit den gesperrten Originaldaten.
- Die Warnung liegt jetzt in einer eigenen, begrenzt scrollbaren Zeile statt die
  festen Rasterzeilen der App zu überlagern; auch die Einrichtung bleibt daneben
  scrollbar. Browserchecks in DE/EN auf 320 × 568 px prüften Export, Warnung,
  Abbruch, Rohdatei, Überspringen und Öffnen der Einstellungen. Systemschrift,
  Bildschirmtastatur, Screenreader und tatsächliche Android-Geräte bleiben
  ungeprüft.
- Zuvor nutzten wiederholte JSON-Exporte auf Android am selben Tag denselben
  Dateinamen und `Filesystem.writeFile` konnte die frühere Datei ersetzen;
  auch Export von Share-Dateien verwendete wiederkehrende Namen. Export-,
  Rohdaten- und Share-Dateinamen enthalten jetzt Zeit, laufende Nummer und
  Zufallsanteil. Dadurch sind Kollisionen unwahrscheinlicher, aber dies ist
  **kein** atomares „nur neu anlegen“ und keine Garantie gegen Kollisionen oder
  externe Veränderungen. Gerätedateisystem und manuelle Prüfung des Downloads
  sind nicht simuliert.
- Die FAQ behauptete fälschlich einen verschlüsselten Export und eine
  vollständige Übertragbarkeit. Sie und der Einstellungstext nennen nun den
  unverschlüsselten JSON-Export und die begrenzte Wiederherstellung. Der
  Datenschutzhinweis-Entwurf enthielt zudem widersprüchliche Aussagen zum
  Android-Systembackup. Die technischen Sätze wurden in DE/EN an Manifest und
  Exportverhalten angepasst (Dokumentversion 1.1); das ist **keine** rechtliche
  Freigabe. Plattformabhängigkeiten und die Rechtsprüfung bleiben offen.
- `npm run test:onboarding-recovery -- <URL>`: drei Browsergruppen mit defekten
  Einstellungen oder simulierter Quota, DE/EN, wiederholtem Export und
  unterschiedlichem Dateinamen. Bestehende Export-, Mehrtab-, Import-/Quota-,
  Browser-Sicherheits- und Modaltests erneut grün. `npm run verify` enthält
  zusätzlich einen Dateinamen-Unit-Test; Shared-Tests prüfen ausgewählte
  Sicherungsaussagen. Ein früher Testlauf zeigte, dass die Warnung die untere
  Navigation überdecken konnte; mit der Rasterkorrektur laufen die Tests grün.
- Grenzen bleiben: kein verschlüsseltes oder vollständiges Medien-Backup; der
  Import übernimmt weder Einstellungen noch Lizenz. Die Datensicherung kann
  fehlschlagen, Dateien müssen geprüft und vertraulich behandelt werden. Der
  Mehrinstanzenschutz bleibt nicht-transaktional. Bereits gebaute oder
  veröffentlichte Fassungen ändern sich nicht automatisch durch Quelltextarbeit.

## Fortschritt: Medien-Lebenszyklus und ehrliche Löschhinweise

- Ein Browsertest mit simuliertem Mikrofon hat reproduziert: Beim Schließen des
  Ankereditors lief die Aufnahme weiter. Nun wird sie beim Schließen,
  Ankerwechsel oder Unmount abgebrochen; verspätete Berechtigungs- und
  Stop-Ergebnisse werden verworfen. Ein Hinweis erklärt, dass eine laufende
  Aufnahme vor dem Schließen mit „Stopp“ übernommen werden muss. Fehler beim
  Erstellen oder Starten des Recorders geben eine bereits erhaltene
  Mikrofonspur frei. Eine abgebrochene Aufnahme soll nicht am Anker erscheinen.
- Auch beim fehlgeschlagenen Browser-Kameravorschau-Start wird die Kameraspur
  freigegeben; ohne gültiges Videobild wird kein leeres Foto erfunden. Die
  Simulation ersetzt keinen Test echter Mikrofone, Kameras, Berechtigungsdialoge
  oder des Android-App-Lebenszyklus. Bereits begonnene native Dateischreibvorgänge
  lassen sich nicht zuverlässig abbrechen; dabei können Dateien ohne Verweis
  verbleiben. Das Verhalten bei Hintergrundwechsel ist noch nicht systematisch
  geprüft. Die anschließende Teilverbesserung der Taschenlampenfunktion ist
  im nächsten Abschnitt beschrieben.
- Der Editor zeigte zuvor einen beim Öffnen eingefrorenen Anker. Hinzugefügte
  Fotos/Sprachnotizen erschienen deshalb nicht sofort und konnten im selben
  Editor nicht zuverlässig entfernt werden. Er erhält nun den aktuellen Anker
  aus dem Store. Browsertests prüfen Hinzufügen und Entfernen ohne erneutes
  Öffnen; bei fehlgeschlagener Speicherung bleibt die bestehende Warnung gültig.
- **Wichtiger Löschbefund:** Entfernen einzelner Medien, Löschen eines Ankers und
  Zurücksetzen löschen derzeit nur Einträge/Verweise aus dem lokalen Store;
  separat gespeicherte native Foto- und Audiodateien werden nicht entfernt.
  Exporte, Galeriekopien und eventuell geplante Erinnerungen bleiben ebenfalls.
  Es wurde bewusst keine pauschale Dateilöschung ergänzt, solange Referenzen,
  mehrere Ansichten und fehlerhafte Speicherung nicht sicher koordiniert sind.
  Die Aktion heißt jetzt „App-Daten zurücksetzen“, und Löschdialoge,
  Medienbereich und Marketing erklären die Grenzen in DE/EN. Die geschätzte
  Webspeichergröße ist ausdrücklich ohne native Dateien gekennzeichnet.
- Datenschutzhinweis-Entwurf Version 1.2 korrigiert die technische Zusage zur
  vollständigen Löschung; die juristische Freigabe bleibt offen. Browserchecks
  `test:media-lifecycle` (künstliche MediaRecorder-/Video-Objekte) und
  `test:media-privacy` (synthetische Dateiverweise, DE/EN, 320 × 568 px) sind
  grün. Sie prüfen keine echte native Datei oder tatsächliche Löschung. Die
  weiteren Modal-, Multitab-, Recovery-, Import- und Browser-Sicherheitsfälle
  sowie `npm run verify` liefen erfolgreich: 97 Shared-, 11 Storage-, ein
  Dateinamen- und sechs Release-Tests; drei Store-Hinweise bleiben.
- Offen: vollständige Medienverwaltung und verlässliche, nachvollziehbare
  Löschung samt Fehlerbehandlung/Referenzzählung, Einverständnis zur Löschung,
  Wiederherstellung, native Dateien und Migration. Auch Browser-/OS-Caches,
  externe Kopien, Benachrichtigungen und Fehlversuche müssen separat betrachtet
  werden; ein sicheres Löschen ist nicht zugesichert.

## Fortschritt: Taschenlampe und Kamerafreigabe

- Reproduziert mit simuliertem Browser-Kamerastream: War die Taschenlampen-
  Einstellung vorhanden, aber `applyConstraints` schlug fehl, blieb die
  Kameraspur offen. Auch in den Einstellungen gab es keinen Cleanup beim
  Verlassen; verspätete Berechtigungen konnten nach dem Verlassen noch
  aktiv werden.
- Beide Bedienelemente (Einstellungen und Rückführung) verwenden nun dieselbe
  koordinierte Steuerung. Ausstehende Mehrfachaktionen werden im jeweiligen
  Bildschirm gesperrt. Beim Verlassen der Ansicht, Verlust des darstellbaren
  Ziel-/Standortzustands oder einem `visibilitychange` nach verborgen wird das
  Ausschalten angefordert. Bereits erhaltene Browser-Kameraspuren werden
  unmittelbar gestoppt; auch verspätet eintreffende oder fehlerhafte Streams
  werden freigegeben. Native Plugin-Aufrufe werden geordnet, damit ein spätes
  Einschalten nicht nach einem bereits beendeten Ausschaltaufruf gewinnt.
- Scheitert ein Ausschaltaufruf, bleibt der Schalterzustand bei sichtbarem
  Bedienelement als eingeschaltet markiert und es erscheint ein Hinweis, die
  Leuchte am Gerät zu kontrollieren. Bei einem fehlgeschlagenen Einschalten
  wird ebenfalls nicht behauptet, der tatsächliche Hardwarezustand sei bekannt.
  Bei einem fehlgeschlagenen Einschaltaufruf versucht der native Adapter
  vorsorglich auszuschalten; dies ist keine Hardwaregarantie.
- `npm run test:torch-controller` prüft mit künstlich verzögerten Versprechen
  Reihenfolge, überholte Aufrufe und Fehlererholung. `npm run test:torch --
  <URL>` simuliert im Chromium-Profil kaputte/nicht unterstützte Kamera-
  Constraints, später eintreffende Berechtigung, laufende Constraint-Anfrage,
  mehrfaches Tippen, Navigation, Hintergrundereignis und Plugin-Erfolg/-Fehler
  in DE/EN; keine echte Hardware oder echtes Android-Plugin beteiligt. Medien-,
  Modal-, Multitab- und Browser-Sicherheits-Regressionen ebenfalls grün.
  `npm run verify`: 97 Shared-, 11 Storage-, ein Dateinamen-, zwei Controller-
  und sechs Release-Tests, drei bekannte Store-Hinweise.
- Grenzen: Ein nie abgeschlossenes Betriebssystem-/Plugin-Versprechen blockiert
  die nachfolgende Warteschlange; JavaScript kann es nicht zuverlässig
  abbrechen. Bei Prozessabbruch, einem nicht eintreffenden Hintergrundereignis,
  externem Ändern des Gerätezustands oder fehlerhaftem Plugin ist die Leuchte
  nicht garantiert aus; der angezeigte Zustand ist keine Hardwaremessung.
  Echte Android-/OEM-Geräte, Berechtigungsdialoge, Suspend/Resume und Ausfälle
  sind noch nicht geprüft. Kein Ersatz für eine eigenständige Notfalllampe.

## Fortschritt: Park-Timer und Systemerinnerungen

- Im Browser reproduziert: Ein älterer Anker und ein neu gestarteter Timer
  zeigten bereits „abgelaufen“, obwohl der angefragte Termin zwei Stunden in
  der Zukunft lag. Die Restzeit richtet sich nun nach dem gespeicherten absoluten
  Termin; ältere Daten ohne Termin verwenden weiterhin Startzeit plus Limit.
  Ebenfalls reproduziert: Trotz fehlgeschlagener Benachrichtigung wurde der
  Zustand `scheduled` gespeichert. Neue Anfragen starten stattdessen mit
  `idle`; `scheduled` wird erst nach erfolgreicher Plugin-Anfrage gesetzt.
- Vergangene Termine werden nicht mehr allein wegen der Uhrzeit als zugestellt
  (`fired`) behauptet. Bereits früher gespeicherte Zustände beweisen keine
  Zustellung und werden nicht pauschal als echte Zustellnachweise interpretiert.
  Im Timer stehen Warnungen zu ausbleibenden/verspäteten Benachrichtigungen;
  ein Timer mit `idle` meldet ausdrücklich die fehlende bestätigte Anfrage.
- Vor dem Ersetzen werden alte Benachrichtigungen abgemeldet; bei unbe-
  stätigter Abmeldung bleibt der vorherige Timer bestehen und eine Warnung
  erscheint. Fehlschläge der Vorwarnung werden gesondert gemeldet. Beim Stoppen
  wird der Timer bei gescheiterter Abmeldung nicht als entfernt ausgegeben.
  Schließt man den Dialog während einer Anfrage, versucht die App nach deren
  verspäteter Rückkehr erneut, die Systemerinnerungen abzumelden; erneute
  Bedienung ist bis zum Abschluss gesperrt. Zeitweilige Speicherprobleme und
  Prozessabbruch können trotzdem zu abweichenden Zuständen führen.
- Die installierte Capacitor-Dokumentation (`LocalNotifications`-README,
  `channelId`) weist darauf hin, dass ein nicht vorhandener Android-Kanal die
  Benachrichtigung verhindert. `wai-parking` wurde zuvor zwar verwendet, aber
  nirgendwo angelegt. Die App fordert nun vor dem Planen das Anlegen des Kanals
  an und bricht bei Fehler ab. Nutzer-/Systemeinstellungen können den Kanal
  dennoch blockieren oder stummschalten; ein Plugin-Erfolg ist kein
  Zustellnachweis und keine Garantie für Ton oder Pünktlichkeit.
- Zwei synthetische Anker-IDs wurden gefunden, die denselben bestehenden
  31-Bit-Benachrichtigungswert ergeben. Vor Start oder Stopp wird nun auf
  Kollisionen mit den aktuell bekannten Ankern geprüft und bei Konflikt keine
  Anfrage gesendet. Alte, bereits gelöschte Anker/Systemalarme und gleichzeitig
  veränderte Ansichten sind damit **nicht** vollständig abgedeckt. Das Löschen
  eines Ankers oder Zurücksetzen meldet Alarme weiterhin nicht automatisch ab;
  der Löschhinweis nennt diese Grenze.
- `npm run test:parking-reminder -- <URL>` prüft vier Gruppen: Browser ohne
  Benachrichtigungen, künstliche Capacitor-Brücke mit Erfolgen und Fehlern bei
  Haupt-/Vorwarnung, Kanal, Berechtigung, Abmeldung und verzögertem Ergebnis,
  sowie ID-Kollisionen in DE/EN. Der Unit-Test enthält das konkrete ID-Paar.
  `npm run verify` grün: 98 Shared-, 11 Storage-, ein Dateinamen-, zwei
  Taschenlampen-, ein ID- und sechs Release-Tests; drei Store-Hinweise.
  Relevante weitere Browsertests grün; alles mit simulierten Daten.
- Offen: echtes Android-Scheduling, Kanalzustand, exakte Alarme und Batterie-
  optimierungen, Neustart, fehlgeschlagene Speicherung und Konkurrenz zwischen
  App-Instanzen. Automatische sichere Abmeldung verwaister Erinnerungen,
  kollisionsfreie ID-Verwaltung und verlässliche Zustellprüfung erfordern ein
  eigenes Konzept. Niemals auf einen Timer als einzige zeitkritische Erinnerung
  verlassen. Ein hängender Systemaufruf kann die Bedienung vorübergehend
  blockieren. Die Tests bilden keine echten Systembenachrichtigungen ab.

## Fortschritt: Sensor-Lebenszyklus und Wiederaufnahme

- Mit einem Browsertest reproduziert: Beim Hintergrundwechsel blieb ein kurz
  zuvor angezeigter Standort und eine Kompassnadel zunächst erhalten. Bei
  `visibilitychange` auf versteckt verwirft die App nun Position, Schätzbasis,
  Schritte und Sensorwerte und stoppt die aktiven Subscriptions. Beim erneuten
  Anzeigen werden diese neu aufgebaut; ein vor der Rückkehr gemessener Fix wird
  dabei nicht als aktuell übernommen. Bis neue Werte eintreffen, fehlen Position
  und Richtung. Ohne Position lässt sich auch in diesem Übergang kein Anker setzen.
- Callback- und Ergebniswachen schließen Rückmeldungen alter Subscriptions aus.
  Bei verspäteter Standortberechtigungsprüfung wird nach Abbruch kein neuer
  Berechtigungsdialog und kein Watch gestartet. Ein bereits begonnener Watch mit
  verspäteter ID wird nach Erhalt bestmöglich abgemeldet. Barometer-Listener und
  Sensorwerte sind jeweils an ihre Subscription gebunden; Cleanup-Fehler des
  Barometers und abgelehnte `clearWatch`-Promises stürzen die Oberfläche nicht ab.
- „Erneut versuchen“ fordert weiterhin Berechtigungen bzw. eine Einzelposition
  an, startet jetzt aber auch die laufende Sensor-/Standortüberwachung neu, falls
  ein zuvor abgelehnter Watch beendet war. Ein verspäteter Einzelpositionsabruf
  aus einem alten Sichtbarkeitsintervall wird verworfen. DE/EN erklären im
  Positions-Leerzustand den Berechtigungs-/Empfangscheck und dass ein Kompass
  allein keinen Standort bestimmt und Offline-Karten nur vorhandene Gebiete zeigen.
- `test:sensor-lifecycle` prüft drei Gruppen mit Demo und künstlicher Capacitor-
  Brücke: DE/EN-Leerzustand, frische Richtung nach Wiederaufnahme, Berechtigungs-
  verweigerung und Retry, alte Callbacks/Fixes, verzögerte Prüfung/Watch/Einzel-
  position sowie scheiterndes OS-Cleanup. Test-Taschenlampensimulation erzeugt
  nun auch das zur Rückkehr gehörende sichtbare Ereignis. `npm run verify` grün
  (98 Shared-, 11 Storage-, ein Dateinamen-, zwei Torch-, ein Park-ID- und sechs
  Release-Tests, drei bestehende Store-Hinweise). Browserregressionen für
  Standort/Sicherheit, Dialoge, Torch, Parktimer, Höhe, Karte und Onboarding grün.
- Grenzen: Simulation ist kein Android-Lifecycle- oder Sensor-Gerätetest. Das
  Verhalten hängt vom Eintreffen des WebView-Sichtbarkeitsereignisses ab; ein
  bereits vom Betriebssystem begonnener einzelner Abruf oder Dialog kann nicht
  abgebrochen werden. Fehlschlägt `clearWatch`, lässt sich OS-seitiges Stoppen
  nicht bestätigen; alte JS-Callbacks bleiben ignoriert. Hängende Plugin-Promises,
  Prozessabbruch, Uhrzeitänderungen und echter Berechtigungsentzug/Batterieverbrauch
  bleiben zu prüfen. Richtungen und Positionen sind trotz frischer Events keine
  Garantie für Genauigkeit oder sichere Navigation.

## Fortschritt: Teilen, Link-Eingang und Dateiinhalt

- Reproduziert: Ein eingehender `?code=…`-Link ohne Erstellungszeit erzeugte
  durch wiederholte Render-/Effektläufe 81 Anker in rund zwei Sekunden. URL-
  Eingang und nativer App-Listener sind nun von Sensor-/Store-Renders entkoppelt;
  verarbeitete Share-Parameter/Fragmente werden entfernt, andere URL-Parameter
  bleiben erhalten. Ein erneuter Hash-/History-Eingang wird verarbeitet. Native
  Launch-/Event-Dubletten werden beim Start abgefangen; gleiche unmittelbar
  wiederholte Links zusätzlich für zwei Sekunden unterdrückt. Ein verspätet
  registrierter nativer Listener wird nach Cleanup bestmöglich entfernt.
- Fehlerhafte URL-Prozentkodierung wird ohne Absturz abgewiesen. Share-Eingaben
  und Codes sind begrenzt (rund 3 MiB bzw. 1 MiB Zeichen); Base64url, UTF-8,
  Version, Objekte, Koordinaten, Zeit, Höhe und Textgrenzen werden vor Übernahme
  geprüft. Nicht unterstützte oder zu lange Felder werden abgewiesen statt
  unbemerkt abgeschnitten. Eine fehlerhafte/zu große bestehende Ankerinformation
  wird beim Teilen sichtbar blockiert; Notiz und Zone können abgewählt werden.
  Neue Share-Anker nutzen den bestehenden zufälligen ID-Generator. Unterschiedliche
  Notizen an denselben Koordinaten und zur selben Zeit bleiben erhalten.
- Der Schalter nennt jetzt tatsächlich Notiz und Zone, nicht „nur Position“ oder
  Medien. Er gilt auch für den Pro-Dateiexport. Die JSON-Datei enthält weitere
  Ankerinformationen (z. B. Verlauf und Etagenangabe), ausschließlich bereits
  eingebettete Bilder/Audio, jedoch keine nativen `file://`-Medienpfade. Sie ist
  unverschlüsselt und derzeit **nicht** in wAI importierbar. Die Oberfläche nennt
  das in DE/EN; es ist weiterhin kein portables Medienpaket. Wird ein QR-Code zu
  groß oder schlägt die Erstellung fehl, erscheint ein Fehler statt eines alten
  oder leeren Codes. Kopieren meldet Erfolg nur nach bestätigtem Clipboard-Aufruf.
- Links/Codes sind nicht verschlüsselt oder signiert; Empfänger und beteiligte
  Apps können die Daten lesen bzw. verändern. Ein erzeugter Fragment-Link sendet
  das Fragment nicht in der HTTP-Seitenanfrage; historisch akzeptierte Query-
  Links können den Code dagegen an den Hoster übertragen. Vorschau benötigt eine
  verfügbare Webseite und Netz. Die Landing-Vorschau behandelt Fragment und Query
  getrennt, auch wenn beide vorkommen. Datenschutzhinweis-Entwurf 1.3, UI und
  ausgewählte Store-/Landing-Aussagen korrigiert; Rechtsfreigabe weiterhin offen.
- `npm run verify` grün: 103 Shared-, 11 Storage-, ein Dateinamen-, zwei Torch-,
  ein Park-ID- und sechs Release-Tests; drei bekannte Store-Hinweise. Zusätzliche
  isolierte Browserprüfungen decken URL- und manuellen Import, beschädigte/große
  Eingaben, zwei native Launch-Reihenfolgen (simulierte JS-Brücke), tatsächlichen
  Download und Inhalt, QR-Fehler und Recovery sowie DE/EN-Webvorschau ab. Weitere
  Browserregressionen grün; Landing-Produktionsbuild erfolgreich.
- Offen: tatsächliche Android-App-Link-/QR-Übergabe, echte Clipboard-/Dateisystem-
  und Messenger-Integrationen, vertrauenswürdige Prüfung der Herkunft, robustere
  Dublettenerkennung bei späteren identischen Links ohne Erstellungszeit und bei
  Prozessneustart. Ein erhaltenes Code-Fragment wird bisher ohne zusätzliche
  Importbestätigung übernommen; Speicherung kann bei Quota scheitern und ist
  durch die vorhandene Speicherwarnung begrenzt. Alte empfangene Codes mit
  überlangen Daten oder nicht-kanonischer Kodierung werden jetzt abgewiesen.
  Keine Veröffentlichung oder vollständige Geräte-/Rechtsprüfung erfolgt.

## Fortschritt: Android-Zurück und Dialog-Lebenszyklus

- In einer künstlichen Android-Capacitor-Brücke reproduziert: Für `backButton`
  war kein Listener registriert; der bestehende Escape-/Dialogstapel reagierte
  darauf nicht. Das installierte `@capacitor/app` dokumentiert, dass ein Listener
  die Standardbehandlung ersetzt. Im mitgelieferten Android-Plugin wird ohne
  Listener nur vorhandene WebView-History zurückgegangen; das Verhalten auf
  realen Geräten oder bei Systemdialogen wurde nicht gemessen.
- Ein Android-spezifischer Listener behandelt zuerst nur den obersten Dialog
  (Abbruch, niemals Bestätigung). Danach führt Zurück aus anderen Tabs zur
  Ankerliste; im Onboarding geht es eine Folie zurück bzw. während einer
  ausstehenden Berechtigungsanfrage nicht weiter. Auf der obersten Ebene wird
  `App.minimizeApp()` angefragt, nicht `exitApp()`. Während einer laufenden
  Anfrage werden Doppelauslösungen unterdrückt; eine abgelehnte Anfrage wird
  sichtbar gemeldet. Ein Listener mit verspäteter Registrierung wird nach
  Cleanup bestmöglich entfernt; späte Callbacks sind gesperrt.
- Bei einem bestehenden Speicherproblem fragt ein DE/EN-Dialog vor dem
  Hintergrundwechsel nach: Änderungen können bei späterer Prozessbeendigung
  verloren gehen; der Nutzer kann abbrechen und zunächst exportieren. Das gilt
  auch vor Abschluss des Onboardings. Der Schutz garantiert keine Persistenz und
  kann Prozessbeendigung, Home-Geste oder andere externe Wechsel nicht verhindern.
- `test:android-back` prüft mit einer simulierten JS-Brücke und StrictMode
  verschachtelte Bestätigung/Editor und Editor/Pro, schnelle doppelte Rückgabe,
  Speichern des Editorentwurfs, Tabnavigation, Minimize/Fehler, Onboarding und
  hängende Berechtigungsanfrage, Mikrofon-Cleanup inklusive später Stream- und
  Speicherfehler in DE/EN. Die Parktimer-Simulation prüft zusätzlich das Schließen
  mit Back während verspäteter Planung und deren anschließende Abmeldung.
- `npm run verify` grün: 103 Shared-, 11 Storage-, ein Dateinamen-, zwei Torch-,
  ein Park-ID- und sechs Release-Tests; drei bekannte Store-Hinweise. Weitere
  Browserprüfungen für Modalstapel, Parktimer, Medien, Share-Link-Eingang,
  Onboarding-Recovery, Sensor-Lifecycle, Browser-Safety und Torch grün.
- Grenzen: keine echte Android-Zurück-Taste, Predictive-Back-Geste, Bildschirm-
  tastatur, Systemberechtigung, TalkBack oder OEM-WebView getestet. Es gibt
  einen kurzen Zeitraum vor erfolgreicher Listenerregistrierung; ein hängendes
  oder fehlgeschlagenes Plugin kann das Verhalten verändern. Das Android-Plugin
  ruft `moveTaskToBack(true)` auf, bestätigt aber dessen Boolean-Ergebnis nicht;
  ein erfolgreiches Plugin-Promise beweist also nicht, dass die App tatsächlich
  im Hintergrund ist. Ein hängender Minimize-Aufruf kann weitere Versuche sperren.
  Kein APK-Build nötig, da nur Web-/TypeScript- und Testdateien verändert wurden.

## Fortschritt: Prüfung lokaler Anker beim Start

- Ein synthetischer Datensatz mit `createdAt: 1e100` bestand bisher die
  lokale Startprüfung; beim Öffnen des Editors führte die Datumsformatierung
  zu `Invalid time value` und einer leeren React-Oberfläche. Ungültige Etagen-,
  Spur-, Parktimer- und Medienfelder sowie doppelte IDs wurden ebenfalls nicht
  ausreichend geprüft.
- Die separate lokale Prüfung kontrolliert jetzt verwendete Feldtypen,
  Koordinaten, den JavaScript-Datumsbereich, Medien- und Spurstrukturen,
  Parktimerzustände sowie doppelte Anker-/Medien-IDs. Bei Ablehnung wird der
  gesamte Schlüssel über den vorhandenen Mechanismus schreibgeschützt; die
  Warnung und ein unveränderter Rohdatenexport bleiben verfügbar. Es findet
  keine automatische Reparatur, Löschung oder partielle Übernahme statt.
- Anders als beim Import gibt es keine Größenkürzung und kein Entfernen nativer
  Dateiverweise. Unbekannte zusätzliche Felder, unbekannte Kategorie-/Quelltexte,
  fehlende optionale Felder sowie gültige negative Daten bleiben erhalten. Das
  früheste im Repository auffindbare Typmodell wurde verglichen; es ist kein
  Nachweis, dass alle jemals vorhandenen Installationsdaten erfasst sind.
- Zwei Unit-Tests und die neue Browserprüfung decken u. a. Datumsgrenzen,
  beschädigte Felder, doppelte IDs, exakten Rohdatenexport, Retry/Reload sowie
  synthetische native Foto-/Audioverweise in DE/EN ab. `npm run verify` und
  Browser-Safety, Onboarding-Recovery, Import-/Mehrtab-Speicherschutz und
  Medien-Privacy bestanden; drei bekannte Store-Hinweise bleiben.
- Grenzen: Ein einzelner unerkannter oder abweichender Alt-Datensatz kann die
  ganze Ankerliste bis zur manuellen Wiederherstellung sperren. Rohdatenexport
  sichert Referenzen, nicht native Mediendateien; der reguläre Import akzeptiert
  strengere Regeln und übernimmt native Medien nicht. Prüfung und Tests sind
  keine vollständige Migration, Integritätsgarantie oder Android-Geräteprüfung.
  Bereits beschädigte Dateien werden weder repariert noch auf Existenz geprüft;
  der bestehende Mehrtabschutz ist nicht atomar.

## Fortschritt: Standortstart bei hängender Einzelabfrage

- In einer künstlichen Capacitor-Brücke reproduziert: Solange
  `getCurrentPosition` nicht zurückkehrte, wurde die laufende Überwachung gar
  nicht registriert; der Retry wartete ebenfalls auf die Einzelabfrage. Eine
  mögliche neue GPS-Messung konnte so nicht ankommen.
- Die Standortberechtigung wird zuerst durch den Watch-Pfad geprüft bzw.
  angefragt. Erst danach laufen Einzelabfrage und Watch unabhängig. Der Retry
  wartet auf das Berechtigungsergebnis, nicht auf einen Messwert oder die
  Registrierung des Watch. Eine verspätete Einzelmessung wird anhand der
  bestehenden Zeit- und Lebenszyklusprüfung verworfen, wenn sie älter ist oder
  zur beendeten Subscription gehört. Beim Abbruch wird ein wartender Retry
  freigegeben; eine verspätet registrierte Watch wird bestmöglich abgemeldet.
- `test:location-startup` simuliert DE/EN mit hängender Einzelabfrage, Retry,
  alter Watch und veralteten Einzelwerten sowie verzögerter bzw. abgebrochener
  Berechtigungsprüfung. Onboarding-Fälle prüfen erteilte bzw. abgelehnte Rechte:
  ein hängender Fix verhindert den Abschluss nicht, bei Ablehnung wird keine
  Einzelabfrage gestartet. Bestehende Lifecycle- und Android-Back-Tests wurden
  an die neue Reihenfolge angepasst. Alle Tests nutzen synthetische Daten.
- `npm run verify` sowie Browserprüfungen für Standortstart, Sensor-Lifecycle,
  Android-Back, Browser-Safety, Onboarding-Recovery und Torch bestanden; drei
  bekannte Store-Hinweise. Die Standortstart-Browsertests sind nicht Teil von
  `verify` und benötigen einen laufenden App-Dev-Server.
- Grenzen: Das ist kein Android-Geräte- oder Berechtigungsdialogtest. Wenn die
  Berechtigungsprüfung/-anfrage oder Bewegungsberechtigung selbst hängt, kann
  der Retry bzw. das Onboarding weiter warten. Ein erneuter Start kann eine
  noch laufende native Berechtigungsanfrage nicht wirklich abbrechen; parallele
  Anfragen und echtes Systemverhalten sind auf Geräten zu prüfen. Eine hängende
  Watch-Registrierung kann weiterhin die Abmeldung verzögern; ein hängender
  Einzelabruf wird nicht systemseitig abgebrochen. Kein Messwert ist garantiert,
  und die Android-`coarseLocation`-Semantik bleibt offen.

## Fortschritt: ungefähre Android-Standortberechtigung

- Der Typ und die Android-Quelle des installierten Capacitor-Geolocation-Plugins
  unterscheiden den kombinierten Alias `location` und `coarseLocation`. Auf
  einer synthetischen Brücke mit `location: denied` und `coarseLocation: granted`
  startete vorher weder Einzelabfrage noch Watch; Onboarding bewertete die
  erteilte ungefähre Standortfreigabe als fehlend. Ein erster negativer Test
  reproduzierte dies, nicht jedoch ein Verhalten auf einem echten Android-Gerät.
- Die Berechtigungsauswertung berücksichtigt jetzt beide Aliase, auch nach einem
  Antrag. Bei ausschließlich ungefährer Freigabe werden Einzelabfrage und Watch
  ohne angeforderte hohe Genauigkeit gestartet; es erfolgt kein zusätzlicher
  Präzisionsantrag allein wegen dieser Wahl. Das Plugin und das OS entscheiden
  weiterhin über das tatsächliche Ergebnis. Onboarding erkennt die ungefähre
  Berechtigung als erteilt. Ein Retry verwirft den alten Fix, bevor die
  Berechtigung neu geprüft wird.
- Neue native Fixes markieren eine unbekannte Gerätequelle als `device` statt
  sie als GPS nachzuweisen; für ungefähre Freigabe wird `device-coarse` auch im
  Anker gespeichert. Die Statusanzeige sagt „Standort aktiv“ statt „GPS aktiv“.
  In DE/EN warnen Startseite, Rückführung und Ankereditor bei grober Freigabe vor
  großen Abweichungen. Gemeldete Accuracy bleibt eine Schätzung, kein Beweis.
  Für grobe aktuelle oder gespeicherte Fixes gibt es weder Ankunftsmeldung noch
  Näherungstöne/-vibration; bei grobem aktuellem Fix werden neue Spurpunkte und
  Schrittschätzung ausgesetzt. Das Starten einer Spur ist dann gesperrt; eine
  bereits laufende Spur kann beendet werden und setzt bei geeigneten neuen Fixes
  fort. Bei abgelaufenem Standort gilt weiterhin der bestehende Frische-Schutz.
- Der normale Backup-Importer erkennt beide neuen Quellen und erhält sie; Code
  und Link enthalten weiterhin keine Genauigkeit oder Freigabeart. Das wird beim
  Teilen offengelegt, importierte Share-Anker ohne Genauigkeit erhalten einen
  Hinweis. Alte App-Versionen mit strenger Quellwertprüfung können Backups mit
  den neuen Quellen ablehnen; Abwärtskompatibilität ist nicht garantiert.
- Ein Permission-Unit-Test, zwei Shared-Tests und Browserprüfungen mit
  synthetischer Capacitor-Brücke decken bestehende und neu erteilte grobe
  Freigaben, DE/EN-Onboarding, beide Abfragewege, Retry, Erkennung gespeicherter
  grober Anker nach Wechsel auf präzise Freigabe, fehlende Ankunfts- und
  Näherungssignale sowie auslaufende Fixes mit simulierten Schritten ab.
  `npm run verify`, `build:app`, Standortstart, Sensor-/Back-Lifecycle, Share,
  Speicherschutz, Karte, Höhenansicht, Dialoge und Torch waren grün. Ein
  Kartentest lief beim ersten Versuch in eine Ladezustands-Race; er wartet jetzt
  auf das Ende der Meldung und bestand erneut. Drei Store-Hinweise und eine
  Bundle-Größenwarnung des Builds bleiben.
- Grenzen: keine echte Android-Version, Berechtigungsdialog, tatsächliche
  Standortqualität oder Laufzeitänderung im System getestet. Die Kotlin-Quelle
  des Plugins wählt auf Android vor 12 auch bei niedrigerer Genauigkeitsanfrage
  teils den Fine-Alias; tatsächliches Verhalten und OS-Berechtigungswechsel
  müssen auf Geräten geprüft werden. Bereits vorher gespeicherte grobe Anker
  können nicht zuverlässig als solche erkannt werden. Share-Codes verlieren die
  Freigabeart; alte App-Versionen und weitere Empfänger könnten die Herkunft
  nicht anzeigen. Die Daten bleiben Näherungen, keine sichere Navigation.

## Fortschritt: reduzierte Bewegung in App und Website

- Bei `prefers-reduced-motion: reduce` wurden App-Animationen bisher nur auf
  eine Millisekunde verkürzt; ihre Verzögerungen konnten bestehen bleiben und
  Karteneinträge zeitweise verbergen. Auf der Website liefen unter anderem
  Pulsringe und Demoelemente weiter. Navigationsaktionen forderten zudem per
  JavaScript ausdrücklich `smooth` an, trotz CSS-Einstellung für ruhiges
  Scrollen. Die Befunde wurden in isoliertem Chromium reproduziert.
- App und Website deaktivieren jetzt CSS-Animationen und Transitionen samt
  Pseudoelementen bei dieser Systemeinstellung; Inhalte erscheinen ohne
  gestaffelte Eingangsanimation. Dekorative Kompass-Sweeps/Pulse werden in der
  App ausgeblendet. Aktuelle Standort- und Kompasswerte bleiben nutzbar und
  ändern sich unmittelbar, nicht als geglättete Animation. Website-Navigation
  und „nach oben“ lesen die Präferenz bei jeder Aktion und scrollen bei Reduce
  ohne sanfte Bewegung; ohne Präferenz bleibt das bisherige Scrollen erhalten.
- Der automatisch bewegte Lauf der Website-Demo bleibt standardmäßig aus und
  ist eine ausdrücklich einschaltbare Funktion; die Schaltfläche hat einen
  stabilen DE/EN-Namen und `aria-pressed`. Aktiviert der Nutzer während eines
  laufenden Demolaufs Reduce, stoppt er und startet nicht selbst wieder. Der
  Nutzer kann den Demolauf danach ausdrücklich erneut einschalten. Die schwebende
  Demo wird bei Hover oder Tastaturfokus angehalten, damit das interaktive Ziel
  während der Bedienung nicht weiterschwebt.
- `test:motion-policy` prüft das dynamische Auslesen und den Fallback ohne
  Browser; `test:reduced-motion` prüft App in DE/EN und kleinen Viewports,
  Onboarding, sichtbare gestaffelte Karten, Dialogfokus/Escape, laufende
  Kompasswerte, Karte und Präferenzwechsel sowie Website-CSS, JS-Scrollpfade,
  mobilen Menüweg und die steuerbare Demo. Zusätzlich bestanden `npm run verify`,
  App- und Landing-Build, Modal-/Android-Back- und Share-Preview-Browserläufe
  sowie die Fokus-Stichprobe in drei Themes. Drei Store-Hinweise und die bekannte
  App-Bundle-Größenwarnung bleiben. Der Browsertest ist nicht Teil von verify und
  benötigt zwei laufende Dev-Server.
- Grenzen: Die Prüfungen verwenden Chromium, synthetische Werte und berechnete
  CSS-Eigenschaften, keine echte Android-Systemeinstellung, TalkBack, andere
  Browser oder alle Kombinationen von Fenstern. Positions- und Richtungswerte
  ändern sich weiterhin, wenn neue Messwerte eintreffen; der ausdrücklich
  gestartete Demolauf bewegt seine Position auch unter Reduce. Für Browser ohne
  `matchMedia` kann die Systemeinstellung nicht erkannt werden; der normale
  Scroll-Fallback bleibt aktiv. Keine vollständige Accessibility-Zertifizierung.

## Fortschritt: ehrliche Standort- und GPS-Aussagen

- Website, App-Hilfe, Einführung, Store-Listing und Social-Metadaten versprachen
  teils pauschal Rückführung ohne GPS, einen Ersatz allein durch Bewegungssensoren
  oder eine verlässliche Genauigkeitsanzeige. Das widersprach der implementierten
  Standortpolitik: Für eine Schrittschätzung braucht es einen geeigneten frischen
  Ausgangsstandort, verfügbare Richtung und erkannte Schritte; sie endet spätestens
  60 Sekunden nach dem Ausgangsfix und ist bei ungefährer Freigabe ausgesetzt.
  Ohne nutzbare Position oder Schätzung kann die Rückführung aussetzen. Foto,
  Höhe und Notizen sind Hinweise, keine verlässlichere Positionsberechnung.
- DE/EN-Texte erklären diese Voraussetzungen und die fehlende verlässliche
  Fehlermarge. Internetfreiheit wird von Standortempfang getrennt; Hinweise zu
  Kompass, Kartenpaket, Spur, Näherung und Ankervoraussetzungen sind vorsichtiger.
  Store-Texte bleiben unter den Feldgrenzen; Metadaten und Social-Bild enthalten
  kein pauschales GPS-Ausfallversprechen mehr. Bei gemeldeter Standortgenauigkeit
  wird keine garantierte Plus-minus-Grenze suggeriert.
- `locationClaims.test.ts` prüft ausgewählte Voraussetzungen sowie problematische
  Formulierungen in beiden Sprachen und Metadaten. `test:location-claims-ui`
  öffnet FAQ und App-Hilfe in DE/EN in Chromium. `npm run verify`, beide Builds
  und `git diff --check` bestanden. Drei bekannte Store-Warnungen und die
  Bundlegrößenwarnung bleiben. `check:claims` bezeichnet sich nun ausdrücklich
  als Strukturprüfung: Wort- und Codeanker belegen keine inhaltliche Wahrheit.
- Grenzen: Texttests decken nur ausgewählte Aussagen ab und ersetzen keine
  manuelle Prüfung aller Screenshots, Sprachen oder Plattformen. Das Paket ändert
  weder Sensoralgorithmus noch Standortgrenzen; keine echten Android-Geräte,
  GPS-Ausfälle oder Schätzfehler wurden vermessen. Veröffentlichungs-, Rechts-
  und Geräteprüfungen bleiben offen.

## Fortschritt: Berechtigungen in der Einführung

- Die Berechtigungsseite zeigte zuvor vier Häkchen ohne Nachweis und schloss die
  Einführung, sobald irgendeine von Standort, Kamera oder Mikrofon als erteilt
  galt. So konnte eine bereits erlaubte Kamera einen abgelehnten Standort
  verdecken. Zudem wartete die Anzeige auf Abfragen von Kamera und Benachrichtigung,
  obwohl für den aktuellen Schritt nur der Standortstatus relevant ist.
- Die Seite zeigt keine unbelegten Sensor-Häkchen. Auf ausdrückliche Prüfung
  nennt sie den Standortstatus zum Prüfzeitpunkt: genau, ungefähr, abgelehnt,
  Entscheidung offen, nicht verfügbar oder simulierte Browser-Demo. Ein Hinweis
  erklärt, dass eine Berechtigung weder einen Fix noch genaue Sensorwerte
  garantiert. Kamera und Mikrofon bleiben an die Medienfunktionen gebunden;
  vorhandene Standortabfragen beim App-Start bleiben unverändert. Der Nutzer
  entscheidet selbst, wann er zur App weitergeht.
- Auch während einer hängenden Prüfung bleibt „Später“ erreichbar. Wird die
  Einführung verlassen, verwirft sie verspätete Antworten; eine später endende
  Bewegungsberechtigungs-Anfrage startet nicht nachträglich durch diese Aktion
  eine neue Standortüberwachung. System-Dialoge bzw. bereits angelaufene native
  Aufrufe können damit nicht abgebrochen werden. Android-Zurück bleibt während
  einer offenen Anfrage abgefangen; die sichtbare Ausweichaktion bleibt nutzbar.
  Das Layout ist auf kleinen Viewports scrollbar.
- `test:onboarding-permissions` prüft DE/EN mit simulierten Pluginantworten für
  Ablehnung bei anderweitig erlaubter Kamera, offene Entscheidung, genaue und
  ungefähre Freigabe, Fehler, Browser-Demo, 320 × 568, Weiter ohne Abschluss und
  verspätete Bewegungsantwort. Standortstart-, Coarse-, Android-Back-, Reduced-
  Motion- und Claims-UI-Regressionen bestanden; `npm run verify` (107 Shared-Tests)
  und App-Build waren grün. Ein paralleler Browserlauf hing und wurde beendet;
  die einzelnen Läufe danach waren erfolgreich. Drei bekannte Store-Hinweise und
  die Bundlegrößenwarnung bleiben.
- Grenzen: Die Tests simulieren Brücke und Berechtigungen in Chromium. Echte OS-
  Dialoge, Entzug während der Nutzung, Rotation, Tastatur/Zoom und TalkBack sind
  nicht geprüft. Der sichtbare Zustand ist eine Momentaufnahme, keine Zusage für
  Sensorverfügbarkeit; hängende native Anfragen bleiben systemseitig möglich.

## Fortschritt: Lizenz-Eingaben und Verifikation

- Reproduziert: Ein Lizenztext mit JSON-Wert `null` ließ `verifyLicense` mit
  TypeError abbrechen; ein korrekt signierter Payload mit einem als Text statt
  Zahl codierten Ablaufdatum wurde dagegen akzeptiert. Die Landingpage nannte
  ihre reine Prüfung zudem „aktivieren“, obwohl sie den App-Status nicht ändert.
- Der gemeinsame Offline-Verifier begrenzt Eingaben auf 16.384 Zeichen und
  prüft UTF-8, Base64, kanonisches JSON, Objektform, Pflichtfelder und optionale
  Feldtypen vor der Signatur- und Ablaufprüfung. Ungültige hexadezimale Schlüssel,
  tiefe/kaputte Daten und übergroße Eingaben führen zu einem Fehler statt Absturz.
  Gültige WAI1-Token und eingefügte Zeilenumbrüche bleiben unterstützt. Ältere
  nichtkonforme signierte Token können künftig abgelehnt werden; ein Bestand an
  historischen Lizenzen wurde nicht untersucht.
- App und Website zeigen überlange Eingaben ohne stilles Kürzen und verhindern
  deren Prüfung; die Eingabe ist während der Prüfung gesperrt. Die Website sagt
  jetzt ausdrücklich, dass sie nicht in der App aktiviert. Die Anleitung nennt
  für Lizenz-QR-Codes externes Scannen und Einfügen statt eines nicht existierenden
  integrierten Scanners. Keine Wallets, Preise oder Schlüssel geändert.
- Das Aussteller-CLI nutzt denselben Verifier und prüft vor privatem Schlüsselzugriff
  Ausstellungsdaten, Tokengröße und sichere Datei-IDs. Tests verwenden nur zufällig
  erzeugte Wegwerf-Schlüssel im Speicher; sie lesen oder ändern keinen privaten
  Ausstellerschlüssel. Unit-, CLI- und DE/EN-Browser-Negativtests, Modal-/Claims-
  Regressionen, `npm run verify`, beide Builds und `git diff --check` bestanden.
- **Damals noch offene Grenze (siehe folgendes Paket):** Ein gespeicherter Pro-Status wurde beim Start nicht erneut
  anhand des Tokens oder Ablaufs geprüft; selbst ein gespeichertes `plan: pro`
  ohne Token wurde übernommen. Eine Aktivierungsprüfung ist keine laufende
  Ablaufkontrolle oder manipulationssichere Speicherung. Die Uhr ist lokal und
  veränderbar. Eine Revalidierung benötigte eine Migrations-/Recovery-Strategie;
  bestehende Nutzerdaten wurden nicht automatisch geändert. Der kompromittierte
  Ausstellerschlüssel, Rotation und echte Gerätetests bleiben Release-Gates.
  Keine realen ausgegebenen Lizenzen oder nativen QR-/Aktivierungsabläufe geprüft.
  Drei bekannte Store-Warnungen und die Bundlegrößenwarnung bleiben.

## Fortschritt: gespeicherte Lizenz und Ablauf

- Ausgangsbefund reproduziert: Ein gespeichertes `{plan: "pro"}` ohne Schlüssel
  schaltete Pro frei. Die App prüft nun das gespeicherte Token synchron offline
  vor dem ersten Freischalten und erneut bei Tokenänderung, statt dem Planfeld
  zu vertrauen. Das Ergebnis bleibt an den konkreten Schlüssel gebunden. Die
  signierte Ablaufzeit wird während der Nutzung anhand der lokalen Uhr und beim
  Vordergrundwechsel ausgewertet; Ablauf gilt wie bisher ab der Sekunde nach
  `exp`. Kein Netzwerk, keine Schlüssel- oder Walletänderung.
- Fehlende, nicht bestätigte oder abgelaufene Schlüssel schalten Free ein und
  werden nicht automatisch gelöscht oder ersetzt. Hinweis auf der Ankerseite und
  DE/EN-Status in den Einstellungen; vorhandener Schlüssel ist dort vertraulich
  anzeigbar und im JSON-Export enthalten. Bei Eingabe eines neuen gültigen
  Schlüssels wird der bisherige explizit ersetzt; der Hinweis empfiehlt zuvor
  eine Sicherung. Alte Anker und Medien werden nicht bereinigt: auch archivierte
  Anker können ohne Pro geöffnet und wiederhergestellt werden. Bestehende
  Parktimer lassen sich ohne Pro stoppen; neue bleiben Pro. Laufende
  Spuraufzeichnung endet, wenn Pro wegfällt, und startet nicht automatisch neu.
- `test:license-state` prüft in DE/EN synthetische gültige Testsignaturen,
  Aktivierung und Reload, fehlende/veränderte/abgelaufene Schlüssel, Uhrvor- und
  -rückstellung, Schlüsselbewahrung, Archiv-Wiederherstellung und das Stoppen
  eines vorhandenen Timers. Test-Schlüssel entstehen nur im Speicher; die
  Browserfixtures ersetzen die öffentliche Schlüsseldatei ausschließlich per
  Playwright-Routing im Testkontext. Pro-Regressionsfixtures für Medien, Teilen,
  Höhe, Standort, Android-Back und Parktimer verwenden ebenfalls gültig
  signierte Testdaten. Unit-Tests vergleichen synchronen und bisherigen
  asynchronen Verifier einschließlich Ablaufgrenze. `npm run verify` (112 Shared-
  Tests), App- und Landing-Build sowie die relevanten Browserregressionen waren
  grün; drei bekannte Store-Hinweise und die Bundlegrößenwarnung bleiben.
- Grenzen: Eine änderbare Geräteuhr kann abgelaufene Token wieder gültig erscheinen
  lassen. Bei suspendiertem Prozess erfolgt die Auswertung erst nach Fortsetzung;
  Hintergrundtimer und Systembenachrichtigungen sind nicht damit abgesichert.
  Der Status einer anderen geöffneten App-Instanz wird nicht automatisch neu
  eingelesen; die bestehende Speicher-Konfliktwarnung bleibt. Das schützt nicht
  gegen eine manipulierte App oder lokalen Speicher. Der kompromittierte
  Ausstellerschlüssel bleibt ein Release-Gate; eine Rotation kann alte Lizenzen
  ungültig machen und erfordert einen betreuten Migrations-/Neu-Ausstellungsweg.
  Keine echten historischen Kundenlizenzen, Android-Geräte, OS-Benachrichtigungen
  oder geräteseitige Performance wurden geprüft.

## Fortschritt: Parktimer beim Löschen und Zurücksetzen

- Der Browser-Regressionsfall zeigte, dass ein Anker mit gespeichertem Timer
  ohne Warnung gelöscht werden konnte. Der Löschdialog bietet nun den direkten
  Weg zum Timer und deaktiviert das Löschen bis zum bestätigten Stopp oder bis
  zur gesonderten, zunächst nicht angehakten Zustimmung. Die Zustimmung gilt
  nur für den konkret angezeigten Timerzustand. Bei Konflikt der bekannten
  Notification-IDs oder nicht bestätigter Abmeldung bleibt der Timer erhalten;
  bewusstes Löschen ist trotzdem möglich und nennt das Risiko. Auch der
  Rückgängig-Knopf beim neu angelegten Anker prüft den aktuellen Timerzustand.
- Zurücksetzen verlangt bei gespeicherten Timern eine eigene Zustimmung für
  die angezeigte Timerliste; Abbruch verwirft sie. Die Texte weisen auch ohne
  bekannten Timer darauf hin, dass keine automatische Abmeldung erfolgt und
  Erinnerungen weiter erscheinen können. Es erfolgt bewusst kein pauschales
  Cancel: alte/zuordnungslos gewordene Erinnerungen und 31-Bit-ID-Kollisionen
  lassen sich nicht sicher einem gelöschten Anker zuordnen. Daten und native
  Medien/Exporte behalten ihre bisher dokumentierten Grenzen.
- `test:parking-consent` prüft die Bindung an Zustand und Menge; der DE/EN-
  Browsertest `test:parking-deletion` prüft Stopp vor Löschen, Fehler und
  Kollision, explizites Übergehen, Undo nach Timerstart, Reset/Reload, Abbruch,
  Dialogbeschriftung und Tastaturbedienung. Die Notification-Bridge ist
  simuliert. `npm run verify` (112 Shared-Tests), beide Builds sowie
  Parktimer-, Medien-, Dialog-, Android-Back- und Browser-Sicherheitsregressionen
  sind grün. Drei bekannte Store-Hinweise und die Bundlegrößenwarnung bleiben.
- Grenzen: Die lokale Speicherung und systemseitige Benachrichtigung sind nicht
  atomar. Prozessabbruch, verspätete native Antworten, unbekannte Altalarme und
  praktisch gleichzeitige Änderungen anderer App-Instanzen können weiterhin
  nicht lückenlos abgesichert werden. Kein echter Android-Stopp, keine OS-
  Zustellung und keine TalkBack-/Geräteprüfung; ein Plugin-Erfolg ist keine
  Garantie gegen spätere oder bereits zugestellte Erinnerungen.

## Fortschritt: Reset-Zustand und Teilfehler

- Ein Reset löschte bisher die gespeicherten Einstellungen, behielt sie aber in
  der laufenden Sitzung. Die Oberfläche zeigte weiter das alte Theme und konnte
  diese Einstellungen erneut speichern. Nach erfolgreichem Reset werden jetzt
  Anker, Lizenz und Einstellungen im Speicherzustand auf die Standardwerte
  gesetzt, die Einführung erscheint erneut und ausgewähltes Ziel, offene
  Ansichten und Spurziel werden verworfen. Das System widerruft dabei keine
  Berechtigungen; das steht jetzt im DE/EN-Dialog.
- Das Entfernen mehrerer Webspeicher-Einträge ist nicht atomar. Scheitert es,
  bleibt der Sitzungsstand zunächst zugänglich; eine dauerhafte Sitzungswarnung
  erklärt, dass einzelne Daten bereits gelöscht sein können. Sie bleibt auch
  nach einem Speicher-Retry bis zu einem erfolgreichen Reset sichtbar. Der Retry
  kann die aktuellen Anker, Einstellungen und Lizenz erneut schreiben, stellt
  aber keine bereits entfernten anderen Schlüssel oder native Dateien wieder her.
  Nach Prozessende/Neuladen ist der Sitzungszustand und die Warnung nicht mehr
  garantiert vorhanden; vor Verlassen muss bei Bedarf exportiert werden.
- `test:app-reset` simuliert in DE/EN einen erfolgreichen Reset inklusive
  Standardeinstellungen, erneutem Laden, fremdem Speicherschlüssel und Lizenz;
  ein gewähltes Ziel darf nicht wieder erscheinen. Simulierter Teilfehler,
  Warnung, Sitzungs-Retry und anschließender erfolgreicher Reset sind geprüft.
  `npm run verify` (112 Shared-Tests), beide Builds und die relevanten Parktimer-,
  Medien-, Dialog-, Android-Back-, Recovery- und Lizenz-Browserregressionen sind
  grün. Drei Store-Hinweise und die App-Bundlegrößenwarnung bleiben bestehen.
  Kein realer Android-Speicher-/Prozessabbruchtest. Native Medien, Exporte,
  OS-Berechtigungen und Benachrichtigungen werden nicht pauschal entfernt;
  die bisher dokumentierten Mehrtab-/Prozess-Races bleiben offen.

## Fortschritt: Zielauswahl, Spur und Erinnerungsaktionen

- Reproduziert: In „Finden“ zeigte die Auswahlliste nur die ersten sechs
  gespeicherten Anker und auch archivierte Einträge; aktive Ziele konnten damit
  fehlen oder ein archiviertes Ziel ungewollt zum verbleibenden aktiven Ziel
  umspringen. Die Auswahl listet jetzt alle aktiven Anker. Im Archiv erscheint
  die Distanz nicht mehr als funktionsloser Knopf; bei nur einem aktiven Ziel
  entfällt der funktionslose „anderes Ziel wählen“-Knopf.
- Reproduziert: Eine laufende Spuraufnahme wanderte bei der Wahl eines anderen
  Ziels stillschweigend mit. Die Aufnahme ist jetzt an die ID des gestarteten
  Ziels gebunden und endet beim Wechsel, auch bei einem Zielwechsel durch eine
  Erinnerungsaktion. Für das neue Ziel muss sie ausdrücklich gestartet werden.
- Der Listener für Park-Erinnerungstaps wird nur noch pro aktivem Lebenszyklus
  registriert und liest aktuelle Anker. Verspätet fertig registrierte Listener
  werden entfernt; ihre alten Callbacks bleiben selbst bei gescheiterter
  Entfernung inaktiv. Aktionen für gelöschte Anker werden ignoriert. Eine
  archivierte Erinnerung öffnet den zugehörigen Timer, ohne ein archiviertes
  Ziel als Rückführung auszuwählen oder den Reiter zu wechseln. Abmeldefehler
  werden abgefangen, beweisen aber keinen OS-seitigen Listener-Stopp.
- `test:find-destinations` prüft DE/EN mit acht aktiven und archivierten Zielen,
  Archivbedienung, ein einzelnes Ziel, Spurwechsel, aktuelle und gelöschte
  Ziele sowie verspätete und fehlgeschlagene Listener-Abmeldung durch eine
  synthetische Capacitor-Bridge. `npm run verify` (112 Shared-Tests), beide
  Builds und Browserregressionen für Lizenz, Parktimer, Reset, Sensoren, Torch,
  Karte, Höhe, ungefähren Standort, Dialog und Android-Back sind grün. Der erste
  Kartenlauf traf den alten Dev-Server auf 5174 mit veraltetem Karten-Fallback;
  mit dem aktuellen Server 5175 war er erfolgreich. Drei bekannte Store-Hinweise
  und die App-Bundlegrößenwarnung bleiben. Kein echter Android-Tap, native
  Listener-Abmeldung, TalkBack- oder Lasttest mit sehr großen Listen.

## Fortschritt: nicht eindeutige Zielpeilung

- Reproduziert: Bei identischen Standort- und Ankerkoordinaten zeigte die
  Rückführung eine erfundene Nordpeilung und bei vorhandenem Kompass einen
  Richtungspfeil. Auch exakt gegenüberliegende Punkte und Startpositionen am
  geografischen Pol haben keine eindeutige Anfangspeilung. Die gemeinsame
  Berechnung gibt dort sowie in einer numerischen Ein-Zentimeter-Umgebung um
  identische bzw. antipodale Punkte keine Peilung zurück. Die App blendet Zahl
  und Pfeil aus und erklärt DE/EN den Grund; fehlender Kompass bleibt ein
  separater Zustand. Ein regulärer Standortwechsel aktiviert die Anzeige wieder.
  Die Landing-Demo nutzt denselben Schutz. Gerundete 359,8° werden als 0°
  statt 360° angezeigt.
- Die Warnung für sehr weit entfernte Ziele unterstellt nicht mehr, dass der
  Anker oder Standort falsch ist; sie bezeichnet die Peilung als ungefähre
  Luftlinienrichtung statt Route. Der Abstandsschwellenwert ist nur eine
  numerische Singularitätssperre, **keine** physikalische Fehlergrenze: Auch
  außerhalb davon können GPS-Abweichung, Magnetstörungen, ungenauer oder
  geschätzter Standort und Hindernisse die Richtung unbrauchbar machen.
- Neue Shared-Tests decken identische Koordinaten, Datumsgrenze, Pole,
  Antipoden, kleine Abstände, reguläre Peilungen und Rundung ab. Der DE/EN-
  Browsertest `test:bearing-degenerate` simuliert identische und antipodale
  Koordinaten, mit/ohne Kompass und Übergang zu einem eindeutigen Ziel. `npm run
  verify` (114 Shared-Tests), beide Builds sowie relevante Zielauswahl-, Sensor-,
  Standort-, Karten-, Lizenz-, Timer- und Landing-Regressionen waren grün. Drei
  bekannte Store-Hinweise und die App-Bundlegrößenwarnung bleiben. Keine reale
  GPS-/Kompasskalibrierung, kein Gerätetest und keine Orientierungsgarantie.

## Fortschritt: Genauigkeitsbereiche und Näherungssignale

- Eine Prüfung zeigte eine Lücke gegenüber der zuvor dokumentierten Absicht:
  Bei unbekannter/zu großer Genauigkeit wurde nur die höchste Ankunftsstufe
  herabgesetzt; Stufe 3 konnte weiterhin Töne und Vibration auslösen. Jetzt
  pausieren **alle** Näherungsstufen bei fehlender, nullwertiger oder über 8 m
  gemeldeter Genauigkeit von Standort oder Anker, bei grober Freigabe und bei
  Schrittschätzung. Ein Hinweis erklärt die Pause; gültige Werte aktivieren die
  Stufen wieder. Auch ungültige Entfernungen führen nicht zu Feedback. Die 8-m-
  Schwelle ist eine konservative Produktheuristik, keine Sicherheitsgarantie.
- Überschneiden sich die gemeldeten Genauigkeitskreise, blenden App-Peilung und
  -Pfeil aus: Ihre Mittelpunkte allein erlauben dann keine eindeutige Richtung.
  Bei unbekannter Genauigkeit wird stattdessen sichtbar vor stark abweichender
  Richtung gewarnt; fehlende Angaben werden nicht als null interpretiert. Auch
  nicht überlappende gemeldete Kreise garantieren keine korrekte Richtung, da
  die Systemwerte Schätzungen und keine sicheren Grenzen sind.
- `hapticsOnly` wurde zuvor beim Näherungssignal ignoriert: Trotz gespeicherter
  Einstellung konnten Töne erklingen. Der Wert wird jetzt beachtet; in den
  Einstellungen lässt sich der optionale Ton für Pro ausdrücklich ein- und
  ausschalten. Nur Vibration bleibt die Standardvorgabe; optische Stufen und
  Ankerdaten bleiben davon unabhängig. Ein bereits gestarteter kurzer Ton kann
  noch ausklingen; Geräusch-/Vibrationsausgabe hängt vom System ab.
- Shared-Tests prüfen alle Stufen, Werte an der 8-m-Grenze, fehlerhafte Werte,
  geschätzte Quellen und die Kreisüberlappung. `test:proximity-accuracy` und
  `test:proximity-sound` prüfen DE/EN in Chromium mit synthetischem Standort,
  Kompass, Haptik und Audio sowie Schalter und Reload. `npm run verify` (115
  Shared-Tests), beide Builds und die relevanten Standort-, Sensor-, Karten-,
  Dialog-, Lizenz-, Reset- und Landing-Regressionen waren grün. Drei bekannte
  Store-Hinweise und die App-Bundlegrößenwarnung bleiben. Physische Sensor- und
  Audio-/Haptiktests sowie die praktische Eignung der Schwellen stehen aus.

## Fortschritt: konsistente Entfernungen auch an ungewöhnlichen Koordinaten

- Auto-Kachel und Ankerliste nutzten bisher eine planare Näherung mit roher
  Längengrad-Differenz; über die Datumsgrenze wurde dadurch aus wenigen Metern
  eine fast weltumspannende Strecke. Beide nutzen nun dieselbe Haversine-
  Berechnung wie Sortierung und Rückführung. Große gültige Distanzen werden
  nicht mehr ab 50 km als vermeintlicher Datenfehler ausgeblendet. Die
  Auto-Kachel kennzeichnet die Angabe als ungefähre Luftlinie, nicht als Route.
- Ohne aktuellen nutzbaren Standort erscheint eine vorhandene, selbst
  eingetragene Etagen-Notiz oder ein ausdrücklich als nicht verfügbare
  Entfernung beschrifteter Platzhalter; ein leerer Etagentext zählt nicht als
  Notiz. Lange Werte und Texte können im schmalen Layout umbrechen, statt die
  Kachel über ihren Rahmen zu schieben.
- `test:distance-consistency` prüft DE/EN, metrische und imperiale Einheiten,
  Datumsgrenze, Polnähe, große Entfernung, Sortierung, Rückführung und fehlenden
  Fix mit/ohne Etagen-Notiz (inklusive leerer Notiz); es prüft außerdem das
  Kachel-Layout bei 320 px. Der Test wurde vor dem Fix rot reproduziert; der
  separate Layoutcheck entdeckte ebenfalls einen Überlauf. Standort und Browser
  sind simuliert; die Prüfung von Abmessungen ersetzt keinen visuellen Geräte-
  oder Screenreader-Test. `npm run verify`, beide Builds sowie die relevanten
  Ziel-, Peilungs-, Genauigkeits-, Sensor-, Karten-, Lizenz- und Reset-
  Regressionen sind grün. Drei bekannte Store-Hinweise und die App-
  Bundlegrößenwarnung bleiben.
- Zum Zeitpunkt dieses Pakets waren Trail-Zeichnung und Schrittfortschreibung
  an Datumsgrenze und Polen noch nicht korrigiert; siehe Folgepaket unten.
  Entfernungen bleiben Modellwerte aus unsicheren Standortdaten und sagen
  nichts über begehbare Wege oder Hindernisse aus.

## Fortschritt: Spurzeichnung und Schrittschätzung an geografischen Grenzen

- Die planare Schrittfortschreibung erzeugte bei einem Schritt über die
  Datumsgrenze einen Längengrad außerhalb ±180°; der Standort wurde dadurch als
  ungültig verworfen. Beide Shared-Schritthelfer verwenden nun eine sphärische
  Zielpunktberechnung mit normalisiertem Längengrad. An oder nahe einem Pol
  wird konservativ keine neue Schätzung erzeugt, wenn ein Schritt bis auf 20 m
  an den Pol reichen könnte. Das ist eine geometrische Produktheuristik, kein
  verlässlicher Sensorfehler-Radius. Wird eine bereits laufende Schätzung dort
  blockiert, wird sie nicht durch einen neuen Zeitstempel künstlich verlängert;
  eine neue echte Standortmessung kann die Führung wiederherstellen.
- Die lokale Spurzeichnung verwendet Abstände und Peilungen vom Anker statt
  unnormalisierter Längengrade. Damit bleiben eine kurze Überquerung der
  Datumsgrenze und polnahe Geometrie sichtbar. Bei einem Anker am exakten Pol,
  mehrdeutiger Peilung oder mehr als 50 km Abstand zum Anker wird die Skizze
  mit Erklärung ausgeblendet. Die 50-km-Grenze beschränkt nur diese lokale
  Darstellung; gespeicherte Punkte und Entfernungen bleiben erhalten. Ein
  DE/EN-Hinweis bezeichnet die Skizze als schematisch und nicht als Karte oder
  Wegempfehlung; GPS-Fehler und Lücken bleiben möglich.
- Lokale Koordinaten für die Spurvereinfachung berücksichtigen nun die kurze
  Längengrad-Differenz an der Datumsgrenze. Nahe den Polen (ab 89,9°) und bei
  Punkten über 50 km vom Start wird diese lokale Vereinfachung ausgelassen,
  statt die Form mit ungeeigneter Projektion zu verändern. Das bestehende
  damalige Aufnahme-Limit schnitt bei Überschreitung ältere Punkte ab, wenn
  die Vereinfachung sie nicht entfernte; siehe späteres Kapazitätspaket.
- Shared-Tests reproduzierten den ungültigen Längengrad und die fehlerhafte
  lokale Datumsgrenzenprojektion vor dem Fix. Sie decken beide Hemisphären,
  Grenzübertritt, unbrauchbare Schritte, Polpause, Alt-Helfer und Trail-Limit
  ab. `test:trail-projection` und `test:step-boundaries` prüfen DE/EN mit
  simulierten Daten, einschließlich Pause und Wiederherstellung durch einen
  neuen Fix. `npm run verify` (117 Shared-Tests), beide Builds und relevante
  Entfernungs-, Peilungs-, Ziel-, Sensor-, Genauigkeits- und Kartenregressionen
  sind grün; die drei Store-Hinweise und die App-Bundlewarnung bleiben. Keine
  Aussage über echte Schrittzähler, Magnetkompass, GPS oder praktische Eignung
  der Schwellen auf einem Android-Gerät.

## Fortschritt: lückenbewusste Schrittschätzung

- Nachgestellt: Erkannte Schritte zwischen letztem GPS-Fix und Ablauf der
  achtsekündigen Frist wurden bisher verworfen. Bei anschließendem Übergang zur
  Schrittschätzung fehlte diese Bewegung. Nun werden die erkannten Schritte ab
  dem Fix intern mitgeführt; solange der Fix frisch ist, bleibt er selbst die
  angezeigte Position. Erst bei einem weiteren Schritt nach Ablauf der Frist
  wird die Schätzung angezeigt. Ein neuer geeigneter Fix setzt sie zurück.
- Wird ein Schritt ohne aktuellen Kompasskurs erkannt, wird die Schätzung bis
  zu einer neuen geeigneten Standortmessung verworfen. Das gilt auch bei einem
  Zählerrücksprung, ungültigem oder zu großem Sprung (>20 Schritte) und bei
  geometrisch gesperrten Schritten. Eine bereits angezeigte Schätzung wird dann
  entfernt, nicht mit weiteren Schritten unvollständig fortgesetzt. Der DE/EN-
  Hinweis ohne Position erklärt insbesondere den Fall fehlender Kompassrichtung.
- Sensor-Callbacks werden einzeln verarbeitet, bevor React ihre Anzeige bündelt;
  so kann ein Schritt ohne Kurs zwischen zwei schnell aufeinanderfolgenden
  Ereignissen nicht durch einen späteren Kurs verdeckt werden. Eine verspätete
  GPS-Messung, deren Zeitstempel nicht nach einem bereits erkannten Schritt
  liegt, darf ebenfalls keine neue Schätzung als Basis eröffnen. Sie kann unter
  der bestehenden Frischepolitik trotzdem vorübergehend als GPS-Fix angezeigt
  werden; für die spätere Schätzung ist ein neuer geeigneter Fix nötig.
- Shared-Tests prüfen frisch mitgeführte Schritte und ungültige Zählerdeltas.
  `test:step-integrity` reproduzierte die ausgelassenen Schritte und die
  Kurslücke vor dem Fix; er prüft DE/EN, den Übergang nach Fix-Ablauf, sofortige
  Invalidierung, mehrere Ereignisse im selben React-Batch, verspäteten Fix und
  Wiederherstellung. Grenz-, Sensor-, Approximate-Location-, Ziel-, Näherungs-,
  Karten- und Reset-Browserregressionen, `npm run verify` (117 Shared-Tests)
  und beide Builds sind grün. Die drei Store-Hinweise und die App-Bundlewarnung
  bleiben.
- Die Logik erkennt nur tatsächlich vom Beschleunigungssensor gemeldete und als
  Schritt klassifizierte Ereignisse. Nicht erkannte Schritte, Fehlalarme,
  Bewegung vor aktiver Sensoraufnahme, Telefonbewegungen, unkalibrierter
  Kompass und Uhränderungen können weiterhin zu falschen oder fehlenden
  Schätzungen führen. Ein Schrittmodell ist keine Navigation, keine verlässliche
  Fehlermarge und kein Ersatz für GPS; Android-/Hardwaretests stehen aus.

## Fortschritt: Unterbrechungen bei Spuraufnahmen

- Reproduziert: Aufzeichnungen vor und nach einer Pause wurden als eine einzige
  Linie verbunden; auch die angezeigte Länge zählte die Luftlinie über die
  nicht aufgezeichnete Lücke. Punkte erhalten nun optional ein Segmentmerkmal.
  Karte und Spur-Skizze zeichnen getrennte Abschnitte; einzeln stehende Punkte
  bleiben als Punkte sichtbar. Die Zahl summiert nur die geraden Abstände
  innerhalb der Abschnitte und wird als solche bezeichnet, nicht als
  zurückgelegter Weg. Die damalige Begrenzung konnte noch alte Punkte
  entfernen; das spätere Kapazitätspaket ersetzt diese automatische Kürzung.
- Eine neue Aufnahme beginnt mit dem aktuellen geeigneten Fix, sofern einer
  verfügbar ist. Aufnahme-Neustart, erkannter Standortfehler, Hintergrund/
  Vordergrund, Retry, nicht nutzbarer Fix sowie eine Messlücke von über acht
  Sekunden beginnen beim nächsten geeigneten Fix einen neuen Abschnitt.
  Zulässige Standort-Callbacks werden einzeln berücksichtigt, sodass kurz
  aufeinanderfolgende unbrauchbare und brauchbare Messungen auch bei React-
  Batching nicht still verbunden werden. Gewöhnliche kontinuierliche Fixes
  führen nicht durch Anker-Neurenders zu unnötigen Neustarts.
- Lokale Hydration, JSON-Backup und Rohdaten-Recovery erhalten die Markierung;
  ungültige Typen werden abgewiesen statt als Wahrheit interpretiert. Alte
  Aufzeichnungen ohne Segmentmerkmal bleiben lesbar, ihre historischen Lücken
  lassen sich jedoch nicht zuverlässig rekonstruieren. Ältere App-Versionen
  kennen das Merkmal nicht und können es beim Import verwerfen oder Abschnitte
  verbinden. Der DE/EN-Hinweis nennt diese Grenzen und die fehlende Weggarantie.
- Shared-Tests prüfen Längen, Abschnittsgrenzen, Jitter, Vereinfachung und
  Backup-/Recovery-Roundtrip. `test:trail-gaps` prüft DE/EN mit simuliertem
  Pro-Schlüssel, GPS-Callbacks, Neustart, Standortfehler, fehlender Genauigkeit,
  Hintergrundwechsel, Reload, Darstellung und Länge. `npm run verify` (119
  Shared-Tests), beide Builds sowie Ziel-, Karten-, Speicher-, Backup- und
  Sensorregressionen sind grün. Ein paralleler Lauf der älteren
  `test:trail-projection`-Regression hing; nach Beenden des isolierten
  Testprozesses bestand der einzelne Lauf. Drei bekannte Store-Hinweise und die
  App-Bundlegrößenwarnung bleiben. Nicht erkannte Ausfälle, fehlerhafte GPS-
  Werte und Bewegungen zwischen Messungen können weiter falsche Linien ergeben;
  echte Android-Sensor-/Lebenszyklustests stehen aus.

## Fortschritt: Spurkapazität ohne stilles Kürzen

- Reproduziert: Bei der nächsten Aufnahme nach 500 Punkten vereinfachte und
  beschnitt die App die bestehende Spur automatisch. Das traf auch ältere oder
  importierte Aufzeichnungen mit mehr als 500 Punkten und konnte große Teile
  ihrer Historie ohne Zustimmung entfernen. Automatische Vereinfachung und
  Abschneiden beim Aufzeichnen sind entfernt; vorhandene Punkte und markierte
  Grenzen bleiben unverändert. Bereits früher entfernte Punkte lassen sich
  hierdurch nicht wiederherstellen.
- Für die Aufzeichnung gilt weiter ein Limit von 500 Punkten je Anker. Sobald
  es erreicht ist, stoppt die Aufnahme, der Startknopf ist deaktiviert und ein
  DE/EN-Hinweis erklärt, dass weitere Punkte nicht aufgezeichnet werden und für
  eine neue Spur ein neuer Anker nötig ist. Auch bereits größere ältere oder
  importierte Spuren werden nicht angetastet. Schnell gebündelte Standort-
  Ereignisse können das Limit nicht überschreiben. Das ist ein bewusstes
  Abwägung zwischen Verfügbarkeit und Datenerhalt: Es gibt keine automatische
  Fortsetzung, keinen automatischen Spurwechsel und keine Löschaktion.
- Sehr große bestehende Spuren können WebViews durch tausende SVG-Elemente oder
  Argumente überlasten. Bei mehr als 1.000 Punkten verzichtet die Oberfläche
  deshalb mit Hinweis auf Skizze, Kartenlinie und Längenberechnung; sie zeigt
  keinen erfundenen Nullwert. Die Rohdaten bleiben im Speicher und im Export;
  die separate 25-MiB-/50.000-Punkte-Importgrenze und andere Backup-Grenzen
  gelten weiterhin. Die Zeichnungsgrenze ist eine Schutzheuristik, keine
  Leistungsmessung auf allen Geräten.
- Shared-Tests zeigen den früheren Datenverlust rot und prüfen Grenzwerte,
  große Altbestände und den Erhalt von Segmentmarkierungen. `test:trail-capacity`
  prüft DE/EN Start, Aufnahmestopp, gebündelte Fixes, Reload, Altbestände und
  Zeichnungswarnung; ein zusätzlicher isolierter Fall verwendet 50.000
  synthetische Punkte. `npm run verify` (120 Shared-Tests), beide Builds sowie
  relevante Spur-, Karten-, Sensor-, Ziel-, Speicher- und Backupregressionen
  sind grün. Drei bekannte Store-Hinweise und die Bundlegrößenwarnung bleiben.
  Keine Messung von WebView-Speicherverbrauch, Quota oder realer GPS-Aufnahme
  auf Android; ältere App-Versionen können weiterhin automatisch kürzen.

## Fortschritt: Backup-Anker als unabhängige Kopien

- Bisher übersprang der Import IDs, die bereits vorhanden waren, auch wenn die
  Sicherung andere Notizen oder Spuren enthielt. Die Vorschau erklärt weiterhin
  das Standardverhalten: bestehende Anker bleiben unverändert. Optional lassen
  sich vorhandene IDs als zusätzliche unabhängige Kopien importieren, auch bei
  einem Identitätskonflikt. Neue IDs bleiben unverändert; beim wiederholten
  Opt-in-Import entstehen erneut Kopien, kein Abgleich oder Update. Es findet
  kein Inhaltsvergleich oder Zusammenführen einzelner Felder statt.
- Für Kopien werden neue IDs vergeben, wobei sowohl vorhandene als auch alle
  eingehenden IDs reserviert sind. Bei wiederholter ID-Kollision schlägt die
  Planung vollständig fehl. Der Reducer lehnt nachträgliche ID-Kollisionen
  vorsorglich ab; da React-Aktionen asynchron verarbeitet werden, sind die
  angezeigten Zahlen ausdrücklich angefragt und keine Transaktionsbestätigung.
  Die Ankerliste muss geprüft werden. Ein Mehrtab-Rohvergleich ist weiterhin
  nicht atomar; Speicherkonflikte und Quota bleiben separat sichtbar.
- Die Vorschau nennt weiterhin den Umfang: Einstellungen und Lizenz werden
  nicht wiederhergestellt; native Mediendateien fehlen und Referenzen werden
  entfernt. Import plant keine Erinnerungen; der gespeicherte Erinnerungszustand
  wird zurückgesetzt. Auch eine Kopie ist kein tatsächlicher neuer Systemalarm.
  Datensicherung bleibt lokal und unverändert an bestehende Parsergrenzen gebunden.
- `test:backup-copies` prüft DE/EN-Opt-in, Abbruch und erneute Auswahl,
  unverändertes Original, neue ID, Notiz, Spur und Reload, wiederholte Importe,
  Identitätskonflikte, erschöpfte ID-Vergabe, Recovery und simulierte Quota mit
  anschließendem Speicherversuch. `npm run verify` (121 Shared-Tests), beide
  Builds und bestehende Browserregressionen für Import/Export, Onboarding,
  Mehrtab, Sicherheit, Dialoge und Teilen sind grün. Mehrtab- und Quota-Tests
  simulieren Browser-Speicher; tatsächliche Gleichzeitigkeit, Android-WebView,
  Dateisystemmedien und Benachrichtigungen sind damit nicht nachgewiesen.
  Drei bekannte Store-Hinweise und die App-Bundlegrößenwarnung bleiben.

## Fortschritt: Import und lokale Medien-Identitäten

- Reproduziert: Der Backup-Parser akzeptierte zwei übernommene Fotos bzw.
  Sprachaufnahmen mit derselben ID innerhalb eines Ankers. Die lokale
  Hydratisierung verlangt dort eindeutige IDs; ein solcher Import konnte daher
  zunächst gespeichert werden und beim nächsten Start die gesamte Ankerliste
  als beschädigt blockieren. Die Rohdaten bleiben durch den bestehenden
  Speicherschutz erhalten, aber nicht direkt zugänglich.
- Der Parser lehnt doppelte IDs innerhalb der jeweils übernommenen Foto- oder
  Audioliste eines Ankers nun vor der Vorschau und vor jeder Änderung ab. Das
  gilt gleichermaßen für normale Backups und Roh-Recovery sowie die Export-
  Vorprüfung. Foto- und Audio-IDs sowie unterschiedliche Anker haben getrennte
  Identitätsräume. Nicht übernommene native Dateiverweise zählen nicht als
  gespeicherte Einträge und erzeugen deshalb keinen künstlichen Konflikt.
- Der Shared-Negativtest und ein Browserfall waren vor der Korrektur rot. Neue
  Tests prüfen Ablehnung ganzer Dateien, Recovery, getrennte Identitätsräume,
  ausgesparte native Dateien und die Kompatibilität repräsentativer Parser-
  Ergebnisse mit der lokalen Speicherprüfung. Browserfälle prüfen in DE/EN
  unveränderte lokale Daten nach Ablehnung sowie einen gültigen Import und beide
  sichtbaren Anker nach Reload. `npm run verify` (122 Shared-Tests), beide
  Builds und relevante Import-, Export-, Recovery-, Mehrtab- und Speicher-
  Browserregressionen sind grün. Die Browserprüfung simuliert Storage und
  Dateiauswahl, keine Android-Mediendateien oder echten Prozessabbrüche.
- Bereits zuvor gespeicherte defekte Daten werden nicht automatisch repariert:
  Rohdatensicherung und Schreibschutz bleiben bestehen, und eine betroffene
  Recovery-Datei wird abgewiesen. Die Tests beweisen die Kompatibilität für
  die geprüften Beispiele, nicht für alle denkbaren künftigen Schemaänderungen.
  Drei bekannte Store-Hinweise und die App-Bundlegrößenwarnung bleiben.

## Fortschritt: verspätete Fotoaktionen

- Reproduziert: Kamera- und Galerieaktionen im Ankereditor und das Parkschein-
  Foto im Timersheet warteten ohne Bindung an die noch offene Ansicht. Ein
  verspätetes Ergebnis konnte nach Schließen oder erneutem Öffnen den alten
  Anker verändern; der Timer konnte dabei sogar nachträglich Erfolg melden.
  Mehrfache Auslösung während einer Anfrage war ebenfalls möglich.
- Beide Ansichten binden Fotoanfragen an ihre aktuelle Öffnung und Anker-ID.
  Während einer Anfrage sind die Fotoauslöser der Ansicht gesperrt. Schließen,
  Ankerwechsel und Unmount verwerfen verspätete Ergebnisse; ein altes Ergebnis
  hebt auch den Zustand einer neu gestarteten Anfrage nicht auf. Der Hinweis in
  DE/EN erklärt die mögliche verbleibende native oder externe Kopie. Die Timer-
  Meldung behauptet keine garantierte dauerhafte Speicherung mehr.
- Wenn die native Kamera erst nach dem Schließen zurückkehrt, wird keine neue
  App-Dateispeicherung begonnen. Eine bereits laufende native Dateispeicherung
  kann jedoch trotzdem fertig werden und eine unreferenzierte Datei hinterlassen;
  externe Kopien und die System-Kamera werden nicht kontrolliert. Browser-
  Videospuren werden beim Abbruch gestoppt, auch wenn eine Berechtigungsanfrage
  erst danach zurückkehrt. Eine abgebrochene Browser-Galerieauswahl meldet keinen
  Kamerafehler; Unterstützung des `cancel`-Ereignisses hängt vom Browser ab.
- Vor dem Fix war `test:photo-lifecycle` rot. Die neuen DE/EN-Browserprüfungen
  simulieren verzögerte Kamera, erneutes Öffnen mit neuer Anfrage, native
  Dateischreibung vor und nach Abbruch, Timererfolg, verzögerte Videoerlaubnis,
  aktive Videospur sowie abgebrochene, verspätete und gültige Galerieauswahl.
  `npm run verify` (122 Shared-Tests), beide Builds und bestehende Medien-,
  Timer-, Lösch-, Dialog-, Android-Back-, Speicher- und Backupregressionen sind
  grün. Getestet sind künstliche Browser- und Capacitor-Brücken, kein echtes
  Android-Kamera- oder Dateisystemverhalten. Systemdialoge können hängenbleiben;
  eine ausstehende Browser-Video-Wiedergabe-Promise kann trotz gestoppter Spur
  bestehen bleiben. Drei Store-Hinweise und die Bundlegrößenwarnung bleiben.

## Fortschritt: lokale Mediendarstellung und Sprachnotizen

- Reproduziert: Foto- und Sprachverweise aus `Filesystem.getUri` wurden direkt
  als `file://` an HTML/Audio weitergereicht. Die Android-Capacitor-Brücke
  bietet dafür `convertFileSrc` und einen lokalen WebView-Dateipfad; der
  bisherige Code nutzte diese Umwandlung nicht. Editor, Timer und beide
  Suchansichten verwenden nun dieselbe Umwandlung für native Dateien. Die
  gespeicherten Originalverweise werden dabei nicht verändert.
- Inline-Bild-/Audiodaten bleiben möglich. Andere gespeicherte URL-Arten werden
  nicht direkt geladen; konvertierte Dateien müssen auf denselben Ursprung und
  den Capacitor-Dateipfad zeigen. Fehlende oder nicht darstellbare Fotos und
  gescheiterte Audio-Wiedergabe werden in DE/EN sichtbar gemacht, ohne Medien
  automatisch zu löschen. Dateien im Browser, die nur als native Referenz
  vorliegen, bleiben unverfügbar. Diese Auswahlprüfung ist kein Beweis, dass
  eine Datei existiert, sicher decodiert werden kann oder ein Android-WebView
  den lokalen Inhalt tatsächlich ausliefert.
- In der Pro-Mehrfachansicht fehlte bisher die Möglichkeit, vorhandene
  Sprachnotizen in der Rückführung abzuspielen; sie ist jetzt auch ohne Foto
  verfügbar. Beim Schließen des Editors, Verlassen der Medienansicht oder
  Wechsel des Ziels wird die laufende Wiedergabe gestoppt. Wiedergabefehler
  setzen den Status zurück; verspätete Fehler gestoppter Clips sind inert.
- Der neue Browsertest war vor der Änderung rot und prüft DE/EN, Free/Pro,
  Inline-Foto, synthetische konvertierte Pfade, fehlende Dateien, blockierte
  externe Quellen, Wiedergabefehler, Stoppen und unveränderte Referenzen. Ein
  Test ohne Fotos prüft die Pro-Sprachnotiz. `test:media-source` prüft erlaubte
  und abgewiesene Quellen sowie ungültige Konvertergebnisse und ist Teil von
  `npm run verify` (122 Shared-Tests). Beide Builds und relevante Medien-,
  Foto-, Rückführungs-, Timer-, Backup-, Speicher- und Dialogregressionen sind
  grün. Ein Browserlauf hing beim Erstellen einer neuen Seite und wurde nach
  Timeout isoliert erfolgreich wiederholt. Drei Store-Hinweise und die App-
  Bundlegrößenwarnung bleiben.
- Die Tests nutzen einen simulierten Capacitor-Konverter, künstliche lokale
  Bildantworten und Audio-Objekte. Kein echtes Android-Dateisystem, WebView-
  CSP-Verhalten, Codec, Lautsprecher oder tatsächliche Medienwiedergabe ist
  nachgewiesen. Native Dateien fehlen weiterhin im portablen Backup und werden
  beim Entfernen/Reset nicht automatisch gelöscht; ältere Dateien mit anderen
  URL-Schemata können vorübergehend als nicht verfügbar erscheinen.

## Fortschritt: keine erfundene Foto-Aufnahmerichtung

- Reproduziert: Der zum Zeitpunkt des Knopfdrucks verfügbare Kompasswert wurde
  nach einem asynchronen Kamera- oder Galerie-Dialog als Richtung des Fotos
  gespeichert. Beim Auswählen eines älteren Galerie-Fotos hat dieser Wert keinen
  Bezug zur Aufnahme; auch bei der Kamera kann die Ausrichtung inzwischen eine
  andere sein. Der Browserfall speicherte bei simuliertem Kurs 270° genau diesen
  unbelegten Wert. Früher konnte eine einfache Suchansicht daraus eine konkrete
  Drehanweisung oder die Behauptung „du schaust hin“ ableiten.
- Neue Kamera-, Galerie- und Parkschein-Fotos erhalten keinen solchen Wert mehr.
  In Free- und Pro-Rückführung steht beim Foto in DE/EN, dass die
  Aufnahmerichtung nicht verlässlich bekannt ist; es gibt keine daraus
  abgeleitete Drehanweisung. Das Referenzfoto selbst bleibt als visueller
  Anhaltspunkt verfügbar. Der bisher exportierte Helper `photoHeadingHint` ist
  aus Kompatibilitätsgründen als veraltet erhalten, liefert aber ausnahmslos
  `null`, damit andere Aufrufer keine unbelegten Anweisungen erzeugen.
- Bereits gespeicherte und importierte `heading`-Werte bleiben unverändert in
  Daten und Backups; sie werden in dieser Fassung nicht für Foto-Anweisungen
  verwendet. `takenAt` kann bei alten wie neuen Einträgen der Zeitpunkt des
  Anhängens statt der Belichtung sein. Ältere App-Versionen können alte
  Richtungswerte weiterhin irreführend interpretieren. Eine verlässlich
  synchronisierte Kamera-/Kompassrichtung wurde nicht implementiert.
- DE/EN-Storetexte nennen visuellen Fotoabgleich ohne verlässliche Richtung;
  das ältere Store-Dokument ist als historischer Entwurf gekennzeichnet.
  Kamera-, Galerie- und Medien-Browserfälle waren vor der Änderung rot; nun
  prüfen sie simulierten frischen Kompass, Kamera, Galerie, Timer, Free/Pro,
  Altwerte und unveränderte gespeicherte Medien. Shared-Tests prüfen fail-closed
  Helper, Backup-/Recovery-Erhalt und DE/EN-Texte. `npm run verify` (124 Shared-
  Tests), beide Builds und relevante Medien-, Such-, Peilungs-, Backup- und
  Sicherheitsregressionen sind grün. Drei Store-Hinweise und die App-
  Bundlegrößenwarnung bleiben. Keine Tests mit echten Android-Kameras, Sensoren
  oder gespeicherten Nutzerfotos; die App bleibt eine unverbindliche Hilfe.

## Fortschritt: lokale Medien-IDs und Speicherfehler

- Reproduziert: Erzeugte die lokale ID-Quelle eine Kennung erneut, konnten beim
  Hinzufügen eines Fotos oder einer Sprachnotiz zwei Medien desselben Typs mit
  gleicher ID am Anker entstehen. Die strengere lokale Hydratisierung würde nach
  einem Neustart den gesamten Ankerbestand als ungültig sperren. Der neue
  Browsertest mit absichtlich defekter Zufallsquelle war vor dem Fix rot.
- Neue Medien-IDs werden jetzt gegen vorhandene und bereits für diese Sitzung
  vergebene Kennungen geprüft. Die Sitzungsreservierung schützt auch Aktionen,
  die React noch nicht reduziert hat; der Reducer lehnt eine verbleibende
  Kollision nochmals ab. Nach höchstens 32 erfolglosen Versuchen oder Fehlern
  der Zufallsquelle wird kein Medienverweis hinzugefügt und eine DE/EN-Warnung
  erscheint. Reservierte IDs werden während derselben Sitzung nicht wieder-
  verwendet; die zugehörige kleine Menge wächst mit der Zahl der angeforderten
  Medien. Bestehende Daten werden nicht umbenannt oder automatisch repariert.
- Editor und Parkschein-Foto verwenden denselben Schutz. Eine native Datei kann
  bei Ablehnung bereits geschrieben worden sein und ohne Verweis bleiben; die
  Warnung sagt das. Die Meldung zur Sprachnotiz bestätigt nur eine angefragte
  Übernahme und empfiehlt die Prüfung des Ankers, nicht dauerhafte Speicherung.
  Ein Reducer kann eine später eintretende Kollision oder Löschung noch ablehnen;
  die positive Rückgabe ist keine asynchrone Transaktionsbestätigung.
- Unit-Tests prüfen Alt- und reservierte Kennungen, erneute Versuche und
  begrenztes Scheitern. Browserfälle prüfen DE/EN für Foto, Stimme, Parkschein,
  ID-Kollision, anschließenden Erfolg, Reload und simulierte Quota inklusive
  erfolgreichem Retry. `npm run verify` (124 Shared-Tests, zusätzliche
  Medien-ID-Unit-Tests), beide Builds und relevante Medien-, Foto-, Backup-,
  Import-, Mehrtab-, Timer- und Sicherheitsregressionen sind grün. Native
  Dateisysteme und echte Speicherkapazität sind dabei nicht getestet. Die
  ID-Prüfung betrifft Medien, nicht die Erzeugung neuer Anker; deren mögliche
  Kollision ist separat zu prüfen. Drei bekannte Store-Hinweise und die
  App-Bundlegrößenwarnung bleiben.

## Definition of Done je Arbeitspaket

1. Fehler unter konkreten Bedingungen nachstellen oder eine belegte Lücke markieren;
   betroffene Plattformen und Nutzerauswirkung nennen.
2. Kleinstmögliche Lösung mit DE/EN und unveränderten Offline-/Datenschutzgrenzen;
   keine geänderten Wallets, Preise oder Rechtsbehauptungen ohne Entscheidung.
3. Positive und negative Regressionstests, `npm run verify`, bei UI-Änderungen
   relevante Browserflows/Walkthrough. Android-/Hardwareannahmen bleiben bis zum
   realen Gerätetest offen.
4. Ergebnis und verbleibende Grenzen in diesem Dokument nachführen; Releases,
   Secrets, externe Dienste und produktive Daten nicht ungefragt verändern.

## Recherchequellen und Einordnung

- [Android `Location`: Genauigkeitsradius und Zeitstempel](https://developer.android.com/reference/android/location/Location): Genauigkeit ist ein geschätzter horizontaler Radius, kein Garant; Systemzeit ist nicht monoton.
- [Android `LocationManager`: Alter gespeicherter Positionen](https://developer.android.com/reference/android/location/LocationManager#getLastKnownLocation(java.lang.String)): gecachte Positionen können alt sein und müssen geprüft werden.
- [W3C APG: modale Dialoge](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/): unter einem aktiven Dialog liegende Inhalte sollen inert sein; Tab und Escape gehören zum aktiven Dialog.
- [OWASP MASVS Storage](https://mas.owasp.org/MASVS/controls/MASVS-STORAGE-1/): sensible lokale Daten und ihr Speicherort müssen bewusst geschützt und auf dem Zielgerät geprüft werden. Die Referenz schreibt für wAI keine konkrete Architektur vor.

## Nicht jetzt

Kein Live-Tracking, Cloud-Sync, Analytics, Abo, neue Zahlungsmethode oder
Hintergrundstandort. Eine Funktion wird nur ergänzt, wenn sie zum Offline-/lokal-
Versprechen passt und einen durch Tests oder reale Nutzung belegten Bedarf löst.


## Fortschritt: Anker-ID-Kollisionen (Teilpaket)

- Reproduziert: Eine konstant kollidierende Zufallsquelle ließ einen neuen
  Anker mit der ID eines bestehenden Ankers zu. Ein Share mit identischer ID,
  gleichen Koordinaten und gleichem Zeitpunkt, aber anderem Namen konnte
  ebenfalls doppelte IDs erzeugen.
- Lokale Erstellung reserviert jetzt eine gegen gespeicherte und in dieser
  Sitzung bereits angeforderte IDs geprüfte ID mit höchstens 32 Versuchen;
  Misserfolg zeigt eine DE/EN-Warnung statt des Pro-Angebots. Imports
  reservieren IDs ebenfalls vor dem Dispatch; der Reducer prüft Kollisionen
  und doppelte Import-IDs erneut. Share-Import lehnt vorhandene IDs auch bei
  identischen Koordinaten/Zeit ab. Reservierungen bleiben bis Sitzungsende
  bestehen; daher können nach Löschen Wiederverwendungen vorübergehend
  abgelehnt werden. Das ist bewusst konservativ.
- `test:anchor-ids` prüft DE/EN mit synthetischer Zufallsquelle und simulierter
  Standort-Bridge: vollständige Kollision, begrenzte Versuche, erneuter
  erfolgreicher Versuch und kollidierender Share; bestehende Daten bleiben
  unverändert. `verify`, beide Web-Builds und Share-, Backup-Kopier-, Import-,
  Mehrtab- und Browser-Sicherheitsregressionen bestanden.
- Damals offene Grenzen zu Share-ID-Vergabe und gleichzeitigen Anfragen sind
  im folgenden Paket teilweise bearbeitet. Reducer-Prüfung ist kein
  Persistenznachweis; lokaler Mehrtabzugriff bleibt nicht atomar. Kein
  Android-Gerätetest.


## Fortschritt: Share-ID-Vergabe und Warteschlangen-Limit

- Reproduziert: gültige Share-Codes mit kollidierender ID wurden als ungültig
  gemeldet, bei einer werfenden Zufallsquelle konnte die Verarbeitung
  abstürzen. Zwei synchrone Ankeranfragen konnten vor dem nächsten Render beide
  das Free-Limit passieren.
- Share-Code-Parsing erzeugt keine IDs mehr; der Store vergibt und reserviert
  sie bounded gegen aktuelle und bereits angefragte IDs. Erschöpfung oder
  Fehler der Zufallsquelle zeigt eine eigene DE/EN-Meldung; Link bzw.
  Eingabe bleiben zum erneuten Versuch erhalten. Eine angefragte Übernahme
  bedeutet nicht, dass ein Duplikat neu angelegt oder dauerhaft gespeichert
  wurde.
- Der Store berücksichtigt angefragte, noch nicht reduzierte Ankeranlagen und
  Importe bei der Limitprüfung und bestätigt abgearbeitete Anfragen im
  Sitzungszustand. Der Reducer prüft das Limit zusätzlich gegen seinen
  tatsächlichen Stand. Import ist weiterhin auch oberhalb des Free-Limits
  erlaubt; eine spätere Neuanlage wird dann gesperrt.
- `test:share-ids` prüft beide Eingabepfade, DE/EN, dauerhafte Kollision,
  werfende Zufallsquelle und erfolgreichen Retry. `test:anchor-queue` ruft
  den echten React-Store synchron in einem Task auf und prüft Anlage/Anlage,
  Import/Anlage, Share/Anlage, deduplizierten Import, reservierte IDs in
  beiden Reihenfolgen und vorgezogene Reaktivierung eines Archivankers.
  Tests verwenden simulierte Bridge und Zufallsquelle. `verify`, beide
  Web-Builds und die zugehörigen Share-/Backup-/Speicher-Browserprüfungen
  bestanden.
- Damals offene UI-Rückmeldung nach später Reducer-Ablehnung: siehe folgendes
  Paket. Verschiedene React-Prioritäten, weitere Aktionskombinationen,
  konkurrierende Tabs und Prozessabbrüche sind nicht umfassend getestet; die
  Projektion ersetzt keine atomare Persistenz. In React-StrictMode können
  fehlgeschlagene Link-Intakes mehrfach gemeldet werden. Kein Android-Gerätetest.


## Fortschritt: bestätigte Ankeranlage im Sitzungszustand

- Reproduziert: Eine angefragte Anlage konnte nach dem Reaktivieren eines
  Archivankers am tatsächlichen Free-Limit im Reducer scheitern; dennoch
  erschien eine optimistische Rückmeldung samt Rückgängig-Aktion.
- Der Store meldet für jede angefragte Anlage ein separates Reducer-Ergebnis.
  Die Oberfläche öffnet den Editor und zeigt die Rückgängig-Aktion erst, wenn
  der Anker tatsächlich im gerenderten Sitzungszustand vorhanden ist. Eine
  Ablehnung ist in DE/EN sichtbar. Verarbeitete Ergebnisse werden quittiert;
  ein Reset verwirft die ältere UI-Antwort, ein Tabwechsel wird nicht durch
  einen verspäteten Editor unterbrochen. Mehrere erfolgreiche Anfragen haben
  getrennte Rückgängig-Aktionen. Die Meldung bestätigt ausdrücklich nur die
  Sitzung, keine dauerhafte Speicherung.
- `test:anchor-commit-ui` prüft in DE/EN mit dem realen Store und AppShell
  sowie simulierter Standort-Bridge: spätere Ablehnung, Erfolg und Undo,
  Reset, Tabwechsel, zwei Anfragen und Speicher-Quota mit Retry.
  Anker-/Share-/Backup-/Speicher-, Timer-Lösch-, Reset- und Android-Back-
  Browserregressionen bestanden sequentiell.
- Grenzen: Speicherfehler und Mehrtabkonflikte werden separat gemeldet; die
  erfolgreiche Sitzungsübernahme ist kein Beweis für einen dauerhaften Write.
  React-Prioritäten/Rebase wurden nachfolgend exemplarisch geprüft; weitere
  Aktionsfolgen und echter Android-Lebenszyklus sind weiterhin offen. Ein anderer künftiger Aufrufer
  von `setAnchor` muss sein Reducer-Ergebnis ebenfalls quittieren, sonst
  verbleibt es im flüchtigen Ergebniszustand.


## Fortschritt: React-Prioritäten und ausstehende Ankeraktionen

- Mit künstlichen React-Transitions reproduziert: Ein jüngerer Commit konnte
  eine ältere, noch ausstehende Import-Projektion durch eine pauschale
  Sequenzmarke vergessen. Eine ausstehende Reaktivierung wurde bei der
  Ankeranlage nicht gezählt. Außerdem konnte die Größenaktualisierung des
  Speichers bei wiederholtem Rebase eine Update-Schleife auslösen.
- Ankeraktionen werden einzeln statt über eine globale Höchstnummer
  bestätigt. Die Projektion zählt ausstehende Reaktivierungen; eine noch
  nicht bestätigte Archivierung macht dagegen vorsichtshalber keinen Platz
  frei. Der Referenzstand für langlebige Store-Callbacks wird erst beim
  Commit aktualisiert, nicht durch einen ausgesetzten Render. Die
  Speichergrößenanzeige löst nur bei tatsächlich veränderter Größe ein
  Zustandsupdate aus.
- `test:anchor-priority` prüft echte React-Transitions, absichtlich mittels
  Suspense blockierte Imports, ausstehende Archivierung/Reaktivierung und
  das Ende der Update-Schleife; der Shell-Test prüft das Limit in DE/EN.
  Verify, beide Web-Builds und die relevanten Anker-, Import-, Backup-,
  Speicher-, Timer-, Reset- und Medienregressionen bestanden. Ein erster
  Medienlauf lief beim Klick in einen Timeout; der isolierte Wiederholungslauf
  und der spätere sequenzielle Lauf bestanden. Die Tests nutzen simulierten
  Standort/Bridge und sind keine Android-Gerätetests.
- Grenzen: Die Prüfung deckt nur die getesteten Prioritätsfolgen ab, nicht
  jede mögliche React-Rebase- oder Store-Aktionskombination. Ausstehende
  Archivierung kann eine neue Anlage kurzzeitig konservativ blockieren; nach
  Commit kann sie erneut versucht werden. Eine generische `updateAnchor`-
  Änderung des Archivstatus gehört nicht zur Projektion und wird nur im
  Reducer abschließend geprüft. Speicherzugriffe bleiben nicht atomar über
  Tabs oder Prozessabbrüche hinweg; Review, Branch-CI und die unabhängigen
  Release-Gates bleiben offen.


## Fortschritt: CI-Abdeckung kritischer Regressionen

- Ausgangsbefund: `.github/workflows/ci.yml` führte nur Teilkommandos statt
  des vollständigen lokalen `verify` aus; viele Store-, Lizenz- und
  Sicherheitsregressionen sowie die interaktiven App-Tests waren dort nicht
  eingebunden.
- CI ruft nun das vollständige `npm run verify` auf und hat einen getrennten
  Browserjob für 23 explizit aufgeführte kritische Tests. Der Runner startet
  Vite auf einem freien Loopback-Port, führt Tests sequentiell mit begrenzter
  Laufzeit und ohne automatisches Retry aus und räumt danach auf. Er zeigt
  Fehler und Abbruch als Fehlschlag an. CI installiert das zu Playwright
  gehörende Chromium-Headless-Shell.
- `test:browser-suite-unit` prüft Manifest/Dateien, erfolgreiche und fehlende
  Kindprozesse, Timeout/Abbruch, Fail-fast und die CI-Verdrahtung einschließlich
  negativen Mutationen. Das vollständige Browserpaket lief lokal mit einer
  vorhandenen Chromium-Installation in ca. fünf Minuten grün; `verify`, App-
  und Landing-Builds ebenfalls. Lokaler Lauf ist kein GitHub-Actions-Nachweis.
- Grenzen: 23 ausgewählte Skripte decken nicht alle bestehenden
  Browserprüfungen, Layoutvarianten oder echte Android-Geräte ab. CI nutzt
  simulierte Daten/Bridges und ist kein Datenschutz-, Rechts- oder
  Sicherheitszertifikat. Installation und Ablauf auf GitHub-Runnern müssen
  noch durch einen tatsächlichen Branch-/PR-Lauf bestätigt werden.


## Fortschritt: unbekannte Kategorien bei lokaler Wiederherstellung

- Beim Review reproduziert: Die lokale Validierung erhält bewusst unbekannte
  Kategorien. Namen wie `__proto__` trafen aber beim Icon-Lookup geerbte
  Objekt-Eigenschaften und konnten die gesamte Ankeransicht abstürzen lassen.
  Auch gewöhnliche unbekannte Kategorien führten zu rohen Übersetzungspfaden.
- Ankerliste, Archiv und Zielauswahl zeigen jetzt in DE/EN „Unbekannte
  Kategorie“ mit einem sicheren Ersatzsymbol. Der gespeicherte Wert wird nicht
  verändert. Im Editor wird dies erklärt; nur eine bewusste Kategorieauswahl
  und das Speichern ersetzt ihn. Share-Code/Link/Datei bleiben für solche
  Anker gesperrt, da ältere Empfänger den Wert sonst still in „Sonstiges“
  umwandeln können. Der normale Backup-Export enthält den ursprünglichen Wert.
  Zur jetzt unterstützten Übernahme siehe den folgenden Fortschrittspunkt.
- `test:unknown-categories` prüft DE/EN mit synthetischer Standort-Bridge,
  Prototypnamen und künftigen Werten, Liste, Archiv, Zielauswahl, Editor,
  Reload, Share-Sperre und ausdrücklicher Umstellung. Die kritische
  Browser-CI umfasst damit 24 Skripte. Zugehörige Speicher-/Share-/UI-Tests
  bestanden. Ein anderer UI-Test lief einmal beim Klick in einen Timeout und
  bestand isoliert; das Risiko gelegentlicher Browser-Testflakiness bleibt.
- Der Draft-Stand `bd169c4` hat die GitHub-PR-CI einschließlich
  Browser-Suite, Android-Build, Layout und Trefferflächen bestanden. Der neue
  Stand braucht erneut CI und Review. Simulatorprüfungen sind kein Nachweis
  für echte Android-Geräte, Persistenz bei Prozessabbruch oder Release-Reife.


## Fortschritt: Backup-Übernahme unbekannter Kategorien

- Backup- und Rohdaten-Import akzeptieren nun Kategorie-Strings bis 10.000
  UTF-16-Codeeinheiten (auch leere und Prototypnamen) und erhalten sie
  unverändert. Fehlende/null-Werte behalten die bisherige `other`-Vorgabe;
  falsche Typen und längere Werte werden weiterhin als gesamte Datei abgelehnt.
  Lokale Hydration erlaubt größere Strings; solche Exporte warnen weiterhin.
- Das Datenmodell unterscheidet gespeicherte Strings von den bekannten
  Kategorieauswahlwerten. Beim Teilen wird zusätzlich geprüft, ob der Decoder
  die Kategorie unverändert zurückgibt. Der folgende Fortschrittspunkt
  ergänzt die Behandlung eingehender Codes.
- Die Importvorschau erklärt auf Deutsch und Englisch, dass nicht unterstützte
  Zusatzfelder fehlen und das Original aufbewahrt werden soll. Der Import
  übernimmt weiterhin nur validierte bekannte Ankerfelder; Einstellungen,
  Lizenz, native Mediendateien und Benachrichtigungsplanung bleiben außen vor.
  Ein unbekannter Kategorie-String bedeutet keine vollständige Kompatibilität
  zu anderen Versionen. Andere inkompatible Felder können die gesamte Datei
  ablehnen; ein erfolgreicher Import garantiert keine Persistenz.
- Unit-Tests decken Backup und Rohdaten, Grenzfälle und ungültige Typen ab.
  Browserfixtures prüfen DE/EN-Export in einen unabhängigen Speicher,
  Importvorschau, Reload, Share-Sperre und das Weglassen eines beispielhaften
  unbekannten Felds. Weitere Backup-, Storage- und Share-Tests sind grün;
  keine echten Android-Dateien oder -Geräte wurden getestet.


## Fortschritt: eingehende Share-Kategorien

- Reproduziert: Codes mit unbekannten Kategorien wurden beim Einlesen still
  nach `other` umgewandelt, darunter auch Prototypnamen. Der Decoder erhält
  gültige Kategorie-Strings jetzt unverändert bis 10.000 UTF-16-Codeeinheiten.
  Fehlende/null-Kategorien bleiben wie bisher `other`; falsche Typen und
  längere Strings lehnt er ab statt sie umzudeuten. Andere Daten werden
  weiterhin nach dem bestehenden WAIX1-Schema validiert und normalisiert.
- App-Import über Link und manuelle Eingabe bewahrt den Wert; Home/Editor und
  Landing-Vorschau zeigen für unbekannte Werte den sicheren DE/EN-Fallback.
  Das Weiterteilen bleibt gesperrt, weil ältere Empfänger unbekannte Werte
  normalisieren. Ältere App-Versionen und fremde Empfänger wurden nicht
  aktualisiert; frühere Datenverluste werden nicht rückgängig gemacht.
  WAIX1 ist kein vollständiges Backup: unbekannte Zusatzfelder werden nicht
  übernommen, Medien fehlen; Quelle und Inhalt bleiben ungeprüft.
- Unit- und SSR-Tests prüfen Prototypnamen, zukünftige und leere Werte,
  Grenzgrößen sowie falsche Typen. Browserfixtures prüfen DE/EN-Link- und
  manuelle Importe, Reload, Share-Sperre und Landing-Vorschau, auch mit
  Produktionsbuild. Die Landing-Browserprüfung ist nicht Teil des kritischen
  CI-Jobs; die SSR-Regression und App-Intakeprüfung sind es. `verify`, Builds
  und weitere Share-/Backup-Tests liefen lokal grün. Echte Android-Deep-Links,
  ältere Empfänger und ein Hosting-Deployment sind nicht damit nachgewiesen.

## Mergeprüfung: Screenshot-Workflow

- Nach Merge von PR #52 war die Main-CI für Verify, kritische Browserfälle,
  Android-Build und Trefferflächen grün; der Website-Build lief ohne Pages-Deploy.
  Der Screenshot-Workflow scheiterte: Seine synthetische Spur verwendete das
  alte Feld `at` und keine Genauigkeit, sodass die neue Hydrationsprüfung die
  Testanker schützend ablehnte. Es handelte sich um Testdaten, nicht um einen
  Nachweis über reale gespeicherte Anker.
- Der Generator nutzt jetzt `t` und `accuracy`, behauptet keinen angemeldeten
  OS-Timer und verwendet vorsichtigere Bildunterschriften. Fehlende Navigation
  und doppelte Ansichten gelten als Fehler; der Screenshot-Workflow prüft die
  relevanten Änderungen künftig auch im PR am tatsächlichen Test-Merge-Commit.
- Neun synthetische Screenshots wurden gegen den lokal gebauten Webstand erzeugt;
  dies ist weder ein visueller Freigabenachweis noch ein Android-Gerätetest.
  Die Bilder müssen vor einer Store-Veröffentlichung weiterhin geprüft werden.

## Mergeprüfung: Nutzer-Workflow und Berichte

- Der Main-Lauf des Nutzer-Workflows auf `7cf3f56` erreichte 39 Ansichten,
  meldete aber eine veraltete Erwartung „Kein Server“. Sein abschließender
  Bericht-Commit schlug fehl; parallel hatte der Trefferflächen-Workflow
  bereits nach `main` gepusht. Die detaillierten Fehlerlogs waren hier nicht
  abrufbar, daher ist ein Push-Rennen plausibel, aber nicht abschließend belegt.
- Die Share-Prüfung erwartet jetzt den tatsächlichen Hinweis auf
  unverschlüsselte Daten und Koordinaten. Der lokale synthetische Durchlauf
  meldet 39 Ansichten und keinen Befund; er ist kein vollständiger UX- oder
  Sicherheitstest.
- Nutzer- und Trefferflächenberichte werden bei automatischen Läufen als
  Artefakte hochgeladen und nicht automatisch nach `main` gepusht. Ein Commit
  bleibt als ausdrücklich gesetzte Option bei manueller Ausführung möglich.
  Alte Reportdateien werden vor der Messung entfernt, damit ein Abbruch keine
  veralteten Reports als neue Ergebnisse ausgibt. Der Nutzer-Workflow läuft
  künftig auch bei einschlägigen PRs. Ein CI-Unit-Test schützt diese Regeln.

## Fortschritt: Herkunftsangaben bei Näherung

- Reproduziert: Lokale Hydration bewahrt aus Kompatibilitätsgründen auch fehlende
  oder unbekannte Quelltexte. Bei einer kleinen gespeicherten Genauigkeitszahl
  wurden diese Anker bisher trotzdem wie eine geeignete Messung behandelt und
  konnten eine Ankunftsanzeige samt Näherungsfeedback auslösen.
- Näherungssignale und Ankunftsanzeige verlangen nun eine geeignete gemeldete
  Quellenkombination: `device` auf beiden Seiten; zwei Demo-Punkte sind nur
  miteinander zulässig. Historische `gps`-Angaben belegen die Berechtigungsart
  nicht: Eine frühere Version markierte native Fixes pauschal als GPS. Auch
  `network` wird vorsorglich ausgeschlossen, da die Herkunftssemantik älterer
  Daten nicht hinreichend belegt ist. Grobe Berechtigung, Schrittschätzung sowie
  unbekannte, manuelle und `import`-Quellen pausieren ebenfalls. Die bisherige
  8-m-Genauigkeitsgrenze bleibt. Bestehende GPS-/Netzwerkanker verlieren damit
  Näherung und verlässlichen Genauigkeitsvergleich; sie bleiben unverändert und
  weiterhin als Ziel nutzbar. Ein neuer Anker am ursprünglichen Ort mit präziser
  Freigabe kann helfen, sofern auch die Genauigkeit ausreicht.
  Auch für Richtung gilt die Genauigkeit bei ungeeigneter Quellenkombination
  als unbekannt; eine mögliche Richtung bleibt mit Warnung sichtbar. DE/EN-
  Hinweise erklären die Pause und die eingeschränkte Aussage. Da auch die
  Ankunftsanzeige unabhängig vom Pro-Schalter ausgesetzt wird, erscheint der
  Hinweis nun im Free-Tarif und bei ausgeschaltetem Näherungssignal ebenfalls
  sichtbar oberhalb der Ansichten. Die gespeicherten Werte werden weder gelöscht
  noch automatisch geändert.
- Unit-Tests decken beide Seiten, Prototypnamen, fehlende/ungültige Quellen,
  Demo-/Echt-Mischung und bekannte Quellen ab. Browserfixtures prüfen DE/EN mit
  synthetischen Standort-/Haptik- und Audio-APIs, auch Reload und unveränderte
  Daten. Ein negativer Browsertest reproduzierte den zuvor fehlenden Hinweis
  im Free-Tarif; weitere DE/EN-Fälle prüfen Free, ausgeschaltetes Pro-Signal,
  Kartenansicht und das Verschwinden des Hinweises nach geeigneten Messwerten.
  Weitere DE/EN-Fälle importieren GPS- und Netzwerk-Altanker über den Backup-
  Dialog: Quelle und Genauigkeit bleiben nach Import und Reload erhalten,
  Ankunft, Ton und relevante Vibrationssignale bleiben dabei aus.
  Zugehörige Sensor-, Standort-, Backup- und Suchtests, `verify`, Webbuilds und
  die kritische synthetische Browser-Suite bestanden lokal. Die
  Quellenangabe und Genauigkeit sind nicht unabhängig überprüft (auch importierte
  Backup-Werte können `device` angeben) und bleiben Heuristiken; keine Nähe-,
  Positions- oder Richtungsgarantie, kein echter Android-Gerätetest.
