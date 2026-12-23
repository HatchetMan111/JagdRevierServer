from __future__ import annotations

import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

ITEMS_TABLE_SQL = """
CREATE TABLE IF NOT EXISTS items (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('marker', 'sighting', 'kill', 'booking', 'task', 'weapon', 'diary', 'plan', 'damage', 'track', 'comment')),
    data TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    created_by TEXT,
    updated_by TEXT,
    deleted INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_items_kind ON items(kind);
CREATE INDEX IF NOT EXISTS idx_items_updated ON items(updated_at);
"""

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    display_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member', 'guest')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS revier (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    data TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
""" + ITEMS_TABLE_SQL

DEFAULT_REVIER = {
    "name": "Mein Revier",
    "center_lat": 51.1657,
    "center_lng": 10.4515,
    "zoom": 6,
    "boundary": [],
    "tile_layer": "osm",
    "radius_km": 2.0,
    "location_name": "",
}


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def connect(db_path: str | Path) -> sqlite3.Connection:
    conn = sqlite3.connect(str(db_path), timeout=15)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA busy_timeout = 15000")
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def migrate_items_schema(conn: sqlite3.Connection) -> None:
    """Rebuild older items tables whose CHECK constraint lacks current item kinds."""
    required_kinds = ("weapon", "diary", "plan", "damage", "track", "comment")
    conn.execute("BEGIN IMMEDIATE")
    try:
        row = conn.execute(
            "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'items'"
        ).fetchone()
        if row is None:
            conn.commit()
            return
        sql = row["sql"] or ""
        if all(f"'{kind}'" in sql for kind in required_kinds):
            conn.commit()
            return
        conn.execute("DROP INDEX IF EXISTS idx_items_kind")
        conn.execute("DROP INDEX IF EXISTS idx_items_updated")
        conn.execute("ALTER TABLE items RENAME TO items_old")
        conn.execute(
            """
            CREATE TABLE items (
                id TEXT PRIMARY KEY,
                kind TEXT NOT NULL CHECK (kind IN ('marker', 'sighting', 'kill', 'booking', 'task', 'weapon', 'diary', 'plan', 'damage', 'track', 'comment')),
                data TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                created_by TEXT,
                updated_by TEXT,
                deleted INTEGER NOT NULL DEFAULT 0
            )
            """
        )
        conn.execute(
            "INSERT INTO items (id, kind, data, updated_at, created_by, updated_by, deleted) "
            "SELECT id, kind, data, updated_at, created_by, updated_by, deleted FROM items_old"
        )
        conn.execute("DROP TABLE items_old")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_items_kind ON items(kind)")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_items_updated ON items(updated_at)")
        conn.commit()
    except Exception:
        conn.rollback()
        raise


def init_db(db_path: str | Path) -> None:
    path = Path(db_path)
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = connect(path)
    try:
        conn.execute("PRAGMA journal_mode = WAL")
        conn.executescript(SCHEMA)
        migrate_items_schema(conn)
        row = conn.execute("SELECT id FROM revier WHERE id = 1").fetchone()
        if row is None:
            now = utc_now()
            data = dict(DEFAULT_REVIER)
            data["updated_at"] = now
            conn.execute(
                "INSERT OR IGNORE INTO revier (id, data, updated_at) VALUES (1, ?, ?)",
                (json.dumps(data, ensure_ascii=False), now),
            )
        conn.commit()
    finally:
        conn.close()


def fetch_revier(conn: sqlite3.Connection) -> dict:
    row = conn.execute("SELECT data, updated_at FROM revier WHERE id = 1").fetchone()
    if row is None:
        now = utc_now()
        data = dict(DEFAULT_REVIER, updated_at=now)
        conn.execute(
            "INSERT INTO revier (id, data, updated_at) VALUES (1, ?, ?)",
            (json.dumps(data, ensure_ascii=False), now),
        )
        conn.commit()
        return data
    data = json.loads(row["data"])
    data.setdefault("updated_at", row["updated_at"])
    return data


def save_revier(conn: sqlite3.Connection, data: dict) -> None:
    payload = json.dumps(data, ensure_ascii=False)
    conn.execute(
        "INSERT INTO revier (id, data, updated_at) VALUES (1, ?, ?) "
        "ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at",
        (payload, data["updated_at"]),
    )


def list_items(conn: sqlite3.Connection) -> list[dict]:
    rows = conn.execute(
        "SELECT id, kind, data, updated_at, created_by, updated_by, deleted FROM items ORDER BY updated_at"
    ).fetchall()
    result = []
    for row in rows:
        try:
            data = json.loads(row["data"])
        except (TypeError, ValueError):
            data = {}
        result.append(
            {
                "id": row["id"],
                "kind": row["kind"],
                "data": data,
                "updated_at": row["updated_at"],
                "created_by": row["created_by"],
                "updated_by": row["updated_by"],
                "deleted": bool(row["deleted"]),
            }
        )
    return result


def list_users(conn: sqlite3.Connection) -> list[dict]:
    rows = conn.execute(
        "SELECT id, username, display_name, role FROM users WHERE deleted = 0 ORDER BY created_at, username"
    ).fetchall()
    return [dict(row) for row in rows]
