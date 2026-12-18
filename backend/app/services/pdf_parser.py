from __future__ import annotations

import io
import re
from typing import Any
from pypdf import PdfReader

KNOWN_CATEGORIES = [
    ("Psychologists", [r"\bpsychologist", r"\bclinical psychology", r"\bcounselling psychology"]),
    ("Psychiatrists", [r"\bpsychiatrist", r"\bpsychiatry"]),
    ("Physiotherapists", [r"\bphysiotherapist", r"\bphysiotherapy", r"\bphysical therapist"]),
    ("Nutritionists / Dietitians", [r"\bnutritionist", r"\bdietitian", r"\bdietician", r"\bnutrition"]),
    ("Sleep Specialists", [r"\bsleep specialist", r"\bsomnologist", r"\bsleep medicine", r"\bsleep clinic"]),
]

KNOWN_CITIES: list[tuple[str, str, list[str]]] = [
    ("Mumbai", "Maharashtra", [r"\bmumbai\b", r"\bbombay\b"]),
    ("Delhi NCR", "Delhi / Haryana / UP", [r"\bdelhi\s*ncr\b", r"\bnew delhi\b", r"\bdelhi\b", r"\bgurugram\b", r"\bnoida\b", r"\bgurgaon\b"]),
    ("Bengaluru", "Karnataka", [r"\bbengaluru\b", r"\bbangalore\b"]),
    ("Hyderabad", "Telangana", [r"\bhyderabad\b"]),
    ("Chennai", "Tamil Nadu", [r"\bchennai\b", r"\bmadras\b"]),
    ("Pune", "Maharashtra", [r"\bpune\b"]),
    ("Kolkata", "West Bengal", [r"\bkolkata\b", r"\bcalcutta\b"]),
    ("Ahmedabad", "Gujarat", [r"\bahmedabad\b"]),
    ("Jaipur", "Rajasthan", [r"\bjaipur\b"]),
    ("Kochi", "Kerala", [r"\bkochi\b", r"\bcochin\b"]),
    ("Chandigarh", "Chandigarh", [r"\bchandigarh\b"]),
    ("Indore", "Madhya Pradesh", [r"\bindore\b"]),
]

KNOWN_FIELDS: list[dict[str, Any]] = [
    {"patterns": [r"full\s*name", r"\bname\b"], "def": {"key": "full_name", "label": "Full Name", "type": "text", "required": True, "verificationRequired": True, "width": 220}},
    {"patterns": [r"category", r"discipline", r"profession"], "def": {"key": "professional_category", "label": "Professional Category", "type": "select", "required": True, "verificationRequired": True, "width": 190}},
    {"patterns": [r"specialit", r"specialt", r"area of expertise"], "def": {"key": "speciality", "label": "Speciality / Area of Expertise", "type": "text", "required": True, "verificationRequired": True, "width": 230}},
    {"patterns": [r"clinic", r"hospital", r"organi[sz]ation", r"practice"], "def": {"key": "organisation", "label": "Clinic / Hospital / Organisation", "type": "text", "required": True, "verificationRequired": True, "width": 240}},
    {"patterns": [r"\bcity\b"], "def": {"key": "city", "label": "City", "type": "select", "required": True, "verificationRequired": True, "width": 135}},
    {"patterns": [r"\bstate\b"], "def": {"key": "state", "label": "State", "type": "text", "required": True, "verificationRequired": True, "width": 150}},
    {"patterns": [r"email"], "def": {"key": "email", "label": "Professional Email Address", "type": "email", "required": False, "verificationRequired": True, "width": 240}},
    {"patterns": [r"contact\s*number", r"phone", r"mobile", r"telephone"], "def": {"key": "contact_number", "label": "Contact Number", "type": "phone", "required": False, "verificationRequired": True, "width": 180}},
    {"patterns": [r"whatsapp"], "def": {"key": "whatsapp_available", "label": "WhatsApp Available?", "type": "whatsapp_tri_state", "required": False, "verificationRequired": True, "options": ["Unknown", "Yes", "No", "Not Found"], "nonInferrableNote": "Never infer WhatsApp availability from the existence of a phone number.", "width": 165}},
    {"patterns": [r"linkedin"], "def": {"key": "linkedin_url", "label": "LinkedIn Profile URL", "type": "url", "required": False, "verificationRequired": True, "width": 220}},
    {"patterns": [r"google\s*maps", r"source\s*link", r"website"], "def": {"key": "source_link", "label": "Google Maps / Website Source Link", "type": "url", "required": True, "verificationRequired": True, "width": 240}},
]


def parse_assignment_pdf(pdf_bytes: bytes, filename: str) -> dict[str, Any]:
    reader = PdfReader(io.BytesIO(pdf_bytes))
    page_texts: list[tuple[int, str]] = []
    for idx, page in enumerate(reader.pages, start=1):
        try:
            text = (page.extract_text() or "").strip()
        except Exception:
            text = ""
        page_texts.append((idx, text))

    full_text = "\n\n".join(text for _, text in page_texts if text)
    lower_text = full_text.lower()

    # Title hint from first non-empty line or PDF metadata
    meta_title = ""
    if reader.metadata and getattr(reader.metadata, "title", None):
        meta_title = str(reader.metadata.title).strip()

    first_lines = [line.strip() for line in full_text.splitlines() if len(line.strip()) > 6]
    extracted_title = meta_title or (first_lines[0][:120] if first_lines else filename.rsplit(".", 1)[0])

    # Detect categories
    suggested_categories: list[str] = []
    for label, patterns in KNOWN_CATEGORIES:
        if any(re.search(pat, lower_text, re.IGNORECASE) for pat in patterns):
            suggested_categories.append(label)

    # Detect cities in order of appearance inside the PDF
    found_cities: list[tuple[int, str, str]] = []
    for city_name, state_name, patterns in KNOWN_CITIES:
        best_pos: int | None = None
        for pat in patterns:
            match = re.search(pat, lower_text, re.IGNORECASE)
            if match:
                if best_pos is None or match.start() < best_pos:
                    best_pos = match.start()
        if best_pos is not None:
            found_cities.append((best_pos, city_name, state_name))
    found_cities.sort(key=lambda item: item[0])
    suggested_locations = [
        {"city": city, "state": state, "priority": idx + 1}
        for idx, (_, city, state) in enumerate(found_cities)
    ]

    # Detect target count hints (e.g., "target: 200", "400 professionals")
    target_hint: int | None = None
    target_patterns = [
        r"(?:target|total|minimum|at least|compile|build|list of|discover|identify)\D{0,20}(\d{2,5})\s*(?:verified\s+)?(?:professionals|records|entries|profiles|contacts|experts|clinics|doctors|companies|vendors|psychologists|psychiatrists|physiotherapists|nutritionists|dietitians|sleep specialists)",
        r"(\d{2,5})\s*(?:verified\s+)?(?:professionals|records|entries|profiles|specialists|psychologists|psychiatrists|physiotherapists|nutritionists|dietitians)",
    ]
    for pat in target_patterns:
        m = re.search(pat, lower_text, re.IGNORECASE)
        if m:
            val = int(m.group(1))
            if 5 <= val <= 10000:
                target_hint = val
                break

    # Detect requested fields
    suggested_fields: list[dict[str, Any]] = []
    for entry in KNOWN_FIELDS:
        if any(re.search(p, lower_text, re.IGNORECASE) for p in entry["patterns"]):
            suggested_fields.append(dict(entry["def"]))

    # Extract key requirement excerpts with page citations
    citations: list[dict[str, Any]] = []
    keyword_re = re.compile(
        r"target|categor|cit(y|ies)|field|column|verif|whatsapp|linkedin|excel|deadline|source|deliverable|psycholog|psychiatr|physio|nutrit|sleep",
        re.IGNORECASE,
    )
    for page_num, text in page_texts:
        for line in text.splitlines():
            clean = re.sub(r"\s+", " ", line).strip()
            if 18 <= len(clean) <= 240 and keyword_re.search(clean):
                citations.append({"page": page_num, "excerpt": clean})
                if len(citations) >= 16:
                    break
        if len(citations) >= 16:
            break

    # Short description excerpt from first page
    description_excerpt = re.sub(r"\s+", " ", full_text).strip()[:600]

    return {
        "fileName": filename,
        "pageCount": len(reader.pages),
        "characterCount": len(full_text),
        "extractedTitle": extracted_title,
        "extractedDescription": description_excerpt,
        "suggestedCategories": suggested_categories,
        "suggestedLocations": suggested_locations,
        "suggestedFields": suggested_fields,
        "targetHint": target_hint,
        "rawExcerptCitations": citations,
        "extractedText": full_text[:25000],
        "parserEngine": "pypdf (deterministic requirement extractor)",
        "hasReadableText": len(full_text) >= 20,
    }
