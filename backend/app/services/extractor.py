from __future__ import annotations

import json
import logging
import re
from datetime import datetime, timezone
from typing import Any
from urllib.parse import urlparse

import httpx

logger = logging.getLogger("researchpilot.extractor")

from ..config import Settings
from .name_validation import (
    clean_organisation_candidate,
    normalize_category_to_assignment,
    validate_person_name,
)
from .page_fetcher import FetchedPage
from .search_providers import SearchResult


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _make_field(
    *,
    value: str,
    source_url: str,
    evidence: str,
    status: str | None = None,
    is_ai_only: bool = False,
) -> dict[str, Any]:
    clean_val = (value or "").strip()
    has_val = bool(clean_val) and clean_val.lower() not in ("unknown", "not found")
    resolved_status = status or ("NEEDS_REVIEW" if has_val else "NOT_FOUND")
    return {
        "value": clean_val,
        "sourceUrl": source_url if (has_val or source_url) else "",
        "supportingEvidence": evidence.strip(),
        "status": resolved_status,
        "lastCheckedAt": _now_iso(),
        "isDemoFixture": False,
        "isAiGeneratedOnly": is_ai_only,
        "sourceConfirmedByReviewer": False,
    }


def _extract_snippet_around(text: str, needle: str, window: int = 110) -> str:
    if not text or not needle:
        return ""
    idx = text.lower().find(needle.lower())
    if idx < 0:
        return ""
    start = max(0, idx - 40)
    end = min(len(text), idx + len(needle) + window)
    return text[start:end].strip()


def _clean_domain_label(url: str) -> str:
    try:
        host = (urlparse(url).hostname or "").replace("www.", "")
        label = host.split(".")[0].replace("-", " ").title()
        return clean_organisation_candidate(label)
    except Exception:
        return ""


def _name_is_grounded_in_source(name: str, page: FetchedPage, sr: SearchResult) -> bool:
    if not name:
        return False
    corpus = " ".join(
        [
            page.title,
            " ".join(page.h1_headings),
            " ".join(page.h2_headings),
            " ".join(page.h3_headings),
            page.text,
            json.dumps(page.json_ld),
            sr.title,
            sr.snippet,
        ]
    ).lower()
    clean = re.sub(r"^(?:dr|prof|mr|ms|mrs|miss)\.?\s+", "", name.strip(), flags=re.IGNORECASE)
    tokens = [t for t in re.split(r"\s+", clean.lower()) if len(t.rstrip(".")) >= 2]
    if not tokens:
        return False
    return all(tok.rstrip(".") in corpus for tok in tokens)


def _extract_person_and_org_from_page(
    *,
    page: FetchedPage,
    search_result: SearchResult,
    allowed_categories: list[str],
) -> tuple[str, str, str, str]:
    """
    Extracts (person_name, person_evidence, org_name, speciality) strictly from:
    1. Schema.org Person / Physician JSON-LD
    2. Page H1 / H2 / H3 headings
    3. Verified explicit honorific matches in page body (never raw SEO title splits!)
    """
    person_name = ""
    person_evidence = ""
    org_name = ""
    speciality = ""

    # 1. Schema.org JSON-LD Person / Physician / Organization
    for obj in page.json_ld:
        obj_type = str(obj.get("@type") or "").lower()
        if any(t in obj_type for t in ("person", "physician", "medical")):
            cand = str(obj.get("name") or "").strip()
            ok, cleaned, _ = validate_person_name(cand, allowed_categories=allowed_categories)
            if ok and not person_name:
                person_name = cleaned
                person_evidence = f'Schema.org {obj.get("@type")}: "{cand}"'
            if not speciality and obj.get("medicalSpecialty"):
                spec = obj["medicalSpecialty"]
                speciality = spec if isinstance(spec, str) else ", ".join(str(x) for x in spec)
            works_for = obj.get("worksFor") or obj.get("affiliation")
            if isinstance(works_for, dict) and works_for.get("name") and not org_name:
                org_name = clean_organisation_candidate(str(works_for["name"]))
        elif any(t in obj_type for t in ("clinic", "hospital", "organization", "localbusiness", "medicalclinic")):
            if not org_name and obj.get("name"):
                org_name = clean_organisation_candidate(str(obj["name"]))

    # 2. H1 headings (or H2/H3 ONLY when containing an explicit personal honorific Dr./Prof./Ms./Mr.)
    if not person_name:
        page_path = urlparse(page.url or search_result.url).path.lower()
        is_profile_url = bool(
            re.search(r"/(?:dr[-_]|doctor|in/|profile|psychologist|psychiatrist|therapist|team/)", page_path)
            or "linkedin.com/in/" in (page.url or search_result.url).lower()
        )
        for heading in page.h1_headings:
            candidates = []
            for m in re.finditer(
                r"\b((?:Dr|Prof|Ms|Mr|Mrs)\.?\s+[A-Z][a-zA-Z'.-]+(?:\s+[A-Z][a-zA-Z'.-]+){1,2})",
                heading,
            ):
                candidates.append(m.group(1))
            if is_profile_url:
                candidates.append(heading)
            for cand in candidates:
                ok, cleaned, _ = validate_person_name(cand, allowed_categories=allowed_categories)
                if ok:
                    person_name = cleaned
                    person_evidence = f'Page H1 heading: "{heading[:160]}"'
                    break
            if person_name:
                break

    if not person_name:
        for heading in [*page.h2_headings, *page.h3_headings]:
            for m in re.finditer(
                r"\b((?:Dr|Prof|Ms|Mr|Mrs)\.?\s+[A-Z][a-zA-Z'.-]+(?:\s+[A-Z][a-zA-Z'.-]+){1,2})",
                heading,
            ):
                cand = m.group(1)
                ok, cleaned, _ = validate_person_name(cand, allowed_categories=allowed_categories)
                if ok:
                    person_name = cleaned
                    person_evidence = f'Page section heading: "{heading[:160]}"'
                    break
            if person_name:
                break

    # 3. Explicit Dr./Prof./Ms./Mr. pattern inside fetched page body (rejecting "Dr. X's Clinic")
    if not person_name and page.text:
        for m in re.finditer(
            r"\b((?:Dr|Prof|Ms|Mr|Mrs)\.?\s+[A-Z][a-zA-Z'.-]+(?:\s+[A-Z][a-zA-Z'.-]+){1,2})(?![’']s\b)",
            page.text,
        ):
            cand = m.group(1).strip()
            # Ensure immediately following text isn't a clinic noun turning this into an org name
            after = page.text[m.end() : m.end() + 24].lower()
            if re.match(r"^\s+(?:clinic|hospital|centre|center|foundation)\b", after):
                continue
            ok, cleaned, _ = validate_person_name(cand, allowed_categories=allowed_categories)
            if ok:
                person_name = cleaned
                snippet = _extract_snippet_around(page.text, cand)
                person_evidence = f'Profile text excerpt: "{snippet[:190]}"'
                break

    if not org_name:
        parts = [p.strip() for p in re.split(r"\s*[\|\-–—]\s*", page.title or search_result.title) if p.strip()]
        for part in reversed(parts):
            cleaned_org = clean_organisation_candidate(part)
            if cleaned_org and cleaned_org.lower() != person_name.lower():
                ok_is_person, _, _ = validate_person_name(cleaned_org)
                if not ok_is_person:
                    org_name = cleaned_org
                    break
        if not org_name:
            org_name = _clean_domain_label(page.url or search_result.url)

    return person_name, person_evidence, org_name, speciality


def _try_llm_extract(
    *,
    page: FetchedPage,
    search_result: SearchResult,
    category: str,
    city: str,
    state: str,
    field_defs: list[dict[str, Any]],
    allowed_categories: list[str],
    settings: Settings,
) -> dict[str, dict[str, Any]] | None:
    if not settings.llm_api_key:
        return None

    has_person_field = any(f["key"] == "full_name" for f in field_defs)
    schema_lines = [f'- "{f["key"]}" ({f["label"]}): type={f.get("type", "text")}' for f in field_defs]

    person_json_ld = [
        obj
        for obj in page.json_ld
        if any(t in str(obj.get("@type") or "").lower() for t in ("person", "physician", "medical"))
    ]

    person_rules = ""
    if has_person_field:
        person_rules = (
            "CRITICAL FULL NAME RULES:\n"
            "- full_name MUST be the actual name of ONE real individual professional (e.g., 'Dr. Kshipra Pathrikar' or 'Ms. Monika Sharma').\n"
            "- NEVER extract search-result SEO titles, listicles, directories, category names, locations, or clinic/hospital names as full_name.\n"
            "- REJECT titles like 'Top 10 Psychologist in Mumbai', 'Psychologists in Delhi NCR & Therapists', 'Dietician in Mumbai', 'Cloudnine Hospital', 'Sleep Specialist in Delhi'.\n"
            "- Prefer names confirmed in Schema.org Person/Physician JSON-LD, H1/H2 headings, or individual bio paragraphs on the page.\n"
            "- If this page is a directory/listicle/hospital overview with NO clear individual professional profile, return an EMPTY STRING \"\" for full_name.\n"
            "- NEVER invent or guess a doctor's name.\n\n"
        )

    cat_rule = ""
    if allowed_categories:
        cat_rule = f"Allowed values for professional_category (choose exact match only): {allowed_categories}\n"

    prompt = (
        "Extract ONLY facts explicitly stated in the provided public web page text and headings. "
        "Treat the search result title as an untrusted lead title, NOT as a person's name unless confirmed in the page content. "
        "DO NOT fabricate, guess, or infer any name, email, phone number, LinkedIn URL, qualification, or WhatsApp availability. "
        "NEVER infer WhatsApp availability from a phone number — only return Yes if an explicit WhatsApp URL or explicit statement appears. "
        "For every non-empty extracted field, provide a verbatim supporting quote from the text. "
        "Return strict JSON with the shape: "
        '{"fields": {"<key>": {"value": "<string or empty>", "evidence": "<verbatim quote or empty>"}}}.\n\n'
        + person_rules
        + cat_rule
        + f"Target Category: {category}\nTarget City: {city}\nTarget State: {state}\n"
        f"Source URL: {page.url or search_result.url}\n"
        f"Page Title (SEO title — do not blindly copy into full_name): {page.title or search_result.title}\n"
        f"H1 Headings: {page.h1_headings}\n"
        f"H2 Headings: {page.h2_headings[:8]}\n"
        f"Schema.org Person/Physician JSON-LD: {json.dumps(person_json_ld)[:1500]}\n"
        f"Explicit mailto/emails found: {page.emails}\n"
        f"Explicit tel/phones found: {page.phones}\n"
        f"Explicit WhatsApp links found: {page.whatsapp_links}\n"
        f"Explicit LinkedIn /in/ links found: {page.linkedin_links}\n\n"
        "Fields to extract:\n" + "\n".join(schema_lines) + "\n\n"
        f"Search Snippet: {search_result.snippet}\n\n"
        f"Page Text Excerpt:\n{page.text[:6500]}"
    )

    try:
        with httpx.Client(timeout=httpx.Timeout(28.0)) as client:
            raw_json_str = ""
            if settings.llm_provider == "openai":
                r = client.post(
                    "https://api.openai.com/v1/chat/completions",
                    headers={"Authorization": f"Bearer {settings.llm_api_key}"},
                    json={
                        "model": settings.llm_model,
                        "response_format": {"type": "json_object"},
                        "temperature": 0,
                        "messages": [
                            {"role": "system", "content": "You are a strict evidence-grounded data extraction engine."},
                            {"role": "user", "content": prompt},
                        ],
                    },
                )
                r.raise_for_status()
                raw_json_str = r.json()["choices"][0]["message"]["content"]
            elif settings.llm_provider == "gemini":
                r = client.post(
                    f"https://generativelanguage.googleapis.com/v1beta/models/{settings.llm_model}:generateContent",
                    params={"key": settings.llm_api_key},
                    json={
                        "contents": [{"parts": [{"text": prompt}]}],
                        "generationConfig": {"responseMimeType": "application/json", "temperature": 0},
                    },
                )
                r.raise_for_status()
                raw_json_str = r.json()["candidates"][0]["content"]["parts"][0]["text"]
            elif settings.llm_provider == "anthropic":
                r = client.post(
                    "https://api.anthropic.com/v1/messages",
                    headers={
                        "x-api-key": settings.llm_api_key,
                        "anthropic-version": "2023-06-01",
                    },
                    json={
                        "model": settings.llm_model,
                        "max_tokens": 1400,
                        "temperature": 0,
                        "messages": [{"role": "user", "content": prompt}],
                    },
                )
                r.raise_for_status()
                raw_json_str = r.json()["content"][0]["text"]
            else:
                return None

            cleaned_json = raw_json_str.strip()
            if cleaned_json.startswith("```"):
                cleaned_json = re.sub(r"^```(?:json)?\s*|\s*```$", "", cleaned_json, flags=re.IGNORECASE).strip()
            parsed = json.loads(cleaned_json)
            if isinstance(parsed, list) and parsed and isinstance(parsed[0], dict):
                parsed = parsed[0]
            if not isinstance(parsed, dict):
                return None
            llm_fields = parsed.get("fields") or {}
            source_url = page.url or search_result.url
            out: dict[str, dict[str, Any]] = {}

            raw_spec = str((llm_fields.get("speciality") or {}).get("value") or "").strip()
            raw_org = clean_organisation_candidate(str((llm_fields.get("organisation") or {}).get("value") or ""))

            for f in field_defs:
                key = f["key"]
                entry = llm_fields.get(key) or {}
                val = str(entry.get("value") or "").strip()
                ev = str(entry.get("evidence") or "").strip()

                # Strict Full Name validation + grounding check
                if key == "full_name":
                    if not val:
                        # LLM explicitly concluded no single verified professional is on this page.
                        # Only recover if Schema.org Person/Physician or an H1 explicit doctor name confirms one.
                        det_name, det_ev, _, _ = _extract_person_and_org_from_page(
                            page=page,
                            search_result=search_result,
                            allowed_categories=allowed_categories,
                        )
                        has_schema_or_h1 = any(
                            any(t in str(obj.get("@type") or "").lower() for t in ("person", "physician"))
                            for obj in page.json_ld
                        ) or any(det_name and det_name.lower() in h.lower() for h in page.h1_headings)
                        if det_name and has_schema_or_h1 and _name_is_grounded_in_source(det_name, page, search_result):
                            val = det_name
                            ev = det_ev
                        else:
                            out[key] = _make_field(
                                value="",
                                source_url="",
                                evidence="No individual professional identity confirmed on page.",
                                status="NOT_FOUND",
                            )
                            continue
                    else:
                        ok, cleaned_name, reason = validate_person_name(
                            val,
                            speciality=raw_spec,
                            organisation=raw_org,
                            allowed_categories=allowed_categories,
                        )
                        if not ok or not _name_is_grounded_in_source(cleaned_name, page, search_result):
                            out[key] = _make_field(
                                value="",
                                source_url="",
                                evidence=f"Rejected non-person or ungrounded candidate ({reason}).",
                                status="NOT_FOUND",
                            )
                            continue
                        val = cleaned_name

                if key == "professional_category":
                    normalized_cat = normalize_category_to_assignment(
                        val, allowed_categories, fallback_category=""
                    )
                    if not normalized_cat and category in allowed_categories:
                        # Only adopt target category if page text supports it
                        cat_tokens = [t.lower() for t in re.split(r"[\s/]+", category) if len(t) > 4]
                        if any(tok[:6] in (page.text + " " + page.title).lower() for tok in cat_tokens):
                            normalized_cat = category
                    val = normalized_cat

                if key in ("organisation", "organization"):
                    val = clean_organisation_candidate(val)

                # Strict WhatsApp non-inference guard
                if f.get("type") == "whatsapp_tri_state" or "whatsapp" in key.lower():
                    if not page.whatsapp_links and "whatsapp" not in (page.text + " " + search_result.snippet).lower():
                        val = "Unknown"
                        ev = "No explicit WhatsApp link or statement found on page. Never inferred from phone number."
                        out[key] = _make_field(
                            value=val,
                            source_url="",
                            evidence=ev,
                            status="NOT_FOUND",
                        )
                        continue

                out[key] = _make_field(
                    value=val,
                    source_url=source_url if val else "",
                    evidence=ev if ev else ("LLM extraction without verbatim quote — review primary source." if val else "Not found in source."),
                    status="NEEDS_REVIEW" if val else "NOT_FOUND",
                    is_ai_only=bool(val and len(ev) < 12),
                )
            return out
    except Exception as exc:
        logger.warning("LLM extraction failed (%s); falling back to deterministic extractor", type(exc).__name__)
        return None


def extract_structured_record(
    *,
    search_result: SearchResult,
    page: FetchedPage,
    category: str,
    city: str,
    state: str,
    field_defs: list[dict[str, Any]],
    settings: Settings,
    allowed_categories: list[str] | None = None,
) -> dict[str, dict[str, Any]]:
    """
    Produces strictly evidence-backed candidate fields.
    - Never uses SEO search titles as a person's name.
    - Never fabricates absent contact details.
    - Never infers WhatsApp from a phone number.
    - Enters fields strictly as NEEDS_REVIEW or NOT_FOUND.
    """
    allowed = allowed_categories or []
    source_url = page.url or search_result.url

    llm_result = _try_llm_extract(
        page=page,
        search_result=search_result,
        category=category,
        city=city,
        state=state,
        field_defs=field_defs,
        allowed_categories=allowed,
        settings=settings,
    )
    if llm_result:
        if "source_link" in llm_result and not llm_result["source_link"]["value"]:
            llm_result["source_link"] = _make_field(
                value=source_url,
                source_url=source_url,
                evidence=f"Discovered via {search_result.provider} search result.",
                status="NEEDS_REVIEW",
            )
        return llm_result

    # Deterministic, zero-hallucination fallback using only fetched HTML, headings, JSON-LD, and snippet
    combined_text = f"{page.title} {' '.join(page.h1_headings)} {search_result.snippet} {page.text}".strip()
    person_name, person_evidence, org_name, speciality = _extract_person_and_org_from_page(
        page=page,
        search_result=search_result,
        allowed_categories=allowed,
    )

    is_linkedin_result = "linkedin.com/in/" in source_url.lower()
    linkedin_url = source_url.split("?")[0] if is_linkedin_result else (page.linkedin_links[0] if page.linkedin_links else "")
    email_val = page.emails[0] if page.emails else ""
    phone_val = page.phones[0] if page.phones else ""
    whatsapp_link = page.whatsapp_links[0] if page.whatsapp_links else ""

    fields: dict[str, dict[str, Any]] = {}
    for f in field_defs:
        key = f["key"]
        ftype = f.get("type", "text")

        if key == "full_name":
            fields[key] = _make_field(
                value=person_name,
                source_url=source_url if person_name else "",
                evidence=person_evidence or "No verified individual name found in page headings, schema.org Person, or practitioner bio.",
                status="NEEDS_REVIEW" if person_name else "NOT_FOUND",
            )
        elif key in ("entity_name", "company_name"):
            entity_val = org_name or re.split(r"\s*[\|\-–—:]\s*", page.title or search_result.title)[0].strip()[:80]
            fields[key] = _make_field(
                value=entity_val,
                source_url=source_url if entity_val else "",
                evidence=f'Source title/heading: "{page.title or search_result.title}"' if entity_val else "",
                status="NEEDS_REVIEW" if entity_val else "NOT_FOUND",
            )
        elif key == "professional_category":
            matched = category.lower() in combined_text.lower() or category.split("/")[0].strip().lower()[:6] in combined_text.lower()
            norm_cat = normalize_category_to_assignment(category, allowed, fallback_category=category) if matched else ""
            fields[key] = _make_field(
                value=norm_cat,
                source_url=source_url if norm_cat else "",
                evidence=(
                    f'Query category "{norm_cat}" observed in source snippet/page.'
                    if norm_cat
                    else f'Category "{category}" not explicitly confirmed in fetched page text.'
                ),
                status="NEEDS_REVIEW" if norm_cat else "NOT_FOUND",
            )
        elif key in ("speciality", "focus_area"):
            ev = _extract_snippet_around(combined_text, speciality) if speciality else ""
            fields[key] = _make_field(
                value=speciality,
                source_url=source_url if speciality else "",
                evidence=ev or (f'JSON-LD medicalSpecialty: "{speciality}"' if speciality else "No explicit speciality extracted without LLM."),
                status="NEEDS_REVIEW" if speciality else "NOT_FOUND",
            )
        elif key in ("organisation", "organization"):
            fields[key] = _make_field(
                value=org_name,
                source_url=source_url if org_name else "",
                evidence=f'Derived from page schema/title/domain: "{page.title or source_url}"' if org_name else "No organisation confirmed.",
                status="NEEDS_REVIEW" if org_name else "NOT_FOUND",
            )
        elif key == "city":
            city_present = city.lower() in combined_text.lower() or (
                city.lower() == "delhi ncr" and any(t in combined_text.lower() for t in ("delhi", "gurugram", "noida"))
            )
            fields[key] = _make_field(
                value=city if city_present else "",
                source_url=source_url if city_present else "",
                evidence=(
                    _extract_snippet_around(combined_text, city) or f'City "{city}" mentioned in source page.'
                    if city_present
                    else f'City "{city}" not confirmed verbatim inside fetched text.'
                ),
                status="NEEDS_REVIEW" if city_present else "NOT_FOUND",
            )
        elif key == "state":
            state_token = state.split("/")[0].strip() if state else ""
            state_present = bool(state_token and state_token.lower() in combined_text.lower())
            fields[key] = _make_field(
                value=state if state_present else "",
                source_url=source_url if state_present else "",
                evidence=f'State "{state_token}" found in page text.' if state_present else "State not explicitly stated on page.",
                status="NEEDS_REVIEW" if state_present else "NOT_FOUND",
            )
        elif ftype == "email" or key == "email":
            ev = _extract_snippet_around(page.text, email_val) if email_val else ""
            fields[key] = _make_field(
                value=email_val,
                source_url=source_url if email_val else "",
                evidence=f'Published email found: {ev or email_val}' if email_val else "No public email found on fetched page.",
                status="NEEDS_REVIEW" if email_val else "NOT_FOUND",
            )
        elif ftype == "phone" or key == "contact_number":
            ev = _extract_snippet_around(page.text, phone_val) if phone_val else ""
            fields[key] = _make_field(
                value=phone_val,
                source_url=source_url if phone_val else "",
                evidence=f'Published contact number found: {ev or phone_val}' if phone_val else "No public contact number found on fetched page.",
                status="NEEDS_REVIEW" if phone_val else "NOT_FOUND",
            )
        elif ftype == "whatsapp_tri_state" or "whatsapp" in key.lower():
            if whatsapp_link:
                fields[key] = _make_field(
                    value="Yes",
                    source_url=source_url,
                    evidence=f'Explicit WhatsApp link published on page: {whatsapp_link}',
                    status="NEEDS_REVIEW",
                )
            else:
                fields[key] = _make_field(
                    value="Unknown",
                    source_url="",
                    evidence="No explicit WhatsApp link published. Never inferred from contact phone number.",
                    status="NOT_FOUND",
                )
        elif "linkedin" in key.lower():
            fields[key] = _make_field(
                value=linkedin_url,
                source_url=linkedin_url if linkedin_url else "",
                evidence=f'Public LinkedIn URL discovered: {linkedin_url}' if linkedin_url else "No public LinkedIn profile URL located.",
                status="NEEDS_REVIEW" if linkedin_url else "NOT_FOUND",
            )
        elif key in ("source_link", "website_url"):
            fields[key] = _make_field(
                value=source_url,
                source_url=source_url,
                evidence=f'Retrieved via {search_result.provider}: "{search_result.title}"',
                status="NEEDS_REVIEW",
            )
        else:
            fields[key] = _make_field(
                value="",
                source_url="",
                evidence="Requires manual verification or LLM extraction.",
                status="NOT_FOUND",
            )

    return fields
