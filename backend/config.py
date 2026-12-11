"""Centralized environment-based configuration for the Ticket Triage backend.

Loads variables from .env (excluded from Git via .gitignore) using python-dotenv
when installed, with safe defaults for local development and testing.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

try:
    from dotenv import load_dotenv

    load_dotenv()
except ImportError:
    # Allows stdlib-only unit test execution even before pip install.
    pass

PROJECT_ROOT = Path(__file__).resolve().parent.parent


@dataclass(frozen=True)
class Settings:
    """Immutable application settings sourced exclusively from environment variables."""

    gemini_api_key: str
    ai_model: str
    ai_timeout_seconds: float
    ai_max_retries: int
    database_path: Path
    max_upload_bytes: int
    max_ticket_length: int
    max_batch_size: int
    allowed_origins: tuple[str, ...]

    @property
    def ai_configured(self) -> bool:
        key = self.gemini_api_key.strip()
        return bool(key and len(key) > 10 and key != "MY_GEMINI_API_KEY")


def load_settings() -> Settings:
    """Builds a validated Settings instance from process environment variables."""
    raw_origins = os.getenv(
        "ALLOWED_ORIGINS", "http://localhost:8000,http://127.0.0.1:8000,http://localhost:3000"
    )
    origins = tuple(o.strip() for o in raw_origins.split(",") if o.strip())

    db_env = os.getenv("DATABASE_PATH", "data/triage.db")
    db_path = (PROJECT_ROOT / db_env).resolve() if not os.path.isabs(db_env) else Path(db_env)

    max_upload_mb = float(os.getenv("MAX_UPLOAD_MB", "2"))
    timeout_ms = float(os.getenv("AI_TIMEOUT_MS", "20000"))

    return Settings(
        gemini_api_key=os.getenv("GEMINI_API_KEY", ""),
        ai_model=os.getenv("AI_MODEL", "gemini-4-hydrogen"),
        ai_timeout_seconds=max(timeout_ms / 1000.0, 2.0),
        ai_max_retries=min(max(int(os.getenv("AI_MAX_RETRIES", "2")), 0), 4),
        database_path=db_path,
        max_upload_bytes=int(max_upload_mb * 1024 * 1024),
        max_ticket_length=2000,
        max_batch_size=100,
        allowed_origins=origins,
    )


settings = load_settings()
