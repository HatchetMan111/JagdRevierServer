from __future__ import annotations

from conftest import ADMIN, full_revier, item_payload, setup_admin


def test_health_and_security_headers(client):
    res = client.get("/health")
    assert res.status_code == 200
    assert res.json()["status"] == "ok"
    assert res.headers["X-Content-Type-Options"] == "nosniff"
    assert res.headers["X-Frame-Options"] == "SAMEORIGIN"
    assert res.headers["Referrer-Policy"] == "strict-origin-when-cross-origin"
    assert res.headers["Permissions-Policy"] == "geolocation=(self), camera=(), microphone=()"
    assert res.headers["Cache-Control"] == "no-store"


def test_setup_status_and_first_register(client):
    status = client.get("/api/auth/status").json()
    assert status["setup_required"] is True
    assert status["authenticated"] is False

    res = client.post("/api/auth/register", json=ADMIN)
    assert res.status_code == 200
    user = res.json()["user"]
    assert user["username"] == "admin"
    assert user["role"] == "admin"
    assert "password" not in user
    assert "password_hash" not in user

    cookie = res.headers.get("set-cookie", "")
    assert "rc_session=" in cookie
    assert "HttpOnly" in cookie
    assert "SameSite=lax" in cookie
    assert "Secure" not in cookie

    status = client.get("/api/auth/status").json()
    assert status["setup_required"] is False
    assert status["authenticated"] is True
    assert status["user"]["username"] == "admin"

    sync = client.get("/api/sync")
    assert sync.status_code == 200
    assert sync.json()["revier"]["name"] == "Waldrevier Sonnenberg"


def test_register_validation_and_second_register(client):
    bad = client.post("/api/auth/register", json={**ADMIN, "username": "a"})
    assert bad.status_code == 422
    bad = client.post("/api/auth/register", json={**ADMIN, "password": "kurz"})
    assert bad.status_code == 422
    bad = client.post("/api/auth/register", json={**ADMIN, "revier_name": " "})
    assert bad.status_code == 422

    setup_admin(client)
    second = client.post("/api/auth/register", json={**ADMIN, "username": "other"})
    assert second.status_code == 409


def test_login_logout_and_me(client):
    setup_admin(client)
    client.post("/api/auth/logout")
    assert client.get("/api/auth/me").status_code == 401

    wrong = client.post("/api/auth/login", json={"username": "admin", "password": "falsch-falsch"})
    assert wrong.status_code == 401

    ok = client.post("/api/auth/login", json={"username": "ADMIN", "password": ADMIN["password"]})
    assert ok.status_code == 200
    assert ok.json()["user"]["username"] == "admin"
    me = client.get("/api/auth/me")
    assert me.status_code == 200
    assert me.json()["user"]["role"] == "admin"


def test_sync_requires_auth(client):
    assert client.get("/api/sync").status_code == 401
    assert client.post("/api/sync", json={"items": []}).status_code == 401


def test_sync_push_pull_and_created_by(client):
    admin = setup_admin(client)
    payload = {
        "items": [
            item_payload(
                "marker-1",
                kind="marker",
                updated_at="2099-06-01T12:00:00Z",
                type="kanzel",
                name="Alte Eiche",
                lat=51.123,
                lng=10.234,
            )
        ]
    }
    res = client.post("/api/sync", json=payload)
    assert res.status_code == 200, res.text
    state = res.json()
    assert state["applied"]["items"] == ["marker-1"]
    assert len(state["items"]) == 1
    item = state["items"][0]
    assert item["id"] == "marker-1"
    assert item["data"]["name"] == "Alte Eiche"
    assert item["created_by"] == admin["id"]
    assert item["updated_by"] == admin["id"]
    assert item["updated_at"] == "2099-06-01T12:00:00.000Z"

    pulled = client.get("/api/sync").json()
    assert pulled["items"][0]["data"]["name"] == "Alte Eiche"
    assert all("password_hash" not in u for u in pulled["users"])


def test_sync_last_write_wins_and_tombstone(client):
    setup_admin(client)
    client.post("/api/sync", json={"items": [item_payload("marker-1", name="Erster Name")]})

    older = client.post(
        "/api/sync",
        json={"items": [item_payload("marker-1", updated_at="2099-05-01T09:00:00Z", name="Alt")]},
    )
    assert older.status_code == 200
    assert older.json()["applied"]["skipped_items"] == ["marker-1"]
    assert older.json()["items"][0]["data"]["name"] == "Erster Name"

    newer = client.post(
        "/api/sync",
        json={"items": [item_payload("marker-1", updated_at="2099-07-01T09:00:00Z", name="Neuer Name")]},
    )
    assert newer.status_code == 200
    assert newer.json()["items"][0]["data"]["name"] == "Neuer Name"

    deleted = client.post(
        "/api/sync",
        json={
            "items": [
                {
                    "id": "marker-1",
                    "kind": "marker",
                    "data": {"name": "Neuer Name"},
                    "updated_at": "2099-08-01T09:00:00Z",
                    "deleted": True,
                }
            ]
        },
    )
    assert deleted.status_code == 200
    tomb = deleted.json()["items"][0]
    assert tomb["deleted"] is True
    assert tomb["updated_at"] == "2099-08-01T09:00:00.000Z"


def test_item_validation(client):
    setup_admin(client)
    bad_id = client.post("/api/sync", json={"items": [item_payload("bad id!")]})
    assert bad_id.status_code == 422
    bad_kind = client.post("/api/sync", json={"items": [item_payload("marker-1", kind="unbekannt")]})
    assert bad_kind.status_code == 422
    bad_ts = client.post(
        "/api/sync", json={"items": [item_payload("marker-1", updated_at="nicht-iso")]}
    )
    assert bad_ts.status_code == 422
    too_big = client.post(
        "/api/sync",
        json={
            "items": [
                item_payload("marker-1", note="x" * 1_600_000),
            ]
        },
    )
    assert too_big.status_code == 422


def test_revier_update_lww_and_validation(client):
    setup_admin(client)
    ok = client.post(
        "/api/sync",
        json={"revier": full_revier({"name": "Neuer Reviername", "boundary": [[51.1, 10.2], [51.2, 10.3], [51.1, 10.3]]})},
    )
    assert ok.status_code == 200, ok.text
    state = ok.json()
    assert state["applied"]["revier"] is True
    assert state["revier"]["name"] == "Neuer Reviername"
    assert state["revier"]["boundary"] == [[51.1, 10.2], [51.2, 10.3], [51.1, 10.3]]

    older = client.post(
        "/api/sync",
        json={"revier": full_revier({"name": "Alt", "updated_at": "2099-05-01T10:00:00Z"})},
    )
    assert older.json()["applied"]["revier"] is False
    assert older.json()["revier"]["name"] == "Neuer Reviername"

    bad_lat = client.post(
        "/api/sync",
        json={"revier": full_revier({"center_lat": 95, "updated_at": "2099-09-01T10:00:00Z"})},
    )
    assert bad_lat.status_code == 422
    bad_tile = client.post(
        "/api/sync",
        json={"revier": full_revier({"tile_layer": "google", "updated_at": "2099-09-01T10:00:00Z"})},
    )
    assert bad_tile.status_code == 422
    bad_boundary = client.post(
        "/api/sync",
        json={"revier": full_revier({"boundary": [[200, 10]], "updated_at": "2099-09-01T10:00:00Z"})},
    )
    assert bad_boundary.status_code == 422


def test_user_management_roles_and_guest_readonly(client):
    admin = setup_admin(client)
    created = client.post(
        "/api/users",
        json={"username": "jaeger", "display_name": "Max Jäger", "password": "geheim-12345", "role": "member"},
    )
    assert created.status_code == 200
    member = created.json()["user"]
    assert member["role"] == "member"

    guest = client.post(
        "/api/users",
        json={"username": "gast", "display_name": "Gast", "password": "geheim-12345", "role": "guest"},
    ).json()["user"]

    dup = client.post(
        "/api/users",
        json={"username": "JAEGER", "display_name": "Doppelt", "password": "geheim-12345", "role": "member"},
    )
    assert dup.status_code == 409

    client.post("/api/auth/logout")
    login = client.post("/api/auth/login", json={"username": "jaeger", "password": "geheim-12345"})
    assert login.status_code == 200
    assert client.get("/api/users").status_code == 403
    assert client.post("/api/users", json={"username": "x2", "display_name": "X", "password": "geheim-12345"}).status_code == 403
    assert client.post("/api/sync", json={"items": [item_payload("marker-1")]}).status_code == 200

    client.post("/api/auth/logout")
    assert client.post("/api/auth/login", json={"username": "gast", "password": "geheim-12345"}).status_code == 200
    pulled = client.get("/api/sync")
    assert pulled.status_code == 200
    assert len(pulled.json()["items"]) == 1
    denied = client.post("/api/sync", json={"items": [item_payload("marker-2")]})
    assert denied.status_code == 403

    client.post("/api/auth/logout")
    client.post("/api/auth/login", json={"username": "admin", "password": ADMIN["password"]})
    assert client.patch(f"/api/users/{admin['id']}", json={"role": "member"}).status_code == 400
    assert client.delete(f"/api/users/{admin['id']}").status_code == 400
    assert client.delete(f"/api/users/{member['id']}").status_code == 200
    assert client.delete(f"/api/users/{guest['id']}").status_code == 200
    users = client.get("/api/users").json()["users"]
    assert [u["username"] for u in users] == ["admin"]


def test_deleted_user_session_invalid(client):
    setup_admin(client)
    user = client.post(
        "/api/users",
        json={"username": "tempuser", "display_name": "Temp", "password": "geheim-12345", "role": "member"},
    ).json()["user"]
    client.post("/api/auth/logout")
    assert client.post("/api/auth/login", json={"username": "tempuser", "password": "geheim-12345"}).status_code == 200
    assert client.get("/api/auth/me").status_code == 200
    # Admin löscht den Benutzer in einer zweiten Session.
    from app.main import create_app  # noqa: F401
    from fastapi.testclient import TestClient

    admin_client = TestClient(client.app)
    assert admin_client.post("/api/auth/login", json={"username": "admin", "password": ADMIN["password"]}).status_code == 200
    assert admin_client.delete(f"/api/users/{user['id']}").status_code == 200
    assert client.get("/api/auth/me").status_code == 401


def test_static_assets_and_spa_fallback(client):
    manifest = client.get("/manifest.webmanifest")
    assert manifest.status_code == 200
    assert manifest.headers["content-type"].startswith("application/manifest+json")
    assert manifest.headers["cache-control"] == "no-cache"
    assert "standalone" in manifest.text

    sw = client.get("/sw.js")
    assert sw.status_code == 200
    assert "javascript" in sw.headers["content-type"]
    assert sw.headers["cache-control"] == "no-cache"

    icon = client.get("/icons/icon-192.png")
    assert icon.status_code == 200
    assert icon.headers["content-type"] == "image/png"

    asset = client.get("/assets/app-abc123.js")
    assert asset.status_code == 200
    assert "immutable" in asset.headers["cache-control"]

    spa = client.get("/karte")
    assert spa.status_code == 200
    assert "RevierCockpit" in spa.text
    assert spa.headers["cache-control"] == "no-cache"

    api_missing = client.get("/api/does-not-exist")
    assert api_missing.status_code == 404
    assert api_missing.headers["content-type"].startswith("application/json")

    traversal = client.get("/assets/%2e%2e/manifest.webmanifest")
    assert traversal.status_code == 404


def test_frontend_missing_returns_503(tmp_path):
    from fastapi.testclient import TestClient
    from app.main import create_app

    app = create_app(data_dir=tmp_path / "data", frontend_dist=tmp_path / "missing", cookie_secure=False)
    with TestClient(app) as missing_client:
        res = missing_client.get("/")
        assert res.status_code == 503
        assert "Frontend-Build" in res.json()["detail"]


def test_setup_with_location_radius_draws_boundary(client):
    payload = {
        **ADMIN,
        "center_lat": 48.7758,
        "center_lng": 9.1829,
        "radius_km": 3.5,
        "location_name": "Stuttgart, Baden-Württemberg, Deutschland",
    }
    res = client.post("/api/auth/register", json=payload)
    assert res.status_code == 200, res.text
    revier = client.get("/api/sync").json()["revier"]
    assert revier["center_lat"] == 48.7758
    assert revier["center_lng"] == 9.1829
    assert revier["radius_km"] == 3.5
    assert revier["location_name"].startswith("Stuttgart")
    assert 8 <= revier["zoom"] <= 16
    boundary = revier["boundary"]
    assert len(boundary) == 48
    lats = [p[0] for p in boundary]
    lngs = [p[1] for p in boundary]
    assert min(lats) < 48.7758 < max(lats)
    assert min(lngs) < 9.1829 < max(lngs)
    # 3.5 km lat radius ≈ 0.0314°
    assert 0.025 < max(lats) - 48.7758 < 0.04


def test_setup_location_validation(client):
    bad_pair = client.post("/api/auth/register", json={**ADMIN, "center_lat": 48.7})
    assert bad_pair.status_code == 422
    bad_radius = client.post(
        "/api/auth/register",
        json={**ADMIN, "center_lat": 48.7, "center_lng": 9.2, "radius_km": 100},
    )
    assert bad_radius.status_code == 422
    bad_lat = client.post(
        "/api/auth/register",
        json={**ADMIN, "center_lat": 95, "center_lng": 9.2, "radius_km": 2},
    )
    assert bad_lat.status_code == 422
    radius_no_center = client.post("/api/auth/register", json={**ADMIN, "radius_km": 2})
    assert radius_no_center.status_code == 422


def test_geo_search_proxy(client, monkeypatch):
    from app import main as main_module

    calls = {}

    def fake_geocoding(query: str):
        calls["query"] = query
        return {
            "results": [
                {
                    "name": "Stuttgart",
                    "admin1": "Baden-Württemberg",
                    "country": "Deutschland",
                    "latitude": 48.7758,
                    "longitude": 9.1829,
                },
                {"name": "Bad", "latitude": "keine-zahl", "longitude": 1},
            ]
        }

    monkeypatch.setattr(main_module, "fetch_geocoding", fake_geocoding)
    short = client.get("/api/geo/search", params={"q": "S"})
    assert short.status_code == 200 and short.json()["results"] == []
    res = client.get("/api/geo/search", params={"q": "Stuttgart"})
    assert res.status_code == 200, res.text
    assert calls["query"] == "Stuttgart"
    results = res.json()["results"]
    assert len(results) == 1
    assert results[0]["label"] == "Stuttgart, Baden-Württemberg, Deutschland"
    assert results[0]["latitude"] == 48.7758

    def broken(_query: str):
        raise OSError("offline")

    monkeypatch.setattr(main_module, "fetch_geocoding", broken)
    err = client.get("/api/geo/search", params={"q": "Berlin"})
    assert err.status_code == 502
    assert "nicht erreichbar" in err.json()["detail"]


def test_weapon_and_diary_items_sync(client):
    setup_admin(client)
    payload = {
        "items": [
            item_payload(
                "weapon-1",
                kind="weapon",
                updated_at="2099-06-01T10:00:00Z",
                name="Büchse .308",
                weapon_type="Büchse",
                caliber=".308 Win",
                serial="SN123",
                optic="2,5–10×50",
            ),
            item_payload(
                "diary-1",
                kind="diary",
                updated_at="2099-06-01T10:00:00Z",
                hunt_type="ansitz",
                occurred_at="2099-06-01T04:30:00.000Z",
                end_at="2099-06-01T07:15:00.000Z",
                place="Waldwiese",
                hunter="Revierverwalter",
                weather="Nebel",
                temperature_c=4,
                wind="NW 2",
                observation="Ricke mit Kitz auf der Wiese.",
                harvest="",
                notes="Ruhiger Morgen.",
            ),
        ]
    }
    res = client.post("/api/sync", json=payload)
    assert res.status_code == 200, res.text
    state = res.json()
    assert sorted(state["applied"]["items"]) == ["diary-1", "weapon-1"]
    kinds = {item["id"]: item["kind"] for item in state["items"]}
    assert kinds == {"weapon-1": "weapon", "diary-1": "diary"}
    pulled = client.get("/api/sync").json()
    diary = next(item for item in pulled["items"] if item["kind"] == "diary")
    assert diary["data"]["observation"].startswith("Ricke")
    assert diary["data"]["temperature_c"] == 4

    extra = {
        "items": [
            item_payload(
                "plan-1",
                kind="plan",
                updated_at="2099-06-01T10:00:00Z",
                jagdjahr="2026/2027",
                targets={"rehwild": 20, "schwarzwild": 5},
            ),
            item_payload(
                "damage-1",
                kind="damage",
                updated_at="2099-06-01T10:00:00Z",
                title="Wildschaden Feldrand",
                status="offen",
                lat=51.1,
                lng=10.2,
                photos=[{"id": "p1", "data": "data:image/jpeg;base64," + "A" * 60000}],
            ),
            item_payload(
                "track-1",
                kind="track",
                updated_at="2099-06-01T10:00:00Z",
                name="Pirsch am Morgen",
                points=[[51.1, 10.2], [51.101, 10.201]],
                distance_m=150,
            ),
            item_payload(
                "comment-1",
                kind="comment",
                updated_at="2099-06-01T10:00:00Z",
                target_id="weapon-1",
                target_kind="weapon",
                text="Gut eingeschossen.",
                author="Revierverwalter",
            ),
        ]
    }
    extra_res = client.post("/api/sync", json=extra)
    assert extra_res.status_code == 200, extra_res.text
    kinds = {item["id"]: item["kind"] for item in extra_res.json()["items"]}
    assert kinds["plan-1"] == "plan"
    assert kinds["damage-1"] == "damage"
    assert kinds["track-1"] == "track"
    assert kinds["comment-1"] == "comment"


def test_old_items_schema_migration(tmp_path):
    import json
    import sqlite3

    from app.db import connect, init_db

    db_path = tmp_path / "old.db"
    conn = sqlite3.connect(db_path)
    conn.executescript(
        """
        CREATE TABLE items (
            id TEXT PRIMARY KEY,
            kind TEXT NOT NULL CHECK (kind IN ('marker', 'sighting', 'kill', 'booking', 'task')),
            data TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            created_by TEXT,
            updated_by TEXT,
            deleted INTEGER NOT NULL DEFAULT 0
        );
        CREATE INDEX idx_items_kind ON items(kind);
        CREATE INDEX idx_items_updated ON items(updated_at);
        """
    )
    conn.execute(
        "INSERT INTO items VALUES (?, 'marker', ?, '2099-01-01T00:00:00.000Z', 'u', 'u', 0)",
        ("old-1", json.dumps({"name": "Alte Kanzel"})),
    )
    conn.commit()
    conn.close()

    init_db(db_path)
    conn = connect(db_path)
    try:
        old = conn.execute("SELECT kind, data FROM items WHERE id = 'old-1'").fetchone()
        assert old["kind"] == "marker"
        assert json.loads(old["data"])["name"] == "Alte Kanzel"
        conn.execute(
            "INSERT INTO items (id, kind, data, updated_at, created_by, updated_by, deleted) "
            "VALUES ('w-1', 'weapon', '{}', '2099-01-01T00:00:00.000Z', 'u', 'u', 0)"
        )
        conn.execute(
            "INSERT INTO items (id, kind, data, updated_at, created_by, updated_by, deleted) "
            "VALUES ('d-1', 'diary', '{}', '2099-01-01T00:00:00.000Z', 'u', 'u', 0)"
        )
        for kind in ("plan", "damage", "track", "comment"):
            conn.execute(
                "INSERT INTO items (id, kind, data, updated_at, created_by, updated_by, deleted) "
                "VALUES (?, ?, '{}', '2099-01-01T00:00:00.000Z', 'u', 'u', 0)",
                (f"{kind}-x", kind),
            )
        conn.commit()
    finally:
        conn.close()


def test_v12_items_schema_migration(tmp_path):
    """v1.2-Schema (weapon/diary vorhanden) muss um plan/damage/track/comment erweitert werden."""
    import json
    import sqlite3

    from app.db import connect, init_db

    db_path = tmp_path / "v12.db"
    conn = sqlite3.connect(db_path)
    conn.executescript(
        """
        CREATE TABLE items (
            id TEXT PRIMARY KEY,
            kind TEXT NOT NULL CHECK (kind IN ('marker', 'sighting', 'kill', 'booking', 'task', 'weapon', 'diary')),
            data TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            created_by TEXT,
            updated_by TEXT,
            deleted INTEGER NOT NULL DEFAULT 0
        );
        CREATE INDEX idx_items_kind ON items(kind);
        CREATE INDEX idx_items_updated ON items(updated_at);
        """
    )
    conn.execute(
        "INSERT INTO items VALUES (?, 'diary', ?, '2099-01-01T00:00:00.000Z', 'u', 'u', 0)",
        ("diary-1", json.dumps({"observation": "Alter Eintrag"})),
    )
    conn.commit()
    conn.close()

    init_db(db_path)
    conn = connect(db_path)
    try:
        sql = conn.execute(
            "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'items'"
        ).fetchone()["sql"]
        for kind in ("weapon", "diary", "plan", "damage", "track", "comment"):
            assert f"'{kind}'" in sql
        old = conn.execute("SELECT data FROM items WHERE id = 'diary-1'").fetchone()
        assert json.loads(old["data"])["observation"] == "Alter Eintrag"
        for kind in ("plan", "damage", "track", "comment"):
            conn.execute(
                "INSERT INTO items (id, kind, data, updated_at, created_by, updated_by, deleted) "
                "VALUES (?, ?, '{}', '2099-01-01T00:00:00.000Z', 'u', 'u', 0)",
                (f"{kind}-1", kind),
            )
        conn.commit()
    finally:
        conn.close()


def test_cookie_secure_behind_https_proxy(client):
    setup_admin(client)
    client.post("/api/auth/logout")
    res = client.post(
        "/api/auth/login",
        json={"username": "admin", "password": ADMIN["password"]},
        headers={"X-Forwarded-Proto": "https"},
    )
    assert res.status_code == 200
    assert "Secure" in res.headers.get("set-cookie", "")
    client.post("/api/auth/logout")
    plain = client.post(
        "/api/auth/login", json={"username": "admin", "password": ADMIN["password"]}
    )
    assert "Secure" not in plain.headers.get("set-cookie", "")
