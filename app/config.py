from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from . import __version__


APP_VERSION = __version__


@dataclass(frozen=True)
class Settings:
    data_dir: Path
    frontend_dist: Path
    cookie_secure: bool
    session_days: int

    @property
    def db_path(self) -> Path:
        return self.data_dir / "reviercockpit.db"


def load_settings(
    data_dir: str | Path | None = None,
    frontend_dist: str | Path | None = None,
    cookie_secure: bool | None = None,
) -> Settings:
    base_dir = Path(__file__).resolve().parent.parent
    resolved_data = Path(
        data_dir if data_dir is not None else os.environ.get("RC_DATA_DIR", "/var/lib/reviercockpit")
    )
    resolved_frontend = Path(
        frontend_dist
        if frontend_dist is not None
        else os.environ.get("RC_FRONTEND_DIST", str(base_dir / "frontend" / "dist"))
    )
    if cookie_secure is None:
        cookie_secure = os.environ.get("RC_COOKIE_SECURE", "0").lower() in ("1", "true", "yes", "on")
    try:
        session_days = int(os.environ.get("RC_SESSION_DAYS", "30"))
    except ValueError:
        session_days = 30
    session_days = max(1, min(session_days, 365))
    return Settings(
        data_dir=resolved_data,
        frontend_dist=resolved_frontend,
        cookie_secure=cookie_secure,
        session_days=session_days,
    )
