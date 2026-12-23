# 🦌 RevierCockpit – self-hosted Jagd-App für Proxmox VE

[![Proxmox VE](https://img.shields.io/badge/Proxmox-VE%208%2F9-e57000)](https://www.proxmox.com/)
[![LXC](https://img.shields.io/badge/Typ-LXC-2f6f4e)](#)
[![Lizenz](https://img.shields.io/badge/Lizenz-MIT-1f6f43)](LICENSE)
[![PWA](https://img.shields.io/badge/PWA-offline--fähig-173d2b)](#offline-karten--pwa)

Ein selbst gehostetes **Revier-Cockpit** für Jägerinnen und Jäger: Revierkarte mit
Offline-Karten, Standort- und Umkreis-Einrichtung, Jagdtagebuch, Waffenverwaltung,
Abschussdokumentation, Sichtungen, Ansitzplanung, Aufgaben und Team-Verwaltung. Als
datenschutzfreundliche, eigene Alternative zu kommerziellen Jagd-Apps wie MyHunt oder
Jagdgefährte – die Daten bleiben auf dem eigenen Proxmox-Server, die PWA läuft komplett
offline.

![RevierCockpit Vorschau](docs/preview.png)

<p align="center"><img src="docs/preview-mobile.png" alt="RevierCockpit auf dem Smartphone" width="300"></p>

## ✨ Funktionen

- **Einrichtung mit Standort & Umkreis**: Beim ersten Start Ort/PLZ suchen (Open-Meteo-
  Geocoding), Browser-Standort verwenden oder Koordinaten eingeben und den Revierradius
  festlegen. Die Karte startet direkt am Standort und zeichnet die Reviergrenze als
  48-Punkte-Umkreis ein. Radius, Standortname und Kreis lassen sich in den Einstellungen
  jederzeit anpassen.
- **Revierkarte** (Leaflet) mit OSM Standard oder OpenTopoMap, Reviergrenze zeichnen,
  Kanzeln/Sitze/Wildkameras/Fallen/Kirrungen/Futterstellen als Marker, Sichtungen und
  Strecke direkt auf der Karte verorten.
- **Entfernungsmesser auf der Karte**: 📏-Werkzeug aktivieren, Start- und Zielpunkt
  antippen (optional „Standort als Start“ per GPS) – die App zeigt Entfernung (m/km) und
  Peilung/Himmelsrichtung. Die letzte Messung lässt sich in Beobachtung, Abschuss und
  Jagdtagebuch mit einem Klick als Entfernung übernehmen und wird dort gespeichert.
- **Aktuelles Wetter & Wind**: Temperatur, Windgeschwindigkeit und Windrichtung werden
  live von Open-Meteo geladen und in der Topbar, als Karten-Badge (mit Windpfeil) und im
  Wetter-Dialog angezeigt. Neue Sichtungen/Abschüsse speichern den Wetterstand automatisch
  als Schnappschuss; das Jagdtagebuch übernimmt Temperatur/Wind beim Anlegen und per
  Knopfdruck.
- **Jagdtagebuch**: Chronologische Einträge nach Monat gruppiert mit Jagdart (Ansitz,
  Pirsch, Drückjagd, Gesellschaftsjagd, Revierarbeit), Zeitraum, Einrichtung/Ort, Jäger,
  Wetter/Temperatur/Wind (aktuelles Revierwetter per Klick übernehmen), Anblick,
  Abschuss/Strecke, Entfernung, Fotos und Notizen. Suche, Statistik, CSV-Export,
  Druckansicht und schön formatierter **PDF-Export**.
- **Waffen & Abschüsse**: Waffenverwaltung (Art, Kaliber, Optik, Seriennummer, Notizen,
  Abschusszähler). Beim Streckeneintrag werden Waffe, Kaliber, Schütze, Revierteil und
  Entfernung erfasst, dazu Wetter-Schnappschuss und Fotos; CSV- und **PDF-Streckenliste**
  (Querformat A4 mit allen Spalten) exportieren alles mit.
- **Foto-Anhänge**: Bis zu 3 Fotos pro Sichtung, Abschuss, Tagebucheintrag und
  Wildschaden-Meldung. Die Bilder werden im Browser automatisch verkleinert (JPEG, max.
  1024 px, progressiv bis unter ~420 KB), in IndexedDB gespeichert, offline angezeigt und
  über den normalen Sync mit allen Geräten geteilt (Lightbox-Galerie).
- **Jahresabschussplan & Statistiken**: Eigene Statistik-Seite mit Jagdjahr (April–März),
  Soll/Ist pro Wildart inklusive editierbarem Abschussplan, Filtern nach Jagdjahr, Waffe
  und Revierteil, monatlichem Balkendiagramm sowie Auswertungen nach Waffe, Revierteil,
  Geschlecht und erfasstem Gewicht.
- **Ansitz-Erinnerungen & Kalender**: Ansitze als `.ics` exportieren (einzeln oder alle
  kommenden) mit 30-Minuten-Kalender-Alarm (`VALARM`) für iPhone/Android/Outlook;
  zusätzlich PWA-Benachrichtigungen 30 Minuten vor Beginn, solange die App/PWA geöffnet
  ist (HTTPS vorausgesetzt).
- **GPS-Pirsch-Tracks & Wildwechsel**: 🥾-Werkzeug auf der Karte zeichnet die Pirsch per
  GPS offline auf (Punkte, Distanz, Dauer), speichert den Track als synchronisierten
  Eintrag und zeigt alle Tracks ein-/ausblendbar auf der Karte mit Detailansicht. Neuer
  Einrichtungstyp **Wildwechsel** 🐾.
- **PDF-Export**: Streckenliste (A4 quer) und Jagdtagebuch (A4 hoch) als professionell
  formatierte PDFs mit Tabellen, Kopf-/Fußzeile und Seitenzahlen – komplett clientseitig
  und auch offline verfügbar.
- **Wildschaden-Modul**: Meldungen zu Wildschaden, Fallwild, Zaunschaden & Co. mit Art,
  Status (Offen / In Bearbeitung / Erledigt), Wildart, Datum, Ort, Melder, Koordinaten,
  Beschreibung, Foto und Kommentaren; Statusfilter und Schnell-Erledigt.
- **Kommentare / Team-Notizen**: An Sichtungen, Abschüssen, Tagebucheinträgen, Ansitzen,
  Aufgaben und Wildschaden-Meldungen können alle Jäger Kommentare hinterlassen (eigenes
  synchronisiertes Element, damit Bearbeitungen sich nicht überschreiben); Gast-Konten
  lesen nur.
- **Offline-Karten**: Kartenkacheln für einen Ausschnitt und Zoombereich (bis 1.500 Kacheln
  pro Vorgang) in der **IndexedDB** des Browsers speichern – inklusive Fortschritt, Abbruch,
  Cache-Statistik und Leeren. Offline werden bereits geladene Kacheln weiter angezeigt.
- **Offline-First-Daten**: Alle Einträge werden lokal gespeichert, funktionieren ohne Netz
  und werden beim nächsten Online-Kontakt automatisch synchronisiert (Outbox, LWW-Konflikte,
  Tombstones). Getrennte Browser/Profile pro Gerät sind möglich; alles synchronisiert über
  denselben Server.
- **Sichtungen, Strecke, Ansitzplanung, Aufgaben**: Filter, Suche, Statistiken,
  Erlegungs-Export als CSV (Excel-freundlich mit Semikolon + BOM) und PDF, bevorstehende
  und vergangene Ansitze mit Überschneidungswarnung, Aufgaben mit Fälligkeit und
  Schnell-Abhaken.
- **Wetter & Mond**: Wetterdaten von Open-Meteo und lokale Mondberechnung für den
  Kartenmittelpunkt (online; offline wird der letzte Stand angezeigt).
- **Team**: Admin- und Jäger-Konten, Gast-Leserecht, Benutzerverwaltung in der UI.
- **Echte Offline-PWA**: Eigener HTTPS-Dienst im Container für Service Worker, App-
  Installation und GPS; der Service Worker cached die komplette App-Shell **inklusive aller
  gehashten JS/CSS-Assets** bereits beim ersten Besuch. App, Tagebuch, Karte, Offline-
  Kacheln, Fotos, Kommentare, GPS-Tracks, PDF-Export und Outbox funktionieren danach
  vollständig ohne Netz. Responsive Desktop- und Mobile-Ansicht (Seitenleiste bzw.
  Bottom-Navigation „Mehr“), bedienbar ab 320 px.

## 🚀 Schnellstart (Proxmox VE)

Auf dem **Proxmox-Host** als root ausführen:

```bash
bash -c "$(wget --no-cache --no-cookies -qLO - https://raw.githubusercontent.com/HatchetMan111/JagdRevierServer/main/install/reviercockpit.sh)"
```

Nicht-interaktiv mit Standardwerten:

```bash
bash -c "$(wget --no-cache --no-cookies -qLO - https://raw.githubusercontent.com/HatchetMan111/JagdRevierServer/main/install/reviercockpit.sh)" -- --non-interactive
```

Das Script legt einen unprivilegierten Debian-13-LXC (Fallback Debian 12) an, installiert
Python/Node-Abhängigkeiten, baut das React-Frontend, richtet die systemd-Services
`reviercockpit` (HTTP) und `reviercockpit-https` (HTTPS mit selbstsigniertem Zertifikat)
als Systembenutzer ein und prüft beide Health-Endpunkte sowie die Erreichbarkeit vom Host.

| Ressource | Standard |
| --- | --- |
| vCPU | 2 |
| RAM | 2048 MB |
| Swap | 1024 MB |
| Disk | 8 GB |
| Storage | automatisch: Thin-Pool (`lvmthin`/`zfspool`/`btrfs`) mit 25 % bzw. min. 5 GB Reserve + Disk; sonst `dir`/`lvm`; sonst Abbruch vor `pct create` |
| Netzwerk | DHCP über `vmbr0` (optional statisch per `--ip`/`--gateway`) |
| Port HTTP | `8801` (änderbar per `--port`) |
| Port HTTPS/PWA | `8443` (änderbar per `--https-port`, selbstsigniertes Zertifikat) |
| Container | unprivilegiert, `nesting=1,keyctl=1`, `onboot=1` |

Nach der Installation zeigt die Zusammenfassung beide URLs:
`https://<CT-IP>:8443` für die **komplette Offline-PWA** (Zertifikatswarnung einmal
akzeptieren) und `http://<CT-IP>:8801` als LAN-Zugang ohne Zertifikatswarnung. Beim ersten
Aufruf werden **Admin-Konto, Reviername, Standort/Umkreis und Passwort** festgelegt – es
gibt keine Standard-Zugangsdaten. Weitere Jäger/Guests können unter **Einstellungen →
Benutzer** angelegt werden.

### Optionen (Auswahl)

```text
--id ID             Container-ID (Default: nächste freie ID)
--storage NAME      Storage fürs rootfs (Default: automatisch, Thin-Pool bevorzugt)
--rootfs GB         Disk-Größe (Default: 8)
--cores N / --memory MB / --swap MB
--ip CIDR / --gateway GW
--port PORT         Web-Port (Default: 8801, min. 1024)
--https-port PORT   HTTPS-Port für PWA/Offline/GPS (Default: 8443, min. 1024)
--sshkey PFAD|URL   SSH-Public-Key für root im Container
--privileged        Privileged Container (nicht empfohlen)
--force             Vorhandenen CT gleichen Hostnamens löschen und neu anlegen
--non-interactive   Keine Rückfragen
```

Umgebungsvariablen: `CTID CPU RAM DISK SWAP UNPRIV BRIDGE STATIC_IP GATEWAY STORAGE
CT_PASSWORD SSHKEY PORT HTTPS_PORT TZ_NAME SOURCE_TARBALL_URL TEMPLATE_STORAGE`.

## 🔄 Betrieb

Alle Befehle laufen auf dem Proxmox-Host über denselben veröffentlichten Einzeiler:

```bash
# Status anzeigen
bash -c "$(wget --no-cache --no-cookies -qLO - https://raw.githubusercontent.com/HatchetMan111/JagdRevierServer/main/install/reviercockpit.sh)" -- --status

# Code + Frontend aktualisieren (Daten, Benutzer und Einstellungen bleiben erhalten)
bash -c "$(wget --no-cache --no-cookies -qLO - https://raw.githubusercontent.com/HatchetMan111/JagdRevierServer/main/install/reviercockpit.sh)" -- --update

# Deinstallieren (Container + Daten gehen verloren; Rückfrage)
bash -c "$(wget --no-cache --no-cookies -qLO - https://raw.githubusercontent.com/HatchetMan111/JagdRevierServer/main/install/reviercockpit.sh)" -- --uninstall
```

- **Daten**: `/var/lib/reviercockpit/reviercockpit.db` (SQLite, WAL) im Container.
- **App**: `/opt/reviercockpit` (virtuelle Python-Umgebung + gebautes Frontend).
- **Logs**: `pct exec <CTID> -- journalctl -u reviercockpit -f` bzw.
  `pct exec <CTID> -- journalctl -u reviercockpit-https -f`
- **Backup**: für ein konsistentes Backup den Container vorher stoppen oder
  `sqlite3 /var/lib/reviercockpit/reviercockpit.db ".backup ..."` nutzen und die Datei
  sichern; Proxmox-Backup des CTs (z. B. PBS) ist der einfachste Weg.

## 📴 Offline-Karten & PWA

- **HTTPS ist eingebaut**: Der Installer startet zusätzlich zu HTTP (`8801`) einen
  HTTPS-Dienst auf Port `8443` mit selbstsigniertem Zertifikat (SAN = CT-IP,
  `reviercockpit`, `localhost`). Beim ersten Aufruf von `https://<CT-IP>:8443` im Browser
  die Zertifikatswarnung einmal bestätigen (oder das Zertifikat aus
  `/etc/ssl/reviercockpit/reviercockpit.crt` in den Geräte-Truststore importieren).
  Danach stehen **Service Worker, PWA-Installation, Offline-Start und GPS** zur Verfügung.
  Cookies werden über HTTPS automatisch mit `Secure` gesetzt.
- **Echte Offline-PWA**: Der Service Worker cached beim Installieren `/index.html` und
  alle gehashten JS/CSS-Assets aus dem Build – die App startet also schon nach dem ersten
  Besuch offline. API-Aufrufe werden nie gecacht; Daten liegen in IndexedDB und werden
  beim nächsten Online-Kontakt synchronisiert.
- **LAN-HTTP (`8801`)**: Die App, IndexedDB-Daten, Offline-Karten und der Datenabgleich
  funktionieren auch ohne Zertifikatswarnung; nur Service Worker/PWA-Installation/GPS
  benötigen den Secure Context von HTTPS (oder `localhost`).
- **Offline-Karten**: Auf der Karte → Panel 🗺️ → *Offline-Karten* → Zoombereich wählen
  und *Ausschnitt speichern*. Die Kacheln landen im Browser-Cache (IndexedDB) und sind
  danach auch offline sichtbar. Das ist **pro Browser/Gerät** getrennt.
- **Offline-Daten**: Tagebucheinträge, Sichtungen, Abschüsse, Waffen, Aufgaben, Ansitze,
  Abschusspläne, Wildschäden, Kommentare, Fotos und Pirsch-Tracks werden lokal in
  IndexedDB gespeichert und beim nächsten Online-Kontakt automatisch nachsynchronisiert.
- **Tile-Quellen**: OpenStreetMap Standard und OpenTopoMap. Bitte deren Nutzungsregeln
  beachten (kein massenhaftes Scraping); für intensive Offline-Nutzung eigenen Tile-Server
  oder professionellen Anbieter konfigurieren. Karten-Daten © OpenStreetMap-Mitwirkende
  (ODbL), OpenTopoMap (CC-BY-SA). Wetterdaten: [Open-Meteo](https://open-meteo.com/).
  Ortssuche: Open-Meteo Geocoding.

## 🧪 Tests & Entwicklung

```bash
# Backend-Tests (FastAPI, SQLite, Auth, Sync, LWW, Rollen)
PYTEST_DISABLE_PLUGIN_AUTOLOAD=1 python3 -m pytest -q tests/

# Installer-Mock-Harness (pct/qm/pvesm/pveam/pvesh gemockt, echte Binaries)
bash harness/run.sh

# Frontend bauen
cd frontend && npm ci && npm run build

# UI-/PWA-/Offline-Check mit Playwright (benötigt laufenden Server)
python3 harness/ui_check.py --base-url http://127.0.0.1:8801 --out-dir harness/screenshots
```

Getestet: 20 pytest-Tests, 248 Assertions im Installer-Harness, 973 Playwright-Checks
(Layout 320–1920 px inkl. Tagebuch/Waffen/Statistik/Wildschaden/Mehr, Setup-Ortssuche +
Umkreis, CRUD, CSV/PDF/ICS, Foto-Komprimierung, Kommentare, Jahresabschussplan-Filter,
GPS-Track-Aufzeichnung, PWA-Manifest/Icons/Service Worker inkl. Asset-Precache,
Offline-Reload, Offline-PDF und Offline-Outbox-Sync). Details und Live-Test-Ergebnisse:
siehe unten.

## 📁 Projektstruktur

```text
app/                   FastAPI-Backend (Auth, Sync, SQLite, PWA-Auslieferung)
frontend/              React 18 + Vite 5 + Leaflet + idb
frontend/public/       manifest.webmanifest, sw.js, Icons
deploy/                systemd-Units (HTTP + HTTPS/PWA)
install/reviercockpit.sh   Proxmox-One-Liner-Installer
harness/               Mock-Installer-Harness + Playwright-UI-Check
tests/                 pytest-Backend-Tests
docs/                  Vorschaubilder
```

## 📜 Lizenz

MIT – siehe [LICENSE](LICENSE). Karten- und Wetterdaten unterliegen den Lizenzen der
jeweiligen Anbieter (OpenStreetMap ODbL, OpenTopoMap CC-BY-SA, Open-Meteo).

## 🧾 Live-Test

**Datum:** 2026-12-23 · **Getesteter Code:** v1.3.0, Commit `af31285` · **Host:** ProxSmartHome
(Proxmox VE 9.1.1)

- **Installation & Updates** über den veröffentlichten Raw-Einzeiler:
  `bash -c "$(wget --no-cache --no-cookies -qLO - https://raw.githubusercontent.com/HatchetMan111/JagdRevierServer/main/install/reviercockpit.sh)"`
  → Erstinstallation v1.0.0 **Exit 0** auf **CT 201** (`reviercockpit`, unprivilegiert,
  onboot=1, 2 vCPU / 2048 MB / 1024 MB Swap / 8 GB Disk). `local-lvm` erfüllte die
  25-%-Reserve (39,4 GiB) + 8 GB nicht → Installer wählte automatisch **`local`**
  (20,6 GiB frei). Updates auf v1.1.0, v1.2.0 und v1.3.0 per `... -- --update` jeweils
  **Exit 0**, Daten erhalten. `--status` und `--update` enthalten das nötige `--` vor der
  Option.
- **Laufzeit:** Debian 13, Python 3.13, Node v20.19.2 / npm 9.2.0, Vite 5.4.21, Services
  `reviercockpit` (HTTP 8801) und `reviercockpit-https` (HTTPS 8443) aktiv als Benutzer
  `reviercockpit`. HTTPS-Zertifikat: `CN=reviercockpit`, SAN `IP:10.120.1.187`,
  `IP:127.0.0.1`, `DNS:reviercockpit`, `DNS:localhost`; `curl --cacert` → HTTP 200.
- **URLs:** `https://10.120.1.187:8443` (PWA/Offline/GPS, Zertifikatswarnung einmal
  akzeptieren) und `http://10.120.1.187:8801` (LAN-Fallback). Echte Ortssuche über
  `GET /api/geo/search?q=Stuttgart` lieferte Open-Meteo-Treffer.
- **Live-Migration:** Die v1.2-Datenbank (`weapon`/`diary`) wurde beim Update automatisch
  um `plan`/`damage`/`track`/`comment` erweitert (Tabellen-Rebuild). Die erste
  Migrationsprüfung brach bei vorhandenem `weapon`/`diary` noch zu früh ab; mit Commit
  `af31285` gefixt, um den Test `test_v12_items_schema_migration` ergänzt und per erneutem
  Live-Update verifiziert (`schema-new-kinds: true`).
- **UI/PWA/Offline live über HTTPS (Playwright gegen `https://10.120.1.187:8443`):**
  **973/973 Checks grün** – u. a. Setup mit Browser-Standort (GPS), Ortssuche und
  3,5-km-Umkreis (48 Punkte), Entfernungsmesser mit Übernahme in Einträge,
  Temperatur/Windrichtung, Foto-Upload mit Komprimierung, Kommentare, PDF-Export für
  Streckenliste und Jagdtagebuch (auch offline), `.ics`-Export mit `VALARM`,
  Ansitz-Erinnerungen, Jahresabschussplan inkl. Soll/Ist, Filtern und Monatsdiagramm,
  Wildschaden-Modul mit Foto/Status, GPS-Pirsch-Track, Wildwechsel, Jagdtagebuch-CRUD +
  CSV/Druck, Waffen-CRUD, Layout 320–1920 px inkl. Tagebuch/Waffen/Statistik/Wildschaden/
  Mehr, PWA-Manifest/Icons/Service Worker mit vorab gecachten JS/CSS-Assets,
  Offline-Reload und Offline-Outbox-Sync auf den Server.
- **Reboot-Test:** `pct reboot 201` → Container-Uptime neu gestartet, beide Services
  automatisch wieder aktiv (`reviercockpit` + `reviercockpit-https`), HTTP- und
  HTTPS-Health 200, IP unverändert `10.120.1.187`.
- **Bestehender Nutzerstand erhalten:** Die Live-DB (`Tobi` als Admin, `TheHatchetMan`
  als Jäger, 4 Einträge: 1 Abschuss, 2 Marker, 1 Sichtung) wurde vor dem Test nach
  `/root/reviercockpit-user-backup-v13.db` gesichert, die Testdaten danach entfernt und
  der Stand exakt wieder eingespielt (`users=2`, `items=4`, `setup_required: false`,
  neues Schema aktiv).
