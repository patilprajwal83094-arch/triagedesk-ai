"""Unit tests for ticket classification, strict JSON parsing, and edge-case handling."""

from __future__ import annotations

import json
import unittest

from backend.classifier import (
    classify_deterministic,
    parse_and_validate_json,
)


class TestClassifier(unittest.TestCase):
    def test_billing_double_charge_classification(self) -> None:
        outcome = classify_deterministic(
            "Double charge on subscription",
            "I was charged twice for my March subscription. Please review and resolve today.",
        )
        self.assertEqual(outcome.category, "Billing")
        self.assertEqual(outcome.priority, "P2")
        self.assertEqual(outcome.team, "Payments Team")
        self.assertEqual(outcome.model_source, "deterministic-fallback")

    def test_critical_account_takeover_priority(self) -> None:
        outcome = classify_deterministic(
            "Account hacked!",
            "URGENT! Someone hacked my account and drained $2,000 via unauthorized wire transfer!",
        )
        self.assertEqual(outcome.category, "Account")
        self.assertEqual(outcome.priority, "P1")
        self.assertEqual(outcome.sentiment, "Angry")
        self.assertEqual(outcome.team, "Account Management Team")

    def test_ambiguous_ticket_safe_routing(self) -> None:
        outcome = classify_deterministic(
            "Quick note",
            "Something feels off recently, can someone take a look when you have time?",
        )
        self.assertEqual(outcome.category, "General Inquiry")
        self.assertEqual(outcome.priority, "P3")
        self.assertEqual(outcome.team, "General Support Team")

    def test_malformed_json_rejected(self) -> None:
        with self.assertRaises(ValueError):
            parse_and_validate_json("Here is your answer: {category: Billing, broken}")

    def test_unknown_category_rejected(self) -> None:
        bad_payload = json.dumps(
            {
                "category": "Logistics Unknown",
                "priority": "P2",
                "sentiment": "Neutral",
                "team": "Order Support Team",
                "reply": "We have received your message and will review your order shortly.",
            }
        )
        with self.assertRaises(ValueError):
            parse_and_validate_json(bad_payload)

    def test_markdown_fenced_json_recovered(self) -> None:
        fenced = """```json
        {
          "category": "Billing",
          "priority": "P2",
          "sentiment": "Frustrated",
          "team": "Payments Team",
          "reply": "We apologize for the duplicate charge and have routed this to Payments Team."
        }
        ```"""
        parsed = parse_and_validate_json(fenced)
        self.assertEqual(parsed["category"], "Billing")
        self.assertEqual(parsed["team"], "Payments Team")


if __name__ == "__main__":
    unittest.main()
