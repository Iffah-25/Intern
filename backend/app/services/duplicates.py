from __future__ import annotations

import re
from typing import Any


def normalize_text(value: str) -> str:
    cleaned = (value or "").lower()
    cleaned = re.sub(r"\[demo\]|\(sample\)|\(duplicate fixture\)", "", cleaned)
    cleaned = re.sub(r"\b(dr|mr|ms|mrs|prof|sample|clinic|hospital|centre|center)\b\.?", "", cleaned)
    return re.sub(r"[^a-z0-9]", "", cleaned).strip()


def normalize_phone(value: str) -> str:
    digits = re.sub(r"\D", "", value or "")
    if not digits or digits == "0" * len(digits) or len(digits) < 7:
        return ""
    return digits[-10:]


def token_jaccard(a: str, b: str) -> float:
    ta = {t for t in re.split(r"[^a-z0-9]+", (a or "").lower()) if len(t) > 2 and t not in ("demo", "sample")}
    tb = {t for t in re.split(r"[^a-z0-9]+", (b or "").lower()) if len(t) > 2 and t not in ("demo", "sample")}
    if not ta or not tb:
        return 0.0
    return len(ta & tb) / len(ta | tb)


def detect_project_duplicates(records: list[dict[str, Any]], field_defs: list[dict[str, Any]]) -> list[dict[str, Any]]:
    def find_key(pattern: str) -> str | None:
        rx = re.compile(pattern, re.IGNORECASE)
        for f in field_defs:
            if rx.search(f.get("key", "")) or rx.search(f.get("label", "")):
                return f["key"]
        return None

    name_key = find_key(r"full_name|entity_name|company_name|\bname\b") or (field_defs[0]["key"] if field_defs else "full_name")
    org_key = find_key(r"organisation|organization|clinic|hospital|company")
    city_key = find_key(r"city|location")
    email_key = find_key(r"email")
    phone_key = find_key(r"contact_number|phone|mobile")
    linkedin_key = find_key(r"linkedin")

    def val(rec: dict[str, Any], key: str | None) -> str:
        if not key:
            return ""
        return str((rec.get("fields", {}).get(key) or {}).get("value") or "").strip()

    matches: list[dict[str, Any]] = []
    for i in range(len(records)):
        for j in range(i + 1, len(records)):
            a = records[i]
            b = records[j]
            if b["id"] in (a.get("duplicateDismissedWith") or []) or a["id"] in (b.get("duplicateDismissedWith") or []):
                continue

            score = 0
            reasons: list[str] = []

            name_a = val(a, name_key)
            name_b = val(b, name_key)
            nn_a = normalize_text(name_a)
            nn_b = normalize_text(name_b)
            jacc = token_jaccard(name_a, name_b)

            if nn_a and nn_b and nn_a == nn_b:
                score += 55
                reasons.append("Exact normalised name match")
            elif jacc >= 0.65:
                score += round(jacc * 45)
                reasons.append(f"High name similarity ({round(jacc * 100)}%)")

            email_a = val(a, email_key).lower()
            email_b = val(b, email_key).lower()
            if email_a and email_b and email_a == email_b:
                score += 50
                reasons.append("Identical email address")

            phone_a = normalize_phone(val(a, phone_key))
            phone_b = normalize_phone(val(b, phone_key))
            if phone_a and phone_b and phone_a == phone_b:
                score += 45
                reasons.append("Matching phone digits")

            li_a = val(a, linkedin_key).lower().rstrip("/")
            li_b = val(b, linkedin_key).lower().rstrip("/")
            if li_a and li_b and li_a == li_b:
                score += 60
                reasons.append("Identical LinkedIn URL")

            org_a = normalize_text(val(a, org_key))
            org_b = normalize_text(val(b, org_key))
            city_a = normalize_text(val(a, city_key))
            city_b = normalize_text(val(b, city_key))
            if org_a and org_b and org_a == org_b and city_a and city_b and city_a == city_b:
                score += 30
                reasons.append("Same organisation and city")
            elif city_a and city_b and city_a == city_b and jacc >= 0.5:
                score += 15
                reasons.append("Same city with overlapping name")

            if score >= 55 and reasons:
                matches.append(
                    {
                        "id": f"dup_{a['id']}_{b['id']}",
                        "recordAId": a["id"],
                        "recordBId": b["id"],
                        "confidence": min(99, score),
                        "reasons": reasons,
                    }
                )

    matches.sort(key=lambda m: m["confidence"], reverse=True)
    return matches
