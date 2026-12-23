from __future__ import annotations

import json
import math
import re
import sqlite3
import urllib.parse
import urllib.request
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Literal

from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, Field

from . import __version__
from .auth import (
    SESSION_COOKIE,
    create_session,
    get_session_user,
    hash_password,
    hash_token,
    public_user,
    require_admin,
    require_editor,
    require_user,
    utc_now,
    verify_password,
)
from .config import Settings, load_settings
from .db import (
    connect,
    fetch_revier,
    init_db,
    list_items,
    list_users,
    save_revier,
)

USERNAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{2,31}$")
ITEM_ID_RE = re.compile(r"^[A-Za-z0-9._-]{1,64}$")
ITEM_KINDS = {"marker", "sighting", "kill", "booking", "task", "weapon", "diary", "plan", "damage", "track", "comment"}
ROLES = {"admin", "member", "guest"}
MAX_ITEM_BYTES = 1_500_000
MAX_BOUNDARY_POINTS = 400


class RegisterIn(BaseModel):
    username: str
    display_name: str
    password: str
    revier_name: str = "Mein Revier"
    center_lat: float | None = None
    center_lng: float | None = None
    radius_km: float | None = None
    location_name: str | None = None


class LoginIn(BaseModel):
    username: str
    password: str


class UserCreateIn(BaseModel):
    username: str
    display_name: str
    password: str
    role: Literal["admin", "member", "guest"] = "member"


class UserPatchIn(BaseModel):
    display_name: str | None = None
    password: str | None = None
    role: Literal["admin", "member", "guest"] | None = None


class SyncItemIn(BaseModel):
    id: str
    kind: str
    data: dict[str, Any] = Field(default_factory=dict)
    updated_at: str
    deleted: bool = False


class SyncIn(BaseModel):
    items: list[SyncItemIn] = Field(default_factory=list)
    revier: dict[str, Any] | None = None


def bad(detail: str) -> HTTPException:
    return HTTPException(status_code=422, detail=detail)


def normalize_ts(value: str) -> str:
    if not isinstance(value, str) or not value.strip():
        raise bad("updated_at fehlt oder ist kein Zeitstempel.")
    raw = value.strip()
    if raw.endswith("Z"):
        raw = raw[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(raw)
    except ValueError as exc:
        raise bad("updated_at ist kein gültiger ISO-8601-Zeitstempel.") from exc
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    dt = dt.astimezone(timezone.utc)
    if dt.year < 2000 or dt.year > 2200:
        raise bad("updated_at liegt außerhalb des gültigen Bereichs.")
    return dt.isoformat(timespec="milliseconds").replace("+00:00", "Z")


def clean_username(value: str) -> str:
    username = (value or "").strip()
    if not USERNAME_RE.match(username):
        raise bad(
            "Benutzername: 3–32 Zeichen, nur Buchstaben, Zahlen, Punkt, Unterstrich und Bindestrich."
        )
    return username


def clean_display_name(value: str) -> str:
    name = (value or "").strip()
    if not name or len(name) > 60:
        raise bad("Anzeigename muss 1–60 Zeichen lang sein.")
    return name


def clean_password(value: str) -> str:
    if not isinstance(value, str) or len(value) < 8:
        raise bad("Passwort muss mindestens 8 Zeichen lang sein.")
    if len(value) > 200:
        raise bad("Passwort ist zu lang.")
    return value


def is_number(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def circle_boundary(lat: float, lng: float, radius_km: float, points: int = 48) -> list[list[float]]:
    """Approximate a circle around (lat, lng) as [lat, lng] polygon."""
    lat_rad = math.radians(lat)
    lat_delta = radius_km / 111.32
    cos_lat = max(math.cos(lat_rad), 0.01)
    lng_delta = radius_km / (111.32 * cos_lat)
    boundary: list[list[float]] = []
    for index in range(points):
        angle = 2 * math.pi * index / points
        plat = max(-90.0, min(90.0, lat + lat_delta * math.cos(angle)))
        plng = lng + lng_delta * math.sin(angle)
        # Keep longitudes valid near the antimeridian.
        plng = ((plng + 180.0) % 360.0) - 180.0
        boundary.append([round(plat, 6), round(plng, 6)])
    return boundary


def zoom_for_radius(lat: float, radius_km: float) -> int:
    """Pick a start zoom so the Revier circle fills a comfortable part of the viewport."""
    radius_m = max(radius_km * 1000.0, 50.0)
    meters_per_pixel = radius_m / 160.0
    cos_lat = max(math.cos(math.radians(lat)), 0.01)
    zoom = math.log2(156543.03392 * cos_lat / meters_per_pixel)
    return max(8, min(16, int(round(zoom))))


def fetch_geocoding(query: str) -> dict[str, Any]:
    url = (
        "https://geocoding-api.open-meteo.com/v1/search?"
        + urllib.parse.urlencode({"name": query, "count": 6, "language": "de", "format": "json"})
    )
    request = urllib.request.Request(
        url, headers={"User-Agent": "RevierCockpit/1.1 (self-hosted hunting app)"}
    )
    with urllib.request.urlopen(request, timeout=8) as res:  # noqa: S310 (fixed https host)
        return json.loads(res.read().decode("utf-8"))


def validate_revier_payload(payload: dict[str, Any], current: dict[str, Any]) -> dict[str, Any]:
    if not isinstance(payload, dict):
        raise bad("Revier-Daten müssen ein Objekt sein.")
    if "updated_at" not in payload:
        raise bad("revier.updated_at fehlt.")
    merged = dict(current)
    for key in (
        "name",
        "center_lat",
        "center_lng",
        "zoom",
        "boundary",
        "tile_layer",
        "radius_km",
        "location_name",
        "updated_at",
    ):
        if key in payload:
            merged[key] = payload[key]

    name = merged.get("name")
    if not isinstance(name, str) or not name.strip() or len(name.strip()) > 80:
        raise bad("Reviername muss 1–80 Zeichen lang sein.")
    merged["name"] = name.strip()

    lat, lng = merged.get("center_lat"), merged.get("center_lng")
    if not is_number(lat) or not (-90 <= float(lat) <= 90):
        raise bad("center_lat muss zwischen -90 und 90 liegen.")
    if not is_number(lng) or not (-180 <= float(lng) <= 180):
        raise bad("center_lng muss zwischen -180 und 180 liegen.")
    merged["center_lat"] = round(float(lat), 6)
    merged["center_lng"] = round(float(lng), 6)

    zoom = merged.get("zoom")
    if not isinstance(zoom, int) or isinstance(zoom, bool) or not (3 <= zoom <= 18):
        raise bad("zoom muss eine ganze Zahl zwischen 3 und 18 sein.")
    merged["zoom"] = zoom

    tile_layer = merged.get("tile_layer")
    if tile_layer not in ("osm", "topo"):
        raise bad("tile_layer muss 'osm' oder 'topo' sein.")
    merged["tile_layer"] = tile_layer

    boundary = merged.get("boundary")
    if boundary is None:
        boundary = []
    if not isinstance(boundary, list) or len(boundary) > MAX_BOUNDARY_POINTS:
        raise bad(f"boundary darf höchstens {MAX_BOUNDARY_POINTS} Punkte enthalten.")
    cleaned_boundary: list[list[float]] = []
    for point in boundary:
        if isinstance(point, dict):
            plat, plng = point.get("lat"), point.get("lng")
        elif isinstance(point, (list, tuple)) and len(point) == 2:
            plat, plng = point[0], point[1]
        else:
            raise bad("boundary-Punkte müssen [lat, lng] sein.")
        if not is_number(plat) or not (-90 <= float(plat) <= 90):
            raise bad("boundary enthält einen ungültigen Breitengrad.")
        if not is_number(plng) or not (-180 <= float(plng) <= 180):
            raise bad("boundary enthält einen ungültigen Längengrad.")
        cleaned_boundary.append([round(float(plat), 6), round(float(plng), 6)])
    merged["boundary"] = cleaned_boundary

    if "radius_km" in merged and merged["radius_km"] is not None:
        radius = merged["radius_km"]
        if not is_number(radius) or not (0.2 <= float(radius) <= 50):
            raise bad("radius_km muss zwischen 0,2 und 50 km liegen.")
        merged["radius_km"] = round(float(radius), 2)
    if "location_name" in merged and merged["location_name"] is not None:
        location_name = merged["location_name"]
        if not isinstance(location_name, str) or len(location_name.strip()) > 120:
            raise bad("location_name darf höchstens 120 Zeichen lang sein.")
        merged["location_name"] = location_name.strip()
    merged["updated_at"] = normalize_ts(str(merged.get("updated_at", "")))
    return merged


def validate_item(item: SyncItemIn) -> dict[str, Any]:
    item_id = (item.id or "").strip()
    if not ITEM_ID_RE.match(item_id):
        raise bad("Ungültige Item-ID.")
    if item.kind not in ITEM_KINDS:
        raise bad(f"Unbekannte Item-Art: {item.kind}")
    if not isinstance(item.data, dict):
        raise bad("Item-Daten müssen ein Objekt sein.")
    try:
        encoded = json.dumps(item.data, ensure_ascii=False, allow_nan=False)
    except (TypeError, ValueError) as exc:
        raise bad("Item-Daten sind nicht als JSON speicherbar.") from exc
    if len(encoded.encode("utf-8")) > MAX_ITEM_BYTES:
        raise bad("Item-Daten sind zu groß (max. 1,5 MB inkl. komprimierter Fotos).")
    return {
        "id": item_id,
        "kind": item.kind,
        "data": item.data,
        "updated_at": normalize_ts(item.updated_at),
        "deleted": bool(item.deleted),
    }


def build_state(conn: sqlite3.Connection) -> dict[str, Any]:
    return {
        "revier": fetch_revier(conn),
        "items": list_items(conn),
        "users": list_users(conn),
        "server_time": utc_now(),
        "app_version": __version__,
    }


def request_is_https(request: Request | None) -> bool:
    if request is None:
        return False
    if request.url.scheme == "https":
        return True
    forwarded = request.headers.get("x-forwarded-proto", "")
    return forwarded.split(",")[0].strip().lower() == "https"


def set_session_cookie(
    response: Response, token: str, settings: Settings, request: Request | None = None
) -> None:
    response.set_cookie(
        key=SESSION_COOKIE,
        value=token,
        max_age=settings.session_days * 24 * 60 * 60,
        httponly=True,
        samesite="lax",
        secure=settings.cookie_secure or request_is_https(request),
        path="/",
    )


def create_app(
    data_dir: str | Path | None = None,
    frontend_dist: str | Path | None = None,
    cookie_secure: bool | None = None,
) -> FastAPI:
    settings = load_settings(data_dir=data_dir, frontend_dist=frontend_dist, cookie_secure=cookie_secure)
    init_db(settings.db_path)
    dist_dir = settings.frontend_dist.resolve()

    app = FastAPI(title="RevierCockpit", version=__version__, docs_url=None, redoc_url=None)
    app.state.settings = settings
    app.state.get_db = lambda: connect(settings.db_path)

    @app.middleware("http")
    async def headers_middleware(request: Request, call_next):
        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        response.headers.setdefault(
            "Permissions-Policy", "geolocation=(self), camera=(), microphone=()"
        )
        if request.url.path.startswith("/api/") or request.url.path == "/health":
            response.headers["Cache-Control"] = "no-store"
        return response

    # ── Health & Auth ──────────────────────────────────────────────────────
    @app.get("/health")
    def health() -> dict[str, Any]:
        return {"status": "ok", "app": "reviercockpit", "version": __version__, "time": utc_now()}

    @app.get("/api/auth/status")
    def auth_status(request: Request) -> dict[str, Any]:
        conn = app.state.get_db()
        try:
            user_count = conn.execute("SELECT COUNT(*) FROM users WHERE deleted = 0").fetchone()[0]
        finally:
            conn.close()
        user = get_session_user(request)
        return {
            "setup_required": user_count == 0,
            "authenticated": bool(user),
            "user": user,
            "app_version": __version__,
        }

    @app.get("/api/geo/search")
    def geo_search(q: str = "") -> dict[str, Any]:
        term = (q or "").strip()
        if len(term) < 2:
            return {"results": []}
        if len(term) > 80:
            raise bad("Suchbegriff ist zu lang (max. 80 Zeichen).")
        try:
            payload = fetch_geocoding(term)
        except Exception as exc:  # noqa: BLE001 - external service, report clean error
            raise HTTPException(
                status_code=502,
                detail="Ortssuche ist derzeit nicht erreichbar. Bitte Koordinaten manuell eingeben.",
            ) from exc
        results: list[dict[str, Any]] = []
        seen: set[tuple[float, float, str]] = set()
        for entry in payload.get("results") or []:
            if not isinstance(entry, dict):
                continue
            try:
                lat = float(entry.get("latitude"))
                lng = float(entry.get("longitude"))
            except (TypeError, ValueError):
                continue
            if not (-90 <= lat <= 90 and -180 <= lng <= 180):
                continue
            name = str(entry.get("name") or "").strip()
            if not name:
                continue
            admin1 = str(entry.get("admin1") or "").strip()
            country = str(entry.get("country") or "").strip()
            label = ", ".join(part for part in (name, admin1, country) if part)
            key = (round(lat, 4), round(lng, 4), label)
            if key in seen:
                continue
            seen.add(key)
            results.append(
                {
                    "name": name,
                    "admin1": admin1,
                    "country": country,
                    "label": label,
                    "latitude": round(lat, 6),
                    "longitude": round(lng, 6),
                }
            )
            if len(results) >= 6:
                break
        return {"results": results}

    @app.post("/api/auth/register")
    def register(payload: RegisterIn, response: Response, request: Request) -> dict[str, Any]:
        username = clean_username(payload.username)
        display_name = clean_display_name(payload.display_name)
        password = clean_password(payload.password)
        revier_name = (payload.revier_name or "Mein Revier").strip()
        if not revier_name or len(revier_name) > 80:
            raise bad("Reviername muss 1–80 Zeichen lang sein.")
        has_lat = payload.center_lat is not None
        has_lng = payload.center_lng is not None
        if has_lat != has_lng:
            raise bad("Bitte Breiten- und Längengrad gemeinsam angeben.")
        if not has_lat and (payload.radius_km is not None or payload.location_name):
            raise bad("Für Umkreis/Standortname bitte auch center_lat und center_lng angeben.")
        if has_lat:
            lat = float(payload.center_lat)
            lng = float(payload.center_lng)
            if not (-90 <= lat <= 90):
                raise bad("Breitengrad muss zwischen -90 und 90 liegen.")
            if not (-180 <= lng <= 180):
                raise bad("Längengrad muss zwischen -180 und 180 liegen.")
            radius = 2.0 if payload.radius_km is None else float(payload.radius_km)
            if not (0.2 <= radius <= 50):
                raise bad("Revierradius muss zwischen 0,2 und 50 km liegen.")
            location_name = (payload.location_name or "").strip()
            if len(location_name) > 120:
                raise bad("Standortname darf höchstens 120 Zeichen lang sein.")

        conn = app.state.get_db()
        try:
            count = conn.execute("SELECT COUNT(*) FROM users WHERE deleted = 0").fetchone()[0]
            if count > 0:
                raise HTTPException(status_code=409, detail="Einrichtung ist bereits abgeschlossen.")
            now = utc_now()
            user_id = str(uuid.uuid4())
            conn.execute(
                "INSERT INTO users (id, username, display_name, password_hash, role, created_at, updated_at, deleted) "
                "VALUES (?, ?, ?, ?, 'admin', ?, ?, 0)",
                (user_id, username, display_name, hash_password(password), now, now),
            )
            revier = fetch_revier(conn)
            revier["name"] = revier_name
            if has_lat:
                revier["center_lat"] = round(lat, 6)
                revier["center_lng"] = round(lng, 6)
                revier["radius_km"] = round(radius, 2)
                revier["location_name"] = location_name
                revier["boundary"] = circle_boundary(lat, lng, radius)
                revier["zoom"] = zoom_for_radius(lat, radius)
            revier["updated_at"] = now
            save_revier(conn, revier)
            token = create_session(conn, user_id, settings.session_days)
            conn.commit()
            row = conn.execute(
                "SELECT id, username, display_name, role FROM users WHERE id = ?", (user_id,)
            ).fetchone()
            set_session_cookie(response, token, settings, request)
            return {"user": public_user(row)}
        finally:
            conn.close()

    @app.post("/api/auth/login")
    def login(payload: LoginIn, response: Response, request: Request) -> dict[str, Any]:
        username = (payload.username or "").strip()
        password = payload.password or ""
        conn = app.state.get_db()
        try:
            row = conn.execute(
                "SELECT * FROM users WHERE username = ? COLLATE NOCASE AND deleted = 0", (username,)
            ).fetchone()
            if row is None or not verify_password(password, row["password_hash"]):
                raise HTTPException(status_code=401, detail="Benutzername oder Passwort ist falsch.")
            token = create_session(conn, row["id"], settings.session_days)
            conn.commit()
            set_session_cookie(response, token, settings, request)
            return {"user": public_user(row)}
        finally:
            conn.close()

    @app.post("/api/auth/logout")
    def logout(request: Request, response: Response) -> dict[str, Any]:
        token = request.cookies.get(SESSION_COOKIE)
        if token:
            conn = app.state.get_db()
            try:
                conn.execute("DELETE FROM sessions WHERE token_hash = ?", (hash_token(token),))
                conn.commit()
            finally:
                conn.close()
        response.delete_cookie(SESSION_COOKIE, path="/")
        return {"ok": True}

    @app.get("/api/auth/me")
    def me(user: dict = Depends(require_user)) -> dict[str, Any]:
        return {"user": user}

    # ── Users ──────────────────────────────────────────────────────────────
    @app.get("/api/users")
    def get_users(_: dict = Depends(require_admin)) -> dict[str, Any]:
        conn = app.state.get_db()
        try:
            return {"users": list_users(conn)}
        finally:
            conn.close()

    @app.post("/api/users")
    def create_user(payload: UserCreateIn, _: dict = Depends(require_admin)) -> dict[str, Any]:
        username = clean_username(payload.username)
        display_name = clean_display_name(payload.display_name)
        password = clean_password(payload.password)
        now = utc_now()
        user_id = str(uuid.uuid4())
        conn = app.state.get_db()
        try:
            exists = conn.execute(
                "SELECT 1 FROM users WHERE username = ? COLLATE NOCASE", (username,)
            ).fetchone()
            if exists:
                raise HTTPException(status_code=409, detail="Benutzername ist bereits vergeben.")
            conn.execute(
                "INSERT INTO users (id, username, display_name, password_hash, role, created_at, updated_at, deleted) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, 0)",
                (user_id, username, display_name, hash_password(password), payload.role, now, now),
            )
            conn.commit()
            return {
                "user": {
                    "id": user_id,
                    "username": username,
                    "display_name": display_name,
                    "role": payload.role,
                }
            }
        finally:
            conn.close()

    @app.patch("/api/users/{user_id}")
    def update_user(
        user_id: str, payload: UserPatchIn, admin: dict = Depends(require_admin)
    ) -> dict[str, Any]:
        conn = app.state.get_db()
        try:
            row = conn.execute(
                "SELECT * FROM users WHERE id = ? AND deleted = 0", (user_id,)
            ).fetchone()
            if row is None:
                raise HTTPException(status_code=404, detail="Benutzer nicht gefunden.")
            updates: dict[str, Any] = {}
            if payload.display_name is not None:
                updates["display_name"] = clean_display_name(payload.display_name)
            if payload.password is not None:
                updates["password_hash"] = hash_password(clean_password(payload.password))
            if payload.role is not None:
                if payload.role != "admin" and row["role"] == "admin":
                    admins = conn.execute(
                        "SELECT COUNT(*) FROM users WHERE role = 'admin' AND deleted = 0"
                    ).fetchone()[0]
                    if admins <= 1:
                        raise HTTPException(
                            status_code=400, detail="Der letzte Administrator kann nicht herabgestuft werden."
                        )
                updates["role"] = payload.role
            if updates:
                updates["updated_at"] = utc_now()
                assignments = ", ".join(f"{key} = ?" for key in updates)
                conn.execute(
                    f"UPDATE users SET {assignments} WHERE id = ?",
                    (*updates.values(), user_id),
                )
                conn.commit()
            fresh = conn.execute(
                "SELECT id, username, display_name, role FROM users WHERE id = ?", (user_id,)
            ).fetchone()
            return {"user": public_user(fresh)}
        finally:
            conn.close()

    @app.delete("/api/users/{user_id}")
    def delete_user(user_id: str, admin: dict = Depends(require_admin)) -> dict[str, Any]:
        if user_id == admin["id"]:
            raise HTTPException(status_code=400, detail="Das eigene Konto kann nicht gelöscht werden.")
        conn = app.state.get_db()
        try:
            row = conn.execute(
                "SELECT * FROM users WHERE id = ? AND deleted = 0", (user_id,)
            ).fetchone()
            if row is None:
                raise HTTPException(status_code=404, detail="Benutzer nicht gefunden.")
            if row["role"] == "admin":
                admins = conn.execute(
                    "SELECT COUNT(*) FROM users WHERE role = 'admin' AND deleted = 0"
                ).fetchone()[0]
                if admins <= 1:
                    raise HTTPException(
                        status_code=400, detail="Der letzte Administrator kann nicht gelöscht werden."
                    )
            now = utc_now()
            conn.execute("UPDATE users SET deleted = 1, updated_at = ? WHERE id = ?", (now, user_id))
            conn.execute("DELETE FROM sessions WHERE user_id = ?", (user_id,))
            conn.commit()
            return {"ok": True}
        finally:
            conn.close()

    # ── Sync ───────────────────────────────────────────────────────────────
    @app.get("/api/sync")
    def sync_pull(user: dict = Depends(require_user)) -> dict[str, Any]:
        conn = app.state.get_db()
        try:
            return build_state(conn)
        finally:
            conn.close()

    @app.post("/api/sync")
    def sync_push(payload: SyncIn, user: dict = Depends(require_user)) -> dict[str, Any]:
        if (payload.items or payload.revier is not None) and user["role"] == "guest":
            raise HTTPException(status_code=403, detail="Gast-Konten dürfen nur lesen.")
        items = [validate_item(item) for item in payload.items]
        conn = app.state.get_db()
        try:
            applied_items: list[str] = []
            skipped_items: list[str] = []
            for item in items:
                existing = conn.execute(
                    "SELECT updated_at, created_by FROM items WHERE id = ?", (item["id"],)
                ).fetchone()
                if existing is not None and item["updated_at"] <= existing["updated_at"]:
                    skipped_items.append(item["id"])
                    continue
                created_by = existing["created_by"] if existing is not None else user["id"]
                conn.execute(
                    """
                    INSERT INTO items (id, kind, data, updated_at, created_by, updated_by, deleted)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(id) DO UPDATE SET
                        kind = excluded.kind,
                        data = excluded.data,
                        updated_at = excluded.updated_at,
                        updated_by = excluded.updated_by,
                        deleted = excluded.deleted
                    """,
                    (
                        item["id"],
                        item["kind"],
                        json.dumps(item["data"], ensure_ascii=False),
                        item["updated_at"],
                        created_by,
                        user["id"],
                        1 if item["deleted"] else 0,
                    ),
                )
                applied_items.append(item["id"])

            revier_applied = False
            if payload.revier is not None:
                current = fetch_revier(conn)
                candidate = validate_revier_payload(payload.revier, current)
                if candidate["updated_at"] > current.get("updated_at", ""):
                    save_revier(conn, candidate)
                    revier_applied = True

            conn.commit()
            state = build_state(conn)
            state["applied"] = {"items": applied_items, "skipped_items": skipped_items, "revier": revier_applied}
            return state
        finally:
            conn.close()

    # ── Static / PWA ───────────────────────────────────────────────────────
    def safe_dist_file(rel_path: str) -> Path | None:
        rel = (rel_path or "").lstrip("/")
        if not rel:
            return None
        parts = Path(rel).parts
        if any(part in ("..", "") for part in parts):
            return None
        candidate = (dist_dir / rel).resolve()
        if candidate != dist_dir and dist_dir not in candidate.parents:
            return None
        if candidate.is_file():
            return candidate
        return None

    def file_response(path: Path, media_type: str | None = None, cache: str = "no-cache") -> FileResponse:
        return FileResponse(
            path,
            media_type=media_type,
            headers={"Cache-Control": cache},
        )

    @app.get("/manifest.webmanifest")
    def manifest():
        file = safe_dist_file("manifest.webmanifest")
        if file is None:
            raise HTTPException(status_code=404, detail="Manifest nicht gefunden.")
        return file_response(file, "application/manifest+json")

    @app.get("/sw.js")
    def service_worker():
        file = safe_dist_file("sw.js")
        if file is None:
            raise HTTPException(status_code=404, detail="Service Worker nicht gefunden.")
        return file_response(file, "application/javascript")

    @app.get("/favicon.svg")
    def favicon_svg():
        file = safe_dist_file("favicon.svg")
        if file is None:
            raise HTTPException(status_code=404, detail="Favicon nicht gefunden.")
        return file_response(file, "image/svg+xml", "public, max-age=3600")

    @app.get("/favicon.ico")
    def favicon_ico():
        file = safe_dist_file("favicon.ico")
        if file is None:
            raise HTTPException(status_code=404, detail="Favicon nicht gefunden.")
        return file_response(file, "image/x-icon", "public, max-age=3600")

    @app.get("/icons/{filename}")
    def icon(filename: str):
        if not re.match(r"^[A-Za-z0-9._-]+$", filename):
            raise HTTPException(status_code=404, detail="Icon nicht gefunden.")
        file = safe_dist_file(f"icons/{filename}")
        if file is None:
            raise HTTPException(status_code=404, detail="Icon nicht gefunden.")
        media = "image/svg+xml" if filename.endswith(".svg") else "image/png"
        return file_response(file, media, "public, max-age=86400")

    @app.get("/assets/{asset_path:path}")
    def asset(asset_path: str):
        file = safe_dist_file(f"assets/{asset_path}")
        if file is None:
            raise HTTPException(status_code=404, detail="Asset nicht gefunden.")
        return file_response(file, None, "public, max-age=31536000, immutable")

    @app.get("/{full_path:path}")
    def spa_fallback(full_path: str):
        if full_path == "api" or full_path.startswith("api/"):
            return JSONResponse({"detail": "Nicht gefunden."}, status_code=404)
        file = safe_dist_file(full_path)
        if file is not None:
            if file.suffix in (".html",):
                cache = "no-cache"
            elif file.name in ("manifest.webmanifest", "sw.js"):
                cache = "no-cache"
            else:
                cache = "public, max-age=3600"
            return file_response(file, None, cache)
        index = dist_dir / "index.html"
        if index.is_file():
            return file_response(index, "text/html; charset=utf-8", "no-cache")
        return JSONResponse(
            {"detail": "Frontend-Build nicht gefunden. Bitte npm run build ausführen."},
            status_code=503,
        )

    return app


app = create_app()
