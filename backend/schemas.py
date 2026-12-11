"""Pydantic schemas for validating incoming tickets, filters, and LLM JSON outputs."""

from __future__ import annotations

import re
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator

CategoryLiteral = Literal[
    "Billing",
    "Bug Report",
    "Account",
    "Order",
    "Technical Support",
    "General Inquiry",
]

PriorityLiteral = Literal["P1", "P2", "P3", "P4"]

SentimentLiteral = Literal["Positive", "Neutral", "Frustrated", "Angry"]

TeamLiteral = Literal[
    "Payments Team",
    "Technical Support Team",
    "Account Management Team",
    "Order Support Team",
    "General Support Team",
]

ModeLiteral = Literal["ai", "deterministic"]

CATEGORIES: tuple[str, ...] = (
    "Billing",
    "Bug Report",
    "Account",
    "Order",
    "Technical Support",
    "General Inquiry",
)
PRIORITIES: tuple[str, ...] = ("P1", "P2", "P3", "P4")
SENTIMENTS: tuple[str, ...] = ("Positive", "Neutral", "Frustrated", "Angry")
TEAMS: tuple[str, ...] = (
    "Payments Team",
    "Technical Support Team",
    "Account Management Team",
    "Order Support Team",
    "General Support Team",
)

CONTROL_CHARS_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
TICKET_ID_RE = re.compile(r"^[A-Za-z0-9_#-]{1,64}$")


def sanitize_text(value: str) -> str:
    """Removes control characters and normalizes outer whitespace."""
    return CONTROL_CHARS_RE.sub("", value).strip()


class TicketInput(BaseModel):
    """Validated user request for single-ticket triage."""

    ticket_id: Optional[str] = Field(default=None, max_length=64)
    subject: str = Field(default="", max_length=200)
    body: str = Field(..., min_length=5, max_length=2000)
    mode: ModeLiteral = Field(default="ai")

    @field_validator("ticket_id")
    @classmethod
    def validate_ticket_id(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            return None
        if not TICKET_ID_RE.match(cleaned):
            raise ValueError("ticket_id may only contain letters, numbers, -, _, or #.")
        return cleaned

    @field_validator("subject")
    @classmethod
    def clean_subject(cls, value: str) -> str:
        return sanitize_text(value)

    @field_validator("body")
    @classmethod
    def clean_body(cls, value: str) -> str:
        cleaned = sanitize_text(value)
        if len(cleaned) < 5:
            raise ValueError("Ticket text must contain at least 5 meaningful characters.")
        if len(cleaned) > 2000:
            raise ValueError("Ticket text is capped at 2,000 characters.")
        return cleaned


class BatchTicketItem(BaseModel):
    """Single item inside a batch triage payload."""

    ticket_id: Optional[str] = Field(default=None, max_length=64)
    subject: str = Field(default="", max_length=200)
    body: str = Field(..., min_length=5, max_length=2000)

    @field_validator("subject")
    @classmethod
    def clean_subject(cls, value: str) -> str:
        return sanitize_text(value)

    @field_validator("body")
    @classmethod
    def clean_body(cls, value: str) -> str:
        cleaned = sanitize_text(value)
        if len(cleaned) < 5:
            raise ValueError("Ticket body must be at least 5 characters.")
        return cleaned


class BatchTicketRequest(BaseModel):
    """Validated batch submission request."""

    tickets: list[BatchTicketItem] = Field(..., min_length=1, max_length=100)
    mode: ModeLiteral = Field(default="ai")


class AIClassificationOutput(BaseModel):
    """Strict schema enforced on every LLM or deterministic classification result."""

    model_config = ConfigDict(extra="forbid")

    category: CategoryLiteral
    priority: PriorityLiteral
    sentiment: SentimentLiteral
    team: TeamLiteral
    reply: str = Field(..., min_length=15, max_length=2000)

    @field_validator("reply")
    @classmethod
    def clean_reply(cls, value: str) -> str:
        cleaned = sanitize_text(value)
        if len(cleaned) < 15:
            raise ValueError("Generated reply must be at least 15 characters.")
        return cleaned


class ReplyUpdateRequest(BaseModel):
    """Validated request when a support agent edits a drafted reply."""

    reply: str = Field(..., min_length=5, max_length=2000)

    @field_validator("reply")
    @classmethod
    def clean_reply(cls, value: str) -> str:
        cleaned = sanitize_text(value)
        if len(cleaned) < 5:
            raise ValueError("Reply must contain at least 5 characters.")
        return cleaned
