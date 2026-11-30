# wAI – Anleitung zur Test-App auf Android

Diese Anleitung betrifft ausschließlich die separat gebaute **wAI Test**-App
(`dev.andrexthedev.wai.test`). Sie ist keine Veröffentlichung und kein Nachweis,
dass die Verkaufs-App bereit ist. Sie hat eine eigene App-Kennung und eigene
lokale Daten. Ihre Pro-Funktionen sind zum Testen simuliert freigeschaltet;
die echte Lizenzaktivierung und das spätere Signaturverfahren sind damit **nicht**
geprüft. Keine echten Zahlungen und keine echten Lizenzschlüssel verwenden.

## 1. Installation

1. Die bereitgestellte `wai-device-test.apk` auf das Android-Telefon übertragen.
   Android 8 oder neuer ist vorgesehen. Die Datei nur aus einer vertrauenswürdigen
   Quelle öffnen und die angegebene SHA-256-Prüfsumme prüfen, soweit möglich.
2. Die APK öffnen. Android kann die Erlaubnis verlangen, für die verwendete
   Datei-App Installationen aus dieser Quelle zuzulassen. Nach der Installation
   kann diese Erlaubnis wieder ausgeschaltet werden.
3. **wAI Test** öffnen und die Einführung durchgehen. Nur ungefährliche Testdaten
   verwenden. Der Android-Testbuild hat einen Debug-Schlüssel und ist nicht zum
   Weiterverteilen oder Verkaufen gedacht.
4. Eine andere Test-APK kann einen anderen Debug-Schlüssel besitzen. Android kann
   dann ein Update ablehnen. Eine Deinstallation löscht die lokalen Daten dieser
   Test-App; vorher Bericht und benötigte Testdaten sichern. Die Test-App hat eine
   andere Kennung als die spätere App; sie beweist daher keine Update-Migration.

## 2. Testplan

- Nach der Einführung unten **Testplan** antippen. Die Testversion startet in
  Pro; im Testplan lässt sich zum Prüfen der Einschränkungen auf Free und wieder
  zurückschalten. Dabei werden keine Lizenzen gekauft oder erzeugt.
- **Automatische Kurzprüfung starten**: einfache Berechnung, Code-/Backup-Beispiele,
  Sicherheitsregeln und ein separater Speicherwert. Der Bericht enthält zusätzlich
  den groben Berechtigungs-/Sensorstatus. Ein vorhandenes Sensor-API beweist nicht,
  dass die Hardware korrekte Werte liefert.
- Je Schritt die Anweisung lesen, **Zur App wechseln**, den Schritt selbst
  durchführen und über **Testplan** zurückkehren. **Bestanden**, **Fehlgeschlagen**
  oder **Nicht möglich** wählen; ungeprüfte Schritte bleiben offen. Eine freiwillige
  Notiz muss ausdrücklich gespeichert werden. Fortschritt bleibt normalerweise
  beim Neustart erhalten; ein Speicherfehler wird angezeigt.
- Nicht im Straßenverkehr oder an gefährlichen Orten testen. GPS, Kompass, Höhe,
  Flugmodus, Kamera, Mikrofon, Benachrichtigungen, Energiesparmodus und tatsächliches
  Teilen erfordern eigene Beobachtung. `Nicht möglich` ist kein Testerfolg.
- Bei `wai://`-Links können Test-App und normale App zugleich als Empfänger
  auftreten; der veröffentlichte Web-Übergang kann ausdrücklich das normale Paket
  wählen. Solche Unterschiede notieren. Die Test-App ist kein identischer
  Produktions-Build und ersetzt keinen späteren Test des endgültig signierten APK.

## 3. Bericht übergeben

**Bericht vor dem Teilen ansehen** öffnet die erzeugten Daten. Anschließend
**Bericht teilen** wählen oder **Bericht als Datei speichern**; die Android-
Freigabe bzw. der Speicherort hängen vom Gerät ab. Die JSON-Datei oder den Text
hier in die Unterhaltung hochladen bzw. einfügen. Nichts wird automatisch gesendet.

Der Bericht enthält Zeitpunkte, App-Version, Build-Commit, Android-/WebView-
Kennung, Test-Tarif, Ergebnisse, wenige Sensor-/Speicherzustände und freiwillige
Notizen. Er zeichnet nicht automatisch Koordinaten, Ankernamen, Bilder, Ton,
Lizenzschlüssel, Fehlertexte oder Stapelspuren auf. Notizen können trotzdem
persönliche Daten enthalten: vor der Übergabe prüfen. Es bleiben höchstens die
letzten 500 Ereignisse erhalten. JavaScript-Fehler und Vorder-/Hintergrundwechsel
werden grob erfasst, native Abstürze oder alle Ursachen nicht. Ein fehlender
Fehler im Bericht ist kein Beweis, dass kein Fehler aufgetreten ist.

## 4. Technische Abgrenzung

Der Workflow `device-test-apk.yml` erzeugt ausschließlich ein Debug-APK mit
Testkennung und lädt es als zeitlich begrenztes Actions-Artefakt hoch. Im Testmodus
sind Release-Varianten deaktiviert; die Veröffentlichungssperre weist die
Test-Build-Umgebungsvariable zurück. Der normale Build darf den Testtarif nicht
über gespeicherte Testwerte aktivieren. Signatur und SHA-256 des tatsächlichen APK
liegen dem Artefakt bei. Ein automatischer Browser-Test prüft diese Grenzen und
den Bericht mit simulierten Daten; ein echtes Gerät wurde dadurch nicht getestet.
