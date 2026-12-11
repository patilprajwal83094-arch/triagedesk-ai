"""AI ticket classifier with strict JSON parsing, Pydantic validation, retries, and deterministic test mode."""

from __future__ import annotations

import json
import re
import time
from dataclasses import dataclass
from typing import Any

from backend.config import settings
from backend.prompts import SYSTEM_TRIAGE_PROMPT, build_user_prompt

VALID_CATEGORIES = {
    "Billing",
    "Bug Report",
    "Account",
    "Order",
    "Technical Support",
    "General Inquiry",
}
VALID_PRIORITIES = {"P1", "P2", "P3", "P4"}
VALID_SENTIMENTS = {"Positive", "Neutral", "Frustrated", "Angry"}
VALID_TEAMS = {
    "Payments Team",
    "Technical Support Team",
    "Account Management Team",
    "Order Support Team",
    "General Support Team",
}

TEAM_BY_CATEGORY = {
    "Billing": "Payments Team",
    "Bug Report": "Technical Support Team",
    "Account": "Account Management Team",
    "Order": "Order Support Team",
    "Technical Support": "Technical Support Team",
    "General Inquiry": "General Support Team",
}


class ClassifierError(Exception):
    """Safe domain exception carrying an HTTP status code without leaking secrets."""

    def __init__(self, message: str, status_code: int = 502, code: str = "CLASSIFIER_ERROR") -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.code = code


@dataclass
class ClassificationOutcome:
    """Validated triage prediction plus execution metadata."""

    category: str
    priority: str
    sentiment: str
    team: str
    reply: str
    model_source: str
    attempts: int

    def to_dict(self) -> dict[str, Any]:
        return {
            "category": self.category,
            "priority": self.priority,
            "sentiment": self.sentiment,
            "team": self.team,
            "reply": self.reply,
        }


def parse_and_validate_json(raw_text: str) -> dict[str, str]:
    """Parses raw LLM text and validates exact keys and allowed enum values.

    Uses Pydantic when available and falls back to identical strict structural checks
    so stdlib-only unit tests can also run cleanly.
    """
    trimmed = (raw_text or "").strip()
    if not trimmed:
        raise ValueError("Model returned an empty response.")

    cleaned = re.sub(r"^```(?:json)?\s*", "", trimmed, flags=re.IGNORECASE)
    cleaned = re.sub(r"\s*```$", "", cleaned).strip()

    try:
        parsed = json.loads(cleaned)
    except json.JSONDecodeError as exc:
        raise ValueError("Model output was not valid JSON.") from exc

    if not isinstance(parsed, dict):
        raise ValueError("Model output must be a JSON object.")

    try:
        from backend.schemas import AIClassificationOutput

        validated = AIClassificationOutput.model_validate(parsed)
        return validated.model_dump()
    except ImportError:
        expected_keys = {"category", "priority", "sentiment", "team", "reply"}
        if set(parsed.keys()) != expected_keys:
            raise ValueError(f"Unexpected JSON keys: {sorted(parsed.keys())}")
        if parsed["category"] not in VALID_CATEGORIES:
            raise ValueError(f"Invalid category: {parsed['category']}")
        if parsed["priority"] not in VALID_PRIORITIES:
            raise ValueError(f"Invalid priority: {parsed['priority']}")
        if parsed["sentiment"] not in VALID_SENTIMENTS:
            raise ValueError(f"Invalid sentiment: {parsed['sentiment']}")
        if parsed["team"] not in VALID_TEAMS:
            raise ValueError(f"Invalid team: {parsed['team']}")
        reply = str(parsed["reply"]).strip()
        if len(reply) < 15 or len(reply) > 2000:
            raise ValueError("Reply length outside permitted bounds (15..2000).")
        return {
            "category": parsed["category"],
            "priority": parsed["priority"],
            "sentiment": parsed["sentiment"],
            "team": parsed["team"],
            "reply": reply,
        }


def _has_any(text: str, patterns: list[str]) -> bool:
    return any(re.search(pattern, text) for pattern in patterns)


def _draft_deterministic_reply(category: str, priority: str, sentiment: str, team: str) -> str:
    if sentiment == "Positive":
        return (
            f"Thank you so much for sharing your kind feedback! We have passed your message "
            f"along to our {team} so they know their efforts made a difference. Please let us "
            f"know anytime if we can assist you further."
        )
    if priority == "P1":
        return (
            f"We are treating your report with top urgency and have immediately escalated this "
            f"ticket to our {team} as a P1 Critical case. Please avoid sharing passwords or full "
            f"card details via email while our specialists investigate right away."
        )

    opening = (
        "We sincerely apologize for the frustration and inconvenience you experienced."
        if sentiment in {"Angry", "Frustrated"}
        else "Thank you for contacting our support team."
    )
    bodies = {
        "Billing": f"We have routed your billing inquiry to our {team} to review the transaction records carefully and follow up with verified next steps.",
        "Bug Report": f"We have logged this issue with our {team} so our engineers can investigate the behavior you reported and keep you updated.",
        "Account": f"We have forwarded your account request to our {team} to guide you through secure verification and restore full access.",
        "Order": f"We have assigned your order concern to our {team} to check fulfillment and delivery details and follow up promptly.",
        "Technical Support": f"We have routed your technical question to our {team} so a specialist can share accurate configuration guidance.",
        "General Inquiry": f"We have assigned your message to our {team} to provide complete information. Feel free to reply with any extra context.",
    }
    return f"{opening} {bodies[category]}"


def classify_deterministic(subject: str, body: str) -> ClassificationOutcome:
    """Explicit deterministic classifier for offline/API-keyless testing and unit tests."""
    full_text = f"{subject} {body}".strip()
    lower = full_text.lower()

    is_positive_only = _has_any(
        lower,
        [r"\b(thank you|thanks so much|kudos|love the new|awesome service|great work|fantastic|effortless)\b"],
    ) and not _has_any(
        lower, [r"\b(problem|error|missing|broken|refund|charged|delay|crash|frozen|wrong)\b"]
    )

    is_account = _has_any(
        lower,
        [
            r"\b(hacked|unauthorized.*wire|freeze my account|account.*suspended|account.*locked|locked out)\b",
            r"\b(password reset|forgot password|2fa|authenticator|sign in|login outage|sso.*sign in)\b",
            r"\b(close.*account|permanently close|update.*email|admin email|unlocking my merchant account)\b",
        ],
    )
    is_billing = _has_any(
        lower,
        [
            r"\b(charged twice|double charge|duplicate charge|billed.*twice|unauthorized.*charge)\b",
            r"\b(refund|invoice|tax|vat|gst|receipt|recurring billing|payment failed.*debited|money.*deducted)\b",
            r"\b(promo code|coupon|subscription)\b.*\b(billed|charge|invalid)\b",
        ],
    )
    is_bug = _has_any(
        lower,
        [
            r"\b(crash|crashes|crashing|freezes|freezing|frozen|unresponsive|blank white screen)\b",
            r"\b(500|502|503|internal server error|bad gateway|typeerror|javascript error|unhandled)\b",
            r"\b(bug|glitch|overlaps|unreadable|broken|nothing submits)\b",
        ],
    )
    is_tech = _has_any(
        lower,
        [
            r"\b(webhook|hmac|api key|sandbox|ssl|tls|root ca|saml|okta|acs url|entity id|sso)\b",
            r"\b(integrate|integrating|developer portal|bank verification|link.*checking account|rotate.*key)\b",
        ],
    )
    is_order = _has_any(
        lower,
        [
            r"\b(allerg(y|en|ic)|epipen|peanut|shellfish)\b",
            r"\b(missing|wrong|incorrect|cold fries|soaked|shattered|damaged|cracked)\b",
            r"\b(cancel|exchange|ship|shipping|delivery|courier|preparing|dispatch|driver|package|warehouse|order)\b",
        ],
    )

    if is_positive_only and _has_any(lower, [r"\b(unlock|account)\b"]):
        category = "Account"
    elif is_positive_only:
        category = "General Inquiry"
    elif _has_any(lower, [r"\b(peanut|shellfish|epipen)\b"]) and _has_any(lower, [r"\b(allergy|order|salad|noodles)\b"]):
        category = "Order"
    elif _has_any(lower, [r"\b(outage|502 bad gateway|500 internal server)\b"]):
        category = "Bug Report"
    elif is_account and not _has_any(lower, [r"\b(502|500|webhook|payment gateway)\b"]):
        category = "Account"
    elif is_billing and not _has_any(lower, [r"\b(checkout button|safari|ios|crash|502)\b"]):
        category = "Billing"
    elif is_bug:
        category = "Bug Report"
    elif is_tech:
        category = "Technical Support"
    elif is_order:
        category = "Order"
    else:
        category = "General Inquiry"

    team = TEAM_BY_CATEGORY[category]

    caps_urgent = bool(
        re.search(r"\b(URGENT|CRITICAL|EMERGENCY|UNACCEPTABLE|STOP EVERYTHING|RIDICULOUS|STILL)\b", full_text)
    )
    if _has_any(
        lower,
        [
            r"\b(unacceptable|scam|stealing|stolen|ridiculous|furious|demand|formal complaint|stop everything|worst|hacked|epipen|life-threatening)\b"
        ],
    ) or (caps_urgent and _has_any(lower, [r"!", r"\b(outage|drained|suspended|allergy|immediately)\b"])):
        sentiment = "Angry"
    elif is_positive_only:
        sentiment = "Positive"
    elif _has_any(
        lower,
        [
            r"\b(frustrating|annoying|disappointed|tired of waiting|still haven't|still not|every single time|cannot complete|cannot access|twice|again|missing|soaked|cold|late|stuck|crashes|freezes|frozen|double charge|charged twice)\b"
        ],
    ):
        sentiment = "Frustrated"
    else:
        sentiment = "Neutral"

    is_critical = _has_any(
        lower,
        [
            r"\b(hacked|unauthorized.*transfer|unauthorized.*charge|drained|freeze my account|epipen|life-threatening|severe.*allergy|critical outage|100% of our live|entire.*outage|503 identity|502 bad gateway|500 internal server)\b"
        ],
    )
    is_high = _has_any(
        lower,
        [
            r"\b(charged twice|double charge|duplicate charge|money.*deducted|still has not refunded|still not received|suspended|locked out|cannot sign in|cannot reset password|cannot access|broken|cannot complete|missing.*fries|missing.*items|wrong burger|cold fries|shattered|damaged laptop|stuck.*3 hours|freezes|crashes|crash)\b"
        ],
    )
    is_low = is_positive_only or _has_any(
        lower,
        [
            r"\b(opening hours|store hours|holiday weekend|nutrition|feature suggestion|minor visual|minor alignment|heads-up|still clickable|kudos|thank you)\b"
        ],
    )

    if is_critical:
        priority = "P1"
    elif is_low:
        priority = "P4"
    elif is_high:
        priority = "P2"
    else:
        priority = "P3"

    reply = _draft_deterministic_reply(category, priority, sentiment, team)
    return ClassificationOutcome(
        category=category,
        priority=priority,
        sentiment=sentiment,
        team=team,
        reply=reply,
        model_source="deterministic-fallback",
        attempts=1,
    )


def classify_with_llm(subject: str, body: str, ticket_id: str | None = None) -> ClassificationOutcome:
    """Calls Gemini via google-genai SDK with structured JSON, validation, and bounded retries."""
    if not settings.ai_configured:
        raise ClassifierError(
            "GEMINI_API_KEY is not configured. Set it in .env or switch to Deterministic Mode.",
            status_code=503,
            code="MISSING_API_KEY",
        )

    try:
        from google import genai
        from google.genai import types
    except ImportError as exc:
        raise ClassifierError(
            "google-genai package is not installed. Run `pip install -r requirements.txt`.",
            status_code=503,
            code="MISSING_SDK",
        ) from exc

    client = genai.Client(api_key=settings.gemini_api_key)
    retry_hint = ""
    last_error: Exception | None = None

    for attempt in range(1, settings.ai_max_retries + 2):
        try:
            prompt = build_user_prompt(subject, body, ticket_id)
            if retry_hint:
                prompt += f"\n\nPREVIOUS OUTPUT INVALID ({retry_hint}). Return strictly valid JSON only."

            response = client.models.generate_content(
                model=settings.ai_model,
                contents=prompt,
                config=types.GenerateContentConfig(
                    system_instruction=SYSTEM_TRIAGE_PROMPT,
                    response_mime_type="application/json",
                ),
            )
            validated = parse_and_validate_json(response.text or "")
            return ClassificationOutcome(
                category=validated["category"],
                priority=validated["priority"],
                sentiment=validated["sentiment"],
                team=validated["team"],
                reply=validated["reply"],
                model_source=settings.ai_model,
                attempts=attempt,
            )
        except Exception as exc:  # noqa: BLE001
            last_error = exc
            msg = str(exc)
            if "API_KEY_INVALID" in msg or "PERMISSION_DENIED" in msg or "403" in msg:
                raise ClassifierError(
                    "AI API authentication failed. Verify GEMINI_API_KEY in .env.",
                    status_code=401,
                    code="AUTH_ERROR",
                ) from exc
            if "RESOURCE_EXHAUSTED" in msg or "429" in msg:
                raise ClassifierError(
                    "AI API rate limit exceeded. Wait briefly or use Deterministic Mode.",
                    status_code=429,
                    code="QUOTA_EXHAUSTED",
                ) from exc
            retry_hint = msg
            if attempt <= settings.ai_max_retries:
                time.sleep(0.35 * attempt)

    raise ClassifierError(
        f"AI classification failed after {settings.ai_max_retries + 1} attempts.",
        status_code=502,
        code="AI_VALIDATION_FAILED",
    ) from last_error


def classify_ticket(
    subject: str,
    body: str,
    *,
    mode: str = "ai",
    ticket_id: str | None = None,
) -> ClassificationOutcome:
    """Dispatches ticket triage to Gemini AI or explicit Deterministic Test Mode."""
    if mode == "deterministic":
        return classify_deterministic(subject, body)
    return classify_with_llm(subject, body, ticket_id=ticket_id)
