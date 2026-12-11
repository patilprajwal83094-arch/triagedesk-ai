"""Honest accuracy evaluation script on the 20 manually labeled ground-truth tickets.

Usage:
    python tests/evaluate_accuracy.py --mode deterministic
    python tests/evaluate_accuracy.py --mode ai
"""

from __future__ import annotations

import argparse
import csv
import sys
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from backend.classifier import classify_ticket  # noqa: E402
from backend.database import CATEGORIES  # noqa: E402


def run_evaluation(mode: str) -> None:
    eval_path = PROJECT_ROOT / "data" / "labeled_eval_tickets.csv"
    rows = list(csv.DictReader(eval_path.open("r", encoding="utf-8-sig")))
    total = len(rows)

    cat_ok = prio_ok = sent_ok = team_ok = 0
    matrix = {actual: {pred: 0 for pred in CATEGORIES} for actual in CATEGORIES}

    print(f"Running objective accuracy evaluation on {total} manually labeled tickets (mode={mode})\n")

    for row in rows:
        out = classify_ticket(
            row["subject"], row["body"], mode=mode, ticket_id=row["ticket_id"]
        )
        c_match = out.category == row["expected_category"]
        p_match = out.priority == row["expected_priority"]
        s_match = out.sentiment == row["expected_sentiment"]
        t_match = out.team == row["expected_team"]

        cat_ok += int(c_match)
        prio_ok += int(p_match)
        sent_ok += int(s_match)
        team_ok += int(t_match)
        matrix[row["expected_category"]][out.category] += 1

        if not (c_match and p_match and s_match and t_match):
            print(
                f"  MISMATCH {row['ticket_id']}: "
                f"Cat({row['expected_category']}->{out.category}) "
                f"Prio({row['expected_priority']}->{out.priority}) "
                f"Sent({row['expected_sentiment']}->{out.sentiment}) "
                f"Team({row['expected_team']}->{out.team})"
            )

    pct = lambda n: (n / total) * 100.0
    print("\nAccuracy Summary (Formula: Correct / Total * 100):")
    print(f"  Category Accuracy : {cat_ok}/{total} ({pct(cat_ok):.1f}%)")
    print(f"  Priority Accuracy : {prio_ok}/{total} ({pct(prio_ok):.1f}%)")
    print(f"  Sentiment Accuracy: {sent_ok}/{total} ({pct(sent_ok):.1f}%)")
    print(f"  Team Accuracy     : {team_ok}/{total} ({pct(team_ok):.1f}%)")

    print("\nCategory Confusion Matrix (Rows = Actual, Columns = Predicted):")
    header = "Actual \\ Pred".ljust(20) + "".join(c[:10].rjust(12) for c in CATEGORIES)
    print(header)
    for actual in CATEGORIES:
        line = actual.ljust(20) + "".join(str(matrix[actual][pred]).rjust(12) for pred in CATEGORIES)
        print(line)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--mode", choices=["deterministic", "ai"], default="deterministic")
    args = parser.parse_args()
    run_evaluation(args.mode)
