#!/usr/bin/env bash
# =============================================================================
#  🛰️  RevierCockpit – One-Click-Installer (Proxmox VE)
#  Repo: https://github.com/HatchetMan111/JagdRevierServer
#
#  Erstellt einen unprivilegierten LXC-Container und installiert RevierCockpit:
#  eine self-hosted Revier- und Jagdorganisation mit Offline-Karte
#  (OpenStreetMap/OpenTopoMap), Einrichtungen, Sichtungen, Strecke (CSV),
#  Ansitzplanung, Aufgaben, Wetter/Mond, Benutzern und Offline-Sync (PWA).
#
#  Architektur im Container:
#    - Python-venv (FastAPI + uvicorn, Port 8801) inkl. SQLite-Datenbank
#    - React/Vite-PWA (wird beim Install gebaut, von FastAPI ausgeliefert)
#    - systemd-Service reviercockpit.service (User reviercockpit, Restart=always)
#    - Daten in /var/lib/reviercockpit (bleiben bei --update erhalten)
#
#  Installation (auf dem Proxmox-Host als root):
#    bash -c "$(wget --no-cache --no-cookies -qLO - https://raw.githubusercontent.com/HatchetMan111/JagdRevierServer/main/install/reviercockpit.sh)"
#
#  Mit Optionen (direkt hinter dem schließenden Anführungszeichen):
#    ... " --id 210 --port 8801 --memory 2048 --ip 192.168.1.50/24 --gateway 192.168.1.1
#
#  Update / Status / Deinstall / Debug:
#    ... " -- --update   |   ... " -- --status   |   ... " -- --uninstall   |   ... " -- --debug
# =============================================================================

# shellcheck disable=SC1111  # deutsche Anführungszeichen („…“) sind Absicht
set -Eeuo pipefail

# ── Defaults / Metadaten ────────────────────────────────────────────────────
INSTALLER_VERSION="1.2.0"
APP_NAME="RevierCockpit"
APP_SLUG="reviercockpit"
SERVICE_NAME="reviercockpit"
HTTPS_SERVICE_NAME="reviercockpit-https"
INSTALL_DIR="/opt/reviercockpit"
DATA_DIR="/var/lib/reviercockpit"
HEALTH_PATH="/health"
APP_PORT="${PORT:-8801}"
PORT_SET="false"
HTTPS_PORT="${HTTPS_PORT:-8443}"
HTTPS_PORT_SET="false"
REPO_OWNER="HatchetMan111"
REPO_NAME="JagdRevierServer"
REPO_BRANCH="main"
SOURCE_TARBALL_URL="${SOURCE_TARBALL_URL:-https://codeload.github.com/${REPO_OWNER}/${REPO_NAME}/tar.gz/refs/heads/${REPO_BRANCH}}"
NODE_MIN_MAJOR=18
TZ_NAME="${TZ_NAME:-Europe/Berlin}"
TEMPLATE_STORAGE="${TEMPLATE_STORAGE:-local}"

# shellcheck disable=SC2016  # Absicht: Literal für Ausgabe/Hinweise
ONE_LINER='bash -c "$(wget --no-cache --no-cookies -qLO - https://raw.githubusercontent.com/HatchetMan111/JagdRevierServer/main/install/reviercockpit.sh)"'

# Container-Defaults: Python-Backend + einmaliger Vite-Build
CT_ID="${CTID:-}"
CT_HOSTNAME="${CT_HOSTNAME:-reviercockpit}"
CT_STORAGE="${STORAGE:-}"          # leer = automatisch (Thin-Pool bevorzugt)
CT_ROOTFS="${DISK:-8}"             # GB – Debian + venv + Node-Build + Daten
CT_CORES="${CPU:-2}"               # vCPU – Build + uvicorn
CT_MEMORY="${RAM:-2048}"           # MB – Vite-Build + SQLite/uvicorn
CT_SWAP="${SWAP:-1024}"            # MB – Puffer für den npm-Build
CT_BRIDGE="${BRIDGE:-vmbr0}"
CT_IP="${STATIC_IP:-}"             # z. B. 192.168.1.50/24, leer = DHCP
CT_GATEWAY="${GATEWAY:-}"          # z. B. 192.168.1.1 (nur bei statischer IP)
CT_PASSWORD="${CT_PASSWORD:-}"
CT_SSHKEY="${SSHKEY:-}"            # Pfad ODER URL zu einer Public-Key-Datei
SSH_KEY_FILE=""
CT_UNPRIV="${UNPRIV:-1}"           # 1 = unprivileged (empfohlen), 0 = privileged
EXISTING_CT_ID=""

# Aktionen
UPDATE="false"
UNINSTALL="false"
STATUS_CHECK="false"
FORCE_RECREATE="false"
ASSUME_YES="false"
NON_INTERACTIVE=0

# Laufzeit-Zustand
TMP_DIR=""
CT_IP_ADDR=""
TEMPLATE_VOLID=""
CURRENT_STAGE="Initialisierung"
ERROR_REPORTED="0"
TMP_DIR=$(mktemp -d /tmp/reviercockpit-install.XXXXXX)

# ── Farben & Logging ────────────────────────────────────────────────────────
if [[ -t 1 ]]; then
  GN=$'\033[1;32m'; YW=$'\033[1;33m'; RD=$'\033[1;31m'
  BL=$'\033[1;34m'; CY=$'\033[1;36m'; BOLD=$'\033[1m'; CL=$'\033[0m'
else
  GN=""; YW=""; RD=""; BL=""; CY=""; BOLD=""; CL=""
fi
info()  { printf '%s[INFO]%s %s\n' "$BL" "$CL" "$*"; }
ok()    { printf '%s[ OK ]%s %s\n' "$GN" "$CL" "$*"; }
warn()  { printf '%s[WARN]%s %s\n' "$YW" "$CL" "$*" >&2; }
err()   { printf '%s[FAIL]%s %s\n' "$RD" "$CL" "$*" >&2; }
header(){ printf '\n%s━━━ %s ━━━%s\n' "$CY" "$*" "$CL"; }
die() {
  local line="${BASH_LINENO[0]:-$LINENO}"
  err "$*"
  if [[ "${ERROR_REPORTED:-0}" != "1" ]]; then
    on_error 1 "$line" "die: $*"
  fi
  exit 1
}

# ── Aufräumen & vollständige Fehlerkette ────────────────────────────────────
cleanup() {
  if [[ -n "${TMP_DIR:-}" && -d "${TMP_DIR:-}" ]]; then
    rm -rf "$TMP_DIR"
  fi
}

on_error() {
  local exit_code=$1 line=$2 cmd=$3
  ERROR_REPORTED="1"
  trap - ERR
  {
    printf '\n==================== FEHLER ====================\n'
    printf 'Exit-Code : %s\n' "$exit_code"
    printf 'Zeile     : %s\n' "$line"
    printf 'Befehl    : %s\n' "$cmd"
    printf 'Phase     : %s\n' "$CURRENT_STAGE"
    printf 'CTID      : %s\n' "${CT_ID:-<noch nicht gesetzt>}"
    printf '================================================\n'
    if [[ -n "${CT_ID:-}" ]] && command -v pct >/dev/null 2>&1; then
      if pct status "$CT_ID" &>/dev/null; then
        printf '\n--- Container-Diagnose (%s) ---\n' "$CT_ID"
        pct status "$CT_ID" 2>&1 || true
        if pct status "$CT_ID" 2>/dev/null | grep -q running; then
          pct exec "$CT_ID" -- systemctl status "$SERVICE_NAME" --no-pager -l 2>&1 || true
          pct exec "$CT_ID" -- journalctl -u "$SERVICE_NAME" -n 30 --no-pager 2>&1 || true
        fi
      fi
    fi
    printf 'Komplette Ausgabe steht oben. Container bleibt zur Inspektion bestehen:\n'
    printf '  pct enter %s\n' "${CT_ID:-<id>}"
    printf 'Für den vollen bash -x-Trace erneut mit --debug starten.\n'
  } >&2
}

on_exit() {
  local ec=$?
  if (( ec != 0 )) && [[ "${ERROR_REPORTED:-0}" != "1" ]]; then
    on_error "$ec" "${BASH_LINENO[0]:-$LINENO}" "(Exit ohne ERR-Trap)"
  fi
  cleanup
}
trap on_exit EXIT
trap 'on_error "$?" "$LINENO" "$BASH_COMMAND"' ERR

# ── Hilfe ───────────────────────────────────────────────────────────────────
usage() {
  cat <<EOF
${APP_NAME} – Proxmox-VE-Installer (v${INSTALLER_VERSION})

  bash reviercockpit.sh [Optionen]

Aktion (ohne Angabe = Installation):
  --update             Vorhandene Installation aktualisieren (Code + Frontend, Daten bleiben)
  --uninstall          Container stoppen und löschen (Daten gehen verloren)
  --status             Status der Installation anzeigen
  --debug              Bash-Trace (set -x) für vollständige Fehlersuche
  --non-interactive    Keine Rückfragen, Defaults + Umgebungsvariablen verwenden
  --yes, -y            Rückfragen überspringen (z. B. bei --uninstall)

Container:
  --id ID              Container-ID (Default: nächste freie ID ab pvesh nextid)
  --hostname NAME      Container-Hostname (Default: ${CT_HOSTNAME})
  --storage NAME       Storage fürs rootfs (Default: automatisch, Thin-Pool bevorzugt)
  --rootfs GB          Disk-Größe in GB (Default: ${CT_ROOTFS})
  --cores N            vCPUs (Default: ${CT_CORES})
  --memory MB          RAM in MB (Default: ${CT_MEMORY})
  --swap MB            Swap in MB (Default: ${CT_SWAP})
  --bridge BR          Netzwerk-Bridge (Default: ${CT_BRIDGE})
  --ip CIDR            Statt DHCP, z. B. 192.168.1.50/24 (+ --gateway 192.168.1.1)
  --gateway GW         Gateway für statische IP
  --password PW        Root-Passwort des CTs (Default: automatisch generiert)
  --sshkey PFAD|URL    Public-Key-Datei oder URL – SSH-Login als root im CT
  --privileged         Privileged Container (nicht empfohlen)
  --unprivileged       Unprivileged Container (Default)
  --force              Vorhandenen CT gleichen Hostnamens löschen und neu anlegen
  --tz ZONE            Zeitzone im Container (Default: ${TZ_NAME})

App:
  --port PORT          Web-UI/API-Port im Container (Default: ${APP_PORT}, min. 1024)
  --https-port PORT    HTTPS-Port für PWA/Offline/GPS (Default: ${HTTPS_PORT}, min. 1024)

Umgebungsvariablen: CTID CPU RAM DISK SWAP UNPRIV BRIDGE STATIC_IP GATEWAY
                    STORAGE CT_PASSWORD SSHKEY PORT HTTPS_PORT TZ_NAME SOURCE_TARBALL_URL TEMPLATE_STORAGE
EOF
}

# ── Argumente ───────────────────────────────────────────────────────────────
need_val() {
  if (( $2 < 2 )); then
    err "Option $1 braucht einen Wert."
    usage >&2
    exit 1
  fi
}

parse_args() {
  # ECHTES bash -c-Muster: Optionen hinter dem schließenden Anführungszeichen
  # landen als $0 beim Script – wieder einsortieren. Bei `bash -c "...script..." --
  # --force` ist $0 dagegen der Trenner "--" (die Optionen stehen schon in $@).
  if [[ "${0:-}" == --* && "${0:-}" != "--" ]]; then
    set -- "$0" "$@"
  fi

  local -a norm=()
  local a
  for a in "$@"; do
    if [[ "$a" == --*=* ]]; then
      norm+=("${a%%=*}" "${a#*=}")
    else
      norm+=("$a")
    fi
  done
  set -- ${norm[@]+"${norm[@]}"}

  while (($#)); do
    case "$1" in
      --id|--ctid)       need_val "$1" "$#"; CT_ID="$2"; shift 2 ;;
      --hostname)        need_val "$1" "$#"; CT_HOSTNAME="$2"; shift 2 ;;
      --storage)         need_val "$1" "$#"; CT_STORAGE="$2"; shift 2 ;;
      --rootfs)          need_val "$1" "$#"; CT_ROOTFS="$2"; shift 2 ;;
      --cores)           need_val "$1" "$#"; CT_CORES="$2"; shift 2 ;;
      --memory)          need_val "$1" "$#"; CT_MEMORY="$2"; shift 2 ;;
      --swap)            need_val "$1" "$#"; CT_SWAP="$2"; shift 2 ;;
      --bridge)          need_val "$1" "$#"; CT_BRIDGE="$2"; shift 2 ;;
      --ip)              need_val "$1" "$#"; CT_IP="$2"; shift 2 ;;
      --gateway)         need_val "$1" "$#"; CT_GATEWAY="$2"; shift 2 ;;
      --password)        need_val "$1" "$#"; CT_PASSWORD="$2"; shift 2 ;;
      --sshkey)          need_val "$1" "$#"; CT_SSHKEY="$2"; shift 2 ;;
      --port)            need_val "$1" "$#"; APP_PORT="$2"; PORT_SET="true"; shift 2 ;;
      --https-port)      need_val "$1" "$#"; HTTPS_PORT="$2"; HTTPS_PORT_SET="true"; shift 2 ;;
      --tz)              need_val "$1" "$#"; TZ_NAME="$2"; shift 2 ;;
      --privileged)      CT_UNPRIV="0"; shift ;;
      --unprivileged)    CT_UNPRIV="1"; shift ;;
      --force)           FORCE_RECREATE="true"; shift ;;
      --yes|-y)          ASSUME_YES="true"; shift ;;
      --non-interactive) NON_INTERACTIVE=1; ASSUME_YES="true"; shift ;;
      --update)          UPDATE="true"; shift ;;
      --uninstall)       UNINSTALL="true"; shift ;;
      --status)          STATUS_CHECK="true"; shift ;;
      --debug|-x)        set -x; shift ;;
      --)                shift ;;  # optionaler Trenner (z. B. bash script -- --force)
      -h|--help)         usage; exit 0 ;;
      -*)                err "Unbekannte Option: $1"; usage >&2; exit 1 ;;
      *)                 err "Unerwartetes Argument: $1"; usage >&2; exit 1 ;;
    esac
  done
}

validate_args() {
  local pair name val
  if ! [[ "$APP_PORT" =~ ^[0-9]+$ ]] || (( APP_PORT < 1024 || APP_PORT > 65535 )); then
    die "Ungültiger Port: '$APP_PORT' (1024–65535 erwartet; der Dienst läuft als non-root)."
  fi
  if ! [[ "$HTTPS_PORT" =~ ^[0-9]+$ ]] || (( HTTPS_PORT < 1024 || HTTPS_PORT > 65535 )); then
    die "Ungültiger HTTPS-Port: '$HTTPS_PORT' (1024–65535 erwartet)."
  fi
  if [[ "$HTTPS_PORT" == "$APP_PORT" ]]; then
    die "HTTP-Port und HTTPS-Port müssen verschieden sein (beide '${APP_PORT}'); z. B. --https-port 9443."
  fi
  for pair in "CPU:$CT_CORES" "RAM:$CT_MEMORY" "Disk:$CT_ROOTFS" "Swap:$CT_SWAP"; do
    name="${pair%%:*}"
    val="${pair#*:}"
    if ! [[ "$val" =~ ^[0-9]+$ ]] || (( val < 1 )); then
      die "Ungültiger Wert für ${name}: '${val}' (positive Zahl erwartet)."
    fi
  done
  if (( CT_ROOTFS < 4 )); then
    die "Disk muss mindestens 4 GB groß sein (ist: ${CT_ROOTFS})."
  fi
  if [[ "$CT_UNPRIV" != "0" && "$CT_UNPRIV" != "1" ]]; then
    die "UNPRIV muss 0 oder 1 sein (ist: '$CT_UNPRIV')."
  fi
  if ! [[ "$CT_HOSTNAME" =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?$ ]]; then
    die "Ungültiger Hostname '$CT_HOSTNAME' (nur a–z, 0–9 und -; max. 63 Zeichen)."
  fi
  if [[ ${#CT_HOSTNAME} -gt 63 ]]; then
    die "Hostname zu lang (max. 63 Zeichen)."
  fi
  if ! [[ "$CT_BRIDGE" =~ ^[A-Za-z0-9._-]+$ ]]; then
    die "Ungültige Bridge '$CT_BRIDGE'."
  fi
  if [[ -n "$CT_IP" ]]; then
    if ! [[ "$CT_IP" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}/[0-9]{1,2}$ ]]; then
      die "Ungültige statische IP '$CT_IP' (CIDR erwartet, z. B. 192.168.1.50/24)."
    fi
    if [[ -n "$CT_GATEWAY" ]] && ! [[ "$CT_GATEWAY" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]]; then
      die "Ungültiges Gateway '$CT_GATEWAY' (IPv4 erwartet)."
    fi
  elif [[ -n "$CT_GATEWAY" ]]; then
    die "--gateway erfordert eine statische IP (--ip CIDR)."
  fi
  if [[ -n "$CT_ID" ]] && ! [[ "$CT_ID" =~ ^[0-9]+$ ]]; then
    die "CT-ID muss numerisch sein (ist: '$CT_ID')."
  fi
  if [[ -n "$TZ_NAME" ]] && ! [[ "$TZ_NAME" =~ ^[A-Za-z0-9_+./-]+$ ]]; then
    die "Ungültige Zeitzone '${TZ_NAME}'."
  fi
}

require_root() {
  if [[ ${EUID:-$(id -u)} -ne 0 ]]; then
    die "Bitte als root ausführen (Proxmox-Shell oder sudo -i)."
  fi
}

require_pct() {
  if ! command -v pct >/dev/null 2>&1; then
    die "pct nicht gefunden – das Script muss auf einem Proxmox-VE-Host laufen."
  fi
}

# ── Proxmox-Helfer ──────────────────────────────────────────────────────────
id_in_use() {
  local id="$1"
  if pct status "$id" &>/dev/null; then return 0; fi
  if qm status "$id" &>/dev/null; then return 0; fi
  if pct list 2>/dev/null | awk -v id="$id" 'NR>1 && $1==id {found=1} END {exit !found}'; then return 0; fi
  if qm list 2>/dev/null | awk -v id="$id" '$1==id {found=1} END {exit !found}'; then return 0; fi
  return 1
}

find_ct_id_by_hostname() {
  pct list 2>/dev/null \
    | awk -v h="$CT_HOSTNAME" 'NR>1 && $1 ~ /^[0-9]+$/ && $0 ~ ("(^|[[:space:]])" h "([[:space:]]|$)") {print $1; exit}'
}

find_free_id() {
  local id=""
  id=$(pvesh get /cluster/nextid --output-format json 2>/dev/null | tr -d '"[:space:]' || true)
  if ! [[ "$id" =~ ^[0-9]+$ ]] || (( id < 200 )); then id=200; fi
  while id_in_use "$id"; do id=$((id + 1)); done
  printf '%s\n' "$id"
}

ctid_problem() {
  local id="$1"
  if ! [[ "$id" =~ ^[0-9]+$ ]]; then echo "muss numerisch sein"; return 0; fi
  if (( id < 100 || id > 999999999 )); then echo "muss zwischen 100 und 999999999 liegen"; return 0; fi
  if [[ -n "${EXISTING_CT_ID:-}" && "$id" == "$EXISTING_CT_ID" && "$FORCE_RECREATE" == "true" ]]; then
    return 0
  fi
  if id_in_use "$id"; then echo "ist bereits belegt (CT oder VM)"; return 0; fi
  return 0
}

validate_ctid_for_install() {
  local id="$1" problem=""
  problem=$(ctid_problem "$id")
  if [[ -n "$problem" ]]; then
    die "Ungültige CT-ID '${id}': ${problem}."
  fi
}

get_ct_ip() {
  local id="$1"
  if [[ -n "${CT_IP_ADDR:-}" ]]; then echo "$CT_IP_ADDR"; return 0; fi
  if [[ -n "$CT_IP" ]]; then echo "${CT_IP%%/*}"; return 0; fi
  pct exec "$id" -- hostname -I 2>/dev/null | awk '{print $1}' || true
}

get_ct_port() {
  local id="$1" p=""
  p=$(pct exec "$id" -- sh -c 'cat /opt/reviercockpit/.env.runtime 2>/dev/null' 2>/dev/null \
      | sed -n 's/^RC_PORT=//p' | head -n1 | tr -d '[:space:]' || true)
  if [[ "$p" =~ ^[0-9]+$ ]]; then echo "$p"; fi
}

get_ct_https_port() {
  local id="$1" p=""
  p=$(pct exec "$id" -- sh -c 'cat /opt/reviercockpit/.env.runtime 2>/dev/null' 2>/dev/null \
      | sed -n 's/^RC_HTTPS_PORT=//p' | head -n1 | tr -d '[:space:]' || true)
  if [[ "$p" =~ ^[0-9]+$ ]]; then echo "$p"; fi
}

wait_for_ct_ip() {
  CURRENT_STAGE="Container-Start"
  local id="$1" i ip=""
  for ((i = 1; i <= 60; i++)); do
    if pct status "$id" 2>/dev/null | grep -q running; then
      if [[ -n "$CT_IP" ]]; then
        ip="${CT_IP%%/*}"
        break
      fi
      ip=$(pct exec "$id" -- hostname -I 2>/dev/null | awk '{print $1}' || true)
      if [[ -n "$ip" ]]; then break; fi
    fi
    sleep 1
  done
  if [[ -z "$ip" ]]; then
    pct status "$id" 2>&1 || true
    pct exec "$id" -- ip addr 2>&1 || true
    die "Container ${id} läuft nicht oder hat keine IPv4-Adresse erhalten."
  fi
  CT_IP_ADDR="$ip"
  ok "Container-IP: ${ip}"
}

verify_ct_dns() {
  CURRENT_STAGE="DNS-Prüfung"
  local id="$1" ok_count=0 tries=0 host_ns="" ns_list=""
  info "Prüfe DNS im Container (3x hintereinander) ..."
  while true; do
    if pct exec "$id" -- getent hosts codeload.github.com >/dev/null 2>&1; then
      ok_count=$((ok_count + 1))
      if (( ok_count >= 3 )); then
        ok "DNS im Container funktioniert (3x bestätigt)"
        return 0
      fi
    else
      ok_count=0
    fi
    tries=$((tries + 1))
    if (( tries >= 10 )); then break; fi
    sleep 2
  done

  host_ns=$(grep -h '^nameserver' /etc/resolv.conf 2>/dev/null | awk '{print $2}' | grep -v '^127\.' | head -n1 || true)
  ns_list="1.1.1.1 8.8.8.8 9.9.9.9"
  if [[ -n "$host_ns" ]]; then ns_list="${host_ns} ${ns_list}"; fi
  warn "DNS im Container gestört – schreibe Fallback-Nameserver (${ns_list}) nach /etc/resolv.conf"
  # shellcheck disable=SC2086  # ns_list ist eine bewusst leerzeichengetrennte Liste
  pct exec "$id" -- sh -c "printf 'nameserver %s\n' ${ns_list} > /etc/resolv.conf"
  pct exec "$id" -- bash -c 'mkdir -p /etc/dhcp/dhclient-enter-hooks.d && printf "make_resolv_conf() { :; }\n" > /etc/dhcp/dhclient-enter-hooks.d/no-dns'
  if pct exec "$id" -- getent hosts codeload.github.com >/dev/null 2>&1; then
    ok "DNS-Fallback aktiv und gegen DHCP-Überschreiben geschützt – Auflösung funktioniert"
    return 0
  fi
  die "DNS im Container weiterhin ohne Funktion (auch mit Fallback).
  Prüfe: pct exec ${id} -- cat /etc/resolv.conf && pct exec ${id} -- ping -c2 1.1.1.1
  Firewall/Router: ausgehende DNS-Anfragen (Port 53) am Bridge-Netz erlauben."
}

ensure_ct_running() {
  local id="$1" state=""
  state=$(pct status "$id" 2>/dev/null || echo "unknown")
  if [[ "$state" == *running* ]]; then return 0; fi
  warn "Container ${id} läuft nicht (Status: ${state}) – starte ihn ..."
  if ! pct start "$id"; then
    die "Container ${id} konnte nicht gestartet werden. Manuell prüfen: pct start ${id}"
  fi
  CT_IP_ADDR=""
  wait_for_ct_ip "$id"
}

resolve_ct_id_or_die() {
  if [[ -n "$CT_ID" ]]; then
    if ! [[ "$CT_ID" =~ ^[0-9]+$ ]]; then
      die "CT-ID '${CT_ID}' ist nicht numerisch."
    fi
    if ! id_in_use "$CT_ID"; then
      die "Container ${CT_ID} existiert nicht."
    fi
  else
    CT_ID=$(find_ct_id_by_hostname || true)
    if [[ -z "$CT_ID" ]]; then
      die "Kein Container mit Hostname '${CT_HOSTNAME}' gefunden.
  Installieren: ${ONE_LINER}"
    fi
  fi
}

resolve_sshkey() {
  if [[ -z "$CT_SSHKEY" ]]; then return 0; fi
  local src="$CT_SSHKEY"
  if [[ "$src" == http://* || "$src" == https://* ]]; then
    info "Lade SSH-Public-Key herunter ..."
    if ! curl -fsSL --retry 3 "$src" -o "$TMP_DIR/sshkey.pub"; then
      die "SSH-Key-URL nicht ladbar: ${src}"
    fi
  elif [[ -f "$src" ]]; then
    if ! cp "$src" "$TMP_DIR/sshkey.pub"; then
      die "SSH-Key-Datei nicht lesbar: ${src}"
    fi
  else
    die "SSH-Key-Datei nicht gefunden: ${src}"
  fi
  if [[ ! -s "$TMP_DIR/sshkey.pub" ]]; then
    die "SSH-Key-Datei ist leer: ${src}"
  fi
  SSH_KEY_FILE="$TMP_DIR/sshkey.pub"
  ok "SSH-Public-Key wird in den Container installiert (ssh-key-Login als root)"
}

# ── Storage: Thin-Pools zuerst, Host-Root vermeiden ─────────────────────────
select_storage() {
  CURRENT_STAGE="Storage-Auswahl"
  local listing="" header="" kib=0
  listing=$(pvesm status --content rootdir 2>/dev/null || true)
  if [[ -z "$listing" ]]; then
    die "pvesm status --content rootdir lieferte keine Storage-Liste. Läuft das Script auf einem Proxmox-Host?"
  fi

  if [[ -n "$CT_STORAGE" ]]; then
    if ! awk 'NR>1 {print $1}' <<< "$listing" | grep -qx "$CT_STORAGE"; then
      die "Storage '${CT_STORAGE}' existiert nicht oder unterstützt kein rootdir (pvesm status --content rootdir)."
    fi
    ok "Storage (explizit): ${CT_STORAGE}"
    return 0
  fi

  header=$(head -n1 <<< "$listing" || true)
  if [[ "$header" == *"KiB"* ]]; then kib=1; fi

  # Zeilen: Name Type Status Total Used Available %  (Einheit aus Header)
  local -a rows=()
  mapfile -t rows < <(LC_ALL=C awk -v kib="$kib" '
    NR==1 { next }
    $3 != "active" { next }
    {
      total = $4 + 0; avail = $(NF-1) + 0
      div = kib ? 1048576 : 1073741824
      printf "%s|%s|%.1f|%.1f\n", $1, $2, total / div, avail / div
    }' <<< "$listing")

  local thin_pick="" thin_avail="" other_pick="" other_avail=""
  local row name type total avail reserve fits
  for row in "${rows[@]}"; do
    IFS='|' read -r name type total avail <<< "$row"
    [[ -n "$name" ]] || continue
    case "$type" in
      lvmthin|zfspool|btrfs)
        reserve=$(LC_ALL=C awk -v t="$total" 'BEGIN { r = t + 0; r = r * 0.25; if (r < 5) r = 5; printf "%.1f", r }')
        fits=$(LC_ALL=C awk -v a="$avail" -v d="$CT_ROOTFS" -v r="$reserve" \
          'BEGIN { print ((a + 0) - (d + 0) >= (r + 0)) ? "1" : "0" }')
        if [[ "$fits" == "1" && -z "$thin_pick" ]]; then thin_pick="$name"; thin_avail="$avail"; fi
        ;;
      dir|lvm)
        fits=$(LC_ALL=C awk -v a="$avail" -v d="$CT_ROOTFS" \
          'BEGIN { print ((a + 0) >= (d + 0)) ? "1" : "0" }')
        if [[ "$fits" == "1" && -z "$other_pick" ]]; then other_pick="$name"; other_avail="$avail"; fi
        ;;
    esac
  done

  if [[ -n "$thin_pick" ]]; then
    CT_STORAGE="$thin_pick"
    ok "Storage automatisch gewählt: ${CT_STORAGE} (Thin-Pool, ${thin_avail} GB frei, Reserve ${CT_ROOTFS} GB + 25 %/5 GB eingehalten)"
  elif [[ -n "$other_pick" ]]; then
    CT_STORAGE="$other_pick"
    warn "Kein Thin-Pool mit genug Reserve – nutze '${CT_STORAGE}' (${other_avail} GB frei)."
  else
    die "Kein Storage hat genug freien Platz für ${CT_ROOTFS} GB (Thin-Pool zusätzlich mit 25 %/min. 5 GB Reserve).
  pvesm status --content rootdir prüfen, aufräumen, kleineres --rootfs wählen oder STORAGE explizit setzen."
  fi
}

# ── Template (arch-bewusst, Debian 13 bevorzugt, 12 als Fallback) ───────────
host_arch() {
  local m=""
  m=$(uname -m 2>/dev/null || echo x86_64)
  case "$m" in
    x86_64|amd64) echo "amd64" ;;
    aarch64|arm64) echo "arm64" ;;
    *) echo "$m" ;;
  esac
}

select_template() {
  CURRENT_STAGE="Template"
  local arch="" existing="" avail="" tpl="" ver="" pattern="" tpl_storage="$TEMPLATE_STORAGE"
  arch=$(host_arch)
  info "Host-Architektur: ${arch} (Template-Storage: ${tpl_storage})"

  for ver in 13 12; do
    existing=$(pveam list "$tpl_storage" 2>/dev/null | awk '{print $1}' \
      | grep -E "debian-${ver}[^ ]*standard[^ ]*_${arch}\.tar" | sort -V | tail -n1 || true)
    if [[ -n "$existing" ]]; then
      TEMPLATE_VOLID="$existing"
      ok "Template (vorhanden): ${TEMPLATE_VOLID}"
      return 0
    fi
  done

  info "Aktualisiere Template-Liste (pveam update)"
  pveam update >/dev/null 2>&1 || true
  avail=$(pveam available --section system 2>/dev/null || true)
  if [[ -z "$avail" ]]; then
    avail=$(pveam available 2>/dev/null || true)
  fi

  for ver in 13 12; do
    pattern="debian-${ver}[^ ]*standard[^ ]*_${arch}\\.tar"
    tpl=$(awk '{print $2}' <<< "$avail" | grep -E "$pattern" | sort -V | tail -n1 || true)
    if [[ -n "$tpl" ]]; then break; fi
  done
  if [[ -z "$tpl" ]]; then
    die "Kein Debian-13/12-Template für Architektur '${arch}' in pveam available gefunden.
  Prüfe: pveam available --section system | grep debian
  (Kein Fallback auf fremde Architektur – ein arm64-Template startet auf x86_64 nicht.)"
  fi

  info "Lade Template ${tpl} nach ${tpl_storage} ..."
  pveam download "$tpl_storage" "$tpl" >/dev/null 2>&1 || true
  TEMPLATE_VOLID=$(pveam list "$tpl_storage" 2>/dev/null | awk '{print $1}' | grep -F "$tpl" | head -n1 || true)
  if [[ -z "$TEMPLATE_VOLID" ]]; then
    die "Template ${tpl} wurde nach dem Download nicht in '${tpl_storage}' gefunden (pveam list ${tpl_storage})."
  fi
  ok "Template geladen: ${TEMPLATE_VOLID}"
}

# ── Interaktive Abfragen ────────────────────────────────────────────────────
ask_text() {
  local prompt="$1" default="$2" __var="$3" answer=""
  if [[ -n "$default" ]]; then
    read -r -p "${prompt} [${default}]: " answer || answer=""
  else
    read -r -p "${prompt}: " answer || answer=""
  fi
  printf -v "$__var" '%s' "${answer:-$default}"
}

ask_positive_int() {
  local prompt="$1" default="$2" __var="$3" min="$4" max="$5" answer=""
  while true; do
    read -r -p "${prompt} [${default}]: " answer || answer=""
    answer="${answer:-$default}"
    if [[ "$answer" =~ ^[0-9]+$ ]] && (( answer >= min && answer <= max )); then
      printf -v "$__var" '%s' "$answer"
      return 0
    fi
    warn "Bitte eine Zahl zwischen ${min} und ${max} eingeben."
  done
}

ask_yes_no() {
  local prompt="$1" default="${2:-y}" answer=""
  while true; do
    read -r -p "${prompt} [j/N, Standard: ${default}]: " answer || answer=""
    answer="${answer:-$default}"
    case "${answer,,}" in
      j|ja|y|yes) return 0 ;;
      n|nein|no) return 1 ;;
      *) warn "Bitte j oder n eingeben." ;;
    esac
  done
}

prompt_install_options() {
  if (( NON_INTERACTIVE > 0 )) || [[ "$ASSUME_YES" == "true" ]] || [[ ! -t 0 ]]; then
    return 0
  fi
  header "⚙️  Einstellungen (Enter = Standardwert)"
  local input="" problem=""

  ask_text "Container-ID" "$CT_ID" input
  while true; do
    problem=$(ctid_problem "$input")
    if [[ -z "$problem" ]]; then CT_ID="$input"; break; fi
    warn "CT-ID '${input}': ${problem}"
    ask_text "Container-ID" "$CT_ID" input
  done

  ask_positive_int "CPU-Kerne" "$CT_CORES" CT_CORES 1 64
  ask_positive_int "RAM in MB" "$CT_MEMORY" CT_MEMORY 512 65536
  ask_positive_int "Disk in GB" "$CT_ROOTFS" CT_ROOTFS 4 512

  if ask_yes_no "Unprivileged Container (empfohlen)?" "j"; then
    CT_UNPRIV="1"
  else
    CT_UNPRIV="0"
    warn "Privileged Container: mehr Rechte im Host-Kernel. Nur wenn die App es zwingend braucht."
  fi

  ask_text "Statische IP in CIDR (leer = DHCP)" "${CT_IP:-}" CT_IP
  if [[ -n "$CT_IP" ]]; then
    ask_text "Gateway" "${CT_GATEWAY:-}" CT_GATEWAY
  fi

  ask_text "Root-Passwort für den Container (leer = generieren)" "" input
  if [[ -n "$input" ]]; then CT_PASSWORD="$input"; fi
  validate_args
}

# ── Container ───────────────────────────────────────────────────────────────
create_container() {
  CURRENT_STAGE="Container-Erstellung"
  local ip_opt="dhcp" net="" desc=""
  if [[ -n "$CT_IP" ]]; then
    ip_opt="$CT_IP"
    if [[ -n "$CT_GATEWAY" ]]; then ip_opt+=",gw=${CT_GATEWAY}"; fi
  fi
  net="name=eth0,bridge=${CT_BRIDGE},ip=${ip_opt}"
  desc="${APP_NAME} (${APP_SLUG}) – Revier- und Jagdorganisation"

  local -a args=(
    "$CT_ID" "$TEMPLATE_VOLID"
    --hostname "$CT_HOSTNAME"
    --cores "$CT_CORES"
    --memory "$CT_MEMORY"
    --swap "$CT_SWAP"
    --rootfs "${CT_STORAGE}:${CT_ROOTFS}"
    --net0 "$net"
    --unprivileged "$CT_UNPRIV"
    --features "nesting=1,keyctl=1"
    --onboot 1
    --start 1
    --password "$CT_PASSWORD"
    --description "$desc"
  )
  if [[ -n "$SSH_KEY_FILE" ]]; then
    args+=(--ssh-public-keys "$SSH_KEY_FILE")
  fi

  info "Erstelle Container ${CT_ID}: ${CT_CORES} vCPU, ${CT_MEMORY} MB RAM, ${CT_ROOTFS} GB Disk auf ${CT_STORAGE}, unprivileged=${CT_UNPRIV}"
  if ! pct create "${args[@]}"; then
    die "pct create ${CT_ID} fehlgeschlagen."
  fi
  ok "Container ${CT_ID} erstellt und gestartet"
}

# ── In-Container-Setup-Script (idempotent) ─────────────────────────────────
# ACHTUNG: QUOTETER Heredoc ('INNEREOF') – nichts wird vom HOST-Script expandiert.
# Alle dynamischen Werte kommen als Umgebungsvariablen via `pct exec -- env …`.
write_inner_script() {
  cat > "$TMP_DIR/setup-inner.sh" <<'INNEREOF'
#!/usr/bin/env bash
# =============================================================================
# RevierCockpit – In-Container-Setup (idempotent, safe für Update & Re-Run)
# Variablen via env: PORT, HOST_DNS, SOURCE_TARBALL_URL, NODE_MIN_MAJOR,
#                    TZ_NAME, REPO_OWNER, REPO_NAME
# Daten in /var/lib/reviercockpit bleiben bei einem Update unberührt.
# =============================================================================
set -Eeuo pipefail
trap 'echo "✘ Setup-Fehler: exit $? in Zeile $LINENO: $BASH_COMMAND" >&2' ERR
export DEBIAN_FRONTEND=noninteractive
export LC_ALL=C
export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"

err()  { echo "✘ $1" >&2; }
die()  { err "$1"; exit 1; }

: "${PORT:?PORT fehlt (env)}"
: "${HTTPS_PORT:=8443}"
: "${HOST_DNS:?HOST_DNS fehlt (env)}"
: "${SOURCE_TARBALL_URL:?SOURCE_TARBALL_URL fehlt (env)}"
: "${NODE_MIN_MAJOR:=18}"
: "${TZ_NAME:=Europe/Berlin}"

apt_get() {
  apt-get "$@" || apt-get -o APT::Sandbox::User=root "$@"
}

echo ">>> Pakete installieren (python3, venv, pip, curl, ca-certificates, openssl, nodejs, npm, tzdata) ..."
apt_get update -qq
apt_get install -y -qq python3 python3-venv python3-pip curl ca-certificates openssl nodejs npm tzdata >/dev/null

echo ">>> Zeitzone setzen (${TZ_NAME}) ..."
if command -v timedatectl >/dev/null 2>&1; then
  timedatectl set-timezone "${TZ_NAME}" >/dev/null 2>&1 || true
else
  ln -sf "/usr/share/zoneinfo/${TZ_NAME}" /etc/localtime 2>/dev/null || true
fi

echo ">>> Python-Version prüfen (>= 3.10 erforderlich) ..."
python3 -c 'import sys; assert sys.version_info >= (3, 10), "Python >= 3.10 nötig"' || die "Python zu alt."
echo "    Python $(python3 -c 'import sys; print("%d.%d" % sys.version_info[:2])')"

node_major() {
  local v=""
  v=$(node -v 2>/dev/null || true)
  v="${v#v}"
  echo "${v%%.*}"
}
NODE_MAJOR="$(node_major)"
if ! [[ "$NODE_MAJOR" =~ ^[0-9]+$ ]] || (( NODE_MAJOR < NODE_MIN_MAJOR )); then
  echo ">>> Debian-Node.js zu alt (${NODE_MAJOR:-0}) – installiere Node.js 22 von NodeSource ..."
  curl -fsSL --retry 3 "https://deb.nodesource.com/setup_22.x" -o /tmp/nodesource-setup.sh
  bash /tmp/nodesource-setup.sh >/dev/null
  apt_get install -y -qq nodejs >/dev/null
  rm -f /tmp/nodesource-setup.sh
  NODE_MAJOR="$(node_major)"
  if ! [[ "$NODE_MAJOR" =~ ^[0-9]+$ ]] || (( NODE_MAJOR < NODE_MIN_MAJOR )); then
    die "Node.js >= ${NODE_MIN_MAJOR} konnte nicht installiert werden."
  fi
fi
echo "    node: $(node -v 2>/dev/null || echo unbekannt)  npm: $(npm -v 2>/dev/null || echo unbekannt)"

echo ">>> DNS festschreiben (DHCP-DNS ggf. unzuverlässig) ..."
mkdir -p /etc/dhcp/dhclient-enter-hooks.d
printf '# RevierCockpit: resolv.conf nicht von DHCP überschreiben lassen\nmake_resolv_conf() { :; }\n' > /etc/dhcp/dhclient-enter-hooks.d/no-dns
printf 'domain home.arpa\nsearch home.arpa\nnameserver %s\nnameserver 1.1.1.1\nnameserver 8.8.8.8\nnameserver 9.9.9.9\n' "${HOST_DNS}" > /etc/resolv.conf

echo ">>> RevierCockpit-Quellcode von GitHub laden ..."
curl -fSL --retry 3 "${SOURCE_TARBALL_URL}" -o /tmp/reviercockpit.tar.gz
rm -rf /tmp/reviercockpit-src && mkdir -p /tmp/reviercockpit-src
tar -xzf /tmp/reviercockpit.tar.gz -C /tmp/reviercockpit-src --strip-components=1
if [[ ! -f /tmp/reviercockpit-src/app/main.py || ! -f /tmp/reviercockpit-src/app/requirements.txt || ! -d /tmp/reviercockpit-src/frontend ]]; then
  die "Unerwartete Repo-Struktur: app/main.py, app/requirements.txt oder frontend fehlt im Tarball."
fi
if [[ ! -f /tmp/reviercockpit-src/deploy/reviercockpit.service ]]; then
  die "deploy/reviercockpit.service fehlt im Tarball."
fi
if [[ ! -f /tmp/reviercockpit-src/deploy/reviercockpit-https.service ]]; then
  die "deploy/reviercockpit-https.service fehlt im Tarball."
fi

rm -rf /opt/reviercockpit/app /opt/reviercockpit/frontend
mkdir -p /opt/reviercockpit/app /opt/reviercockpit/frontend
cp -a /tmp/reviercockpit-src/app/. /opt/reviercockpit/app/
cp -a /tmp/reviercockpit-src/frontend/. /opt/reviercockpit/frontend/
rm -rf /opt/reviercockpit/frontend/node_modules
install -m 0644 /tmp/reviercockpit-src/deploy/reviercockpit.service /etc/systemd/system/reviercockpit.service
install -m 0644 /tmp/reviercockpit-src/deploy/reviercockpit-https.service /etc/systemd/system/reviercockpit-https.service
echo "    Quellcode nach ${INSTALL_DIR:-/opt/reviercockpit} kopiert (Daten in /var/lib/reviercockpit bleiben erhalten)."

echo ">>> Python-Umgebung anlegen + Abhängigkeiten installieren ..."
python3 -m venv /opt/reviercockpit/.venv
/opt/reviercockpit/.venv/bin/pip install --quiet --upgrade pip
/opt/reviercockpit/.venv/bin/pip install --quiet --no-cache-dir -r /opt/reviercockpit/app/requirements.txt
if ! /opt/reviercockpit/.venv/bin/python -c 'import fastapi, uvicorn, sqlite3' 2>/dev/null; then
  die "Python-Abhängigkeiten konnten nicht importiert werden."
fi

echo ">>> Frontend bauen (npm ci + vite build) ..."
cd /opt/reviercockpit/frontend
if [[ -f package-lock.json ]]; then
  if ! npm ci --no-audit --no-fund --loglevel=error; then
    echo "    npm ci fehlgeschlagen – versuche npm install ..."
    npm install --no-audit --no-fund --loglevel=error
  fi
else
  npm install --no-audit --no-fund --loglevel=error
fi
npm run build
if [[ ! -f /opt/reviercockpit/frontend/dist/index.html ]]; then
  die "Frontend-Build fehlgeschlagen: /opt/reviercockpit/frontend/dist/index.html fehlt."
fi
rm -rf /opt/reviercockpit/frontend/node_modules
echo "    Frontend gebaut."

echo ">>> Systemuser, Datenverzeichnis, Laufzeit-Env ..."
if ! id -u reviercockpit &>/dev/null; then
  useradd --system --home-dir /var/lib/reviercockpit --no-create-home --shell /usr/sbin/nologin reviercockpit
fi
mkdir -p /var/lib/reviercockpit
cat > /opt/reviercockpit/.env.runtime <<ENVEOF
RC_PORT=${PORT}
RC_HTTPS_PORT=${HTTPS_PORT}
RC_DATA_DIR=/var/lib/reviercockpit
RC_FRONTEND_DIST=/opt/reviercockpit/frontend/dist
RC_COOKIE_SECURE=0
PYTHONUNBUFFERED=1
PYTHONDONTWRITEBYTECODE=1
ENVEOF

APP_VER=$(cd /opt/reviercockpit && /opt/reviercockpit/.venv/bin/python -c 'import app; print(app.__version__)' 2>/dev/null || echo "1.0.0")
echo "$APP_VER" > /opt/reviercockpit/.version

chown -R root:root /opt/reviercockpit
chmod -R a+rX /opt/reviercockpit
chown root:reviercockpit /opt/reviercockpit/.env.runtime
chmod 640 /opt/reviercockpit/.env.runtime
chown -R reviercockpit:reviercockpit /var/lib/reviercockpit
chmod 750 /var/lib/reviercockpit

echo ">>> HTTPS-Zertifikat für PWA/Offline (Port ${HTTPS_PORT}) ..."
mkdir -p /etc/ssl/reviercockpit
CT_PRIMARY_IP=$(hostname -I 2>/dev/null | awk '{print $1}')
if [[ -z "$CT_PRIMARY_IP" ]]; then CT_PRIMARY_IP="127.0.0.1"; fi
CERT_FILE=/etc/ssl/reviercockpit/reviercockpit.crt
KEY_FILE=/etc/ssl/reviercockpit/reviercockpit.key
NEED_CERT=0
if [[ ! -s "$CERT_FILE" || ! -s "$KEY_FILE" ]]; then NEED_CERT=1; fi
if [[ "$NEED_CERT" == "0" ]] && ! openssl x509 -in "$CERT_FILE" -noout -ext subjectAltName 2>/dev/null | grep -q "IP Address:${CT_PRIMARY_IP}"; then
  NEED_CERT=1
fi
if [[ "$NEED_CERT" == "1" ]]; then
  openssl req -x509 -nodes -newkey rsa:2048 -days 825 \
    -keyout "$KEY_FILE" -out "$CERT_FILE" \
    -subj "/CN=reviercockpit" \
    -addext "subjectAltName=IP:${CT_PRIMARY_IP},IP:127.0.0.1,DNS:reviercockpit,DNS:localhost" >/dev/null 2>&1 \
    || die "HTTPS-Zertifikat konnte nicht erzeugt werden."
fi
chown root:reviercockpit "$KEY_FILE"
chmod 640 "$KEY_FILE"
chmod 644 "$CERT_FILE"
echo "    Zertifikat bereit (SAN: IP:${CT_PRIMARY_IP})."

echo ">>> Services aktivieren + starten ..."
systemctl daemon-reload
systemctl enable reviercockpit >/dev/null 2>&1 || true
systemctl enable reviercockpit-https >/dev/null 2>&1 || true
systemctl restart reviercockpit
systemctl restart reviercockpit-https

echo ">>> Healthcheck im Container (Port ${PORT}) ..."
PORT_OK=""
for _ in $(seq 1 120); do
  if curl -fsS -o /dev/null --max-time 2 "http://127.0.0.1:${PORT}/health"; then
    PORT_OK=1
    break
  fi
  sleep 1
done
if [[ -z "$PORT_OK" ]]; then
  die "reviercockpit lauscht nach Start nicht auf Port ${PORT}. Debug: journalctl -u reviercockpit -e && ss -tlnp | grep ${PORT}"
fi
echo ">>> Healthcheck OK (HTTP 200 auf /health)."

echo ">>> Healthcheck HTTPS im Container (Port ${HTTPS_PORT}) ..."
HTTPS_OK=""
for _ in $(seq 1 120); do
  if curl -kfsS -o /dev/null --max-time 2 "https://127.0.0.1:${HTTPS_PORT}/health"; then
    HTTPS_OK=1
    break
  fi
  sleep 1
done
if [[ -z "$HTTPS_OK" ]]; then
  die "HTTPS-PWA-Endpunkt lauscht nach Start nicht auf Port ${HTTPS_PORT}. Debug: journalctl -u reviercockpit-https -e && ss -tlnp | grep ${HTTPS_PORT}"
fi
echo ">>> HTTPS-Healthcheck OK (HTTP 200 auf https://127.0.0.1:${HTTPS_PORT}/health)."

rm -rf /tmp/reviercockpit-src /tmp/reviercockpit.tar.gz /tmp/nodesource-setup.sh
echo ">>> Setup abgeschlossen."
INNEREOF
}

run_inner_setup() {
  CURRENT_STAGE="App-Installation"
  local ct_id="$1" host_dns=""
  header "⚙️  Installiere RevierCockpit im Container ${ct_id}"
  host_dns=$(grep -h '^nameserver' /etc/resolv.conf 2>/dev/null \
             | awk '{print $2}' | grep -v '^127\.' | head -n1 || true)
  if [[ -z "$host_dns" ]]; then host_dns="1.1.1.1"; fi
  write_inner_script
  pct push "$ct_id" "$TMP_DIR/setup-inner.sh" /root/setup-inner.sh
  # Variablen via env in den Container (kein Expansion-Heredoc → keine Escaping-Gruben).
  # set -o pipefail: ein Crash im Inner-Script darf nicht durch `tee` maskiert werden.
  pct exec "$ct_id" -- env PORT="$APP_PORT" HTTPS_PORT="$HTTPS_PORT" HOST_DNS="$host_dns" \
      SOURCE_TARBALL_URL="$SOURCE_TARBALL_URL" NODE_MIN_MAJOR="$NODE_MIN_MAJOR" \
      TZ_NAME="$TZ_NAME" REPO_OWNER="$REPO_OWNER" REPO_NAME="$REPO_NAME" \
      bash -c 'set -o pipefail; bash /root/setup-inner.sh 2>&1 | tee /var/log/reviercockpit-setup.log'
}

get_installed_version() {
  local v=""
  v=$(pct exec "$1" -- sh -c 'cat /opt/reviercockpit/.version 2>/dev/null' 2>/dev/null \
      | tr -d '[:space:]' || true)
  if [[ -n "$v" ]]; then echo "$v"; fi
}

# ── Verifikation ───────────────────────────────────────────────────────────
verify_installation() {
  CURRENT_STAGE="Verifikation"
  local ct_id="$1" tries=0 code="" https_code="" ct_ip="" host_code="" host_https="" diag=""

  header "✅ Verifikation"

  while true; do
    if pct exec "$ct_id" -- systemctl is-active --quiet "$SERVICE_NAME" 2>/dev/null; then
      ok "Service ${SERVICE_NAME} läuft (Web/API auf Port ${APP_PORT})"
      break
    fi
    tries=$((tries + 1))
    if (( tries >= 120 )); then
      diag=$(pct exec "$ct_id" -- sh -c "journalctl -u ${SERVICE_NAME} -n 30 --no-pager 2>/dev/null || true" 2>/dev/null || true)
      die "Service ${SERVICE_NAME} läuft nicht.
${diag}
  Debug: pct exec ${ct_id} -- journalctl -u ${SERVICE_NAME} -e"
    fi
    sleep 1
  done

  if pct exec "$ct_id" -- test -f /opt/reviercockpit/frontend/dist/index.html 2>/dev/null; then
    ok "Frontend-Build vorhanden (/opt/reviercockpit/frontend/dist/index.html)"
  else
    die "Frontend-Build fehlt im Container – Build fehlgeschlagen.
  Debug: pct exec ${ct_id} -- tail -n 50 /var/log/reviercockpit-setup.log"
  fi

  tries=0
  while true; do
    code=$(pct exec "$ct_id" -- curl -s -o /dev/null --max-time 3 -w '%{http_code}' \
           "http://127.0.0.1:${APP_PORT}${HEALTH_PATH}" 2>/dev/null || true)
    if [[ "$code" == "200" ]]; then
      ok "Web-UI/API antwortet im Container (HTTP 200 auf ${HEALTH_PATH})"
      break
    fi
    tries=$((tries + 1))
    if (( tries >= 120 )); then
      diag=$(pct exec "$ct_id" -- sh -c "
          echo '--- Listener auf Port ${APP_PORT} (ss -tlnp) ---'
          ss -tlnp 2>/dev/null | grep -E '[:.]${APP_PORT}' || echo '  (KEIN Listener auf Port ${APP_PORT})'
          echo '--- journalctl -u ${SERVICE_NAME} (letzte Zeilen) ---'
          journalctl -u ${SERVICE_NAME} --no-pager 2>/dev/null | tail -n 12 || true" 2>/dev/null || true)
      die "Web-UI/API antwortet nicht (letzter HTTP-Code: ${code:-unbekannt}) auf Port ${APP_PORT}.

${diag}
  Debug: pct exec ${ct_id} -- journalctl -u ${SERVICE_NAME} -e"
    fi
    sleep 1
  done

  tries=0
  while true; do
    if pct exec "$ct_id" -- systemctl is-active --quiet "$HTTPS_SERVICE_NAME" 2>/dev/null; then
      ok "Service ${HTTPS_SERVICE_NAME} läuft (HTTPS/PWA auf Port ${HTTPS_PORT})"
      break
    fi
    tries=$((tries + 1))
    if (( tries >= 120 )); then
      diag=$(pct exec "$ct_id" -- sh -c "journalctl -u ${HTTPS_SERVICE_NAME} -n 30 --no-pager 2>/dev/null || true" 2>/dev/null || true)
      die "Service ${HTTPS_SERVICE_NAME} läuft nicht.
${diag}
  Debug: pct exec ${ct_id} -- journalctl -u ${HTTPS_SERVICE_NAME} -e"
    fi
    sleep 1
  done

  tries=0
  while true; do
    https_code=$(pct exec "$ct_id" -- curl -k -s -o /dev/null --max-time 3 -w '%{http_code}' \
           "https://127.0.0.1:${HTTPS_PORT}${HEALTH_PATH}" 2>/dev/null || true)
    if [[ "$https_code" == "200" ]]; then
      ok "HTTPS/PWA antwortet im Container (HTTP 200 auf https://127.0.0.1:${HTTPS_PORT}${HEALTH_PATH})"
      break
    fi
    tries=$((tries + 1))
    if (( tries >= 120 )); then
      diag=$(pct exec "$ct_id" -- sh -c "
          echo '--- Listener auf Port ${HTTPS_PORT} (ss -tlnp) ---'
          ss -tlnp 2>/dev/null | grep -E '[:.]${HTTPS_PORT}' || echo '  (KEIN Listener auf Port ${HTTPS_PORT})'
          echo '--- journalctl -u ${HTTPS_SERVICE_NAME} (letzte Zeilen) ---'
          journalctl -u ${HTTPS_SERVICE_NAME} --no-pager 2>/dev/null | tail -n 12 || true" 2>/dev/null || true)
      die "HTTPS/PWA antwortet nicht (letzter HTTP-Code: ${https_code:-unbekannt}) auf Port ${HTTPS_PORT}.

${diag}
  Debug: pct exec ${ct_id} -- journalctl -u ${HTTPS_SERVICE_NAME} -e"
    fi
    sleep 1
  done

  ct_ip=$(get_ct_ip "$ct_id")
  if [[ -n "$ct_ip" ]]; then
    host_code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 \
                "http://${ct_ip}:${APP_PORT}${HEALTH_PATH}" || true)
    if [[ "$host_code" == "200" ]]; then
      ok "Vom Host erreichbar: http://${ct_ip}:${APP_PORT} (HTTP 200)"
    else
      warn "Im Container OK, aber vom Proxmox-Host nicht erreichbar (HTTP ${host_code:-000} über http://${ct_ip}:${APP_PORT})."
      info "Prüfe CT-Firewall/Bridge: pct config ${ct_id} | grep -E 'net0|firewall'"
    fi
    host_https=$(curl -k -s -o /dev/null -w '%{http_code}' --max-time 5 \
                "https://${ct_ip}:${HTTPS_PORT}${HEALTH_PATH}" || true)
    if [[ "$host_https" == "200" ]]; then
      ok "PWA/Offline per HTTPS vom Host erreichbar: https://${ct_ip}:${HTTPS_PORT} (HTTP 200)"
    else
      warn "HTTPS/PWA vom Proxmox-Host nicht erreichbar (HTTP ${host_https:-000} über https://${ct_ip}:${HTTPS_PORT})."
      info "Prüfe CT-Firewall/Bridge: pct config ${ct_id} | grep -E 'net0|firewall'"
    fi
  fi
}

# ── Zusammenfassung ────────────────────────────────────────────────────────
print_summary() {
  header "🛰️  RevierCockpit ist bereit!"

  local ct_ip="" installed_version="" storage_info=""
  ct_ip=$(get_ct_ip "$CT_ID")
  if [[ -z "$ct_ip" ]]; then ct_ip="<IP-ADRESSE>"; fi
  installed_version=$(get_installed_version "$CT_ID" || true)
  if [[ -z "$installed_version" ]]; then installed_version="1.0.0"; fi
  storage_info=$(pct config "$CT_ID" 2>/dev/null \
    | awk -F': ' '/^rootfs/ {split($2, a, ":"); print a[1]; exit}' || true)
  if [[ -z "$storage_info" ]]; then storage_info="$CT_STORAGE"; fi

  echo ""
  echo -e "  ${GN}${BOLD}════════════════════════════════════════════════════════════${CL}"
  echo -e "  ${GN}  🌐 Web-UI:      http://${ct_ip}:${APP_PORT}${CL}"
  echo -e "  ${GN}  📱 PWA/Offline: https://${ct_ip}:${HTTPS_PORT}  (Zertifikat einmal akzeptieren)${CL}"
  echo -e "  ${GN}  🔌 API-Health:  http://${ct_ip}:${APP_PORT}${HEALTH_PATH}${CL}"
  echo -e "  ${GN}  🐚 Terminal:    pct enter ${CT_ID}${CL}"
  if [[ -n "$CT_PASSWORD" ]]; then
    echo -e "  ${GN}  🔑 Root-PW:     ${CT_PASSWORD}${CL}"
  fi
  echo -e "  ${GN}  📦 RevierCockpit: v${installed_version} (${REPO_OWNER}/${REPO_NAME})${CL}"
  echo -e "  ${GN}  📊 Ressourcen:  ${CT_CORES} vCPU, ${CT_MEMORY} MB RAM, ${CT_ROOTFS} GB Disk (${storage_info})${CL}"
  echo -e "  ${GN}  📁 App:         ${INSTALL_DIR}${CL}"
  echo -e "  ${GN}  💾 Daten:       ${DATA_DIR} (im CT, bleibt bei --update)${CL}"
  echo -e "  ${GN}  🔧 Installer:   v${INSTALLER_VERSION}${CL}"
  echo -e "  ${GN}${BOLD}════════════════════════════════════════════════════════════${CL}"
  echo ""
  echo -e "  ${CY}Nächste Schritte:${CL}"
  echo "  1. https://${ct_ip}:${HTTPS_PORT} im Browser öffnen (Zertifikatswarnung einmal akzeptieren):"
  echo "     Admin-Konto, Reviername, Standort/Ortssuche und Revierradius festlegen"
  echo "  2. Karte startet am Standort mit eingezeichnetem Umkreis; Einrichtungen setzen"
  echo "  3. Offline-Karten im Kartenpanel 🗺️ für den Ausschnitt herunterladen"
  echo "  4. Tagebuch, Sichtungen, Strecke (mit Waffen), Ansitzplanung und Aufgaben pflegen"
  echo "  5. Weitere Jäger/Gäste unter Einstellungen → Benutzer anlegen"
  echo ""
  echo -e "  ${CY}Wichtig:${CL} Die PWA läuft über HTTPS (Port ${HTTPS_PORT}) komplett offline – inklusive"
  echo "  Service Worker, App-Installation und GPS. Das selbstsignierte Zertifikat muss pro Gerät"
  echo "  einmal im Browser bestätigt werden. http://${ct_ip}:${APP_PORT} bleibt als LAN-Zugang ohne"
  echo "  Zertifikatswarnung verfügbar (Daten offline via IndexedDB, aber ohne PWA-Offline-Start)."
  echo ""
  echo -e "  ${CY}Nützliche Befehle (exakt kopierbar):${CL}"
  echo "  Status:    ${ONE_LINER} -- --status"
  echo "  Update:    ${ONE_LINER} -- --update"
  echo "  Deinstall: ${ONE_LINER} -- --uninstall"
  echo "  Logs:      pct exec ${CT_ID} -- journalctl -u ${SERVICE_NAME} -f"
}

# ── Install ────────────────────────────────────────────────────────────────
do_install() {
  header "🛰️  Installiere RevierCockpit (LXC)"
  info "Installer-Version: v${INSTALLER_VERSION}"
  require_root
  require_pct
  validate_args

  local existing=""
  existing=$(find_ct_id_by_hostname || true)
  if [[ -n "$existing" ]]; then
    if [[ "$FORCE_RECREATE" == "true" ]]; then
      warn "Container ${existing} (${CT_HOSTNAME}) existiert – --force: wird vor der Neuinstallation gelöscht."
      EXISTING_CT_ID="$existing"
      if [[ -z "$CT_ID" ]]; then CT_ID="$existing"; fi
    else
      if (( NON_INTERACTIVE == 0 )) && [[ "$ASSUME_YES" != "true" ]] && [[ -t 0 ]]; then
        if ask_yes_no "Container ${existing} (${CT_HOSTNAME}) existiert bereits – Update ausführen?" "j"; then
          CT_ID="$existing"
          do_update
          return 0
        fi
      fi
      die "Container ${existing} mit Hostname '${CT_HOSTNAME}' existiert bereits.
  Update:         ${ONE_LINER} -- --update
  Neu aufsetzen:  ${ONE_LINER} -- --force"
    fi
  fi

  if [[ -z "$CT_ID" ]]; then
    CT_ID=$(find_free_id)
    info "Nächste freie CT-ID: ${CT_ID}"
  fi

  prompt_install_options
  validate_ctid_for_install "$CT_ID"

  if [[ -z "$CT_PASSWORD" ]]; then
    CT_PASSWORD=$(openssl rand -base64 12 2>/dev/null | tr -d '/+=' | cut -c1-16 || true)
    if [[ -z "$CT_PASSWORD" ]]; then CT_PASSWORD="reviercockpit-$(date +%s)"; fi
  fi
  resolve_sshkey

  if [[ -n "$EXISTING_CT_ID" && "$FORCE_RECREATE" == "true" ]]; then
    if id_in_use "$EXISTING_CT_ID"; then
      warn "Lösche vorhandenen Container ${EXISTING_CT_ID} (--force) ..."
      pct stop "$EXISTING_CT_ID" >/dev/null 2>&1 || true
      pct destroy "$EXISTING_CT_ID" --purge || die "Vorhandener Container ${EXISTING_CT_ID} konnte nicht gelöscht werden."
    fi
    if [[ "$CT_ID" != "$EXISTING_CT_ID" ]]; then
      validate_ctid_for_install "$CT_ID"
    fi
  fi

  select_storage
  select_template
  create_container
  wait_for_ct_ip "$CT_ID"
  verify_ct_dns "$CT_ID"
  run_inner_setup "$CT_ID"
  verify_installation "$CT_ID"
  print_summary
}

# ── Update ─────────────────────────────────────────────────────────────────
do_update() {
  CURRENT_STAGE="Update"
  header "🔄 Update RevierCockpit"
  require_root
  require_pct
  validate_args
  resolve_ct_id_or_die
  ensure_ct_running "$CT_ID"

  if [[ "$PORT_SET" != "true" ]]; then
    local detected=""
    detected=$(get_ct_port "$CT_ID")
    if [[ -n "$detected" ]]; then APP_PORT="$detected"; fi
  fi
  if ! [[ "$APP_PORT" =~ ^[0-9]+$ ]] || (( APP_PORT < 1024 || APP_PORT > 65535 )); then
    APP_PORT="8801"
  fi
  if [[ "$HTTPS_PORT_SET" != "true" ]]; then
    local detected_https=""
    detected_https=$(get_ct_https_port "$CT_ID")
    if [[ -n "$detected_https" ]]; then HTTPS_PORT="$detected_https"; fi
  fi
  if ! [[ "$HTTPS_PORT" =~ ^[0-9]+$ ]] || (( HTTPS_PORT < 1024 || HTTPS_PORT > 65535 )); then
    HTTPS_PORT="8443"
  fi
  if [[ "$HTTPS_PORT" == "$APP_PORT" ]]; then
    die "HTTP-Port und HTTPS-Port dürfen nicht identisch sein (beide '${APP_PORT}'); --https-port setzen."
  fi

  verify_ct_dns "$CT_ID"
  run_inner_setup "$CT_ID"
  verify_installation "$CT_ID"
  ok "Update abgeschlossen – Daten und Einstellungen unter ${DATA_DIR} blieben erhalten."
  print_summary
}

# ── Uninstall ──────────────────────────────────────────────────────────────
do_uninstall() {
  CURRENT_STAGE="Deinstallation"
  header "🗑️  Deinstalliere RevierCockpit"
  require_root
  require_pct

  if [[ -n "$CT_ID" ]]; then
    if ! [[ "$CT_ID" =~ ^[0-9]+$ ]]; then
      die "CT-ID '${CT_ID}' ist nicht numerisch."
    fi
    if ! id_in_use "$CT_ID"; then
      warn "Container ${CT_ID} existiert nicht – nichts zu tun."
      return 0
    fi
  else
    CT_ID=$(find_ct_id_by_hostname || true)
    if [[ -z "$CT_ID" ]]; then
      warn "Kein Container mit Hostname '${CT_HOSTNAME}' gefunden – nichts zu tun."
      return 0
    fi
  fi

  warn "Container ${CT_ID} (${CT_HOSTNAME}) wird GESTOPPT und GELÖSCHT."
  warn "RevierCockpit-Daten, Benutzer und Einstellungen liegen im Container – sie gehen dabei verloren."
  if [[ "$ASSUME_YES" != "true" ]]; then
    local answer=""
    if ! read -r -t 60 -p "Wirklich löschen? (ja/NEIN): " answer; then
      die "Keine Bestätigung erhalten (nicht-interaktiv?) – nichts gelöscht.
  Erzwingen: ${ONE_LINER} -- --uninstall --yes"
    fi
    if [[ "${answer,,}" != "ja" && "${answer,,}" != "j" ]]; then
      info "Abgebrochen – nichts gelöscht."
      return 0
    fi
  fi

  pct stop "$CT_ID" >/dev/null 2>&1 || true
  if ! pct destroy "$CT_ID" --purge; then
    die "Container ${CT_ID} konnte nicht gelöscht werden."
  fi
  ok "Container ${CT_ID} gelöscht."
}

# ── Status ─────────────────────────────────────────────────────────────────
do_status() {
  CURRENT_STAGE="Status"
  header "📊 Status RevierCockpit"
  info "Installer-Version: v${INSTALLER_VERSION}"
  require_root
  require_pct

  local ct_id=""
  if [[ -n "$CT_ID" ]]; then
    if ! [[ "$CT_ID" =~ ^[0-9]+$ ]]; then
      die "CT-ID '${CT_ID}' ist nicht numerisch."
    fi
    if ! id_in_use "$CT_ID"; then
      warn "Container ${CT_ID} existiert nicht."
      return 0
    fi
    ct_id="$CT_ID"
  else
    ct_id=$(find_ct_id_by_hostname || true)
    if [[ -z "$ct_id" ]]; then
      warn "Kein Container mit Hostname '${CT_HOSTNAME}' gefunden."
      info "Installieren: ${ONE_LINER}"
      return 0
    fi
  fi
  CT_ID="$ct_id"

  local state=""
  state=$(pct status "$ct_id" 2>/dev/null | awk '{print $2}' || true)
  pct list 2>/dev/null | awk -v id="$ct_id" -v st="$state" -v hn="$CT_HOSTNAME" \
    '$1==id {print "Container:  " $1 " (" hn ") – " st}' || true

  if [[ "$state" != "running" ]]; then
    warn "Container ${ct_id} ist nicht gestartet (${state:-unbekannt}) – Service/Version/Web-UI ohne Start nicht prüfbar."
    info "Starten:    pct start ${ct_id}"
    return 0
  fi

  local port="" https_port=""
  port=$(get_ct_port "$ct_id")
  if [[ -z "$port" ]]; then port="$APP_PORT"; fi
  https_port=$(get_ct_https_port "$ct_id")
  if [[ -z "$https_port" ]]; then https_port="$HTTPS_PORT"; fi

  if pct exec "$ct_id" -- systemctl is-active --quiet "$SERVICE_NAME" 2>/dev/null; then
    ok "Service:    ${SERVICE_NAME} läuft (Port ${port})"
  else
    err "Service:    ${SERVICE_NAME} läuft NICHT"
    info "Logs:       pct exec ${ct_id} -- journalctl -u ${SERVICE_NAME} -e"
  fi
  if pct exec "$ct_id" -- systemctl is-active --quiet "$HTTPS_SERVICE_NAME" 2>/dev/null; then
    ok "HTTPS/PWA:  ${HTTPS_SERVICE_NAME} läuft (Port ${https_port})"
  else
    err "HTTPS/PWA:  ${HTTPS_SERVICE_NAME} läuft NICHT"
    info "Logs:       pct exec ${ct_id} -- journalctl -u ${HTTPS_SERVICE_NAME} -e"
  fi

  local installed_version=""
  installed_version=$(get_installed_version "$ct_id" || true)
  if [[ -n "$installed_version" ]]; then
    info "Version:    RevierCockpit v${installed_version}"
  else
    warn "Version:    nicht ermittelbar (App installiert?)"
  fi

  local ct_ip=""
  ct_ip=$(get_ct_ip "$ct_id")
  if [[ -n "$ct_ip" ]]; then
    local code=""
    code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "http://${ct_ip}:${port}${HEALTH_PATH}" || true)
    if [[ "$code" == "200" ]]; then
      ok "Web-UI:     http://${ct_ip}:${port}  (HTTP ${code})"
    else
      warn "Web-UI:     http://${ct_ip}:${port}  (HTTP ${code:-000} – nicht erreichbar)"
    fi
    local https_code=""
    https_code=$(curl -k -s -o /dev/null -w '%{http_code}' --max-time 5 "https://${ct_ip}:${https_port}${HEALTH_PATH}" || true)
    if [[ "$https_code" == "200" ]]; then
      ok "PWA/Offline: https://${ct_ip}:${https_port}  (HTTP ${https_code})"
    else
      warn "PWA/Offline: https://${ct_ip}:${https_port}  (HTTP ${https_code:-000} – nicht erreichbar)"
    fi
  fi

  local data_info=""
  data_info=$(pct exec "$ct_id" -- sh -c 'du -sh /var/lib/reviercockpit 2>/dev/null | awk "{print \$1}"' 2>/dev/null | tr -d '[:space:]' || true)
  if [[ -n "$data_info" ]]; then
    info "Daten:      ${DATA_DIR} (${data_info})"
  fi
}

# ── Main ────────────────────────────────────────────────────────────────────
parse_args "$@"

if [[ "$UPDATE" == "true" && "$UNINSTALL" == "true" ]]; then
  die "--update und --uninstall können nicht kombiniert werden."
fi

if [[ "$STATUS_CHECK" == "true" ]]; then
  do_status
elif [[ "$UNINSTALL" == "true" ]]; then
  do_uninstall
elif [[ "$UPDATE" == "true" ]]; then
  do_update
else
  do_install
fi
