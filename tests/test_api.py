"""FastAPI endpoint integration tests covering single triage, CSV validation, and duplicates."""

from __future__ import annotations

import unittest

try:
    from fastapi.testclient import TestClient
    from backend.main import app

    HAS_FASTAPI = True
except ImportError:
    HAS_FASTAPI = False


@unittest.skipUnless(HAS_FASTAPI, "Requires fastapi and httpx installed via requirements.txt")
class TestApiEndpoints(unittest.TestCase):
    def setUp(self) -> None:
        self.client = TestClient(app)
        self.client.delete("/api/tickets")

    def test_health_and_empty_stats(self) -> None:
        res = self.client.get("/api/health")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["status"], "ok")

    def test_single_triage_and_duplicate_rejection(self) -> None:
        payload = {
            "ticket_id": "API-001",
            "subject": "Double charge",
            "body": "I was charged twice for my subscription today.",
            "mode": "deterministic",
        }
        r1 = self.client.post("/api/tickets/triage", json=payload)
        self.assertEqual(r1.status_code, 201)
        self.assertEqual(r1.json()["ticket"]["category"], "Billing")

        r2 = self.client.post("/api/tickets/triage", json=payload)
        self.assertEqual(r2.status_code, 409)

    def test_missing_csv_column_rejected(self) -> None:
        bad_csv = b"ticket_id,subject\nT1,No body column\n"
        res = self.client.post(
            "/api/tickets/upload-csv",
            files={"file": ("bad.csv", bad_csv, "text/csv")},
            data={"mode": "deterministic"},
        )
        self.assertEqual(res.status_code, 400)


if __name__ == "__main__":
    unittest.main()
