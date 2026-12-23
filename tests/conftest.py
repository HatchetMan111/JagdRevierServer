from __future__ import annotations

import os
import sys
import tempfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

# Modul-Import von app.main legt die Standard-App an – ohne Schreibrechte auf
# /var/lib/reviercockpit (Entwickler-Rechner) in temporäre Verzeichnisse ausweichen.
os.environ.setdefault("RC_DATA_DIR", tempfile.mkdtemp(prefix="rc-test-data-"))
os.environ.setdefault("RC_FRONTEND_DIST", tempfile.mkdtemp(prefix="rc-test-dist-"))

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.main import create_app  # noqa: E402


@pytest.fixture()
def dist_dir(tmp_path: Path) -> Path:
    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "icons").mkdir()
    (dist / "index.html").write_text(
        "<!doctype html><html lang='de'><body><div id='root'>RevierCockpit</div></body></html>",
        encoding="utf-8",
    )
    (dist / "manifest.webmanifest").write_text(
        '{"name":"RevierCockpit","display":"standalone"}', encoding="utf-8"
    )
    (dist / "sw.js").write_text("self.addEventListener('install', () => {});", encoding="utf-8")
    (dist / "favicon.svg").write_text("<svg xmlns='http://www.w3.org/2000/svg'/>", encoding="utf-8")
    (dist / "icons" / "icon-192.png").write_bytes(b"\x89PNG\r\n\x1a\nfake")
    (dist / "assets" / "app-abc123.js").write_text("console.log('ok');", encoding="utf-8")
    return dist


@pytest.fixture()
def client(tmp_path: Path, dist_dir: Path):
    app = create_app(
        data_dir=tmp_path / "data",
        frontend_dist=dist_dir,
        cookie_secure=False,
    )
    with TestClient(app) as test_client:
        yield test_client


ADMIN = {
    "username": "admin",
    "display_name": "Revierverwalter",
    "password": "sicheres-passwort-123",
    "revier_name": "Waldrevier Sonnenberg",
}


def setup_admin(client: TestClient) -> dict:
    res = client.post("/api/auth/register", json=ADMIN)
    assert res.status_code == 200, res.text
    return res.json()["user"]


def full_revier(overrides: dict | None = None) -> dict:
    data = {
        "name": "Waldrevier Sonnenberg",
        "center_lat": 51.1234,
        "center_lng": 10.2345,
        "zoom": 14,
        "boundary": [],
        "tile_layer": "osm",
        "updated_at": "2099-06-01T10:00:00.000Z",
    }
    if overrides:
        data.update(overrides)
    return data


def item_payload(item_id: str, kind: str = "marker", updated_at: str = "2099-06-01T10:00:00.000Z", **data) -> dict:
    return {
        "id": item_id,
        "kind": kind,
        "data": data or {"type": "kanzel", "name": "Kanzel", "lat": 51.1, "lng": 10.2},
        "updated_at": updated_at,
        "deleted": False,
    }
