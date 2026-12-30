from __future__ import annotations

import io
import os
import sys
import time
from pathlib import Path

import openpyxl
import pytest
from fastapi.testclient import TestClient

# Point tests at an isolated temporary SQLite database and isolated nonexistent env file before importing app
TEST_DB_PATH = Path(__file__).parent / "test_researchpilot.db"
TEST_ENV_PATH = Path(__file__).parent / "nonexistent_test.env"
os.environ["DATABASE_URL"] = f"sqlite:///{TEST_DB_PATH.as_posix()}"
os.environ["RESEARCHPILOT_ENV_FILE"] = str(TEST_ENV_PATH)
os.environ.pop("SEARCH_API_KEY", None)
os.environ.pop("TAVILY_API_KEY", None)
os.environ.pop("BRAVE_API_KEY", None)
os.environ.pop("SERPAPI_API_KEY", None)
os.environ.pop("GOOGLE_CSE_API_KEY", None)
os.environ.pop("LLM_API_KEY", None)
os.environ.pop("OPENAI_API_KEY", None)
os.environ.pop("GEMINI_API_KEY", None)
os.environ.pop("ANTHROPIC_API_KEY", None)

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.main import app  # noqa: E402
from app.db import engine  # noqa: E402
from app.services.duplicates import detect_project_duplicates  # noqa: E402
from app.services.extractor import extract_structured_record  # noqa: E402
from app.services.page_fetcher import FetchedPage  # noqa: E402
from app.services.pdf_parser import parse_assignment_pdf  # noqa: E402
from app.services.search_providers import SearchResult  # noqa: E402
from app.services.name_validation import (  # noqa: E402
    normalize_category_to_assignment,
    validate_extracted_record,
    validate_person_name,
)
from app.config import load_settings  # noqa: E402


def _make_minimal_pdf(text: str) -> bytes:
    """Builds a valid single-page PDF containing readable text for testing pypdf extraction."""
    safe_text = text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
    stream = f"BT /F1 11 Tf 40 740 Td ({safe_text}) Tj ET".encode("latin-1")
    objs = [
        b"1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n",
        b"2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n",
        b"3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n",
        f"4 0 obj << /Length {len(stream)} >> stream\n".encode("latin-1") + stream + b"\nendstream endobj\n",
        b"5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n",
    ]
    out = io.BytesIO()
    out.write(b"%PDF-1.4\n")
    offsets = [0]
    for obj in objs:
        offsets.append(out.tell())
        out.write(obj)
    xref_pos = out.tell()
    out.write(f"xref\n0 {len(offsets)}\n".encode("latin-1"))
    out.write(b"0000000000 65535 f \n")
    for off in offsets[1:]:
        out.write(f"{off:010d} 00000 n \n".encode("latin-1"))
    out.write(f"trailer << /Size {len(offsets)} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode("latin-1"))
    return out.getvalue()


@pytest.fixture(scope="module")
def client():
    if TEST_DB_PATH.exists():
        TEST_DB_PATH.unlink()
    with TestClient(app) as c:
        yield c
    engine.dispose()
    if TEST_DB_PATH.exists():
        try:
            TEST_DB_PATH.unlink()
        except OSError:
            pass


def test_health_reports_honest_unconfigured_search(client):
    r = client.get("/api/v1/health")
    assert r.status_code == 200
    body = r.json()
    assert body["databaseConnected"] is True
    assert body["databaseEngine"] == "sqlite"
    assert body["searchProviderConfigured"] is False
    assert body["pdfParserAvailable"] is True
    assert "SEARCH_API_KEY" in body["setupHint"]


def test_pdf_instruction_extraction_preview_and_attach(client):
    pdf_bytes = _make_minimal_pdf(
        "NBRIC Assignment: Build 120 Psychologists and Sleep Specialists in Mumbai and Bengaluru with Email, Contact Number, WhatsApp and LinkedIn URL."
    )
    r = client.post(
        "/api/v1/documents/extract-preview",
        files={"file": ("nbric_brief.pdf", pdf_bytes, "application/pdf")},
    )
    assert r.status_code == 200
    parsed = r.json()
    assert parsed["hasReadableText"] is True
    assert "Psychologists" in parsed["suggestedCategories"]
    assert "Sleep Specialists" in parsed["suggestedCategories"]
    city_names = [c["city"] for c in parsed["suggestedLocations"]]
    assert "Mumbai" in city_names and "Bengaluru" in city_names
    assert parsed["targetHint"] == 120
    field_keys = [f["key"] for f in parsed["suggestedFields"]]
    assert "email" in field_keys and "whatsapp_available" in field_keys and "linkedin_url" in field_keys


def test_project_crud_and_record_persistence_with_verification_rules(client):
    # Create project
    p_resp = client.post(
        "/api/v1/projects",
        json={
            "name": "Test Healthcare Project",
            "client": "NBRIC Test",
            "sector": "Healthcare",
            "targetTotalRecords": 20,
            "categories": [{"id": "c1", "name": "Psychologists", "targetCount": 20}],
            "locations": [{"id": "l1", "city": "Mumbai", "state": "Maharashtra", "priority": 1, "targetCount": 20}],
            "fields": [
                {"key": "full_name", "label": "Full Name", "type": "text", "required": True, "verificationRequired": True},
                {"key": "organisation", "label": "Clinic / Hospital / Organisation", "type": "text", "required": True, "verificationRequired": True},
                {"key": "city", "label": "City", "type": "select", "required": True, "verificationRequired": True, "options": ["Mumbai"]},
                {"key": "contact_number", "label": "Contact Number", "type": "phone", "required": False, "verificationRequired": True},
                {"key": "whatsapp_available", "label": "WhatsApp Availability", "type": "whatsapp_tri_state", "required": False, "verificationRequired": True},
                {"key": "source_link", "label": "Source Link", "type": "url", "required": True, "verificationRequired": True},
            ],
        },
    )
    assert p_resp.status_code == 201
    proj_id = p_resp.json()["id"]

    # Create real record (even if caller passes VERIFIED, POST must store NEEDS_REVIEW)
    r1 = client.post(
        f"/api/v1/projects/{proj_id}/records",
        json={
            "isDemo": False,
            "fields": {
                "full_name": {"value": "Dr. Asha Verma", "sourceUrl": "https://clinic-test.example/asha", "supportingEvidence": "Clinic bio", "status": "VERIFIED"},
                "organisation": {"value": "Harbour Clinic", "sourceUrl": "https://clinic-test.example/asha"},
                "city": {"value": "Mumbai", "sourceUrl": "https://clinic-test.example/asha"},
                "contact_number": {"value": "+91 98000 00001", "sourceUrl": "https://clinic-test.example/asha"},
                "whatsapp_available": {"value": "Unknown"},
                "source_link": {"value": "https://clinic-test.example/asha", "sourceUrl": "https://clinic-test.example/asha"},
            },
        },
    )
    assert r1.status_code == 201
    rec1 = r1.json()
    assert rec1["fields"]["full_name"]["status"] == "NEEDS_REVIEW"
    assert rec1["fields"]["whatsapp_available"]["status"] == "NOT_FOUND"

    # Attempt VERIFIED without evidence -> 422
    bad_ver = client.patch(
        f"/api/v1/projects/{proj_id}/records/{rec1['id']}/fields/full_name",
        json={
            "value": "Dr. Asha Verma",
            "sourceUrl": "",
            "supportingEvidence": "short",
            "status": "VERIFIED",
            "sourceConfirmedByReviewer": False,
        },
    )
    assert bad_ver.status_code == 422

    # Attempt WhatsApp inferred from phone -> 422
    bad_wa = client.patch(
        f"/api/v1/projects/{proj_id}/records/{rec1['id']}/fields/whatsapp_available",
        json={
            "value": "Yes",
            "sourceUrl": "https://clinic-test.example/asha",
            "supportingEvidence": "Inferred from phone number listed on website",
            "status": "VERIFIED",
            "sourceConfirmedByReviewer": True,
        },
    )
    assert bad_wa.status_code == 422

    # Valid verification succeeds and persists
    good_ver = client.patch(
        f"/api/v1/projects/{proj_id}/records/{rec1['id']}/fields/full_name",
        json={
            "value": "Dr. Asha Verma",
            "sourceUrl": "https://clinic-test.example/asha",
            "supportingEvidence": "Official clinic page lists 'Dr. Asha Verma, Clinical Psychologist'.",
            "status": "VERIFIED",
            "sourceConfirmedByReviewer": True,
        },
    )
    assert good_ver.status_code == 200
    assert good_ver.json()["fields"]["full_name"]["status"] == "VERIFIED"

    # Create duplicate record + verify detection (not auto-merged!)
    r2 = client.post(
        f"/api/v1/projects/{proj_id}/records",
        json={
            "isDemo": False,
            "fields": {
                "full_name": {"value": "Dr Asha Verma"},
                "organisation": {"value": "Harbour Clinic"},
                "city": {"value": "Mumbai"},
            },
        },
    )
    assert r2.status_code == 201
    dups = client.get(f"/api/v1/projects/{proj_id}/duplicates").json()
    assert len(dups) >= 1
    assert dups[0]["confidence"] >= 70

    # Add a demo record and verify Excel export EXCLUDES demo records by default!
    client.post(f"/api/v1/projects/{proj_id}/seed-demo")
    xlsx_resp = client.get(f"/api/v1/projects/{proj_id}/export/xlsx?exclude_demo=true&include_evidence=true")
    assert xlsx_resp.status_code == 200
    wb = openpyxl.load_workbook(io.BytesIO(xlsx_resp.content))
    assert "Professionals Database" in wb.sheetnames
    assert "Evidence" in wb.sheetnames
    ws = wb["Professionals Database"]
    assert ws.freeze_panes == "A2"
    assert ws.auto_filter.ref is not None
    # Only the 2 real records should appear (row 1 = headers, rows 2-3 = real, 0 demo rows)
    assert ws.max_row == 3
    headers = [ws.cell(1, c).value for c in range(1, ws.max_column + 1)]
    assert headers[0] == "Full Name"
    assert headers[1] == "Clinic / Hospital / Organisation"

    # Job creation without search key MUST return CONFIG_REQUIRED (never fakes live search!)
    j_resp = client.post(
        f"/api/v1/projects/{proj_id}/jobs",
        json={"categories": ["Psychologists"], "cities": ["Mumbai"], "targetCount": 5, "batchSize": 2, "autoStart": True},
    )
    assert j_resp.status_code == 201
    job = j_resp.json()
    assert job["status"] == "CONFIG_REQUIRED"
    assert job["recordsDiscovered"] == 0 or "SEARCH_API_KEY" in (job["errorMessage"] or "")


def test_deterministic_extractor_never_infers_whatsapp_or_invents_email():
    settings = load_settings()
    sr = SearchResult(
        title="Dr. Sneha Patel - MindCare Clinic Mumbai",
        url="https://mindcare.example/dr-sneha",
        snippet="Dr. Sneha Patel is a psychologist in Mumbai.",
        provider="tavily",
    )
    page = FetchedPage(
        url=sr.url,
        title=sr.title,
        text="Dr. Sneha Patel practices in Mumbai, Maharashtra. Call +91 98200 12345 for appointments.",
        emails=[],
        phones=["+91 98200 12345"],
        whatsapp_links=[],
        linkedin_links=[],
    )
    field_defs = [
        {"key": "full_name", "label": "Full Name", "type": "text"},
        {"key": "email", "label": "Professional Email", "type": "email"},
        {"key": "contact_number", "label": "Contact Number", "type": "phone"},
        {"key": "whatsapp_available", "label": "WhatsApp Availability", "type": "whatsapp_tri_state"},
        {"key": "linkedin_url", "label": "LinkedIn URL", "type": "url"},
    ]
    extracted = extract_structured_record(
        search_result=sr,
        page=page,
        category="Psychologists",
        city="Mumbai",
        state="Maharashtra",
        field_defs=field_defs,
        settings=settings,
    )
    assert extracted["full_name"]["value"] == "Dr. Sneha Patel"
    assert extracted["full_name"]["status"] == "NEEDS_REVIEW"
    assert extracted["email"]["value"] == ""
    assert extracted["email"]["status"] == "NOT_FOUND"
    assert extracted["contact_number"]["value"] == "+91 98200 12345"
    # Critical non-inference assertion: phone exists, WhatsApp MUST remain Unknown / NOT_FOUND
    assert extracted["whatsapp_available"]["value"] == "Unknown"
    assert extracted["whatsapp_available"]["status"] == "NOT_FOUND"
    assert extracted["linkedin_url"]["value"] == ""
    assert extracted["linkedin_url"]["status"] == "NOT_FOUND"


def test_env_loading_from_path_regardless_of_cwd_and_provider_fallbacks(tmp_path, monkeypatch):
    env_file = tmp_path / ".env"
    env_file.write_text(
        "\n".join(
            [
                "SEARCH_PROVIDER=tavily",
                "SEARCH_API_KEY=",
                "TAVILY_API_KEY=tvly-test-key-value",
                "LLM_PROVIDER=openai",
                "LLM_API_KEY=",
                "GEMINI_API_KEY=AIza-test-gemini-key",
            ]
        ),
        encoding="utf-8",
    )
    monkeypatch.setenv("RESEARCHPILOT_ENV_FILE", str(env_file))
    # Simulate an empty shell env variable that must NOT override backend/.env
    monkeypatch.setenv("SEARCH_API_KEY", "")
    monkeypatch.setenv("LLM_API_KEY", "")
    # Change CWD to tmp_path/sub so loading cannot rely on CWD
    sub = tmp_path / "other_cwd"
    sub.mkdir()
    monkeypatch.chdir(sub)

    s = load_settings()
    assert s.env_file_found is True
    assert s.search_provider == "tavily"
    assert s.search_api_key == "tvly-test-key-value"
    assert s.llm_provider == "gemini"
    assert s.llm_api_key == "AIza-test-gemini-key"
    assert s.llm_model == "gemini-2.5-flash"


def test_person_name_validation_rejects_directories_listicles_and_hospitals():
    invalid_examples = [
        "Top 10 Psychologist in Andheri East, Mumbai, Psychologist in Andheri East, Mumba",
        "Psychologists in Delhi NCR & Therapists",
        "Dietician in Mumbai",
        "Cloudnine Hospital",
        "Sleep Specialist in Mumbai",
        "Sleep Specialist in Delhi",
        "Dr. Monika Sharma’s Clinic",
        "Best Sleep Medicine Specialists in Guwahati",
        "25+ Years of Experience",
        "Psychologists",
        "General Questions",
        "Our Success Stories",
        "Happy Patients",
        "Dr. Hardik Desai Joint",
        "Dr. Maimoona Ahmed Gynecologist",
    ]
    for sample in invalid_examples:
        ok, _, _ = validate_person_name(
            sample,
            allowed_categories=["Psychologists", "Sleep Specialists", "Nutritionists / Dietitians"],
        )
        assert not ok, f"Expected rejection for non-person title: {sample}"

    valid_examples = [
        "Kshipra Pathrikar",
        "Ms. Monika Sharma",
        "Dr Prabhojit Mohanty",
        "Dr. Anjalika Atrey",
        "Dr. K. P. Singh",
        "Dr. Suresh G",
        "Dr. Richa Mehta",
    ]
    for sample in valid_examples:
        ok, cleaned, reason = validate_person_name(sample)
        assert ok, f"Expected valid person name '{sample}', got error: {reason}"
        assert cleaned


def test_extractor_rejects_seo_title_and_uses_h1_or_schema_person():
    settings = load_settings()
    sr = SearchResult(
        title="Top 10 Psychologist in Andheri East, Mumbai | 365Doctor",
        url="https://directory.example/mumbai/psychologist",
        snippet="Find best psychologists in Mumbai.",
        provider="tavily",
    )
    directory_page = FetchedPage(
        url=sr.url,
        title="Top 10 Psychologist in Andheri East, Mumbai | 365Doctor",
        h1_headings=["Top 10 Psychologist in Andheri East, Mumbai"],
        h2_headings=["General Questions", "Our Success Stories", "Happy Patients"],
        text="Find best psychologists in Andheri East, Mumbai. Book appointment today.",
    )
    field_defs = [
        {"key": "full_name", "label": "Full Name", "type": "text"},
        {"key": "professional_category", "label": "Professional Category", "type": "select"},
        {"key": "city", "label": "City", "type": "select"},
        {"key": "source_link", "label": "Source Link", "type": "url"},
    ]
    ext_dir = extract_structured_record(
        search_result=sr,
        page=directory_page,
        category="Psychologists",
        city="Mumbai",
        state="Maharashtra",
        field_defs=field_defs,
        settings=settings,
        allowed_categories=["Psychologists", "Psychiatrists"],
    )
    assert ext_dir["full_name"]["value"] == ""
    assert ext_dir["full_name"]["status"] == "NOT_FOUND"
    ok_dir, _ = validate_extracted_record(
        fields=ext_dir,
        field_defs=field_defs,
        allowed_categories=["Psychologists", "Psychiatrists"],
        target_city="Mumbai",
    )
    assert not ok_dir

    # Individual profile page with H1 doctor name and Schema.org Physician MUST succeed
    profile_page = FetchedPage(
        url="https://clinic.example/dr-richa-mehta",
        title="Sleep Specialist in Delhi | Neurology Sleep Centre",
        h1_headings=["Dr. Richa Mehta"],
        text="Dr. Richa Mehta is a Sleep Specialist at Neurology Sleep Centre in Delhi.",
        json_ld=[{"@type": "Physician", "name": "Dr. Richa Mehta", "medicalSpecialty": "Sleep Medicine"}],
    )
    ext_prof = extract_structured_record(
        search_result=SearchResult(
            title="Sleep Specialist in Delhi",
            url=profile_page.url,
            snippet="Sleep Specialist in Delhi",
            provider="tavily",
        ),
        page=profile_page,
        category="Sleep Specialists",
        city="Delhi NCR",
        state="Delhi",
        field_defs=field_defs + [{"key": "speciality", "label": "Speciality", "type": "text"}],
        settings=settings,
        allowed_categories=["Sleep Specialists"],
    )
    assert ext_prof["full_name"]["value"] == "Dr. Richa Mehta"
    assert ext_prof["full_name"]["status"] == "NEEDS_REVIEW"
    assert normalize_category_to_assignment("Physiotherapist", ["Physiotherapists"]) == "Physiotherapists"


def test_audit_endpoint_and_manual_non_person_rejection(client):
    p_resp = client.post(
        "/api/v1/projects",
        json={
            "name": "Audit Test Project",
            "categories": [
                {"id": "c1", "name": "Psychologists"},
                {"id": "c2", "name": "Physiotherapists"},
            ],
            "locations": [{"id": "l1", "city": "Mumbai", "state": "Maharashtra", "priority": 1, "targetCount": 10}],
            "fields": [
                {"key": "full_name", "label": "Full Name", "type": "text", "required": True, "verificationRequired": True},
                {"key": "professional_category", "label": "Professional Category", "type": "select", "required": True, "verificationRequired": True},
                {"key": "city", "label": "City", "type": "select", "required": True, "verificationRequired": True},
                {"key": "source_link", "label": "Source Link", "type": "url", "required": True, "verificationRequired": True},
            ],
        },
    )
    assert p_resp.status_code == 201
    proj_id = p_resp.json()["id"]

    # Manual POST with non-person title must be rejected with 422
    bad_post = client.post(
        f"/api/v1/projects/{proj_id}/records",
        json={
            "isDemo": False,
            "fields": {
                "full_name": {"value": "Top 10 Psychologists in Mumbai"},
                "professional_category": {"value": "Psychologists"},
                "city": {"value": "Mumbai"},
                "source_link": {"value": "https://example.org/top-10"},
            },
        },
    )
    assert bad_post.status_code == 422

    # Valid manual record with singular category normalizes to assignment category
    good_post = client.post(
        f"/api/v1/projects/{proj_id}/records",
        json={
            "isDemo": False,
            "fields": {
                "full_name": {"value": "Dr. Kavita Rao", "sourceUrl": "https://clinic.example/kavita"},
                "professional_category": {"value": "Physiotherapist", "sourceUrl": "https://clinic.example/kavita"},
                "city": {"value": "Mumbai", "sourceUrl": "https://clinic.example/kavita"},
                "source_link": {"value": "https://clinic.example/kavita", "sourceUrl": "https://clinic.example/kavita"},
            },
        },
    )
    assert good_post.status_code == 201
    assert good_post.json()["fields"]["professional_category"]["value"] == "Physiotherapists"

    # Run audit endpoint (reresearch=false) -> preserves valid record
    audit_resp = client.post(f"/api/v1/projects/{proj_id}/records/audit-and-reresearch?reresearch=false")
    assert audit_resp.status_code == 200
    assert audit_resp.json()["preserved"] == 1
    assert audit_resp.json()["markedNotFound"] == 0


def test_cors_allows_production_vercel_origin(client):
    resp = client.options(
        "/api/v1/health",
        headers={
            "Origin": "https://intern-three-xi.vercel.app",
            "Access-Control-Request-Method": "GET",
        },
    )
    assert resp.status_code == 200
    assert resp.headers.get("access-control-allow-origin") == "https://intern-three-xi.vercel.app"

