# NMG-Lernkontrolle «Schweizer Geschichte» (5./6. Klasse)

Webseite: https://joetunheim.github.io/lk-ch-geschichte/

Die Aufgaben und Lösungen stehen nur **verschlüsselt** in `data.js`
(AES-GCM, Schlüssel aus Startcode bzw. LP-Code via PBKDF2). Ohne Code ist nichts lesbar.

Ablauf für die Kinder: Startcode → Vorname, Nachname, Klasse → eine Aufgabe pro Seite
(Schrift einstellbar, «Leseschrift») → «Prüfung abgeben». Die Antworten werden laufend
im Browser gespeichert und am Schluss als Datei `LK-CH-Geschichte_<Klasse>_<Name>.txt`
heruntergeladen. Das Kind lädt sie in LearningView hoch.

Auswertung: «Für Lehrpersonen» (oder `#lp`) → LP-Code → Dateien hineinziehen.
Geschlossene Aufgaben werden automatisch gerechnet, offene bewertet die Lehrperson.

**GitHub speichert keine Antworten.** Es gibt keinen Server; nichts wird hochgeladen.

Neu bauen (Inhalte, Codes): `_bau/build.py` im lokalen Projektordner, nicht in diesem Repo.
