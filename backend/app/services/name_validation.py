from __future__ import annotations

import re
from typing import Any
from urllib.parse import urlparse

# Phrases that strongly indicate a listicle, directory, category listing, or SEO page title rather than a person
NON_PERSON_PHRASE_PATTERNS = [
    r"\b(?:top|best|leading|famous|popular|renowned|certified|verified|list\s+of|directory\s+of)\s+\d*\b",
    r"\b\d+\s+(?:best|top|counsellors?|counselors?|psychologists?|psychiatrists?|physiotherapists?|doctors?|specialists?|therapists?|nutritionists?|dietitians?|clinics?|hospitals?)\b",
    r"\b(?:psychologists?|psychiatrists?|physiotherapists?|physical\s+therapists?|nutritionists?|dietitians?|dieticians?|sleep\s+specialists?|somnologists?|doctors?|therapists?|counsellors?|counselors?|specialists?|clinics?|hospitals?|centres?|centers?)\s+(?:in|near|at|for|around|across)\b",
    r"\b(?:in|near)\s+(?:mumbai|delhi(?:\s*ncr)?|bengaluru|bangalore|hyderabad|chennai|pune|kolkata|ahmedabad|india|andheri|bandra|indiranagar|rohini|noida|gurugram|guwahati)\b",
    r"\b(?:our\s+doctors|our\s+team|meet\s+the\s+team|about\s+us|contact\s+us|book\s+appointment|online\s+consultation|find\s+a\s+doctor)\b",
    r"\b(?:years?\s+of\s+experience|24x7|open\s+now|appointments?)\b",
    r"\b(?:mental\s+health\s+(?:care|services|clinic)|sleep\s+medicine|behavioural\s+sciences)\b",
]

CATEGORY_ONLY_WORDS = {
    "psychologist",
    "psychologists",
    "psychiatrist",
    "psychiatrists",
    "physiotherapist",
    "physiotherapists",
    "physical therapist",
    "physical therapists",
    "nutritionist",
    "nutritionists",
    "dietitian",
    "dietitians",
    "dietician",
    "dieticians",
    "sleep specialist",
    "sleep specialists",
    "somnologist",
    "somnologists",
    "therapist",
    "therapists",
    "counsellor",
    "counsellors",
    "counselor",
    "counselors",
    "doctor",
    "doctors",
    "specialist",
    "specialists",
    "clinic",
    "clinics",
    "hospital",
    "hospitals",
}

FACILITY_NOUN_PATTERN = re.compile(
    r"\b(hospital|hospitals|clinic|clinics|centre|centres|center|centers|institute|institutes|foundation|associates|healthcare|health\s+services|medical\s+center|medical\s+centre|wellness|medicare|diagnostics|nursing\s+home|trust|society|pvt\.?\s*ltd|private\s+limited|llp|inc\.?|corp\.?)\b",
    re.IGNORECASE,
)

DIRECTORY_BRAND_PATTERN = re.compile(
    r"\b(practo|lybrate|clinicspots|365doctor|justdial|sulekha|apollo\s*247|fortis|max\s+healthcare|medanta|manipal|narayana|cloudnine|kokilaben|lilavati|nanavati|bookphysio|whatclinic|docprime|hexahealth|credihealth|sehat|marham)\b",
    re.IGNORECASE,
)

HONORIFIC_PATTERN = re.compile(r"^(?:dr|prof|mr|ms|mrs|miss)\.?\s+", re.IGNORECASE)
CREDENTIAL_SUFFIX_PATTERN = re.compile(
    r"(?:,\s*(?:M\.?D\.?|Ph\.?D\.?|M\.?Phil\.?|M\.?B\.?B\.?S\.?|B\.?P\.?T\.?|M\.?P\.?T\.?|R\.?D\.?|D\.?N\.?B\.?|D\.?P\.?M\.?|F\.?C\.?P\.?S\.?|M\.?Sc\.?|B\.?Sc\.?))+\s*$",
    re.IGNORECASE,
)


def clean_person_name_candidate(raw: str) -> str:
    text = re.sub(r"\s+", " ", (raw or "")).strip()
    text = CREDENTIAL_SUFFIX_PATTERN.sub("", text).strip(" ,.-|:")
    return text


def validate_person_name(
    raw_name: str,
    *,
    speciality: str = "",
    organisation: str = "",
    allowed_categories: list[str] | None = None,
) -> tuple[bool, str, str]:
    """
    Validates that raw_name represents an actual individual professional,
    rejecting directory pages, listicles, SEO titles, clinics/hospitals,
    category/location descriptions, and unverified generic phrases.
    Returns (is_valid, cleaned_name_or_empty, reason).
    """
    cleaned = clean_person_name_candidate(raw_name)
    if not cleaned:
        return False, "", "Empty name"

    low = cleaned.lower()

    if len(cleaned) < 4 or len(cleaned) > 75:
        return False, "", f"Invalid name length ({len(cleaned)} chars)"

    # Reject obvious multi-phrase SEO titles, pipes, slashes, ampersands, digits
    if any(ch in cleaned for ch in ("|", "/", "\\", "&", "?", "!", "@")):
        return False, "", "Contains non-person separator or symbol"

    if re.search(r"\d", cleaned):
        return False, "", "Contains digits (likely listicle or address)"

    if "," in cleaned:
        return False, "", "Contains comma-separated clauses (likely SEO/location title)"

    # Reject possessive clinic names ("Dr. Monika Sharma's Clinic")
    if re.search(r"[’']s\b", cleaned):
        return False, "", "Possessive phrase indicates organisation/clinic rather than person"

    if low in CATEGORY_ONLY_WORDS:
        return False, "", "Matches professional category noun rather than an individual"

    if allowed_categories:
        for cat in allowed_categories:
            if low == cat.strip().lower():
                return False, "", "Matches assignment category name"

    if speciality and low == speciality.strip().lower():
        return False, "", "Matches speciality rather than person name"

    if organisation and low == organisation.strip().lower() and FACILITY_NOUN_PATTERN.search(cleaned):
        return False, "", "Matches organisation/facility name"

    for pat in NON_PERSON_PHRASE_PATTERNS:
        if re.search(pat, cleaned, re.IGNORECASE):
            return False, "", "Contains directory, listicle, or location/category phrase"

    if FACILITY_NOUN_PATTERN.search(cleaned):
        return False, "", "Contains clinic/hospital/organisation noun"

    # Strip honorific to evaluate actual name tokens
    without_title = HONORIFIC_PATTERN.sub("", cleaned).strip()
    has_honorific = without_title != cleaned
    tokens = [t for t in without_title.split() if t]

    if len(tokens) == 0 or len(tokens) > 4:
        return False, "", f"Unexpected word count ({len(tokens)}) for a person name"

    if not has_honorific and len(tokens) < 2:
        return False, "", "Single word without honorific cannot be confidently identified as a person"

    # Reject directory/platform brand names appearing as a person name unless prefixed with valid Dr. etc.?
    # Even with honorific, e.g. "Practo Mumbai" without honorific fails; check tokens directly
    if DIRECTORY_BRAND_PATTERN.search(without_title):
        return False, "", "Contains healthcare directory/hospital brand name"

    # Each token must look like a real alphabetic name part or initial (e.g., "K.", "P.", "G")
    for idx, tok in enumerate(tokens):
        if not re.match(r"^[A-Za-z][A-Za-z'.-]{0,24}$", tok):
            return False, "", f"Non-name token '{tok}'"
        # Reject lowercase common glue words except rare particles ('de', 'van', 'al')
        if tok.islower() and tok not in ("de", "da", "van", "von", "al"):
            return False, "", f"Lowercase non-name word '{tok}'"
        # Reject single-letter last word unless it is a valid middle/last initial with preceding full given name
        if len(tok.rstrip(".")) == 1 and idx == 0 and not has_honorific:
            return False, "", "Starts with single-character initial without honorific"

    # Extra guard: reject strings containing generic UI, clinic, specialty, or city nouns
    generic_words = {
        "top", "best", "doctor", "doctors", "clinic", "hospital", "therapy", "therapist",
        "mind", "health", "care", "wellbeing", "wellness", "sleep", "neurology", "nutrition",
        "diet", "physio", "physiotherapy", "psychology", "psychiatry", "counselling",
        "counseling", "specialist", "specialists", "centre", "center", "institute",
        "india", "mumbai", "delhi", "ncr", "bengaluru", "bangalore", "hyderabad",
        "chennai", "pune", "kolkata", "ahmedabad", "east", "west", "north", "south",
        "andheri", "bandra", "koramangala", "indiranagar", "rohini", "noida", "gurugram",
        "gurgaon", "guwahati", "therapists", "psychologists", "psychiatrists",
        "physiotherapists", "nutritionists", "dietitians", "dieticians",
        "somnologists", "counsellors", "counselors", "guide", "reviews", "article",
        "general", "questions", "question", "faq", "faqs", "our", "your", "my", "the",
        "success", "stories", "story", "happy", "patients", "patient", "testimonials",
        "testimonial", "services", "service", "about", "contact", "overview", "home",
        "welcome", "appointment", "appointments", "book", "joint", "replacement",
        "orthopedic", "orthopaedic", "surgery", "surgical", "dental", "cardiology",
        "gynecology", "oncology", "pediatric", "paediatric", "features", "programs",
        "packages", "pricing", "blog", "blogs", "news", "events", "gallery", "menu",
        "team", "staff", "experts", "location", "locations", "hours", "timings",
        "resources", "guides", "topics", "why", "what", "how", "who", "meet",
        "gynecologist", "gynaecologist", "cardiologist", "orthopedist", "orthopaedist",
        "neurologist", "dermatologist", "pediatrician", "paediatrician", "physician",
        "dentist", "urologist", "oncologist", "ophthalmologist", "surgeon",
        "psychologist", "psychiatrist", "physiotherapist", "nutritionist",
        "dietitian", "dietician", "somnologist",
    }
    if any(t.rstrip(".").lower() in generic_words for t in tokens):
        return False, "", "Contains non-person clinic/specialty/city term"

    return True, cleaned, "Valid individual name"


def normalize_category_to_assignment(
    raw_category: str,
    allowed_categories: list[str],
    fallback_category: str = "",
) -> str:
    """Maps extracted category strings strictly onto the configured project categories."""
    if not allowed_categories:
        return (raw_category or fallback_category).strip()

    raw = (raw_category or "").strip()
    low = raw.lower()

    # Exact case-insensitive match
    for c in allowed_categories:
        if c.lower() == low:
            return c

    # Synonym mapping
    synonym_rules: list[tuple[str, list[str]]] = [
        (r"psycholog|counsell|counsel", ["Psychologists"]),
        (r"psychiatr", ["Psychiatrists"]),
        (r"physio|physical\s*therap", ["Physiotherapists"]),
        (r"nutrit|dietit|dietic", ["Nutritionists / Dietitians"]),
        (r"sleep|somnolog", ["Sleep Specialists"]),
    ]
    for pattern, candidates in synonym_rules:
        if re.search(pattern, low, re.IGNORECASE):
            for allowed in allowed_categories:
                if any(cand.lower() == allowed.lower() or cand.lower()[:6] in allowed.lower() for cand in candidates):
                    return allowed

    if fallback_category:
        for c in allowed_categories:
            if c.lower() == fallback_category.strip().lower():
                return c

    return ""


def clean_organisation_candidate(raw_org: str) -> str:
    org = re.sub(r"\s+", " ", (raw_org or "")).strip(" ,.-|:")
    if not org or len(org) > 120:
        return ""
    if re.search(r"^\d+\+?\s+years?\s+of\s+experience$", org, re.IGNORECASE):
        return ""
    if re.search(r"^(?:best|top)\s+\d*\s*(?:sleep|psycholog|psychiatr|physio|diet|nutrit)", org, re.IGNORECASE):
        return ""
    if re.search(r"^(?:psychologists?|psychiatrists?|physiotherapists?|nutritionists?|dietitians?|sleep\s+specialists?)\s+in\s+", org, re.IGNORECASE):
        return ""
    return org


def is_directory_or_listicle_url(url: str) -> bool:
    low = (url or "").lower()
    if any(
        marker in low
        for marker in (
            "/our-doctors",
            "/doctors/",
            "/hospitals/",
            "/article/",
            "/blog/",
            "top-",
            "best-",
            "365doctor.in/",
            "clinicspots.com/",
            "justdial.com/",
            "bookphysio.in/",
            "practo.com/",
            "lybrate.com/",
            "apollo247.com/doctors/",
        )
    ):
        return True
    return False


def validate_extracted_record(
    *,
    fields: dict[str, dict[str, Any]],
    field_defs: list[dict[str, Any]],
    allowed_categories: list[str],
    target_city: str = "",
) -> tuple[bool, list[str]]:
    """
    Final pre-save data quality gate:
    1. If schema includes full_name, it must pass strict person-name validation.
    2. Professional category must be one of the configured assignment categories (if defined).
    3. Speciality must not be confused with Full Name.
    4. Primary Source URL must be a valid http(s) URL supporting the record.
    5. Target city sanity check against contradictory metro names in URL/city.
    """
    errors: list[str] = []
    field_keys = {f["key"] for f in field_defs}

    full_name = str((fields.get("full_name") or {}).get("value") or "").strip()
    speciality = str((fields.get("speciality") or {}).get("value") or "").strip()
    organisation = str((fields.get("organisation") or {}).get("value") or "").strip()
    category = str((fields.get("professional_category") or {}).get("value") or "").strip()
    city = str((fields.get("city") or {}).get("value") or "").strip()
    source_link = str(
        (fields.get("source_link") or fields.get("website_url") or {}).get("value") or ""
    ).strip()

    if "full_name" in field_keys:
        ok, cleaned, reason = validate_person_name(
            full_name,
            speciality=speciality,
            organisation=organisation,
            allowed_categories=allowed_categories,
        )
        if not ok:
            errors.append(f"Full Name rejected ({reason}): '{full_name}'")
        elif cleaned != full_name:
            fields["full_name"]["value"] = cleaned

    if "professional_category" in field_keys and allowed_categories:
        if category not in allowed_categories:
            errors.append(f"Invalid category '{category}' not in assignment categories")

    if full_name and speciality and full_name.lower() == speciality.lower():
        errors.append("Speciality duplicates Full Name")

    try:
        parsed_url = urlparse(source_link)
        if parsed_url.scheme not in ("http", "https") or not parsed_url.netloc:
            errors.append("Missing valid primary Source URL")
    except Exception:
        errors.append("Invalid Source URL")

    # Guard against URLs explicitly targeting a completely different city (e.g. Guwahati when targeting Mumbai)
    if target_city and source_link:
        url_low = source_link.lower()
        target_low = target_city.lower()
        other_metros = [
            "guwahati", "jaipur", "lucknow", "patna", "bhopal", "surat", "kochi",
            "chandigarh", "indore", "nagpur", "coimbatore", "visakhapatnam",
        ]
        for other in other_metros:
            if other in url_low and other not in target_low:
                errors.append(f"Source URL targets '{other}', which conflicts with target city '{target_city}'")
                break

    if target_city and city:
        city_low = city.lower()
        target_low = target_city.lower()
        if target_low == "delhi ncr" and city_low in ("delhi", "new delhi", "gurugram", "gurgaon", "noida", "faridabad", "ghaziabad"):
            pass
        elif target_low not in city_low and city_low not in target_low:
            # Keep soft mismatch check only if city is a known unrelated city
            known_mismatch = any(
                m in city_low
                for m in ("mumbai", "delhi", "bengaluru", "bangalore", "hyderabad", "chennai", "pune", "kolkata", "ahmedabad", "guwahati")
                if m not in target_low
            )
            if known_mismatch:
                errors.append(f"Extracted city '{city}' does not match target city '{target_city}'")

    return (len(errors) == 0, errors)
