"""Parameterized SQLite repository layer for persistent ticket storage and live stats."""

from __future__ import annotations

import hashlib
import secrets
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

from backend.config import settings

CATEGORIES = (
    "Billing",
    "Bug Report",
    "Account",
    "Order",
    "Technical Support",
    "General Inquiry",
)
PRIORITIES = ("P1", "P2", "P3", "P4")
SENTIMENTS = ("Positive", "Neutral", "Frustrated", "Angry")
TEAMS = (
    "Payments Team",
    "Technical Support Team",
    "Account Management Team",
    "Order Support Team",
    "General Support Team",
)


def compute_content_hash(subject: str, body: str) -> str:
    """Creates a normalized SHA-256 fingerprint for duplicate ticket detection."""
    normalized = f"{subject.strip().lower()}|{body.strip().lower()}"
    return hashlib.sha256(normalized.encode("utf-8")).hexdigest()


def generate_ticket_id() -> str:
    """Generates a readable unique ticket identifier when none is provided."""
    return f"TKT-{secrets.randbelow(90000) + 10000}"


class TicketDatabase:
    """Thread-safe SQLite wrapper using strictly parameterized queries."""

    def __init__(self, db_path: Path | None = None) -> None:
        self.db_path = Path(db_path or settings.database_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._init_schema()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path, timeout=15.0)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode = WAL;")
        conn.execute("PRAGMA foreign_keys = ON;")
        return conn

    def _init_schema(self) -> None:
        with self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS tickets (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    ticket_id TEXT NOT NULL UNIQUE,
                    content_hash TEXT NOT NULL UNIQUE,
                    subject TEXT NOT NULL DEFAULT '',
                    body TEXT NOT NULL,
                    original_text TEXT NOT NULL,
                    category TEXT NOT NULL,
                    priority TEXT NOT NULL,
                    sentiment TEXT NOT NULL,
                    team TEXT NOT NULL,
                    reply TEXT NOT NULL,
                    model_source TEXT NOT NULL DEFAULT 'gemini-4-hydrogen',
                    attempts INTEGER NOT NULL DEFAULT 1,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_tickets_category ON tickets(category);
                CREATE INDEX IF NOT EXISTS idx_tickets_priority ON tickets(priority);
                CREATE INDEX IF NOT EXISTS idx_tickets_sentiment ON tickets(sentiment);
                CREATE INDEX IF NOT EXISTS idx_tickets_team ON tickets(team);
                """
            )

    def find_duplicate(self, ticket_id: Optional[str], content_hash: str) -> Optional[dict[str, Any]]:
        """Checks for existing records matching either ticket_id or content_hash."""
        with self._connect() as conn:
            if ticket_id:
                row = conn.execute(
                    "SELECT * FROM tickets WHERE ticket_id = ? LIMIT 1", (ticket_id,)
                ).fetchone()
                if row:
                    return dict(row)
            row = conn.execute(
                "SELECT * FROM tickets WHERE content_hash = ? LIMIT 1", (content_hash,)
            ).fetchone()
            return dict(row) if row else None

    def insert_ticket(
        self,
        *,
        ticket_id: Optional[str],
        subject: str,
        body: str,
        category: str,
        priority: str,
        sentiment: str,
        team: str,
        reply: str,
        model_source: str,
        attempts: int,
    ) -> dict[str, Any]:
        """Inserts a classified ticket using parameterized SQL placeholders."""
        resolved_id = ticket_id or generate_ticket_id()
        content_hash = compute_content_hash(subject, body)
        original_text = f"{subject}\n\n{body}" if subject else body
        now = datetime.now(timezone.utc).isoformat()

        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO tickets (
                    ticket_id, content_hash, subject, body, original_text,
                    category, priority, sentiment, team, reply,
                    model_source, attempts, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    resolved_id,
                    content_hash,
                    subject,
                    body,
                    original_text,
                    category,
                    priority,
                    sentiment,
                    team,
                    reply,
                    model_source,
                    attempts,
                    now,
                    now,
                ),
            )
            row = conn.execute(
                "SELECT * FROM tickets WHERE ticket_id = ?", (resolved_id,)
            ).fetchone()
            return dict(row)

    def list_tickets(
        self,
        *,
        category: Optional[str] = None,
        priority: Optional[str] = None,
        sentiment: Optional[str] = None,
        team: Optional[str] = None,
        search: Optional[str] = None,
    ) -> list[dict[str, Any]]:
        """Returns filtered ticket rows using parameterized WHERE clauses."""
        clauses: list[str] = []
        params: list[Any] = []

        if category:
            clauses.append("category = ?")
            params.append(category)
        if priority:
            clauses.append("priority = ?")
            params.append(priority)
        if sentiment:
            clauses.append("sentiment = ?")
            params.append(sentiment)
        if team:
            clauses.append("team = ?")
            params.append(team)
        if search and search.strip():
            like = f"%{search.strip()}%"
            clauses.append("(ticket_id LIKE ? OR subject LIKE ? OR body LIKE ? OR reply LIKE ?)")
            params.extend([like, like, like, like])

        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        sql = f"""
            SELECT id, ticket_id, subject, body, original_text, category,
                   priority, sentiment, team, reply, model_source, attempts,
                   created_at, updated_at
            FROM tickets
            {where_sql}
            ORDER BY id DESC
        """
        with self._connect() as conn:
            rows = conn.execute(sql, tuple(params)).fetchall()
            return [dict(r) for r in rows]

    def update_reply(self, ticket_id: str, reply: str) -> Optional[dict[str, Any]]:
        """Persists an agent-edited reply and updates updated_at."""
        now = datetime.now(timezone.utc).isoformat()
        with self._connect() as conn:
            cursor = conn.execute(
                "UPDATE tickets SET reply = ?, updated_at = ? WHERE ticket_id = ?",
                (reply, now, ticket_id),
            )
            if cursor.rowcount == 0:
                return None
            row = conn.execute(
                "SELECT * FROM tickets WHERE ticket_id = ?", (ticket_id,)
            ).fetchone()
            return dict(row) if row else None

    def delete_ticket(self, ticket_id: str) -> bool:
        """Deletes a single ticket by ticket_id."""
        with self._connect() as conn:
            cursor = conn.execute("DELETE FROM tickets WHERE ticket_id = ?", (ticket_id,))
            return cursor.rowcount > 0

    def clear_all(self) -> int:
        """Removes all stored tickets (used for resetting demo state)."""
        with self._connect() as conn:
            cursor = conn.execute("DELETE FROM tickets")
            return cursor.rowcount

    def get_stats(self, ai_configured: bool) -> dict[str, Any]:
        """Computes live dashboard aggregates directly from SQLite."""
        with self._connect() as conn:
            total = conn.execute("SELECT COUNT(*) FROM tickets").fetchone()[0]
            critical = conn.execute(
                "SELECT COUNT(*) FROM tickets WHERE priority = 'P1'"
            ).fetchone()[0]
            high = conn.execute(
                "SELECT COUNT(*) FROM tickets WHERE priority = 'P2'"
            ).fetchone()[0]
            neg = conn.execute(
                "SELECT COUNT(*) FROM tickets WHERE sentiment IN ('Frustrated', 'Angry')"
            ).fetchone()[0]

            by_category = {c: 0 for c in CATEGORIES}
            for row in conn.execute("SELECT category, COUNT(*) AS cnt FROM tickets GROUP BY category"):
                if row["category"] in by_category:
                    by_category[row["category"]] = row["cnt"]

            by_priority = {p: 0 for p in PRIORITIES}
            for row in conn.execute("SELECT priority, COUNT(*) AS cnt FROM tickets GROUP BY priority"):
                if row["priority"] in by_priority:
                    by_priority[row["priority"]] = row["cnt"]

            by_sentiment = {s: 0 for s in SENTIMENTS}
            for row in conn.execute("SELECT sentiment, COUNT(*) AS cnt FROM tickets GROUP BY sentiment"):
                if row["sentiment"] in by_sentiment:
                    by_sentiment[row["sentiment"]] = row["cnt"]

            by_team = {t: 0 for t in TEAMS}
            for row in conn.execute("SELECT team, COUNT(*) AS cnt FROM tickets GROUP BY team"):
                if row["team"] in by_team:
                    by_team[row["team"]] = row["cnt"]

        return {
            "total_tickets": total,
            "critical_tickets": critical,
            "high_priority_tickets": high,
            "frustrated_or_angry": neg,
            "by_category": by_category,
            "by_priority": by_priority,
            "by_sentiment": by_sentiment,
            "by_team": by_team,
            "ai_configured": ai_configured,
        }


ticket_db = TicketDatabase()
