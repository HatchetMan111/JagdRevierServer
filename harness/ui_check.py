#!/usr/bin/env python3
"""RevierCockpit UI-, PWA- und Offline-Check mit Playwright.

Aufruf:
    python3 harness/ui_check.py --base-url http://127.0.0.1:8801 --out-dir /tmp/rc-ui
Optional:
    --docs-dir docs   speichert die besten Screenshots als preview.png / preview-mobile.png
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright, TimeoutError as PWTimeoutError

USERNAME = "admin"
PASSWORD = "RevierCockpit-Test-2026"
REVIER_NAME = "Waldrevier Sonnenberg"

RESULTS: list[tuple[bool, str, str]] = []
CONSOLE_ERRORS: list[str] = []


def fmt_distance(meters) -> str:
    value = int(round(float(meters)))
    if value < 1000:
        return f"{value} m"
    return f"{value / 1000:.2f}".replace(".", ",") + " km"


def check(name: str, cond: bool, detail: str = "") -> bool:
    RESULTS.append((bool(cond), name, detail))
    mark = "PASS" if cond else "FAIL"
    print(f"  [{mark}] {name}" + (f" – {detail}" if detail and not cond else ""))
    return bool(cond)


def attach_error_listeners(page, label: str):
    def on_pageerror(err):
        CONSOLE_ERRORS.append(f"{label}: pageerror: {err}")

    def on_console(msg):
        if msg.type == "error":
            text = msg.text
            if "Failed to load resource" in text and "net::" in text:
                return
            if "ERR_INTERNET_DISCONNECTED" in text or "ERR_NETWORK" in text:
                return
            CONSOLE_ERRORS.append(f"{label}: console.error: {text}")

    page.on("pageerror", on_pageerror)
    page.on("console", on_console)


def measure(page) -> dict:
    return page.evaluate(
        r"""
        () => {
          const vw = window.innerWidth;
          const doc = document.documentElement;
          const body = document.body;
          const scrollWidth = Math.max(doc.scrollWidth, body ? body.scrollWidth : 0);
          const overflow = [];
          const excluded = (el) =>
            Boolean(el.closest('.leaflet-container, .map-panel, .modal, .toast-stack'));
          for (const el of document.querySelectorAll('body *')) {
            const r = el.getBoundingClientRect();
            if (r.width < 1 || r.height < 1) continue;
            const cs = getComputedStyle(el);
            if (cs.visibility === 'hidden' || cs.display === 'none') continue;
            if (excluded(el)) continue;
            if (r.right > vw + 0.5 || r.left < -0.5) {
              overflow.push({tag: el.tagName, cls: String(el.className || '').slice(0, 70), left: Math.round(r.left), right: Math.round(r.right)});
              if (overflow.length >= 6) break;
            }
          }
          const smallInputs = [];
          for (const el of document.querySelectorAll('input, select, textarea')) {
            const r = el.getBoundingClientRect();
            if (r.width < 1 || r.height < 1) continue;
            if (el.type === 'hidden' || el.type === 'checkbox' || el.type === 'radio') continue;
            const cs = getComputedStyle(el);
            if (cs.visibility === 'hidden' || cs.display === 'none') continue;
            if (parseFloat(cs.fontSize) < 16) smallInputs.push({tag: el.tagName, type: el.type, fs: cs.fontSize});
          }
          const smallTargets = [];
          for (const el of document.querySelectorAll('button')) {
            const r = el.getBoundingClientRect();
            if (r.width < 1 || r.height < 1) continue;
            const cs = getComputedStyle(el);
            if (cs.visibility === 'hidden' || cs.display === 'none' || cs.pointerEvents === 'none') continue;
            if (el.closest('.leaflet-container')) continue;
            if (r.height < 40 || r.width < 40) {
              smallTargets.push({cls: String(el.className || '').slice(0, 60), w: Math.round(r.width), h: Math.round(r.height), txt: String(el.innerText || '').trim().slice(0, 24)});
            }
          }
          const htmlStyle = getComputedStyle(document.documentElement);
          const bodyStyle = getComputedStyle(body);
          window.scrollTo(200, 0);
          const scrollX = window.scrollX;
          return {
            vw,
            scrollWidth,
            overflow,
            smallInputs,
            smallTargets,
            overflowX: htmlStyle.overflowX,
            overscrollX: bodyStyle.overscrollBehaviorX,
            scrollX,
          };
        }
        """
    )


def check_layout(page, label: str):
    m = measure(page)
    ok = True
    ok &= check(f"{label}: kein horizontales Scrollen", m["scrollWidth"] <= m["vw"], f"scrollWidth={m['scrollWidth']} > vw={m['vw']}")
    ok &= check(f"{label}: scrollX bleibt 0", m["scrollX"] == 0, f"scrollX={m['scrollX']}")
    ok &= check(f"{label}: keine Überläufer", not m["overflow"], json.dumps(m["overflow"][:3], ensure_ascii=False))
    ok &= check(f"{label}: Inputs >= 16px", not m["smallInputs"], json.dumps(m["smallInputs"][:3]))
    ok &= check(f"{label}: Touch-Ziele >= 40px", not m["smallTargets"], json.dumps(m["smallTargets"][:3], ensure_ascii=False))
    ok &= check(f"{label}: overflow-x clip", m["overflowX"] == "clip", f"overflowX={m['overflowX']}")
    ok &= check(f"{label}: overscroll-behavior-x none", m["overscrollX"] == "none", f"overscrollX={m['overscrollX']}")
    return ok


def api_status(base: str, insecure: bool = False) -> dict:
    import ssl
    import urllib.request

    ctx = ssl._create_unverified_context() if insecure else None
    with urllib.request.urlopen(f"{base}/api/auth/status", timeout=10, context=ctx) as res:
        return json.loads(res.read().decode("utf-8"))


def wait_map(page, require_markers=True):
    page.wait_for_selector(".map-shell .leaflet-container", timeout=20000)
    if require_markers:
        page.wait_for_selector(".rc-marker", timeout=20000)
    page.wait_for_function(
        "() => document.querySelectorAll('.leaflet-tile-loaded').length >= 3 || document.querySelectorAll('img.leaflet-tile').length >= 3",
        timeout=20000,
    )
    page.wait_for_timeout(1200)


def do_setup(page, base: str):
    page.goto(base, wait_until="domcontentloaded")
    page.wait_for_selector(".auth-page", timeout=15000)
    page.get_by_label("Benutzername").fill(USERNAME)
    page.get_by_label("Anzeigename").fill("Revierverwalter")
    page.get_by_label("Reviername").fill(REVIER_NAME)

    # Browser-Standort (GPS) im Secure Context von localhost testen.
    page.context.grant_permissions(["geolocation"])
    page.context.set_geolocation({"latitude": 52.52, "longitude": 13.405})
    page.get_by_role("button", name="Meinen Standort verwenden").click()
    page.wait_for_function(
        "() => document.querySelector('input[placeholder=\"z. B. 48.7758\"]')?.value === '52.520000'",
        timeout=10000,
    )
    check(
        "Setup: Browser-Standort übernimmt Koordinaten",
        page.get_by_label("Breitengrad").input_value() == "52.520000"
        and page.get_by_label("Längengrad").input_value() == "13.405000",
        f'{page.get_by_label("Breitengrad").input_value()}/{page.get_by_label("Längengrad").input_value()}',
    )

    # Ortssuche deterministisch testen (echter Open-Meteo-Aufruf ist im Backend-Test gemockt).
    page.route(
        "**/api/geo/search**",
        lambda route: route.fulfill(
            status=200,
            content_type="application/json",
            body=json.dumps(
                {
                    "results": [
                        {
                            "name": "Stuttgart",
                            "admin1": "Baden-Württemberg",
                            "country": "Deutschland",
                            "label": "Stuttgart, Baden-Württemberg, Deutschland",
                            "latitude": 48.7758,
                            "longitude": 9.1829,
                        }
                    ]
                }
            ),
        ),
    )
    page.get_by_label("Ort oder PLZ").fill("Stuttgart")
    page.get_by_role("button", name="Suchen").click()
    page.wait_for_selector(".geo-result", timeout=10000)
    page.locator(".geo-result").first.click()
    check(
        "Setup: Ortssuche übernimmt Koordinaten",
        page.get_by_label("Breitengrad").input_value() == "48.775800"
        and page.get_by_label("Längengrad").input_value() == "9.182900",
        f'{page.get_by_label("Breitengrad").input_value()}/{page.get_by_label("Längengrad").input_value()}',
    )
    page.unroute("**/api/geo/search**")
    page.get_by_label("Revierradius (km)").fill("3.5")
    page.get_by_label("Passwort").fill(PASSWORD)
    page.get_by_role("button", name="Revier einrichten").click()
    page.wait_for_selector(".app-shell", timeout=20000)
    wait_map(page, require_markers=False)
    revier = page.evaluate("async () => (await (await fetch('/api/sync')).json()).revier")
    check(
        "Setup: Standort, Radius & 48-Punkte-Umkreis gespeichert",
        abs(revier.get("center_lat", 0) - 48.7758) < 0.001
        and abs(revier.get("center_lng", 0) - 9.1829) < 0.001
        and revier.get("radius_km") == 3.5
        and len(revier.get("boundary", [])) == 48
        and "Stuttgart" in revier.get("location_name", ""),
        json.dumps({k: revier.get(k) for k in ("center_lat", "center_lng", "radius_km", "zoom", "location_name")}),
    )
    page.wait_for_selector(".leaflet-overlay-pane path", timeout=10000)
    check("Setup: Reviergrenze direkt auf Karte sichtbar", page.locator(".leaflet-overlay-pane path").count() >= 1)


def do_login(page, base: str):
    page.goto(base, wait_until="domcontentloaded")
    page.wait_for_selector(".auth-page, .app-shell", timeout=15000)
    if page.locator(".app-shell").count():
        return
    page.get_by_label("Benutzername").fill(USERNAME)
    page.get_by_label("Passwort").fill(PASSWORD)
    page.get_by_role("button", name="Anmelden").click()
    page.wait_for_selector(".app-shell", timeout=20000)
    wait_map(page, require_markers=False)


SEED_JS = r"""
async () => {
  const stateRes = await fetch('/api/sync');
  const state = await stateRes.json();
  const currentRevierMs = Date.parse(state.revier.updated_at);

  try {
    await fetch('/api/users', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({username: 'max.jaeger', display_name: 'Max Jäger', password: 'geheim-12345', role: 'member'})
    });
  } catch (e) {}

  const now = Date.now();
  const past = (minutes) => new Date(now - minutes * 60000).toISOString();
  const localAt = (dayOffset, hh, mm) => {
    const d = new Date();
    d.setDate(d.getDate() + dayOffset);
    d.setHours(hh, mm, 0, 0);
    return d.toISOString();
  };
  const dayStr = (offset) => {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };

  const m1 = '11111111-1111-4111-8111-111111111101';
  const m2 = '11111111-1111-4111-8111-111111111102';
  const m3 = '11111111-1111-4111-8111-111111111103';
  const m4 = '11111111-1111-4111-8111-111111111104';
  const m5 = '11111111-1111-4111-8111-111111111105';
  const m6 = '11111111-1111-4111-8111-111111111106';

  const w1 = '77777777-7777-4777-8777-777777777701';
  const w2 = '77777777-7777-4777-8777-777777777702';
  const nowDate = new Date(now);
  const jyStart = nowDate.getMonth() >= 3 ? nowDate.getFullYear() : nowDate.getFullYear() - 1;
  const jagdjahr = `${jyStart}/${jyStart + 1}`;
  const items = [
    {id: m1, kind: 'marker', data: {type: 'kanzel', name: 'Alte Eiche', note: 'Zugang über den Forstweg, freie Sicht auf die Lichtung.', lat: 50.8932, lng: 10.7272}, updated_at: past(60)},
    {id: m2, kind: 'marker', data: {type: 'hochsitz', name: 'Buchenhang', note: 'Für Schwarzwild am Morgen.', lat: 50.8958, lng: 10.7314}, updated_at: past(59)},
    {id: m3, kind: 'marker', data: {type: 'kanzel', name: 'Waldwiese', note: 'Ansitz für Abend- und Morgenpirsch.', lat: 50.8891, lng: 10.7242}, updated_at: past(58)},
    {id: m4, kind: 'marker', data: {type: 'wildkamera', name: 'Wechsel am Bach', note: 'Kamera 3 – Batterie 80 %.', lat: 50.8914, lng: 10.7338}, updated_at: past(57)},
    {id: m5, kind: 'marker', data: {type: 'kirrung', name: 'Talweg', note: 'Kirrung mit Salzlecke.', lat: 50.8872, lng: 10.7286}, updated_at: past(56)},
    {id: m6, kind: 'marker', data: {type: 'falle', name: 'Fichtenrand', note: 'Lebendfalle – täglich kontrollieren.', lat: 50.8951, lng: 10.7226}, updated_at: past(55)},
    {id: w1, kind: 'weapon', data: {name: 'Büchse .308', weapon_type: 'Büchse', caliber: '.308 Win', serial: 'RC-308-01', optic: '2,5–10×50', notes: 'Hauptwaffe für Rehwild und Schwarzwild.'}, updated_at: past(54.8)},
    {id: w2, kind: 'weapon', data: {name: 'Flinte 12/76', weapon_type: 'Flinte', caliber: '12/76', serial: '', optic: '', notes: 'Für Niederwild und Fuchs.'}, updated_at: past(54.6)},

    {id: '22222222-2222-4222-8222-222222222201', kind: 'sighting', data: {species: 'rehwild', count: 3, observed_at: past(125), distance_m: 120, weather_temp: 7, weather_wind_kmh: 14, weather_wind_dir: 315, weather_wind_label: 'NW', weather_code: 2, note: 'Ricke mit zwei Kitzen auf der Wiese.', lat: 50.8936, lng: 10.7291}, updated_at: past(54)},
    {id: '22222222-2222-4222-8222-222222222202', kind: 'sighting', data: {species: 'schwarzwild', count: 5, observed_at: past(1500), note: 'Rotte zieht Richtung Buchenhang.', lat: 50.8902, lng: 10.7321}, updated_at: past(53)},
    {id: '22222222-2222-4222-8222-222222222203', kind: 'sighting', data: {species: 'fuchs', count: 1, observed_at: past(180), distance_m: 64, weather_temp: 7, weather_wind_kmh: 14, weather_wind_dir: 315, weather_wind_label: 'NW', weather_code: 2, note: 'Fuchs am Waldrand.', lat: 50.8921, lng: 10.7254}, updated_at: past(52)},
    {id: '22222222-2222-4222-8222-222222222204', kind: 'sighting', data: {species: 'damwild', count: 2, observed_at: past(3100), note: 'Zwei Tiere auf dem Wechsel.', lat: 50.8865, lng: 10.7262}, updated_at: past(51)},

    {id: '33333333-3333-4333-8333-333333333301', kind: 'kill', data: {species: 'rehwild', sex: 'männlich', age: 'Altier', weight_kg: 18.5, weapon_id: w1, weapon_name: 'Büchse .308', caliber: '.308 Win', hunter: 'Max Jäger', area: 'Alte Eiche', distance_m: 80, weather_temp: 7, weather_wind_kmh: 14, weather_wind_dir: 315, weather_wind_label: 'NW', weather_code: 2, hunted_at: past(7400), note: 'Schuss auf 80 m, Flucht 30 m.', lat: 50.8933, lng: 10.7275}, updated_at: past(50)},
    {id: '33333333-3333-4333-8333-333333333302', kind: 'kill', data: {species: 'schwarzwild', sex: 'weiblich', age: 'Jungtier', weight_kg: 62.0, weapon_id: w1, weapon_name: 'Büchse .308', caliber: '.308 Win', hunter: 'Revierverwalter', area: 'Buchenhang', distance_m: 55, weather_temp: 7, weather_wind_kmh: 14, weather_wind_dir: 315, weather_wind_label: 'NW', weather_code: 2, hunted_at: past(2900), note: 'Überläufer, 62 kg.', lat: 50.8959, lng: 10.7311}, updated_at: past(49)},
    {id: '33333333-3333-4333-8333-333333333303', kind: 'kill', data: {species: 'damwild', sex: 'männlich', age: 'Altier', weight_kg: 74.0, weapon_id: w1, weapon_name: 'Büchse .308', caliber: '.308 Win', hunter: 'Max Jäger', area: 'Waldwiese', distance_m: 120, hunted_at: past(17300), note: 'Ansitz Waldwiese.', lat: 50.8888, lng: 10.7246}, updated_at: past(48)},

    {id: '44444444-4444-4444-8444-444444444401', kind: 'task', data: {title: 'Kirrung Talweg auffüllen', due_date: dayStr(1), assignee: 'Max Jäger', note: 'Mais und Salzlecke nachfüllen.', done: false}, updated_at: past(47)},
    {id: '44444444-4444-4444-8444-444444444402', kind: 'task', data: {title: 'Kanzel Alte Eiche streichen', due_date: dayStr(5), assignee: 'Revierverwalter', note: 'Holzschutzmittel steht im Geräteschuppen.', done: false}, updated_at: past(46)},
    {id: '44444444-4444-4444-8444-444444444403', kind: 'task', data: {title: 'Wildschaden am Feldrand prüfen', due_date: dayStr(-2), assignee: 'Max Jäger', note: 'Frische Fegestelle gemeldet.', done: false}, updated_at: past(45)},
    {id: '44444444-4444-4444-8444-444444444404', kind: 'task', data: {title: 'Sitzbretter kontrollieren', due_date: dayStr(-5), assignee: 'Revierverwalter', note: 'Erledigt vor der Drückjagd.', done: true}, updated_at: past(44)},

    {id: '88888888-8888-4888-8888-888888888801', kind: 'diary', data: {hunt_type: 'ansitz', occurred_at: past(7250), end_at: past(7120), marker_id: m1, marker_name: 'Alte Eiche', place: 'Alte Eiche', hunter: 'Max Jäger', weather: 'Nebel', temperature_c: 4, wind: 'NW 2, leicht', distance_m: 120, observation: 'Ricke mit Kitz auf der Lichtung, zog ruhig Richtung Waldrand.', harvest: '', notes: 'Ruhiger Morgen, gute Sicht trotz Nebel.'}, updated_at: past(40)},
    {id: '88888888-8888-4888-8888-888888888802', kind: 'diary', data: {hunt_type: 'pirsch', occurred_at: past(2900), end_at: past(2840), marker_id: '', marker_name: '', place: 'Buchenhang / Wechsel', hunter: 'Revierverwalter', weather: 'Bewölkt', temperature_c: 8, wind: 'W 4', distance_m: 55, observation: 'Frische Fährten und Wühlstellen am Wechsel.', harvest: 'Schwarzwild Überläufer 62 kg, Schuss auf 55 m', notes: 'Sofort nach dem Schuss geflüchtet, kurze Nachsuche.'}, updated_at: past(39)},
    {id: '88888888-8888-4888-8888-888888888803', kind: 'diary', data: {hunt_type: 'drueckjagd', occurred_at: past(17300), end_at: past(17180), marker_id: m3, marker_name: 'Waldwiese', place: 'Waldwiese', hunter: 'Max Jäger', weather: 'Regen', temperature_c: 9, wind: 'SW 5', distance_m: 110, observation: 'Damwild trat aus dem Fichtenbestand auf die Wiese.', harvest: 'Damwild Altier 74 kg', notes: 'Drückjagd mit drei Schützen, sauberer Schuss.'}, updated_at: past(38)},

    {id: '99999999-9999-4999-8999-999999999901', kind: 'plan', data: {jagdjahr, targets: {rehwild: 8, schwarzwild: 5, damwild: 3, fuchs: 4, rotwild: 2}}, updated_at: past(37)},
    {id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', kind: 'damage', data: {title: 'Wildschaden Maisfeld am Waldrand', damage_type: 'wildschaden', species: 'schwarzwild', detected_at: past(600), status: 'offen', reporter: 'Max Jäger', place: 'Feldrand Buchenhang', description: 'Frische Wühlstellen auf ca. 80 m², mehrere Fährten Richtung Wald.', lat: 50.8912, lng: 10.7352, photos: []}, updated_at: past(36)},
    {id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb01', kind: 'comment', data: {target_id: '33333333-3333-4333-8333-333333333301', target_kind: 'kill', text: 'Starker Bock – Trophäe bitte präparieren lassen.', author: 'Max Jäger', created_at: past(35)}, updated_at: past(35)},
    {id: 'cccccccc-cccc-4ccc-8ccc-cccccccccc01', kind: 'track', data: {name: 'Pirsch am Morgen', started_at: past(360), ended_at: past(300), points: [[50.8892, 10.7232], [50.8901, 10.7251], [50.8914, 10.7272], [50.8926, 10.7291], [50.8932, 10.7272]], distance_m: 420, duration_min: 60}, updated_at: past(34)},

    {id: '55555555-5555-4555-8555-555555555501', kind: 'booking', data: {marker_id: m1, marker_name: 'Alte Eiche', start_at: localAt(1, 6, 0), end_at: localAt(1, 8, 0), hunter: 'Max Jäger', note: 'Ansitz auf Rehwild.'}, updated_at: past(43)},
    {id: '55555555-5555-4555-8555-555555555502', kind: 'booking', data: {marker_id: m2, marker_name: 'Buchenhang', start_at: localAt(1, 6, 30), end_at: localAt(1, 8, 30), hunter: 'Revierverwalter', note: 'Schwarzwild-Wechsel.'}, updated_at: past(42)},
    {id: '55555555-5555-4555-8555-555555555503', kind: 'booking', data: {marker_id: m3, marker_name: 'Waldwiese', start_at: localAt(2, 17, 30), end_at: localAt(2, 20, 0), hunter: 'Max Jäger', note: 'Abendansitz.'}, updated_at: past(41)},
  ];

  const boundary = [
    [50.8992, 10.7182],
    [50.8994, 10.7375],
    [50.8912, 10.7421],
    [50.8841, 10.7332],
    [50.8852, 10.7211],
    [50.8918, 10.7164],
  ];
  const revier = {
    ...state.revier,
    name: 'Waldrevier Sonnenberg',
    center_lat: 50.892,
    center_lng: 10.728,
    zoom: 14,
    boundary,
    tile_layer: 'osm',
    updated_at: new Date(Math.max(Date.now(), currentRevierMs + 2)).toISOString(),
  };
  const res = await fetch('/api/sync', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({items, revier}),
  });
  return {status: res.status, body: await res.json()};
}
"""


def seed_demo(page):
    res = page.evaluate(SEED_JS)
    if res.get("status") != 200:
        raise RuntimeError(f"Seed fehlgeschlagen: {res}")
    page.reload(wait_until="domcontentloaded")
    page.wait_for_selector(".app-shell", timeout=20000)
    wait_map(page)


def run_pwa_and_offline(browser, base: str, out_dir: Path):
    print("\n── PWA & Offline ──")
    context = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, device_scale_factor=3)
    page = context.new_page()
    attach_error_listeners(page, "offline")
    page.goto(base, wait_until="domcontentloaded")
    page.wait_for_selector(".auth-page", timeout=15000)
    check_layout(page, "login 390px")

    # Login über UI (prüft auch den Login-Pfad)
    page.get_by_label("Benutzername").fill(USERNAME)
    page.get_by_label("Passwort").fill(PASSWORD)
    page.get_by_role("button", name="Anmelden").click()
    page.wait_for_selector(".app-shell", timeout=20000)
    wait_map(page, require_markers=False)

    meta = page.evaluate(
        r"""
        async () => {
          const link = document.querySelector('link[rel="manifest"]');
          const manifest = link ? await (await fetch(link.href)).json() : null;
          const swReady = 'serviceWorker' in navigator ? await navigator.serviceWorker.ready.then(() => true).catch(() => false) : false;
          const cachesKeys = 'caches' in window ? await caches.keys() : [];
          let cachedAssets = [];
          const appCache = cachesKeys.find((k) => k.startsWith('reviercockpit-'));
          if (appCache) {
            const cache = await caches.open(appCache);
            const reqs = await cache.keys();
            cachedAssets = reqs.map((r) => new URL(r.url).pathname).filter((p) => p.startsWith('/assets/'));
          }
          const icons = [];
          for (const icon of (manifest?.icons || [])) {
            const img = new Image();
            img.src = icon.src;
            await new Promise((res) => { img.onload = res; img.onerror = res; });
            icons.push({src: icon.src, sizes: icon.sizes, purpose: icon.purpose, w: img.naturalWidth, h: img.naturalHeight});
          }
          const apple = new Image();
          const appleLink = document.querySelector('link[rel="apple-touch-icon"]');
          if (appleLink) { apple.src = appleLink.href; await new Promise((res) => { apple.onload = res; apple.onerror = res; }); }
          const viewport = document.querySelector('meta[name="viewport"]')?.content || '';
          const theme = document.querySelector('meta[name="theme-color"]')?.content || '';
          const appleCapable = document.querySelector('meta[name="apple-mobile-web-app-capable"]')?.content || '';
          const appleTitle = document.querySelector('meta[name="apple-mobile-web-app-title"]')?.content || '';
          return {manifest, swReady, cachesKeys, cachedAssets, icons, appleW: apple.naturalWidth, appleH: apple.naturalHeight, viewport, theme, appleCapable, appleTitle, secure: window.isSecureContext};
        }
        """
    )
    manifest = meta.get("manifest") or {}
    check("PWA: Manifest vorhanden", bool(meta.get("manifest")))
    check("PWA: Manifest-Felder vollständig", all(manifest.get(k) for k in ("name", "short_name", "start_url", "display", "theme_color", "background_color")) and manifest.get("display") == "standalone", json.dumps(manifest)[:200])
    check("PWA: Icons 192/512/maskable", all(any(i.get("sizes") == s and i.get("w") == int(s.split("x")[0]) for i in meta["icons"]) for s in ("192x192", "512x512")) and any(i.get("purpose") == "maskable" and i.get("w") == 512 for i in meta["icons"]), json.dumps(meta["icons"]))
    check("PWA: apple-touch-icon 180x180", meta.get("appleW") == 180 and meta.get("appleH") == 180, f"{meta.get('appleW')}x{meta.get('appleH')}")
    check("PWA: Meta-Tags", "viewport-fit=cover" in meta.get("viewport", "") and bool(meta.get("theme")) and meta.get("appleCapable") == "yes" and bool(meta.get("appleTitle")))
    check("PWA: Service Worker bereit", bool(meta.get("swReady")) and bool(meta.get("cachesKeys")), f"secure={meta.get('secure')} caches={meta.get('cachesKeys')}")
    check("PWA: JS/CSS-Assets vorab im SW-Cache", len(meta.get("cachedAssets", [])) >= 2, f"assets={meta.get('cachedAssets')}")

    # Sichtungen offline verfügbar
    page.locator(".bottom-nav-item", has_text="Sichtungen").click()
    page.wait_for_selector(".event-card", timeout=10000)
    cards_online = page.locator(".event-card").count()
    check("Offline-Test: Sichtungen online sichtbar", cards_online >= 4, f"count={cards_online}")

    context.set_offline(True)
    page.reload(wait_until="domcontentloaded")
    page.wait_for_selector(".app-shell", timeout=15000)
    check("Offline: App-Shell lädt nach Reload", page.locator(".app-shell").count() == 1)
    check("Offline: Reviername sichtbar", REVIER_NAME in page.locator(".topbar-title").inner_text())
    page.locator(".bottom-nav-item", has_text="Sichtungen").click()
    page.wait_for_selector(".event-card", timeout=10000)
    check("Offline: lokale Sichtungen sichtbar", page.locator(".event-card").count() >= 4)

    # Kernaktion offline: Beobachtung anlegen
    page.get_by_role("button", name="＋ Beobachtung").click()
    page.get_by_label("Wildart").select_option("fuchs")
    page.get_by_label("Anzahl").fill("2")
    page.get_by_label("Notiz (optional)").fill("Offline-Test Fuchs")
    page.get_by_role("button", name="Speichern").click()
    page.wait_for_selector(".event-card:has-text('Offline-Test Fuchs')", timeout=10000)
    check("Offline: Beobachtung lokal gespeichert", page.locator(".event-card:has-text('Offline-Test Fuchs')").count() == 1)
    banner_visible = page.locator(".status-banner").count() > 0 and "Änderung" in page.locator(".status-banner").inner_text()
    check("Offline: Sync-Hinweis sichtbar", banner_visible, page.locator(".status-banner").inner_text() if page.locator(".status-banner").count() else "kein Banner")

    # Offline-Deep-Link
    page.goto(f"{base}/#/kills", wait_until="domcontentloaded")
    page.wait_for_selector(".app-shell", timeout=15000)
    check("Offline: Deep-Link #/kills lädt", "Strecke" in page.locator(".page-header h1").inner_text(), page.locator(".page-header h1").inner_text())
    with page.expect_download(timeout=15000) as offline_pdf_info:
        page.get_by_role("button", name=re.compile("PDF")).click()
    offline_pdf_bytes = Path(offline_pdf_info.value.path()).read_bytes()
    check(
        "Offline: Streckenliste als PDF exportierbar",
        offline_pdf_bytes.startswith(b"%PDF") and len(offline_pdf_bytes) > 2000,
        f"{offline_pdf_info.value.suggested_filename} ({len(offline_pdf_bytes)} Bytes)",
    )

    # Wieder online → Outbox-Sync
    context.set_offline(False)
    synced = False
    try:
        page.wait_for_function(
            "() => !document.querySelector('.status-banner') || !document.querySelector('.status-banner').innerText.includes('Änderung')",
            timeout=20000,
        )
        synced = True
    except PWTimeoutError:
        synced = False
    check("Online: Sync-Banner verschwindet", synced)
    api_resp = context.request.get(f"{base}/api/sync")
    server_has_item = False
    if api_resp.ok:
        payload = api_resp.json()
        server_has_item = any(
            (not it.get("deleted")) and it.get("kind") == "sighting" and (it.get("data") or {}).get("note") == "Offline-Test Fuchs"
            for it in payload.get("items", [])
        )
    check("Online: Offline-Eintrag auf Server", server_has_item)

    # Offline-Zustand wiederholt für Mobile-Screenshot nutzen
    context.close()


def run_layout_sweep(browser, base: str, out_dir: Path):
    print("\n── Layout-Sweep ──")
    widths_mobile = [320, 360, 375, 390, 414, 430]
    widths_desktop = [768, 1024, 1280, 1440, 1920]
    tabs = ["map", "diary", "sightings", "kills", "bookings", "tasks", "damages", "stats", "weapons", "settings", "more"]

    for width in widths_mobile + widths_desktop:
        mobile = width in widths_mobile
        options = {
            "viewport": {"width": width, "height": 844 if mobile else 900},
            "is_mobile": mobile,
            "has_touch": mobile,
        }
        if mobile:
            options["device_scale_factor"] = 3
        context = browser.new_context(**options)
        login_res = context.request.post(
            f"{base}/api/auth/login", data={"username": USERNAME, "password": PASSWORD}
        )
        if not login_res.ok:
            check(f"{width}px: Login für Layout-Check", False, login_res.text())
            context.close()
            continue
        page = context.new_page()
        attach_error_listeners(page, f"layout-{width}")
        page.goto(f"{base}/#/map", wait_until="domcontentloaded")
        page.wait_for_selector(".app-shell", timeout=20000)
        if width in (320, 390, 768, 1440):
            wait_map(page)
        else:
            page.wait_for_selector(".map-shell .leaflet-container", timeout=20000)
            page.wait_for_timeout(400)
        for tab in tabs:
            page.evaluate("(t) => { window.location.hash = '#/' + t; }", tab)
            page.wait_for_timeout(350 if tab != "map" else 700)
            if tab == "settings":
                page.wait_for_timeout(500)
            check_layout(page, f"{width}px/{tab}")
            if width in (320, 390, 768, 1440) and tab in ("map", "sightings", "kills", "bookings", "tasks", "settings"):
                safe = tab
                if width == 1440 and tab == "map":
                    page.screenshot(path=str(out_dir / "screenshot-1440-map.png"))
                if width == 390 and tab == "map":
                    page.screenshot(path=str(out_dir / "screenshot-390-map.png"))
                if width == 320 and tab == "settings":
                    page.screenshot(path=str(out_dir / "screenshot-320-settings.png"))
                if width == 768 and tab == "kills":
                    page.screenshot(path=str(out_dir / "screenshot-768-kills.png"))
        if width in (1440, 390, 320, 768):
            # Auth-Screen separat prüfen (ohne Cookie)
            context2 = browser.new_context(viewport=options["viewport"], is_mobile=mobile, has_touch=mobile)
            p2 = context2.new_page()
            p2.goto(base, wait_until="domcontentloaded")
            p2.wait_for_selector(".auth-page", timeout=15000)
            check_layout(p2, f"{width}px/login")
            if width == 390:
                p2.screenshot(path=str(out_dir / "screenshot-390-login.png"))
            if width == 1440:
                p2.screenshot(path=str(out_dir / "screenshot-1440-login.png"))
            context2.close()
        context.close()


def run_interactions(browser, base: str, out_dir: Path):
    print("\n── Interaktionen (Desktop) ──")
    try:
        from PIL import Image

        photo_path = out_dir / "ui-test-photo.jpg"
        img = Image.new("RGB", (160, 120), (196, 122, 44))
        img.save(photo_path, "JPEG", quality=88)
    except Exception:
        photo_path = out_dir / "ui-test-photo.png"
        photo_path.write_bytes(
            bytes.fromhex(
                "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489"
                "0000000d49444154789c63f8cfc0f01f0005fe02fea7d6d47b0000000049454e44ae426082"
            )
        )
    context = browser.new_context(viewport={"width": 1440, "height": 900})
    context.grant_permissions(["geolocation", "notifications"])
    context.add_init_script(
        """
        (() => {
          class TestNotification {
            static permission = "granted";
            static requestPermission = () => Promise.resolve("granted");
            constructor(title, options) {
              window.__lastTestNotification = { title, ...(options || {}) };
            }
          }
          try {
            Object.defineProperty(window, "Notification", {
              value: TestNotification, configurable: true, writable: true,
            });
          } catch (e) {}
        })();
        """
    )
    context.set_geolocation({"latitude": 50.892, "longitude": 10.728})
    login_res = context.request.post(f"{base}/api/auth/login", data={"username": USERNAME, "password": PASSWORD})
    assert login_res.ok
    context.route(
        "https://api.open-meteo.com/**",
        lambda route: route.fulfill(
            status=200,
            content_type="application/json",
            body=json.dumps(
                {
                    "current": {
                        "temperature_2m": 7.4,
                        "apparent_temperature": 5.1,
                        "precipitation": 0.0,
                        "weather_code": 2,
                        "wind_speed_10m": 14.0,
                        "wind_direction_10m": 315,
                    },
                    "daily": {
                        "sunrise": ["2026-12-23T08:12"],
                        "sunset": ["2026-12-23T16:38"],
                    },
                }
            ),
        ),
    )
    page = context.new_page()
    attach_error_listeners(page, "interactions")
    page.goto(f"{base}/#/map", wait_until="domcontentloaded")
    page.wait_for_selector(".app-shell", timeout=20000)
    wait_map(page)
    page.wait_for_function(
        "() => (document.querySelector('.map-weather-badge')?.innerText || '').includes('7 °C')",
        timeout=10000,
    )
    badge_text = page.locator(".map-weather-badge").inner_text()
    topbar_weather = page.locator(".weather-chip").inner_text()
    check(
        "Wetter: Temperatur & Windrichtung auf Karte",
        "7 °C" in badge_text and "14 km/h aus NW" in badge_text,
        badge_text,
    )
    check(
        "Wetter: Temperatur & Windrichtung in der Topbar",
        "7°" in topbar_weather and "NW" in topbar_weather,
        topbar_weather,
    )

    # 0) Entfernungsmesser auf der Karte
    page.get_by_label("Entfernung auf der Karte messen").click()
    page.wait_for_selector(".map-banner--measure")
    box = page.locator(".map-canvas").bounding_box()
    page.locator(".map-canvas").click(position={"x": box["width"] * 0.35, "y": box["height"] * 0.45})
    page.locator(".map-canvas").click(position={"x": box["width"] * 0.62, "y": box["height"] * 0.45})
    page.wait_for_function(
        "() => (document.querySelector('.map-banner--measure')?.innerText || '').includes('Richtung')",
        timeout=10000,
    )
    measure_text = page.locator(".map-banner--measure").inner_text()
    check(
        "Karte: Entfernungsmesser zeigt Meter und Richtung",
        bool(re.search(r"\d+(?:,\d+)? (?:m|km)", measure_text)) and "Richtung" in measure_text,
        measure_text,
    )
    stored_measure = page.evaluate("() => JSON.parse(localStorage.getItem('rc_last_measurement') || 'null')")
    check("Karte: letzte Messung gespeichert", bool(stored_measure and stored_measure.get("meters", 0) > 0), str(stored_measure))
    page.locator(".map-banner--measure").get_by_role("button", name="Fertig").click()
    check("Karte: Messmodus beendet", page.locator(".map-banner--measure").count() == 0)

    # 0b) GPS-Pirsch-Track aufzeichnen
    page.get_by_label("Pirsch-Track per GPS aufzeichnen").click()
    page.wait_for_selector(".map-banner--record", timeout=10000)
    page.wait_for_function(
        "() => { const m = (document.querySelector('.map-banner--record')?.innerText || '').match(/(\\d+) GPS-Punkt/); return m && Number(m[1]) >= 1; }",
        timeout=15000,
    )
    page.context.set_geolocation({"latitude": 50.893, "longitude": 10.729})
    page.wait_for_function(
        "() => { const m = (document.querySelector('.map-banner--record')?.innerText || '').match(/(\\d+) GPS-Punkt/); return m && Number(m[1]) >= 2; }",
        timeout=15000,
    )
    record_text = page.locator(".map-banner--record").inner_text()
    check("Karte: GPS-Track zeichnet Punkte auf", bool(re.search(r"\d+ GPS-Punkt", record_text)), record_text)
    page.get_by_role("button", name="Aufzeichnung beenden & speichern").click()
    page.wait_for_timeout(1200)
    track_state = page.evaluate(
        "async () => (await (await fetch('/api/sync')).json()).items.filter((i) => i.kind === 'track' && i.data.name.startsWith('Pirsch'))"
    )
    check(
        "Karte: Pirsch-Track gespeichert",
        len(track_state) >= 2 and any(len(item.get("data", {}).get("points", [])) >= 2 for item in track_state),
        f"tracks={len(track_state)}",
    )

    # 1) Marker über FAB + Karte anlegen
    page.locator(".map-fab").click()
    page.get_by_role("menuitem", name="Einrichtung").click()
    box = page.locator(".map-canvas").bounding_box()
    page.locator(".map-canvas").click(position={"x": box["width"] * 0.55, "y": box["height"] * 0.55})
    page.wait_for_selector(".modal", timeout=10000)
    marker_types = page.get_by_label("Art").locator("option").all_inner_texts()
    check("UI: Wildwechsel als Einrichtungsart verfügbar", any("Wildwechsel" in opt for opt in marker_types), str(marker_types))
    page.get_by_label("Name").fill("Testkanzel")
    page.get_by_label("Notiz (optional)").fill("Automatischer UI-Test")
    page.get_by_role("button", name="Speichern").click()
    page.wait_for_selector(".map-detail:has-text('Testkanzel')", timeout=10000)
    check("UI: Marker über Karte angelegt", page.locator(".map-detail:has-text('Testkanzel')").count() == 1)

    # 2) Marker bearbeiten
    page.locator(".map-detail").get_by_role("button", name="Bearbeiten").click()
    page.wait_for_selector(".modal")
    page.get_by_label("Name").fill("Testkanzel 2")
    page.get_by_role("button", name="Speichern").click()
    page.wait_for_selector(".map-detail:has-text('Testkanzel 2')", timeout=10000)
    check("UI: Marker bearbeitet", page.locator(".map-detail:has-text('Testkanzel 2')").count() == 1)

    # 3) Marker löschen
    page.locator(".map-detail").get_by_role("button", name="Löschen").click()
    page.wait_for_selector(".modal")
    page.locator(".modal").get_by_role("button", name="Löschen").click()
    page.wait_for_timeout(900)
    check("UI: Marker gelöscht", page.locator(".map-detail:has-text('Testkanzel 2')").count() == 0)

    # 4) Sichtung anlegen und löschen
    page.locator(".sidebar .nav-item", has_text="Sichtungen").click()
    page.wait_for_selector(".page-header")
    page.get_by_role("button", name="＋ Beobachtung").click()
    page.wait_for_selector(".modal")
    page.get_by_label("Wildart").select_option("fuchs")
    page.get_by_label("Anzahl").fill("2")
    last_btn = page.get_by_role("button", name=re.compile("Letzte Messung übernehmen"))
    check("UI: Letzte Messung im Beobachtungsformular", last_btn.count() == 1)
    last_btn.click()
    applied_distance = page.get_by_label("Entfernung in m (optional)").input_value()
    check(
        "UI: Messung in Entfernung übernommen",
        applied_distance == str(stored_measure["meters"]),
        f"{applied_distance} vs {stored_measure['meters']}",
    )
    weather_note = page.locator(".weather-snapshot-note").inner_text()
    check(
        "UI: Aktuelles Wetter im Beobachtungsformular",
        "7 °C" in weather_note and "14 km/h aus NW" in weather_note,
        weather_note,
    )
    page.get_by_label("Notiz (optional)").fill("UI-Test-Sichtung")
    page.locator(".modal .photo-file-input").set_input_files(str(photo_path))
    page.wait_for_selector(".modal .photo-edit-item img", timeout=10000)
    check("UI: Foto im Beobachtungsformular verkleinert", page.locator(".modal .photo-edit-item img").count() == 1)
    page.get_by_role("button", name="Speichern").click()
    page.wait_for_selector(".event-card:has-text('UI-Test-Sichtung')", timeout=10000)
    check("UI: Sichtung angelegt", page.locator(".event-card:has-text('UI-Test-Sichtung')").count() == 1)
    card = page.locator(".event-card:has-text('UI-Test-Sichtung')")
    sighting_text = card.inner_text()
    check(
        "UI: Entfernung & Wetter an Sichtung gespeichert",
        f"📏 {fmt_distance(stored_measure['meters'])}" in sighting_text and "7 °C · NW 14 km/h" in sighting_text,
        sighting_text,
    )
    check("UI: Foto-Anhang an Sichtung sichtbar", card.locator(".photo-thumb img").count() == 1)
    page.wait_for_timeout(1000)
    synced_photos = page.evaluate(
        "async () => { const r = await (await fetch('/api/sync')).json(); const s = r.items.find((i) => i.kind === 'sighting' && i.data.note === 'UI-Test-Sichtung'); return s ? (s.data.photos || []) : []; }"
    )
    check(
        "UI: Foto komprimiert in IndexedDB/Server gespeichert",
        len(synced_photos) == 1
        and str(synced_photos[0].get("data", "")).startswith("data:image/jpeg")
        and len(str(synced_photos[0].get("data", ""))) <= 420000
        and synced_photos[0].get("compressed_bytes", 0) > 0,
        f"photos={len(synced_photos)} bytes={synced_photos[0].get('compressed_bytes') if synced_photos else '-'}",
    )

    # 4b) Kommentar an Sichtung hinzufügen und löschen
    card.get_by_role("button", name=re.compile("Kommentar")).click()
    page.wait_for_selector(".modal .comment-form", timeout=10000)
    check("UI: Kommentar-Dialog öffnet", page.locator(".modal h2").inner_text() == "Kommentare")
    page.get_by_label("Neuer Kommentar").fill("UI-Test-Kommentar zur Sichtung")
    page.get_by_role("button", name="Kommentar speichern").click()
    page.wait_for_selector(".comment-item:has-text('UI-Test-Kommentar zur Sichtung')", timeout=10000)
    comment_text = page.locator(".comment-item:has-text('UI-Test-Kommentar zur Sichtung')").inner_text()
    check("UI: Kommentar gespeichert und angezeigt", "UI-Test-Kommentar zur Sichtung" in comment_text, comment_text)
    page.locator(".comment-item:has-text('UI-Test-Kommentar zur Sichtung') .comment-delete").click()
    page.wait_for_timeout(700)
    check("UI: Kommentar gelöscht", page.locator(".comment-item:has-text('UI-Test-Kommentar zur Sichtung')").count() == 0)
    page.locator(".modal-close").click()
    page.wait_for_timeout(300)

    card.get_by_role("button", name="Löschen").click()
    page.wait_for_selector(".modal")
    page.locator(".modal").get_by_role("button", name="Löschen").click()
    page.wait_for_timeout(700)
    check("UI: Sichtung gelöscht", page.locator(".event-card:has-text('UI-Test-Sichtung')").count() == 0)

    # 5) CSV-Export
    page.locator(".sidebar .nav-item", has_text="Strecke").click()
    page.wait_for_selector(".page-header")
    with page.expect_download(timeout=10000) as download_info:
        page.get_by_role("button", name="CSV-Export").click()
    download = download_info.value
    path = download.path()
    content = Path(path).read_text(encoding="utf-8-sig")
    check("UI: CSV-Export funktioniert", download.suggested_filename.endswith(".csv") and "Wildart" in content and "Rehwild" in content and "Waffe" in content and "Büchse .308" in content, download.suggested_filename)
    with page.expect_download(timeout=15000) as kills_pdf_info:
        page.get_by_role("button", name=re.compile("PDF")).click()
    kills_pdf = kills_pdf_info.value
    kills_pdf_bytes = Path(kills_pdf.path()).read_bytes()
    check(
        "UI: Streckenliste als PDF exportiert",
        kills_pdf.suggested_filename.startswith("streckenliste-")
        and kills_pdf.suggested_filename.endswith(".pdf")
        and kills_pdf_bytes.startswith(b"%PDF")
        and len(kills_pdf_bytes) > 2000,
        f"{kills_pdf.suggested_filename} ({len(kills_pdf_bytes)} Bytes)",
    )
    kill_card = page.locator(".event-card", has_text="Rehwild").first
    check(
        "UI: Kommentar-Zähler am Streckeneintrag",
        kill_card.locator(".comments-btn").count() == 1 and "1" in kill_card.locator(".comments-btn").inner_text(),
        kill_card.locator(".comments-btn").inner_text() if kill_card.locator(".comments-btn").count() else "",
    )

    # 5b) Abschuss-Formular: Waffe, Schütze und Entfernung
    page.get_by_role("button", name="＋ Eintrag").click()
    page.wait_for_selector(".modal")
    weapon_options = page.get_by_label("Waffe").locator("option").all_inner_texts()
    check("UI: Waffen-Auswahl im Abschuss-Formular", any("Büchse .308" in opt for opt in weapon_options), str(weapon_options))
    check(
        "UI: Schütze & Entfernung im Abschuss-Formular",
        page.get_by_label("Schütze (optional)").count() == 1
        and page.get_by_label("Entfernung in m (optional)").count() == 1,
    )
    check(
        "UI: Letzte Messung & Wetter im Abschuss-Formular",
        page.get_by_role("button", name=re.compile("Letzte Messung übernehmen")).count() == 1
        and "14 km/h aus NW" in page.locator(".weather-snapshot-note").inner_text(),
    )
    page.locator(".modal").get_by_role("button", name="Abbrechen").click()
    page.wait_for_timeout(200)

    # 5c) Waffe anlegen und löschen
    page.locator(".sidebar .nav-item", has_text="Waffen").click()
    page.wait_for_selector(".page-header")
    check("UI: Waffen-Seite lädt", "Waffen" in page.locator(".page-header h1").inner_text())
    page.get_by_role("button", name="＋ Waffe").click()
    page.wait_for_selector(".modal")
    page.get_by_label("Name").fill("UI-Test-Büchse")
    page.get_by_label("Kaliber").fill(".30-06")
    page.get_by_role("button", name="Speichern").click()
    page.wait_for_selector(".weapon-card:has-text('UI-Test-Büchse')", timeout=10000)
    check("UI: Waffe angelegt", page.locator(".weapon-card:has-text('UI-Test-Büchse')").count() == 1)
    page.locator(".weapon-card", has_text="UI-Test-Büchse").get_by_role("button", name="Löschen").click()
    page.wait_for_selector(".modal")
    page.locator(".modal").get_by_role("button", name="Löschen").click()
    page.wait_for_timeout(700)
    check("UI: Waffe gelöscht", page.locator(".weapon-card:has-text('UI-Test-Büchse')").count() == 0)

    # 5d) Jagdtagebuch: Eintrag anlegen, CSV exportieren, löschen
    page.locator(".sidebar .nav-item", has_text="Jagdtagebuch").click()
    page.wait_for_selector(".page-header")
    check(
        "UI: Jagdtagebuch lädt mit Seed-Einträgen",
        "Jagdtagebuch" in page.locator(".page-header h1").inner_text() and page.locator(".diary-card").count() >= 3,
        f"cards={page.locator('.diary-card').count()}",
    )
    page.get_by_role("button", name="＋ Eintrag").click()
    page.wait_for_selector(".modal")
    page.get_by_label("Jagdart").select_option("pirsch")
    page.get_by_label("Ort / Revierteil").fill("UI-Test-Wald")
    page.get_by_label("Anblick / Beobachtungen").fill("UI-Test-Anblick auf der Wiese")
    page.get_by_label("Abschuss / Strecke (optional)").fill("UI-Test-Abschuss")
    page.get_by_role("button", name=re.compile("Letzte Messung übernehmen")).click()
    diary_card_text_before = page.get_by_label("Entfernung in m (optional)").input_value()
    check("UI: Messung im Tagebuch übernommen", diary_card_text_before == str(stored_measure["meters"]), diary_card_text_before)
    page.get_by_role("button", name="Speichern").click()
    page.wait_for_selector(".diary-card:has-text('UI-Test-Anblick auf der Wiese')", timeout=10000)
    check(
        "UI: Tagebucheintrag mit Entfernung angelegt",
        page.locator(".diary-card:has-text('UI-Test-Anblick auf der Wiese')").count() == 1
        and f"📏 {fmt_distance(stored_measure['meters'])}" in page.locator(".diary-card:has-text('UI-Test-Anblick auf der Wiese')").inner_text(),
    )
    with page.expect_download(timeout=10000) as diary_dl_info:
        page.get_by_role("button", name="CSV-Export").click()
    diary_dl = diary_dl_info.value
    diary_content = Path(diary_dl.path()).read_text(encoding="utf-8-sig")
    check(
        "UI: Tagebuch-CSV exportiert",
        diary_dl.suggested_filename.startswith("jagdtagebuch-") and "Anblick" in diary_content and "Entfernung (m)" in diary_content and "UI-Test-Anblick auf der Wiese" in diary_content,
        diary_dl.suggested_filename,
    )
    with page.expect_download(timeout=15000) as diary_pdf_info:
        page.get_by_role("button", name=re.compile("PDF")).click()
    diary_pdf = diary_pdf_info.value
    diary_pdf_bytes = Path(diary_pdf.path()).read_bytes()
    check(
        "UI: Jagdtagebuch als PDF exportiert",
        diary_pdf.suggested_filename.startswith("jagdtagebuch-")
        and diary_pdf.suggested_filename.endswith(".pdf")
        and diary_pdf_bytes.startswith(b"%PDF")
        and len(diary_pdf_bytes) > 2000,
        f"{diary_pdf.suggested_filename} ({len(diary_pdf_bytes)} Bytes)",
    )
    page.locator(".diary-card", has_text="UI-Test-Anblick auf der Wiese").get_by_role("button", name="Löschen").click()
    page.wait_for_selector(".modal")
    page.locator(".modal").get_by_role("button", name="Löschen").click()
    page.wait_for_timeout(700)
    check("UI: Tagebucheintrag gelöscht", page.locator(".diary-card:has-text('UI-Test-Anblick auf der Wiese')").count() == 0)

    # 6) Ansitz-Formular öffnen/schließen
    page.locator(".sidebar .nav-item", has_text="Ansitz").click()
    page.wait_for_selector(".page-header")
    page.get_by_role("button", name="＋ Ansitz planen").click()
    page.wait_for_selector(".modal")
    check("UI: Ansitz-Formular öffnet", page.locator(".modal h2").inner_text() == "Ansitz planen")
    page.locator(".modal").get_by_role("button", name="Abbrechen").click()
    page.wait_for_timeout(200)
    with page.expect_download(timeout=10000) as ics_dl_info:
        page.get_by_role("button", name="📅 Kalender (.ics)").click()
    ics_dl = ics_dl_info.value
    ics_content = Path(ics_dl.path()).read_text(encoding="utf-8")
    check(
        "UI: Ansitz-Kalender als .ics exportiert",
        ics_dl.suggested_filename.startswith("ansitze-")
        and ics_dl.suggested_filename.endswith(".ics")
        and "BEGIN:VCALENDAR" in ics_content
        and "BEGIN:VEVENT" in ics_content
        and "SUMMARY:Ansitz:" in ics_content
        and "BEGIN:VALARM" in ics_content
        and "TRIGGER:-PT30M" in ics_content,
        ics_dl.suggested_filename,
    )
    check("UI: .ics-Button pro Ansitz", page.locator(".event-card").get_by_role("button", name="📅 .ics").count() >= 3)
    rem_btn = page.get_by_role("button", name=re.compile("Erinnerungen"))
    rem_btn.click()
    page.wait_for_timeout(500)
    rem_state = page.evaluate("() => localStorage.getItem('rc_booking_reminders')")
    check(
        "UI: Ansitz-Erinnerungen aktivierbar",
        rem_state == "1" and "Erinnerungen an" in page.get_by_role("button", name=re.compile("Erinnerungen")).inner_text(),
        f"state={rem_state}",
    )
    page.get_by_role("button", name=re.compile("Erinnerungen")).click()
    page.wait_for_timeout(300)
    check(
        "UI: Ansitz-Erinnerungen deaktivierbar",
        page.evaluate("() => localStorage.getItem('rc_booking_reminders')") == "0",
    )

    # 7) Aufgabe abhaken und zurück
    page.locator(".sidebar .nav-item", has_text="Aufgaben").click()
    page.wait_for_selector(".task-card")
    task_card = page.locator(".task-card", has_text="Kirrung Talweg auffüllen")
    first_check = task_card.locator(".task-check")
    before = first_check.get_attribute("aria-pressed")
    first_check.click()
    page.wait_for_timeout(400)
    after = page.locator(".task-card", has_text="Kirrung Talweg auffüllen").locator(".task-check").get_attribute("aria-pressed")
    check("UI: Aufgabe umschaltbar", before != after, f"{before} -> {after}")
    page.locator(".task-card", has_text="Kirrung Talweg auffüllen").locator(".task-check").click()
    page.wait_for_timeout(700)

    # 7b) Statistik: Soll/Ist, Plan speichern, Filter, Monatsdiagramm
    page.locator(".sidebar .nav-item", has_text="Statistik").click()
    page.wait_for_selector(".stats-bars", timeout=10000)
    page.wait_for_function(
        "() => document.querySelector('input[aria-label^=\"Soll Rehwild\"]')?.value === '8'"
        " && document.querySelector('input[aria-label^=\"Soll Schwarzwild\"]')?.value === '5'",
        timeout=5000,
    )
    check(
        "UI: Statistik-Seite lädt",
        "Statistik" in page.locator(".page-header h1").inner_text()
        and page.locator(".stats-bar-row").count() >= 1
        and page.locator(".stats-month-col").count() == 12,
        f"bars={page.locator('.stats-bar-row').count()} months={page.locator('.stats-month-col').count()}",
    )
    check(
        "UI: Jahresabschussplan aus Seed geladen",
        page.get_by_label(re.compile(r"Soll Rehwild")).input_value() == "8"
        and page.get_by_label(re.compile(r"Soll Schwarzwild")).input_value() == "5",
    )
    page.get_by_label(re.compile(r"Soll Rehwild")).fill("12")
    page.get_by_role("button", name="Plan speichern").click()
    page.wait_for_timeout(900)
    reh_row = page.locator(".stats-bar-row", has_text="Rehwild")
    check(
        "UI: Jahresabschussplan gespeichert",
        reh_row.count() == 1 and "Soll 12" in reh_row.inner_text(),
        reh_row.inner_text() if reh_row.count() else "",
    )
    weapon_filter_opts = page.get_by_label("Waffe").locator("option").all_inner_texts()
    page.get_by_label("Waffe").select_option(label="Büchse .308")
    page.wait_for_timeout(300)
    check(
        "UI: Statistik-Filter Waffe",
        any("Büchse .308" in opt for opt in weapon_filter_opts)
        and page.locator(".stat-card").first.locator(".stat-value").inner_text() == "3",
        f"options={weapon_filter_opts} value={page.locator('.stat-card').first.locator('.stat-value').inner_text()}",
    )
    page.get_by_label("Waffe").select_option(label="Alle Waffen")
    page.get_by_label("Revierteil").select_option(label="Buchenhang")
    page.wait_for_timeout(300)
    check("UI: Statistik-Filter Revierteil", page.locator(".stat-card").first.locator(".stat-value").inner_text() == "1")
    page.get_by_label("Revierteil").select_option(label="Alle Revierteile")

    # 7c) Wildschaden-Modul: anlegen, Foto, Status, löschen
    page.locator(".sidebar .nav-item", has_text="Wildschaden").click()
    page.wait_for_selector(".damage-card", timeout=10000)
    check(
        "UI: Wildschaden-Seite lädt mit Seed-Meldung",
        "Wildschaden" in page.locator(".page-header h1").inner_text()
        and "Maisfeld am Waldrand" in page.locator(".damage-card").first.inner_text(),
    )
    page.get_by_role("button", name="＋ Meldung").click()
    page.wait_for_selector(".modal")
    check("UI: Wildschaden-Formular öffnet", page.locator(".modal h2").inner_text() == "Neue Wildschaden-Meldung")
    page.get_by_label("Titel / Bezeichnung").fill("UI-Test Wildschaden")
    page.get_by_label("Ort / Flur / Revierteil").fill("UI-Test Feld")
    page.get_by_label("Beschreibung (optional)").fill("UI-Test Beschreibung")
    page.locator(".modal .photo-file-input").set_input_files(str(photo_path))
    page.wait_for_selector(".modal .photo-edit-item img", timeout=10000)
    page.get_by_role("button", name="Speichern").click()
    page.wait_for_selector(".damage-card:has-text('UI-Test Wildschaden')", timeout=10000)
    dam_card = page.locator(".damage-card:has-text('UI-Test Wildschaden')")
    check(
        "UI: Wildschaden-Meldung mit Foto angelegt",
        "UI-Test Feld" in dam_card.inner_text() and dam_card.locator(".photo-thumb img").count() == 1,
    )
    dam_card.get_by_role("button", name="✓ Erledigt").click()
    page.wait_for_selector(".damage-card:has-text('UI-Test Wildschaden') .pill:has-text('Erledigt')", timeout=10000)
    check("UI: Wildschaden-Status auf erledigt", "Erledigt" in page.locator(".damage-card", has_text="UI-Test Wildschaden").inner_text())
    page.locator(".damage-card", has_text="UI-Test Wildschaden").get_by_role("button", name="Löschen").click()
    page.wait_for_selector(".modal")
    page.locator(".modal").get_by_role("button", name="Löschen").click()
    page.wait_for_timeout(700)
    check("UI: Wildschaden-Meldung gelöscht", page.locator(".damage-card:has-text('UI-Test Wildschaden')").count() == 0)
    page.locator(".filter-chip", has_text="Offen").click()
    page.wait_for_timeout(300)
    check("UI: Wildschaden-Statusfilter", page.locator(".damage-card").count() >= 1)

    # 8) Karten-Panel: Ebenen & Offline-Übersicht
    page.locator(".sidebar .nav-item", has_text="Karte").click()
    page.wait_for_selector(".map-shell")
    wait_map(page)
    page.locator(".map-top-actions .map-tool-btn").first.click()
    page.wait_for_selector(".map-panel")
    check("UI: Kartenpanel öffnet", page.locator(".map-panel").count() == 1)
    panel_text = page.locator(".map-panel").inner_text()
    check("UI: Offline-Bereich sichtbar", "offline-karten" in panel_text.lower() and "kacheln" in panel_text.lower(), panel_text[:160])
    check("UI: Pirsch-Track-Ebene im Kartenpanel", "Pirsch-Tracks" in panel_text, panel_text[:220])
    check("UI: Gespeicherter Track in Karte geladen", page.locator(".leaflet-overlay-pane path").count() >= 1)
    page.locator(".map-panel").get_by_role("button", name="Kartenpanel schließen").click()
    context.close()



def _save_optimized_preview(src: Path, dest: Path, max_width: int):
    """Kopiert Screenshot nach docs/ und verkleinert/optimiert ihn fürs Repo (<500 KB)."""
    try:
        from PIL import Image
        with Image.open(src) as img:
            img = img.convert("RGB")
            if img.width > max_width:
                height = round(img.height * max_width / img.width)
                img = img.resize((max_width, height), Image.LANCZOS)
            img.save(dest, "PNG", optimize=True)
        if dest.stat().st_size > 450_000:
            with Image.open(src) as img:
                img = img.convert("RGB")
                if img.width > max_width:
                    img = img.resize((max_width, round(img.height * max_width / img.width)), Image.LANCZOS)
                img.save(dest, "JPEG", quality=86, optimize=True)
        return
    except Exception:
        shutil.copyfile(src, dest)

def take_previews(browser, base: str, out_dir: Path, docs_dir: Path | None):
    print("\n── Vorschaubilder ──")
    desktop = browser.new_context(viewport={"width": 1440, "height": 900})
    r = desktop.request.post(f"{base}/api/auth/login", data={"username": USERNAME, "password": PASSWORD})
    assert r.ok
    page = desktop.new_page()
    attach_error_listeners(page, "preview-desktop")
    page.goto(f"{base}/#/map", wait_until="domcontentloaded")
    page.wait_for_selector(".app-shell", timeout=20000)
    wait_map(page)
    page.wait_for_timeout(1800)
    desktop_shot = out_dir / "preview-desktop.png"
    page.screenshot(path=str(desktop_shot))
    check("Preview: Desktop-Screenshot erstellt", desktop_shot.exists())

    mobile_ctx = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, device_scale_factor=3)
    r = mobile_ctx.request.post(f"{base}/api/auth/login", data={"username": USERNAME, "password": PASSWORD})
    assert r.ok
    mpage = mobile_ctx.new_page()
    attach_error_listeners(mpage, "preview-mobile")
    mpage.goto(f"{base}/#/map", wait_until="domcontentloaded")
    mpage.wait_for_selector(".app-shell", timeout=20000)
    wait_map(mpage)
    mpage.wait_for_timeout(1800)
    mobile_shot = out_dir / "preview-mobile.png"
    mpage.screenshot(path=str(mobile_shot))
    check("Preview: Mobile-Screenshot erstellt", mobile_shot.exists())

    if docs_dir is not None:
        docs_dir.mkdir(parents=True, exist_ok=True)
        _save_optimized_preview(desktop_shot, docs_dir / "preview.png", max_width=1440)
        _save_optimized_preview(mobile_shot, docs_dir / "preview-mobile.png", max_width=390)
        print(f"  Vorschaubilder nach {docs_dir} kopiert/optimiert.")
    mobile_ctx.close()
    desktop.close()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--base-url", default="http://127.0.0.1:8801")
    parser.add_argument("--out-dir", default="/tmp/rc-ui")
    parser.add_argument("--docs-dir", default="")
    parser.add_argument("--skip-layout", action="store_true")
    parser.add_argument(
        "--insecure",
        action="store_true",
        help="Zertifikatsfehler ignorieren (für Test gegen HTTPS mit selbstsigniertem Zertifikat)",
    )
    args = parser.parse_args()
    base = args.base_url.rstrip("/")
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    docs_dir = Path(args.docs_dir) if args.docs_dir else None

    status = api_status(base, args.insecure)
    with sync_playwright() as p:
        browser = p.chromium.launch(
            headless=True, args=["--ignore-certificate-errors"] if args.insecure else []
        )
        print("── Auth / Setup ──")
        context = browser.new_context(viewport={"width": 1440, "height": 900})
        page = context.new_page()
        attach_error_listeners(page, "setup")
        if status.get("setup_required"):
            page.goto(base, wait_until="domcontentloaded")
            page.wait_for_selector(".auth-page", timeout=15000)
            check_layout(page, "setup 1440px")
            do_setup(page, base)
            check("Setup: Admin angelegt und Karte geladen", page.locator(".app-shell").count() == 1)
        else:
            check("Setup: bereits eingerichtet (Login-Modus)", True)
            do_login(page, base)
            check("Login: angemeldet und Karte geladen", page.locator(".app-shell").count() == 1)

        # Demo-Daten seeden und Vorschaubilder aufnehmen
        seed_demo(page)
        check("Seed: Marker auf Karte sichtbar", page.locator(".rc-marker").count() >= 6, f"count={page.locator('.rc-marker').count()}")
        context.close()

        take_previews(browser, base, out_dir, docs_dir)

        if not args.skip_layout:
            run_layout_sweep(browser, base, out_dir)
        run_interactions(browser, base, out_dir)
        run_pwa_and_offline(browser, base, out_dir)
        browser.close()

    failed = [r for r in RESULTS if not r[0]]
    print("\n──────────────────────────────────────────────")
    print(f"Ergebnis: {len(RESULTS) - len(failed)} passed / {len(failed)} failed")
    if CONSOLE_ERRORS:
        print(f"Konsolenfehler ({len(CONSOLE_ERRORS)}):")
        for err in CONSOLE_ERRORS[:20]:
            print("  -", err)
    if failed:
        print("Fehlgeschlagene Checks:")
        for _, name, detail in failed:
            print(f"  - {name}: {detail}")
        sys.exit(1)
    if CONSOLE_ERRORS:
        sys.exit(1)
    print("Alle UI/PWA/Offline-Checks grün.")


if __name__ == "__main__":
    main()
