from __future__ import annotations

import re
from typing import Any
from urllib.parse import urlparse

from ..services.name_validation import validate_person_name

CANONICAL_STATUSES = {
    "VERIFIED",
    "NEEDS_REVIEW",
    "CONFLICTING_EVIDENCE",
    "NOT_FOUND",
}


def normalize_status(status: str) -> str:
    upper = (status or "").strip().upper().replace(" ", "_")
    mapping = {
        "VERIFIED": "VERIFIED",
        "NEEDS_REVIEW": "NEEDS_REVIEW",
        "CONFLICTING_EVIDENCE": "CONFLICTING_EVIDENCE",
        "NOT_FOUND": "NOT_FOUND",
    }
    return mapping.get(upper, "NEEDS_REVIEW")


def is_valid_http_url(raw: str) -> bool:
    trimmed = (raw or "").strip()
    if not trimmed:
        return False
    try:
        parsed = urlparse(trimmed)
        return parsed.scheme in ("http", "https") and bool(parsed.netloc)
    except Exception:
        return False


def validate_verification_transition(
    *,
    field_key: str,
    field_type: str,
    next_status: str,
    value: str,
    source_url: str,
    supporting_evidence: str,
    is_ai_generated_only: bool,
    source_confirmed_by_reviewer: bool,
) -> tuple[bool, list[str]]:
    errors: list[str] = []
    status = normalize_status(next_status)
    trimmed_val = (value or "").strip()
    trimmed_url = (source_url or "").strip()
    trimmed_ev = (supporting_evidence or "").strip()

    if trimmed_url and not is_valid_http_url(trimmed_url):
        errors.append("Source URL must be a valid http:// or https:// URL.")

    if status == "VERIFIED":
        if not trimmed_val:
            errors.append("An empty value cannot be marked VERIFIED. Use NOT_FOUND instead.")
        if not is_valid_http_url(trimmed_url):
            errors.append("VERIFIED status requires a valid original Source URL.")
        if len(trimmed_ev) < 12:
            errors.append("VERIFIED status requires supporting evidence (at least 12 characters).")
        if is_ai_generated_only:
            errors.append("An LLM-generated statement alone cannot be marked VERIFIED without independent source verification.")
        if not source_confirmed_by_reviewer:
            errors.append("Reviewer must explicitly confirm checking the original primary source before marking VERIFIED.")
        if field_key == "full_name":
            ok_name, _, reason = validate_person_name(trimmed_val)
            if not ok_name:
                errors.append(
                    f"Full Name cannot be marked VERIFIED because '{trimmed_val}' is not a valid individual name ({reason})."
                )
        if field_type == "whatsapp_tri_state" or "whatsapp" in field_key.lower():
            if trimmed_val.lower() in ("", "unknown", "not found"):
                errors.append("WhatsApp Availability cannot be VERIFIED while Unknown or Not Found.")
            if re.search(r"inferred|same as phone|assumed from (phone|number|mobile)", trimmed_ev, re.IGNORECASE):
                errors.append("WhatsApp availability must never be inferred from a phone number.")

    return (len(errors) == 0, errors)


def compute_record_aggregate_status(
    field_statuses: list[str],
    primary_identity_missing: bool = False,
) -> str:
    if primary_identity_missing:
        if "CONFLICTING_EVIDENCE" in field_statuses:
            return "CONFLICTING_EVIDENCE"
        return "NOT_FOUND"
    if not field_statuses:
        return "NOT_FOUND"
    if "CONFLICTING_EVIDENCE" in field_statuses:
        return "CONFLICTING_EVIDENCE"
    if "NEEDS_REVIEW" in field_statuses:
        return "NEEDS_REVIEW"
    if all(s == "VERIFIED" for s in field_statuses):
        return "VERIFIED"
    if all(s == "NOT_FOUND" for s in field_statuses):
        return "NOT_FOUND"
    return "NEEDS_REVIEW"


def field_dict_from_model(field_row: Any) -> dict[str, Any]:
    return {
        "value": field_row.value or "",
        "sourceUrl": field_row.source_url or "",
        "supportingEvidence": field_row.supporting_evidence or "",
        "status": field_row.status or "NOT_FOUND",
        "lastCheckedAt": field_row.last_checked_at.isoformat() if field_row.last_checked_at else None,
        "isDemoFixture": bool(field_row.is_demo_fixture),
        "isAiGeneratedOnly": bool(field_row.is_ai_generated_only),
        "sourceConfirmedByReviewer": bool(field_row.source_confirmed_by_reviewer),
        "conflictingCandidates": field_row.conflicting_candidates or None,
        "history": [
            {
                "id": h.id,
                "timestamp": h.timestamp.isoformat() if h.timestamp else "",
                "actor": h.actor,
                "action": h.action,
                "previousValue": h.previous_value,
                "newValue": h.new_value,
                "previousStatus": h.previous_status,
                "newStatus": h.new_status,
                "note": h.note,
            }
            for h in (field_row.history or [])
        ],
    }
