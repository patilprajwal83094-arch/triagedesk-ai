"""FastAPI REST endpoints for ticket triage, CSV uploads, stats, and accuracy evaluation."""

from __future__ import annotations

import csv
import io
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import PlainTextResponse

from backend.classifier import ClassifierError, classify_ticket
from backend.config import PROJECT_ROOT, settings
from backend.database import CATEGORIES, compute_content_hash, ticket_db
from backend.schemas import (
    BatchTicketRequest,
    CategoryLiteral,
    PriorityLiteral,
    ReplyUpdateRequest,
    SentimentLiteral,
    TeamLiteral,
    TicketInput,
    sanitize_text,
)

router = APIRouter(prefix="/api", tags=["triage"])


def parse_csv_bytes(raw_bytes: bytes) -> tuple[list[dict[str, str | None]], list[dict[str, object]]]:
    """Safely decodes UTF-8 CSV bytes and validates headers, row count, and body length."""
    try:
        text = raw_bytes.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise HTTPException(status_code=400, detail="CSV file must be valid UTF-8 text.") from exc

    reader = csv.DictReader(io.StringIO(text))
    if not reader.fieldnames:
        raise HTTPException(status_code=400, detail="CSV file is empty or missing a header row.")

    normalized_map = {h.strip().lower(): h for h in reader.fieldnames if h}
    body_col = (
        normalized_map.get("body")
        or normalized_map.get("message")
        or normalized_map.get("description")
    )
    if not body_col:
        raise HTTPException(
            status_code=400,
            detail="CSV is missing required column 'body' (expected: ticket_id, subject, body).",
        )

    id_col = normalized_map.get("ticket_id") or normalized_map.get("id")
    subject_col = normalized_map.get("subject") or normalized_map.get("title")

    rows = list(reader)
    if len(rows) > settings.max_batch_size:
        raise HTTPException(
            status_code=400,
            detail=f"CSV has {len(rows)} rows; maximum allowed per upload is {settings.max_batch_size}.",
        )

    tickets: list[dict[str, str | None]] = []
    row_errors: list[dict[str, object]] = []

    for idx, row in enumerate(rows, start=2):
        body = sanitize_text(row.get(body_col) or "")
        subject = sanitize_text(row.get(subject_col) or "") if subject_col else ""
        ticket_id = (row.get(id_col) or "").strip() if id_col else ""

        if len(body) < 5:
            row_errors.append({"row": idx, "error": "Ticket body is empty or under 5 characters."})
            continue
        if len(body) > settings.max_ticket_length:
            row_errors.append({"row": idx, "error": "Ticket body exceeds 2,000-character limit."})
            continue

        tickets.append(
            {
                "ticket_id": ticket_id[:64] if ticket_id else None,
                "subject": subject[:200],
                "body": body,
            }
        )

    if not tickets:
        raise HTTPException(status_code=400, detail="No valid ticket rows found in CSV.")
    return tickets, row_errors


@router.get("/health")
def health_check() -> dict[str, object]:
    return {
        "status": "ok",
        "ai_configured": settings.ai_configured,
        "model": settings.ai_model,
    }


@router.get("/stats")
def get_stats() -> dict[str, object]:
    return ticket_db.get_stats(ai_configured=settings.ai_configured)


@router.get("/tickets")
def list_tickets(
    category: Optional[CategoryLiteral] = Query(default=None),
    priority: Optional[PriorityLiteral] = Query(default=None),
    sentiment: Optional[SentimentLiteral] = Query(default=None),
    team: Optional[TeamLiteral] = Query(default=None),
    search: Optional[str] = Query(default=None, max_length=120),
) -> dict[str, object]:
    items = ticket_db.list_tickets(
        category=category, priority=priority, sentiment=sentiment, team=team, search=search
    )
    return {"tickets": items, "count": len(items)}


@router.post("/tickets/triage", status_code=201)
def triage_single(payload: TicketInput) -> dict[str, object]:
    content_hash = compute_content_hash(payload.subject, payload.body)
    existing = ticket_db.find_duplicate(payload.ticket_id, content_hash)
    if existing:
        raise HTTPException(
            status_code=409,
            detail=f"Duplicate ticket detected ({existing['ticket_id']} already exists).",
        )

    try:
        outcome = classify_ticket(
            payload.subject, payload.body, mode=payload.mode, ticket_id=payload.ticket_id
        )
    except ClassifierError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc

    saved = ticket_db.insert_ticket(
        ticket_id=payload.ticket_id,
        subject=payload.subject,
        body=payload.body,
        category=outcome.category,
        priority=outcome.priority,
        sentiment=outcome.sentiment,
        team=outcome.team,
        reply=outcome.reply,
        model_source=outcome.model_source,
        attempts=outcome.attempts,
    )
    return {"ticket": saved}


def _process_batch(items: list[dict[str, str | None]], mode: str) -> dict[str, object]:
    processed: list[dict[str, object]] = []
    skipped_duplicates: list[str] = []
    errors: list[dict[str, str]] = []

    for idx, item in enumerate(items, start=1):
        label = item.get("ticket_id") or f"Row-{idx}"
        subject = item.get("subject") or ""
        body = item.get("body") or ""
        content_hash = compute_content_hash(subject, body)
        existing = ticket_db.find_duplicate(item.get("ticket_id"), content_hash)
        if existing:
            skipped_duplicates.append(existing["ticket_id"])
            continue
        try:
            outcome = classify_ticket(subject, body, mode=mode, ticket_id=item.get("ticket_id"))
            saved = ticket_db.insert_ticket(
                ticket_id=item.get("ticket_id"),
                subject=subject,
                body=body,
                category=outcome.category,
                priority=outcome.priority,
                sentiment=outcome.sentiment,
                team=outcome.team,
                reply=outcome.reply,
                model_source=outcome.model_source,
                attempts=outcome.attempts,
            )
            processed.append(saved)
        except ClassifierError as exc:
            errors.append({"ticket_id": label, "error": exc.message})

    return {
        "processed": processed,
        "skipped_duplicates": skipped_duplicates,
        "errors": errors,
        "total_submitted": len(items),
    }


@router.post("/tickets/batch", status_code=201)
def triage_batch(payload: BatchTicketRequest) -> dict[str, object]:
    items = [
        {"ticket_id": t.ticket_id, "subject": t.subject, "body": t.body} for t in payload.tickets
    ]
    return _process_batch(items, payload.mode)


@router.post("/tickets/upload-csv", status_code=201)
async def upload_csv(
    file: UploadFile = File(...),
    mode: str = Form(default="ai"),
) -> dict[str, object]:
    filename = (file.filename or "").lower()
    if not filename.endswith(".csv"):
        raise HTTPException(status_code=400, detail="Only .csv files are accepted.")

    raw_bytes = await file.read()
    if len(raw_bytes) > settings.max_upload_bytes:
        raise HTTPException(
            status_code=400,
            detail=f"Uploaded file exceeds {settings.max_upload_bytes // (1024 * 1024)} MB limit.",
        )

    tickets, row_errors = parse_csv_bytes(raw_bytes)
    safe_mode = "deterministic" if mode == "deterministic" else "ai"
    result = _process_batch(tickets, safe_mode)
    result["csv_row_errors"] = row_errors
    return result


@router.post("/tickets/load-samples", status_code=201)
def load_samples(mode: str = Query(default="deterministic")) -> dict[str, object]:
    sample_path = PROJECT_ROOT / "data" / "sample_tickets.csv"
    if not sample_path.exists():
        raise HTTPException(status_code=404, detail="Sample dataset not found.")
    tickets, _ = parse_csv_bytes(sample_path.read_bytes())
    safe_mode = "ai" if mode == "ai" else "deterministic"
    return _process_batch(tickets, safe_mode)


@router.get("/samples/csv")
def download_sample_csv() -> PlainTextResponse:
    sample_path = PROJECT_ROOT / "data" / "sample_tickets.csv"
    return PlainTextResponse(sample_path.read_text(encoding="utf-8"), media_type="text/csv")


@router.patch("/tickets/{ticket_id}/reply")
def edit_reply(ticket_id: str, payload: ReplyUpdateRequest) -> dict[str, object]:
    updated = ticket_db.update_reply(ticket_id.strip(), payload.reply)
    if not updated:
        raise HTTPException(status_code=404, detail="Ticket not found.")
    return {"ticket": updated}


@router.delete("/tickets/{ticket_id}")
def delete_single(ticket_id: str) -> dict[str, str]:
    if not ticket_db.delete_ticket(ticket_id.strip()):
        raise HTTPException(status_code=404, detail="Ticket not found.")
    return {"deleted": ticket_id}


@router.delete("/tickets")
def clear_database() -> dict[str, int]:
    return {"cleared": ticket_db.clear_all()}


@router.post("/evaluate")
def evaluate_labeled_dataset(mode: str = Query(default="deterministic")) -> dict[str, object]:
    eval_path = PROJECT_ROOT / "data" / "labeled_eval_tickets.csv"
    if not eval_path.exists():
        raise HTTPException(status_code=404, detail="Labeled evaluation CSV not found.")

    safe_mode = "ai" if mode == "ai" else "deterministic"
    rows = list(csv.DictReader(eval_path.open("r", encoding="utf-8-sig")))
    matrix = {actual: {pred: 0 for pred in CATEGORIES} for actual in CATEGORIES}
    results = []

    for row in rows:
        try:
            outcome = classify_ticket(
                row["subject"], row["body"], mode=safe_mode, ticket_id=row["ticket_id"]
            )
        except ClassifierError as exc:
            raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc

        exp_cat = row["expected_category"]
        if exp_cat in matrix and outcome.category in matrix[exp_cat]:
            matrix[exp_cat][outcome.category] += 1

        results.append(
            {
                "ticket_id": row["ticket_id"],
                "expected_category": exp_cat,
                "predicted_category": outcome.category,
                "category_correct": outcome.category == exp_cat,
                "expected_priority": row["expected_priority"],
                "predicted_priority": outcome.priority,
                "priority_correct": outcome.priority == row["expected_priority"],
                "expected_sentiment": row["expected_sentiment"],
                "predicted_sentiment": outcome.sentiment,
                "sentiment_correct": outcome.sentiment == row["expected_sentiment"],
                "expected_team": row["expected_team"],
                "predicted_team": outcome.team,
                "team_correct": outcome.team == row["expected_team"],
            }
        )

    total = len(results) or 1
    pct = lambda n: round((n / total) * 100.0, 1)
    return {
        "mode": safe_mode,
        "total_tickets": len(results),
        "category_accuracy": pct(sum(1 for r in results if r["category_correct"])),
        "priority_accuracy": pct(sum(1 for r in results if r["priority_correct"])),
        "sentiment_accuracy": pct(sum(1 for r in results if r["sentiment_correct"])),
        "team_accuracy": pct(sum(1 for r in results if r["team_correct"])),
        "confusion_matrix": matrix,
        "results": results,
    }
