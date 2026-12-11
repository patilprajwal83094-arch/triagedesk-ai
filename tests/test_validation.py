"""Validation tests for input bounds, empty text, oversized payloads, and CSV integrity."""

from __future__ import annotations

import unittest

try:
    from pydantic import ValidationError
    from backend.schemas import AIClassificationOutput, TicketInput

    HAS_PYDANTIC = True
except ImportError:
    HAS_PYDANTIC = False


@unittest.skipUnless(HAS_PYDANTIC, "Requires pydantic installed via pip install -r requirements.txt")
class TestValidation(unittest.TestCase):
    def test_rejects_empty_ticket(self) -> None:
        with self.assertRaises(ValidationError):
            TicketInput(subject="Test", body="   ")

    def test_rejects_over_2000_characters(self) -> None:
        with self.assertRaises(ValidationError):
            TicketInput(subject="Long", body="x" * 2001)

    def test_rejects_invalid_ticket_id_characters(self) -> None:
        with self.assertRaises(ValidationError):
            TicketInput(ticket_id="BAD;DROP TABLE", subject="Test", body="Valid message body.")

    def test_rejects_unknown_ai_category(self) -> None:
        with self.assertRaises(ValidationError):
            AIClassificationOutput(
                category="RandomCategory",
                priority="P2",
                sentiment="Neutral",
                team="Payments Team",
                reply="We have received your ticket and routed it to our team.",
            )


if __name__ == "__main__":
    unittest.main()
