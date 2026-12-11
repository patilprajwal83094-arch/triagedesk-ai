"""Unit tests for parameterized SQLite persistence, deduplication, reply edits, and stats."""

from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from backend.database import TicketDatabase, compute_content_hash


class TestDatabase(unittest.TestCase):
    def setUp(self) -> None:
        self.tmpdir = tempfile.TemporaryDirectory()
        self.db = TicketDatabase(Path(self.tmpdir.name) / "test_triage.db")

    def tearDown(self) -> None:
        self.tmpdir.cleanup()

    def test_insert_query_and_stats(self) -> None:
        saved = self.db.insert_ticket(
            ticket_id="TKT-9001",
            subject="Double charge",
            body="Charged twice for my monthly subscription.",
            category="Billing",
            priority="P1",
            sentiment="Angry",
            team="Payments Team",
            reply="We have escalated this immediately to our Payments Team.",
            model_source="deterministic-fallback",
            attempts=1,
        )
        self.assertEqual(saved["ticket_id"], "TKT-9001")

        stats = self.db.get_stats(ai_configured=False)
        self.assertEqual(stats["total_tickets"], 1)
        self.assertEqual(stats["critical_tickets"], 1)
        self.assertEqual(stats["frustrated_or_angry"], 1)
        self.assertEqual(stats["by_category"]["Billing"], 1)

    def test_duplicate_detection_and_sql_injection_safety(self) -> None:
        self.db.insert_ticket(
            ticket_id="TKT-9002",
            subject="Order missing",
            body="Missing items in delivery bag.",
            category="Order",
            priority="P2",
            sentiment="Frustrated",
            team="Order Support Team",
            reply="We apologize and have routed this to our Order Support Team.",
            model_source="deterministic-fallback",
            attempts=1,
        )
        dup_hash = compute_content_hash(" order missing ", "MISSING ITEMS IN DELIVERY BAG.")
        found = self.db.find_duplicate(None, dup_hash)
        self.assertIsNotNone(found)
        self.assertEqual(found["ticket_id"], "TKT-9002")

        # Parameterized search safely ignores SQL injection payloads
        injected = self.db.list_tickets(search="' OR 1=1; DROP TABLE tickets; --")
        self.assertEqual(len(injected), 0)
        self.assertEqual(len(self.db.list_tickets()), 1)

    def test_reply_update_persists(self) -> None:
        self.db.insert_ticket(
            ticket_id="TKT-9003",
            subject="Hours",
            body="What time do you close on Sunday?",
            category="General Inquiry",
            priority="P4",
            sentiment="Neutral",
            team="General Support Team",
            reply="Thank you for asking about our hours.",
            model_source="deterministic-fallback",
            attempts=1,
        )
        updated = self.db.update_reply("TKT-9003", "We are open 9 AM to 9 PM on Sundays.")
        self.assertIsNotNone(updated)
        self.assertEqual(updated["reply"], "We are open 9 AM to 9 PM on Sundays.")


if __name__ == "__main__":
    unittest.main()
