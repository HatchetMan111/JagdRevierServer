# 🦌 RevierCockpit – self-hosted Jagd-App für Proxmox VE

[![Proxmox VE](https://img.shields.io/badge/Proxmox-VE%208%2F9-e57000)](https://www.proxmox.com/)
[![LXC](https://img.shields.io/badge/Typ-LXC-2f6f4e)](#)
[![Lizenz](https://img.shields.io/badge/Lizenz-MIT-1f6f43)](LICENSE)
[![PWA](https://img.shields.io/badge/PWA-offline--fähig-173d2b)](#offline-karten--pwa)

Ein selbst gehostetes **Revier-Cockpit** für Jägerinnen und Jäger: Revierkarte mit
Offline-Karten, Einrichtungen (Kanzeln, Sitze, Kameras, Fallen, Kirrungen), Sichtungen,
Streckenliste mit CSV-Export, Ansitzplanung, Aufgaben und Team-Verwaltung. Als
datenschutzfreundliche, eigene Alternative zu kommerziellen Jagd-Apps wie MyHunt oder
Jagdgefährte – die Daten bleiben auf dem eigenen Proxmox-Server.

![RevierCockpit Vorschau](docs/preview.png)

<p align="center"><img src="docs/preview-mobile.png" alt="RevierCockpit auf dem Smartphone" width="300"></p>

## ✨ Funktionen

- **Revierkarte** (Leaflet) mit OSM Standard oder OpenTopoMap, Reviergrenze zeichnen,
  Kanzeln/Sitze/Wildkameras/Fallen/Kirrungen/Futterstellen als Marker, Sichtungen und
  Strecke direkt auf der Karte verorten.
- **Offline-Karten**: Kartenkacheln für einen Ausschnitt und Zoombereich (bis 1.500 Kacheln
  pro Vorgang) in der **IndexedDB** des Browsers speichern – inklusive Fortschritt, Abbruch,
  Cache-Statistik und Leeren. Offline werden bereits geladene Kacheln weiter angezeigt.
- **Offline-First-Daten**: Alle Einträge werden lokal gespeichert, funktionieren ohne Netz
  und werden beim nächsten Online-Kontakt automatisch synchronisiert (Outbox, LWW-Konflikte,
  Tombstones). Getrennte Browser/Profile pro Gerät sind möglich; alles synchronisiert über
  denselben Server.
- **Sichtungen, Strecke, Ansitzplanung, Aufgaben**: Filter, Suche, Statistiken,
  Erlegungs-Export als CSV (Excel-freundlich mit Semikolon + BOM), bevorstehende und
  vergangene Ansitze mit Überschneidungswarnung, Aufgaben mit Fälligkeit und Schnell-Abhaken.
- **Wetter & Mond**: Wetterdaten von Open-Meteo und lokale Mondberechnung für den
  Kartenmittelpunkt (online; offline wird der letzte Stand angezeigt).
- **Team**: Admin- und Jäger-Konten, Gast-Leserecht, Benutzerverwaltung in der UI.
- **PWA**: installierbar, App-Icons, Service Worker, responsive Desktop- und
  Mobile-Ansicht (Seitenleiste bzw. Bottom-Navigation), bedienbar ab 320 px Breite.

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
Python/Node-Abhängigkeiten, baut das React-Frontend, richtet den systemd-Service
`reviercockpit` als Systembenutzer ein und prüft `/health` sowie die Erreichbarkeit vom Host.

| Ressource | Standard |
| --- | --- |
| vCPU | 2 |
| RAM | 2048 MB |
| Swap | 1024 MB |
| Disk | 8 GB |
| Storage | automatisch: Thin-Pool (`lvmthin`/`zfspool`/`btrfs`) mit 25 % bzw. min. 5 GB Reserve + Disk; sonst `dir`/`lvm`; sonst Abbruch vor `pct create` |
| Netzwerk | DHCP über `vmbr0` (optional statisch per `--ip`/`--gateway`) |
| Port | `8801` (änderbar per `--port`) |
| Container | unprivilegiert, `nesting=1,keyctl=1`, `onboot=1` |

Nach der Installation zeigt die Zusammenfassung die URL `http://<CT-IP>:8801`. Beim ersten
Aufruf werden **Admin-Konto, Reviername und Passwort** angelegt – es gibt keine
Standard-Zugangsdaten. Weitere Jäger/Guests können unter **Einstellungen → Benutzer**
angelegt werden.

### Optionen (Auswahl)

```text
--id ID             Container-ID (Default: nächste freie ID)
--storage NAME      Storage fürs rootfs (Default: automatisch, Thin-Pool bevorzugt)
--rootfs GB         Disk-Größe (Default: 8)
--cores N / --memory MB / --swap MB
--ip CIDR / --gateway GW
--port PORT         Web-Port (Default: 8801, min. 1024)
--sshkey PFAD|URL   SSH-Public-Key für root im Container
--privileged        Privileged Container (nicht empfohlen)
--force             Vorhandenen CT gleichen Hostnamens löschen und neu anlegen
--non-interactive   Keine Rückfragen
```

Umgebungsvariablen: `CTID CPU RAM DISK SWAP UNPRIV BRIDGE STATIC_IP GATEWAY STORAGE
CT_PASSWORD SSHKEY PORT TZ_NAME SOURCE_TARBALL_URL TEMPLATE_STORAGE`.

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
- **Logs**: `pct exec <CTID> -- journalctl -u reviercockpit -f`
- **Backup**: für ein konsistentes Backup den Container vorher stoppen oder
  `sqlite3 /var/lib/reviercockpit/reviercockpit.db ".backup ..."` nutzen und die Datei
  sichern; Proxmox-Backup des CTs (z. B. PBS) ist der einfachste Weg.

## 📴 Offline-Karten & PWA

- **Service Worker, PWA-Installation und Standortbestimmung (GPS)** benötigen einen
  **Secure Context**: HTTPS oder `localhost`. Im LAN per `http://<IP>:8801` funktionieren
  die App, die lokale IndexedDB-Datenspeicherung und der Offline-Datenabgleich, aber
  **nicht** der Service-Worker-Start bzw. die PWA-Installation. Für vollständiges Offline
  mit App-Installation einen Reverse Proxy mit TLS davorschalten (z. B. Caddy/nginx) oder
  per SSH-Tunnel/`localhost` testen. `RC_COOKIE_SECURE=1` in
  `/opt/reviercockpit/.env.runtime` aktivieren, sobald HTTPS läuft.
- **Offline-Karten**: Auf der Karte → Zahnrad/Panel → *Offline-Karten* → Zoombereich
  wählen und *Ausschnitt speichern*. Die Kacheln landen im Browser-Cache (IndexedDB) und
  sind danach auch offline sichtbar. Das ist **pro Browser/Gerät** getrennt.
- **Offline-Daten**: Neue Sichtungen, Aufgaben, Ansitze usw. werden lokal in IndexedDB
  gespeichert und beim nächsten Online-Kontakt automatisch nachsynchronisiert.
- **Tile-Quellen**: OpenStreetMap Standard und OpenTopoMap. Bitte deren Nutzungsregeln
  beachten (kein massenhaftes Scraping); für intensive Offline-Nutzung eigenen Tile-Server
  oder professionellen Anbieter konfigurieren. Karten-Daten © OpenStreetMap-Mitwirkende
  (ODbL), OpenTopoMap (CC-BY-SA). Wetterdaten: [Open-Meteo](https://open-meteo.com/).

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

Getestet: 13 pytest-Tests, 230 Assertions im Installer-Harness, 533 Playwright-Checks
(Layout 320–1920 px, CRUD, CSV, PWA-Manifest/Icons/Service Worker, Offline-Reload,
Offline-Outbox-Sync). Details und Live-Test-Ergebnisse: siehe unten.

## 📁 Projektstruktur

```text
app/                   FastAPI-Backend (Auth, Sync, SQLite, PWA-Auslieferung)
frontend/              React 18 + Vite 5 + Leaflet + idb
frontend/public/       manifest.webmanifest, sw.js, Icons
deploy/                systemd-Unit
install/reviercockpit.sh   Proxmox-One-Liner-Installer
harness/               Mock-Installer-Harness + Playwright-UI-Check
tests/                 pytest-Backend-Tests
docs/                  Vorschaubilder
```

## 📜 Lizenz

MIT – siehe [LICENSE](LICENSE). Karten- und Wetterdaten unterliegen den Lizenzen der
jeweiligen Anbieter (OpenStreetMap ODbL, OpenTopoMap CC-BY-SA, Open-Meteo).

## 🧾 Live-Test

**Datum:** 2026-12-23 · **Getesteter Code:** Commit `8d24a60` · **Host:** ProxSmartHome
(Proxmox VE 9.1.1)

- **Installation** über den veröffentlichten Raw-Einzeiler (ohne Zusatzoptionen):
  `bash -c "$(wget --no-cache --no-cookies -qLO - https://raw.githubusercontent.com/HatchetMan111/JagdRevierServer/main/install/reviercockpit.sh)"`
  → **Exit 0**, Container **CT 201** (`reviercockpit`), unprivilegiert, onboot=1,
  2 vCPU / 2048 MB / 1024 MB Swap / 8 GB Disk.
- **Storage-Auswahl:** `local-lvm` hatte 33,7 GiB frei (25 % von 157,5 GiB = 39,4 GiB
  Reserve + 8 GB Disk nicht erfüllt) → Installer wählte automatisch **`local`**
  (20,6 GiB frei) und legte das rootfs dort an.
- **Laufzeit:** Debian 13, Python 3.13, Node v20.19.2 / npm 9.2.0, Frontend-Build mit
  Vite 5.4.21, Service `reviercockpit` aktiv als Benutzer `reviercockpit`.
- **URL:** http://10.120.1.187:8801 · `/health` HTTP 200 (im Container und vom Host).
- **Kopierbare Befehle:** `--status`, `--update` und `--uninstall` in der Summary enthalten
  jetzt korrekt das `--` vor der Option (Live-Fund beim ersten Lauf, mit Commit `8d24a60`
  behoben und im Harness abgesichert).
- **Update-Test:** `... -- --update` auf CT 201 → Exit 0, Daten erhalten, Service/Health
  wieder grün, Summary zeigt die korrigierten Befehle.
- **Reboot-Test:** `pct reboot 201` → CT und Service kamen automatisch wieder hoch,
  `/health` HTTP 200, IP unverändert, 23 Demo-Einträge (7 Marker, 6 Sichtungen, 3 Strecke,
  4 Aufgaben, 3 Ansitze) und 2 Benutzer blieben erhalten.
- **UI/PWA/Offline (Playwright gegen die Live-Instanz via SSH-Tunnel/localhost):**
  **533/533 Checks grün** – Layout 320–1920 px, CRUD, CSV, Manifest/Icons/Service Worker,
  Offline-Reload, Offline-Outbox-Sync auf den Server.
- **Offline-Karten live:** 12 Kacheln für Zoom 13 heruntergeladen (Cache danach 24 Kacheln /
  304 KB inkl. bereits geladener Kartenkacheln), Reload im Offline-Modus → App-Shell und
  **24/24 Kartenkacheln** aus IndexedDB geladen.
- Die Live-Instanz wurde nach den Tests auf den **frischen Erst-Einrichtungszustand**
  zurückgesetzt (Admin/Revier werden beim ersten Aufruf angelegt).
