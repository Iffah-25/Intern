from __future__ import annotations

import logging
import re
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from typing import Any

from fastapi import Depends, FastAPI, File, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from sqlalchemy.orm import Session

from .config import get_startup_diagnostics, load_settings, search_is_configured
from .db import SessionLocal, get_db, init_db
from .models import (
    ActivityEvent,
    FieldAuditHistory,
    JobTask,
    ProjectDocument,
    RecordField,
    ResearchJob,
    ResearchProject,
    ResearchRecord,
    new_id,
)
from .schemas import (
    DuplicateDismissRequest,
    DuplicateMergeRequest,
    FieldVerificationUpdate,
    JobCreateRequest,
    ProjectCreate,
    ProjectUpdate,
    RecordCreate,
    RecordUpdate,
)
from .services.duplicates import detect_project_duplicates
from .services.excel_export import build_csv_export, build_excel_workbook
from .services.job_runner import (
    create_job_with_tasks,
    request_cancel,
    request_pause,
    start_or_resume_job,
)
from .services.name_validation import normalize_category_to_assignment, validate_person_name
from .services.pdf_parser import parse_assignment_pdf
from .services.record_auditor import audit_and_reresearch_project
from .services.verification import (
    compute_record_aggregate_status,
    field_dict_from_model,
    normalize_status,
    validate_verification_transition,
)

NBRIC_DEFAULT_CATEGORIES = [
    {"id": "cat_psychologists", "name": "Psychologists", "description": "Clinical, counselling, and neuropsychologists", "targetCount": 80},
    {"id": "cat_psychiatrists", "name": "Psychiatrists", "description": "Licensed medical psychiatrists", "targetCount": 80},
    {"id": "cat_physiotherapists", "name": "Physiotherapists", "description": "Orthopaedic, sports, and neuro physiotherapists", "targetCount": 80},
    {"id": "cat_nutritionists", "name": "Nutritionists / Dietitians", "description": "Clinical dietitians and nutrition specialists", "targetCount": 80},
    {"id": "cat_sleep", "name": "Sleep Specialists", "description": "Somnologists and sleep medicine clinics", "targetCount": 80},
]

NBRIC_DEFAULT_LOCATIONS = [
    {"id": "loc_mum", "city": "Mumbai", "state": "Maharashtra", "priority": 1, "targetCount": 65},
    {"id": "loc_del", "city": "Delhi NCR", "state": "Delhi / Haryana / UP", "priority": 2, "targetCount": 65},
    {"id": "loc_blr", "city": "Bengaluru", "state": "Karnataka", "priority": 3, "targetCount": 60},
    {"id": "loc_hyd", "city": "Hyderabad", "state": "Telangana", "priority": 4, "targetCount": 50},
    {"id": "loc_chn", "city": "Chennai", "state": "Tamil Nadu", "priority": 5, "targetCount": 45},
    {"id": "loc_pun", "city": "Pune", "state": "Maharashtra", "priority": 6, "targetCount": 45},
    {"id": "loc_kol", "city": "Kolkata", "state": "West Bengal", "priority": 7, "targetCount": 35},
    {"id": "loc_amd", "city": "Ahmedabad", "state": "Gujarat", "priority": 8, "targetCount": 35},
]

NBRIC_DEFAULT_FIELDS = [
    {"key": "full_name", "label": "Full Name", "type": "text", "required": True, "verificationRequired": True, "width": 220},
    {"key": "professional_category", "label": "Professional Category", "type": "select", "required": True, "verificationRequired": True, "options": [c["name"] for c in NBRIC_DEFAULT_CATEGORIES], "width": 190},
    {"key": "speciality", "label": "Speciality", "type": "text", "required": True, "verificationRequired": True, "width": 220},
    {"key": "organisation", "label": "Clinic / Hospital / Organisation", "type": "text", "required": True, "verificationRequired": True, "width": 240},
    {"key": "city", "label": "City", "type": "select", "required": True, "verificationRequired": True, "options": [l["city"] for l in NBRIC_DEFAULT_LOCATIONS], "width": 135},
    {"key": "state", "label": "State", "type": "text", "required": True, "verificationRequired": True, "width": 150},
    {"key": "email", "label": "Professional Email", "type": "email", "required": False, "verificationRequired": True, "width": 230},
    {"key": "contact_number", "label": "Contact Number", "type": "phone", "required": False, "verificationRequired": True, "width": 175},
    {"key": "whatsapp_available", "label": "WhatsApp Availability", "type": "whatsapp_tri_state", "required": False, "verificationRequired": True, "options": ["Unknown", "Yes", "No", "Not Found"], "nonInferrableNote": "Never infer WhatsApp availability from the existence of a phone number.", "width": 165},
    {"key": "linkedin_url", "label": "LinkedIn URL", "type": "url", "required": False, "verificationRequired": True, "width": 220},
    {"key": "source_link", "label": "Source Link", "type": "url", "required": True, "verificationRequired": True, "width": 240},
]


def _bootstrap_empty_template_project() -> None:
    """Seeds ONE clean, empty NBRIC project configuration (0 records!) on first boot."""
    db = SessionLocal()
    try:
        if db.query(ResearchProject).count() == 0:
            proj = ResearchProject(
                id="proj_nbric_main",
                name="NBRIC Healthcare & Wellbeing Professionals Database",
                client="NBRIC",
                sector="Healthcare & Wellbeing",
                description="Initial configurable project template. 0 records loaded by default — run real web discovery (with search API key) or add verified records manually.",
                status="Active",
                is_demo_workspace=False,
                template_id="nbric-healthcare",
                target_total_records=400,
                categories=NBRIC_DEFAULT_CATEGORIES,
                locations=NBRIC_DEFAULT_LOCATIONS,
                fields=NBRIC_DEFAULT_FIELDS,
            )
            db.add(proj)
            db.add(
                ActivityEvent(
                    project_id=proj.id,
                    type="project_created",
                    title="Initialized NBRIC Healthcare workspace (0 records)",
                    detail="Persistent database ready. Configure SEARCH_API_KEY in backend/.env for real web discovery.",
                    actor="System",
                    is_demo=False,
                )
            )
            db.commit()
    finally:
        db.close()


logger = logging.getLogger("researchpilot")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    _bootstrap_empty_template_project()
    diag = get_startup_diagnostics(load_settings())
    logger.warning(
        "ResearchPilot startup config | env_file=%s (found=%s) | db=%s | search_provider=%s (credentials_detected=%s) | llm_provider=%s model=%s (credentials_detected=%s)",
        diag["envFileName"],
        diag["envFileFound"],
        diag["databaseEngine"],
        diag["searchProvider"],
        diag["searchCredentialsDetected"],
        diag["llmProvider"],
        diag["llmModel"],
        diag["llmCredentialsDetected"],
    )
    yield


settings = load_settings()
app = FastAPI(title="ResearchPilot API", version="0.2.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_origin_regex=r"https://intern-[a-z0-9-]+\.vercel\.app",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _serialize_project(p: ResearchProject) -> dict[str, Any]:
    return {
        "id": p.id,
        "name": p.name,
        "client": p.client,
        "sector": p.sector,
        "description": p.description,
        "status": p.status,
        "isDemoWorkspace": bool(p.is_demo_workspace),
        "templateId": p.template_id,
        "targetTotalRecords": p.target_total_records,
        "categories": p.categories or [],
        "locations": p.locations or [],
        "fields": p.fields or [],
        "documents": [
            {
                "id": d.id,
                "fileName": d.file_name,
                "fileSizeBytes": d.file_size_bytes,
                "mimeType": d.mime_type,
                "uploadedAt": d.uploaded_at.isoformat() if d.uploaded_at else "",
                "pageCountEstimate": d.page_count,
                "parsingStatus": d.parsing_status,
                "notes": d.notes,
                "parsedSummary": d.parsed_summary,
            }
            for d in (p.documents or [])
        ],
        "createdAt": p.created_at.isoformat() if p.created_at else "",
        "updatedAt": p.updated_at.isoformat() if p.updated_at else "",
    }


def _serialize_record(r: ResearchRecord) -> dict[str, Any]:
    return {
        "id": r.id,
        "projectId": r.project_id,
        "isDemo": bool(r.is_demo),
        "displayCode": r.display_code,
        "tags": r.tags or [],
        "notes": r.notes or "",
        "duplicateDismissedWith": r.duplicate_dismissed_with or [],
        "fields": {rf.field_key: field_dict_from_model(rf) for rf in (r.field_rows or [])},
        "createdAt": r.created_at.isoformat() if r.created_at else "",
        "updatedAt": r.updated_at.isoformat() if r.updated_at else "",
    }


def _serialize_job(j: ResearchJob, include_tasks: bool = False) -> dict[str, Any]:
    total = max(1, j.total_tasks)
    done = j.completed_tasks + j.failed_tasks
    progress_pct = 0 if j.total_tasks == 0 else min(100, round((done / total) * 100))
    payload = {
        "id": j.id,
        "projectId": j.project_id,
        "title": j.title,
        "status": j.status,
        "categories": j.categories or [],
        "cities": j.cities or [],
        "targetCount": j.target_count,
        "batchSize": j.batch_size,
        "searchProvider": j.search_provider,
        "llmEnabled": bool(j.llm_enabled),
        "totalTasks": j.total_tasks,
        "completedTasks": j.completed_tasks,
        "failedTasks": j.failed_tasks,
        "progressPercent": progress_pct,
        "recordsDiscovered": j.records_discovered,
        "recordsVerified": j.records_verified,
        "recordsNeedsReview": j.records_needs_review,
        "duplicateWarnings": j.duplicate_warnings,
        "errorMessage": j.error_message,
        "taskLog": j.task_log or [],
        "createdAt": j.created_at.isoformat() if j.created_at else "",
        "startedAt": j.started_at.isoformat() if j.started_at else None,
        "completedAt": j.completed_at.isoformat() if j.completed_at else None,
        "updatedAt": j.updated_at.isoformat() if j.updated_at else "",
    }
    if include_tasks:
        payload["tasks"] = [
            {
                "id": t.id,
                "category": t.category,
                "city": t.city,
                "state": t.state,
                "query": t.query,
                "status": t.status,
                "attempts": t.attempts,
                "urlsFound": t.urls_found,
                "recordsCreated": t.records_created,
                "errorMessage": t.error_message,
            }
            for t in (j.tasks or [])
        ]
    return payload


@app.get("/api/v1/health")
def health():
    s = load_settings()
    diag = get_startup_diagnostics(s)
    return {
        "status": "connected",
        "service": "researchpilot-fastapi",
        "version": "0.2.0",
        "databaseConnected": True,
        "databaseEngine": diag["databaseEngine"],
        "envFileFound": diag["envFileFound"],
        "searchProvider": s.search_provider,
        "searchProviderConfigured": search_is_configured(s),
        "llmProvider": s.llm_provider,
        "llmProviderConfigured": bool(s.llm_api_key),
        "llmModel": s.llm_model if s.llm_api_key else None,
        "pdfParserAvailable": True,
        "checkedAt": datetime.now(timezone.utc).isoformat(),
        "setupHint": None
        if search_is_configured(s)
        else "Set SEARCH_PROVIDER (tavily | serpapi | brave | google_cse) and SEARCH_API_KEY in backend/.env and restart FastAPI.",
    }


@app.get("/api/v1/projects")
def list_projects(db: Session = Depends(get_db)):
    rows = db.query(ResearchProject).order_by(ResearchProject.created_at.desc()).all()
    return [_serialize_project(p) for p in rows]


@app.post("/api/v1/projects", status_code=201)
def create_project(payload: ProjectCreate, db: Session = Depends(get_db)):
    proj = ResearchProject(
        id=new_id("proj"),
        name=payload.name.strip(),
        client=payload.client.strip() or "Internal",
        sector=payload.sector.strip() or "General Market Research",
        description=payload.description.strip(),
        status=payload.status,
        is_demo_workspace=payload.isDemoWorkspace,
        template_id=payload.templateId,
        target_total_records=payload.targetTotalRecords,
        categories=[c.model_dump() for c in payload.categories],
        locations=[l.model_dump() for l in payload.locations],
        fields=[f.model_dump() for f in payload.fields],
    )
    db.add(proj)
    db.add(
        ActivityEvent(
            project_id=proj.id,
            type="project_created",
            title=f"Project created: {proj.name}",
            detail=f"{len(proj.categories)} categories · {len(proj.locations)} cities · {len(proj.fields)} fields",
            actor="Analyst",
            is_demo=proj.is_demo_workspace,
        )
    )
    db.commit()
    db.refresh(proj)
    return _serialize_project(proj)


@app.get("/api/v1/projects/{project_id}")
def get_project(project_id: str, db: Session = Depends(get_db)):
    proj = db.query(ResearchProject).filter(ResearchProject.id == project_id).first()
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found")
    return _serialize_project(proj)


@app.patch("/api/v1/projects/{project_id}")
def update_project(project_id: str, payload: ProjectUpdate, db: Session = Depends(get_db)):
    proj = db.query(ResearchProject).filter(ResearchProject.id == project_id).first()
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found")
    if payload.name is not None:
        proj.name = payload.name.strip()
    if payload.client is not None:
        proj.client = payload.client.strip()
    if payload.sector is not None:
        proj.sector = payload.sector.strip()
    if payload.description is not None:
        proj.description = payload.description.strip()
    if payload.status is not None:
        proj.status = payload.status
    if payload.targetTotalRecords is not None:
        proj.target_total_records = payload.targetTotalRecords
    if payload.categories is not None:
        proj.categories = [c.model_dump() for c in payload.categories]
    if payload.locations is not None:
        proj.locations = [l.model_dump() for l in payload.locations]
    if payload.fields is not None:
        proj.fields = [f.model_dump() for f in payload.fields]
    db.commit()
    db.refresh(proj)
    return _serialize_project(proj)


@app.delete("/api/v1/projects/{project_id}")
def delete_project(project_id: str, db: Session = Depends(get_db)):
    proj = db.query(ResearchProject).filter(ResearchProject.id == project_id).first()
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found")
    db.delete(proj)
    db.commit()
    return {"deleted": True, "id": project_id}


@app.post("/api/v1/documents/extract-preview")
async def extract_pdf_preview(file: UploadFile = File(...)):
    if not file.filename or not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Only .pdf files are supported.")
    data = await file.read()
    if len(data) == 0:
        raise HTTPException(status_code=400, detail="Uploaded PDF file is empty.")
    if len(data) > 25 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Maximum PDF size is 25 MB.")
    try:
        parsed = parse_assignment_pdf(data, file.filename)
        parsed.pop("extractedText", None)
        return parsed
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"Failed to parse PDF: {exc}")


@app.post("/api/v1/projects/{project_id}/documents/parse")
async def parse_and_attach_pdf(project_id: str, file: UploadFile = File(...), db: Session = Depends(get_db)):
    proj = db.query(ResearchProject).filter(ResearchProject.id == project_id).first()
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found")
    if not file.filename or not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Only .pdf files are supported.")
    data = await file.read()
    if len(data) == 0 or len(data) > 25 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="PDF must be non-empty and under 25 MB.")

    try:
        parsed = parse_assignment_pdf(data, file.filename)
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"Failed to parse PDF: {exc}")

    extracted_text = parsed.pop("extractedText", "")
    doc = ProjectDocument(
        id=new_id("doc"),
        project_id=proj.id,
        file_name=file.filename,
        file_size_bytes=len(data),
        mime_type=file.content_type or "application/pdf",
        page_count=parsed["pageCount"],
        parsing_status="Parsed" if parsed["hasReadableText"] else "No Selectable Text (Scanned PDF)",
        extracted_text=extracted_text,
        parsed_summary=parsed,
        notes=f"Extracted {len(parsed['suggestedCategories'])} categories, {len(parsed['suggestedLocations'])} cities, {len(parsed['suggestedFields'])} fields across {parsed['pageCount']} page(s).",
    )
    db.add(doc)
    db.add(
        ActivityEvent(
            project_id=proj.id,
            type="document_attached",
            title=f"Parsed assignment PDF: {file.filename}",
            detail=doc.notes,
            actor="PDF Parser",
            is_demo=False,
        )
    )
    db.commit()
    db.refresh(doc)
    return {
        "document": {
            "id": doc.id,
            "fileName": doc.file_name,
            "fileSizeBytes": doc.file_size_bytes,
            "mimeType": doc.mime_type,
            "uploadedAt": doc.uploaded_at.isoformat() if doc.uploaded_at else "",
            "pageCountEstimate": doc.page_count,
            "parsingStatus": doc.parsing_status,
            "notes": doc.notes,
        },
        "extraction": parsed,
    }


@app.get("/api/v1/projects/{project_id}/records")
def list_records(
    project_id: str,
    q: str = Query(default=""),
    category: str = Query(default=""),
    city: str = Query(default=""),
    status: str = Query(default=""),
    include_demo: bool = Query(default=True),
    db: Session = Depends(get_db),
):
    proj = db.query(ResearchProject).filter(ResearchProject.id == project_id).first()
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found")

    query = db.query(ResearchRecord).filter(ResearchRecord.project_id == project_id)
    if not include_demo:
        query = query.filter(ResearchRecord.is_demo.is_(False))
    rows = query.order_by(ResearchRecord.created_at.desc()).all()

    out = []
    q_low = q.strip().lower()
    for r in rows:
        ser = _serialize_record(r)
        if category and category != "All":
            cat_val = str((ser["fields"].get("professional_category") or {}).get("value") or "")
            if cat_val.lower() != category.lower():
                continue
        if city and city != "All":
            city_val = str((ser["fields"].get("city") or {}).get("value") or "")
            if city_val.lower() != city.lower():
                continue
        if status and status != "All":
            primary_key = proj.fields[0]["key"] if proj.fields else "full_name"
            primary_entry = ser["fields"].get(primary_key) or {}
            missing_primary = (
                not str(primary_entry.get("value") or "").strip()
                or primary_entry.get("status") == "NOT_FOUND"
            )
            agg = compute_record_aggregate_status(
                [f["status"] for f in ser["fields"].values()],
                primary_identity_missing=missing_primary,
            )
            if agg != normalize_status(status):
                continue
        if q_low:
            hay = " ".join([ser["displayCode"], ser["notes"], *[str(f.get("value") or "") for f in ser["fields"].values()]]).lower()
            if q_low not in hay:
                continue
        out.append(ser)
    return out


@app.post("/api/v1/projects/{project_id}/records", status_code=201)
def create_record(project_id: str, payload: RecordCreate, db: Session = Depends(get_db)):
    proj = db.query(ResearchProject).filter(ResearchProject.id == project_id).first()
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found")

    allowed_categories = [c["name"] for c in (proj.categories or []) if c.get("name")]
    if not payload.isDemo and "full_name" in {f["key"] for f in (proj.fields or [])}:
        raw_fn = (payload.fields.get("full_name").value if payload.fields.get("full_name") else "").strip()
        if raw_fn:
            raw_spec = (payload.fields.get("speciality").value if payload.fields.get("speciality") else "").strip()
            raw_org = (payload.fields.get("organisation").value if payload.fields.get("organisation") else "").strip()
            ok_fn, _, reason = validate_person_name(
                raw_fn,
                speciality=raw_spec,
                organisation=raw_org,
                allowed_categories=allowed_categories,
            )
            if not ok_fn:
                raise HTTPException(
                    status_code=422,
                    detail={"message": f"Full Name must be an individual professional ({reason}).", "errors": [reason]},
                )

    seq = db.query(ResearchRecord).filter(ResearchRecord.project_id == project_id).count() + 1
    code = payload.displayCode or (f"DEMO-{seq:03d}" if payload.isDemo else f"RP-{seq:03d}")
    while db.query(ResearchRecord).filter(ResearchRecord.project_id == project_id, ResearchRecord.display_code == code).first():
        seq += 1
        code = f"DEMO-{seq:03d}" if payload.isDemo else f"RP-{seq:03d}"

    rec = ResearchRecord(
        id=new_id("rec"),
        project_id=project_id,
        display_code=code,
        is_demo=payload.isDemo,
        tags=payload.tags,
        notes=payload.notes,
    )
    db.add(rec)
    db.flush()

    now = datetime.now(timezone.utc)
    for f_def in (proj.fields or []):
        key = f_def["key"]
        inp = payload.fields.get(key)
        val = (inp.value if inp else "").strip()
        if key == "professional_category" and val and allowed_categories and val not in allowed_categories:
            mapped_cat = normalize_category_to_assignment(val, allowed_categories)
            if mapped_cat:
                val = mapped_cat
        # Never auto-verify manual creation via POST; require explicit PATCH with evidence confirmation.
        status = "NOT_FOUND" if (not val or val.lower() == "unknown") else "NEEDS_REVIEW"
        if inp and inp.status == "CONFLICTING_EVIDENCE":
            status = "CONFLICTING_EVIDENCE"
        rf = RecordField(
            id=new_id("fld"),
            record_id=rec.id,
            field_key=key,
            value=val,
            source_url=(inp.sourceUrl if inp else "").strip(),
            supporting_evidence=(inp.supportingEvidence if inp else "").strip(),
            status=status,
            last_checked_at=now if val else None,
            is_demo_fixture=payload.isDemo or bool(inp.isDemoFixture if inp else False),
            is_ai_generated_only=bool(inp.isAiGeneratedOnly if inp else False),
            source_confirmed_by_reviewer=False,
        )
        db.add(rf)
        db.flush()
        db.add(
            FieldAuditHistory(
                record_field_id=rf.id,
                actor="Demo Loader" if payload.isDemo else "Analyst",
                action="demo_loaded" if payload.isDemo else "extracted",
                new_value=val or None,
                new_status=status,
                note="Initial record creation — never auto-marked VERIFIED.",
            )
        )

    db.add(
        ActivityEvent(
            project_id=project_id,
            type="record_added",
            title=f"Record created: {code}",
            detail="Synthetic demo fixture." if payload.isDemo else "Manual record entered as NEEDS_REVIEW / NOT_FOUND.",
            actor="Analyst",
            is_demo=payload.isDemo,
        )
    )
    db.commit()
    db.refresh(rec)
    return _serialize_record(rec)


@app.patch("/api/v1/projects/{project_id}/records/{record_id}")
def update_record(project_id: str, record_id: str, payload: RecordUpdate, db: Session = Depends(get_db)):
    rec = db.query(ResearchRecord).filter(ResearchRecord.id == record_id, ResearchRecord.project_id == project_id).first()
    if not rec:
        raise HTTPException(status_code=404, detail="Record not found")
    if payload.notes is not None:
        rec.notes = payload.notes
    if payload.tags is not None:
        rec.tags = payload.tags
    db.commit()
    db.refresh(rec)
    return _serialize_record(rec)


@app.delete("/api/v1/projects/{project_id}/records/{record_id}")
def delete_record(project_id: str, record_id: str, db: Session = Depends(get_db)):
    rec = db.query(ResearchRecord).filter(ResearchRecord.id == record_id, ResearchRecord.project_id == project_id).first()
    if not rec:
        raise HTTPException(status_code=404, detail="Record not found")
    code = rec.display_code
    db.delete(rec)
    db.add(
        ActivityEvent(
            project_id=project_id,
            type="record_updated",
            title=f"Record deleted: {code}",
            detail="Removed permanently from database.",
            actor="Analyst",
            is_demo=False,
        )
    )
    db.commit()
    return {"deleted": True, "id": record_id}


@app.patch("/api/v1/projects/{project_id}/records/{record_id}/fields/{field_key}")
def update_field_verification(
    project_id: str,
    record_id: str,
    field_key: str,
    payload: FieldVerificationUpdate,
    db: Session = Depends(get_db),
):
    proj = db.query(ResearchProject).filter(ResearchProject.id == project_id).first()
    rec = db.query(ResearchRecord).filter(ResearchRecord.id == record_id, ResearchRecord.project_id == project_id).first()
    if not proj or not rec:
        raise HTTPException(status_code=404, detail="Project or record not found")

    f_def = next((f for f in (proj.fields or []) if f["key"] == field_key), {"key": field_key, "type": "text"})
    rf = db.query(RecordField).filter(RecordField.record_id == record_id, RecordField.field_key == field_key).first()
    if not rf:
        rf = RecordField(id=new_id("fld"), record_id=record_id, field_key=field_key, is_demo_fixture=rec.is_demo)
        db.add(rf)
        db.flush()

    next_status = normalize_status(payload.status)
    ai_only_still = bool(rf.is_ai_generated_only and payload.sourceUrl.strip() == (rf.source_url or "").strip())
    ok, errors = validate_verification_transition(
        field_key=field_key,
        field_type=f_def.get("type", "text"),
        next_status=next_status,
        value=payload.value,
        source_url=payload.sourceUrl,
        supporting_evidence=payload.supportingEvidence,
        is_ai_generated_only=ai_only_still and next_status == "VERIFIED" and not payload.sourceConfirmedByReviewer,
        source_confirmed_by_reviewer=payload.sourceConfirmedByReviewer,
    )
    if not ok:
        raise HTTPException(status_code=422, detail={"errors": errors, "message": errors[0]})

    prev_val = rf.value
    prev_status = rf.status
    rf.value = payload.value.strip()
    rf.source_url = payload.sourceUrl.strip()
    rf.supporting_evidence = payload.supportingEvidence.strip()
    rf.status = next_status
    rf.source_confirmed_by_reviewer = payload.sourceConfirmedByReviewer
    rf.last_checked_at = datetime.now(timezone.utc)
    if next_status == "VERIFIED":
        rf.is_ai_generated_only = False
        rf.conflicting_candidates = None

    db.add(
        FieldAuditHistory(
            record_field_id=rf.id,
            actor=payload.actor,
            action="status_changed" if prev_status != next_status else "edited",
            previous_value=prev_val,
            new_value=rf.value,
            previous_status=prev_status,
            new_status=next_status,
            note=payload.note,
        )
    )
    db.add(
        ActivityEvent(
            project_id=project_id,
            type="field_verified" if next_status == "VERIFIED" else ("conflict_flagged" if next_status == "CONFLICTING_EVIDENCE" else "record_updated"),
            title=f"{rec.display_code} · {f_def.get('label', field_key)} → {next_status}",
            detail=payload.note or (rf.value[:120] if rf.value else "Cleared"),
            actor=payload.actor,
            is_demo=rec.is_demo,
        )
    )
    rec.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(rec)
    return _serialize_record(rec)


@app.post("/api/v1/projects/{project_id}/records/audit-and-reresearch")
def audit_project_records(
    project_id: str,
    reresearch: bool = Query(default=True),
    db: Session = Depends(get_db),
):
    proj = db.query(ResearchProject).filter(ResearchProject.id == project_id).first()
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found")
    return audit_and_reresearch_project(db, proj, reresearch=reresearch)


@app.get("/api/v1/projects/{project_id}/duplicates")
def get_duplicates(project_id: str, db: Session = Depends(get_db)):
    proj = db.query(ResearchProject).filter(ResearchProject.id == project_id).first()
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found")
    rows = db.query(ResearchRecord).filter(ResearchRecord.project_id == project_id).all()
    return detect_project_duplicates([_serialize_record(r) for r in rows], list(proj.fields or []))


@app.post("/api/v1/projects/{project_id}/duplicates/merge")
def merge_duplicates(project_id: str, payload: DuplicateMergeRequest, db: Session = Depends(get_db)):
    proj = db.query(ResearchProject).filter(ResearchProject.id == project_id).first()
    keep = db.query(ResearchRecord).filter(ResearchRecord.id == payload.keepId, ResearchRecord.project_id == project_id).first()
    rem = db.query(ResearchRecord).filter(ResearchRecord.id == payload.removeId, ResearchRecord.project_id == project_id).first()
    if not proj or not keep or not rem:
        raise HTTPException(status_code=404, detail="Project or record not found")

    keep_map = {rf.field_key: rf for rf in keep.field_rows}
    rem_map = {rf.field_key: rf for rf in rem.field_rows}
    for f_def in (proj.fields or []):
        key = f_def["key"]
        choice = payload.selectedFieldSources.get(key, "A")
        if choice == "B" and key in rem_map:
            src = rem_map[key]
            dst = keep_map.get(key)
            if not dst:
                dst = RecordField(id=new_id("fld"), record_id=keep.id, field_key=key)
                db.add(dst)
            dst.value = src.value
            dst.source_url = src.source_url
            dst.supporting_evidence = src.supporting_evidence
            dst.status = src.status
            dst.last_checked_at = src.last_checked_at
            dst.source_confirmed_by_reviewer = src.source_confirmed_by_reviewer
            dst.is_ai_generated_only = src.is_ai_generated_only

    db.add(
        ActivityEvent(
            project_id=project_id,
            type="duplicate_merged",
            title=f"Merged {rem.display_code} into {keep.display_code}",
            detail="Reviewer manually resolved duplicate match.",
            actor="Reviewer",
            is_demo=bool(keep.is_demo or rem.is_demo),
        )
    )
    db.delete(rem)
    db.commit()
    db.refresh(keep)
    return _serialize_record(keep)


@app.post("/api/v1/projects/{project_id}/duplicates/dismiss")
def dismiss_duplicate(project_id: str, payload: DuplicateDismissRequest, db: Session = Depends(get_db)):
    a = db.query(ResearchRecord).filter(ResearchRecord.id == payload.recordAId, ResearchRecord.project_id == project_id).first()
    b = db.query(ResearchRecord).filter(ResearchRecord.id == payload.recordBId, ResearchRecord.project_id == project_id).first()
    if not a or not b:
        raise HTTPException(status_code=404, detail="Record not found")
    a.duplicate_dismissed_with = list({*(a.duplicate_dismissed_with or []), b.id})
    b.duplicate_dismissed_with = list({*(b.duplicate_dismissed_with or []), a.id})
    db.commit()
    return {"dismissed": True}


@app.get("/api/v1/projects/{project_id}/jobs")
def list_jobs(project_id: str, db: Session = Depends(get_db)):
    jobs = db.query(ResearchJob).filter(ResearchJob.project_id == project_id).order_by(ResearchJob.created_at.desc()).all()
    return [_serialize_job(j, include_tasks=True) for j in jobs]


@app.post("/api/v1/projects/{project_id}/jobs", status_code=201)
def create_job(project_id: str, payload: JobCreateRequest, db: Session = Depends(get_db)):
    proj = db.query(ResearchProject).filter(ResearchProject.id == project_id).first()
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found")
    job = create_job_with_tasks(
        db,
        proj,
        title=payload.title,
        categories=payload.categories,
        cities=payload.cities,
        target_count=payload.targetCount,
        batch_size=payload.batchSize,
    )
    if payload.autoStart and search_is_configured(load_settings()):
        start_or_resume_job(job.id)
    return _serialize_job(job, include_tasks=True)


@app.get("/api/v1/jobs/{job_id}")
def get_job(job_id: str, db: Session = Depends(get_db)):
    job = db.query(ResearchJob).filter(ResearchJob.id == job_id).first()
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    return _serialize_job(job, include_tasks=True)


@app.post("/api/v1/jobs/{job_id}/start")
@app.post("/api/v1/jobs/{job_id}/resume")
def start_resume_job(job_id: str, db: Session = Depends(get_db)):
    job = db.query(ResearchJob).filter(ResearchJob.id == job_id).first()
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    s = load_settings()
    job.search_provider = s.search_provider
    job.llm_enabled = bool(s.llm_api_key)
    if not search_is_configured(s):
        job.status = "CONFIG_REQUIRED"
        job.error_message = (
            "Web search provider is not configured. Add SEARCH_PROVIDER and SEARCH_API_KEY "
            "to backend/.env and restart FastAPI."
        )
        db.commit()
        raise HTTPException(status_code=400, detail=job.error_message)
    job.status = "QUEUED"
    job.error_message = None
    db.commit()
    start_or_resume_job(job.id)
    db.refresh(job)
    return _serialize_job(job, include_tasks=True)


@app.post("/api/v1/jobs/{job_id}/pause")
def pause_job(job_id: str, db: Session = Depends(get_db)):
    job = db.query(ResearchJob).filter(ResearchJob.id == job_id).first()
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    request_pause(job_id)
    job.status = "PAUSED"
    db.commit()
    return _serialize_job(job, include_tasks=True)


@app.post("/api/v1/jobs/{job_id}/cancel")
def cancel_job(job_id: str, db: Session = Depends(get_db)):
    job = db.query(ResearchJob).filter(ResearchJob.id == job_id).first()
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    request_cancel(job_id)
    job.status = "CANCELLED"
    db.commit()
    return _serialize_job(job, include_tasks=True)


@app.post("/api/v1/jobs/{job_id}/retry")
def retry_failed_tasks(job_id: str, db: Session = Depends(get_db)):
    job = db.query(ResearchJob).filter(ResearchJob.id == job_id).first()
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    s = load_settings()
    job.search_provider = s.search_provider
    job.llm_enabled = bool(s.llm_api_key)
    for t in job.tasks:
        if t.status in ("FAILED", "PAUSED"):
            t.status = "PENDING"
            t.error_message = None
    pending_count = sum(1 for t in job.tasks if t.status == "PENDING")
    if not search_is_configured(s):
        job.status = "CONFIG_REQUIRED"
        job.error_message = (
            "Web search provider is not configured. Add SEARCH_PROVIDER and SEARCH_API_KEY "
            "to backend/.env and restart FastAPI."
        )
        db.commit()
        db.refresh(job)
        return _serialize_job(job, include_tasks=True)
    job.status = "QUEUED"
    job.error_message = None
    db.commit()
    if pending_count > 0:
        start_or_resume_job(job.id)
    db.refresh(job)
    return _serialize_job(job, include_tasks=True)


@app.get("/api/v1/projects/{project_id}/activities")
def list_activities(project_id: str, db: Session = Depends(get_db)):
    rows = (
        db.query(ActivityEvent)
        .filter((ActivityEvent.project_id == project_id) | (ActivityEvent.project_id.is_(None)))
        .order_by(ActivityEvent.timestamp.desc())
        .limit(40)
        .all()
    )
    return [
        {
            "id": a.id,
            "projectId": a.project_id or project_id,
            "timestamp": a.timestamp.isoformat() if a.timestamp else "",
            "type": a.type,
            "title": a.title,
            "detail": a.detail,
            "actor": a.actor,
            "isDemo": bool(a.is_demo),
        }
        for a in rows
    ]


@app.get("/api/v1/projects/{project_id}/export/xlsx")
def export_xlsx(
    project_id: str,
    include_evidence: bool = Query(default=True),
    exclude_demo: bool = Query(default=True),
    db: Session = Depends(get_db),
):
    proj = db.query(ResearchProject).filter(ResearchProject.id == project_id).first()
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found")
    rows = db.query(ResearchRecord).filter(ResearchRecord.project_id == project_id).order_by(ResearchRecord.display_code).all()
    serialized = [_serialize_record(r) for r in rows]
    content = build_excel_workbook(
        project_name=proj.name,
        field_defs=list(proj.fields or []),
        records=serialized,
        include_evidence=include_evidence,
        exclude_demo=exclude_demo,
    )
    slug = re.sub(r"[^a-z0-9]+", "-", proj.name.lower()).strip("-")[:40] or "researchpilot"
    fname = f"researchpilot-{slug}-{datetime.now(timezone.utc).strftime('%Y-%m-%d')}.xlsx"
    return Response(
        content=content,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{fname}"'},
    )


@app.get("/api/v1/projects/{project_id}/export/csv")
def export_csv(
    project_id: str,
    exclude_demo: bool = Query(default=True),
    db: Session = Depends(get_db),
):
    proj = db.query(ResearchProject).filter(ResearchProject.id == project_id).first()
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found")
    rows = db.query(ResearchRecord).filter(ResearchRecord.project_id == project_id).order_by(ResearchRecord.display_code).all()
    serialized = [_serialize_record(r) for r in rows]
    content = build_csv_export(
        field_defs=list(proj.fields or []),
        records=serialized,
        exclude_demo=exclude_demo,
    )
    slug = re.sub(r"[^a-z0-9]+", "-", proj.name.lower()).strip("-")[:40] or "researchpilot"
    fname = f"researchpilot-{slug}-{datetime.now(timezone.utc).strftime('%Y-%m-%d')}.csv"
    return Response(
        content=content,
        media_type="text/csv;charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{fname}"'},
    )


@app.post("/api/v1/projects/{project_id}/seed-demo")
def seed_demo_records(project_id: str, db: Session = Depends(get_db)):
    """Explicit opt-in loader for clearly labelled RFC-2606 demo records (is_demo=True; never exported as real)."""
    proj = db.query(ResearchProject).filter(ResearchProject.id == project_id).first()
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found")
    samples = [
        ("DEMO-001", "[DEMO] Dr. Kavita Deshmukh (Sample)", "Psychologists", "Clinical Psychology (Sample)", "Harbourline Mind Centre (Demo)", "Mumbai", "Maharashtra", "desk@harbourline-demo.example", "+91 00000 00101", "Unknown", "", "https://example.org/demo/001"),
        ("DEMO-002", "[DEMO] Dr. Kavita Deshmukh (Sample Duplicate)", "Psychologists", "Counselling Psychology (Sample)", "Harbourline Mind Centre (Demo)", "Mumbai", "Maharashtra", "desk@harbourline-demo.example", "+91 00000 00101", "Unknown", "", "https://example.org/demo/002"),
        ("DEMO-003", "[DEMO] Dr. Rohan Malhotra (Sample)", "Psychiatrists", "Adult Psychiatry (Sample)", "Capital NeuroCare Hospital (Demo)", "Delhi NCR", "Delhi / Haryana / UP", "", "+91 00000 00103", "Unknown", "", "https://example.org/demo/003"),
    ]
    created = 0
    for code, name, cat, spec, org, city, state, email, phone, wa, li, src in samples:
        if db.query(ResearchRecord).filter(ResearchRecord.project_id == project_id, ResearchRecord.display_code == code).first():
            continue
        rec = ResearchRecord(
            id=new_id("rec"),
            project_id=project_id,
            display_code=code,
            is_demo=True,
            tags=["Demo Fixture", city],
            notes="Opt-in synthetic demonstration fixture (excluded by default from Excel/CSV exports).",
        )
        db.add(rec)
        db.flush()
        mapping = {
            "full_name": name,
            "professional_category": cat,
            "speciality": spec,
            "organisation": org,
            "city": city,
            "state": state,
            "email": email,
            "contact_number": phone,
            "whatsapp_available": wa,
            "linkedin_url": li,
            "source_link": src,
        }
        for f_def in (proj.fields or []):
            k = f_def["key"]
            v = mapping.get(k, "")
            st = "NOT_FOUND" if (not v or v == "Unknown") else "NEEDS_REVIEW"
            if code == "DEMO-003" and k == "organisation":
                st = "CONFLICTING_EVIDENCE"
            db.add(
                RecordField(
                    id=new_id("fld"),
                    record_id=rec.id,
                    field_key=k,
                    value=v,
                    source_url=src if (v and v != "Unknown") else "",
                    supporting_evidence="Synthetic demo fixture — excluded from real research exports.",
                    status=st,
                    is_demo_fixture=True,
                    source_confirmed_by_reviewer=False,
                    conflicting_candidates=[
                        {"id": "c1", "value": "Capital NeuroCare Hospital (Demo)", "sourceUrl": "https://example.org/demo/a", "supportingEvidence": "Demo source A", "retrievedAt": datetime.now(timezone.utc).isoformat()},
                        {"id": "c2", "value": "South Delhi Mind Clinic (Demo)", "sourceUrl": "https://example.org/demo/b", "supportingEvidence": "Demo source B", "retrievedAt": datetime.now(timezone.utc).isoformat()},
                    ] if (code == "DEMO-003" and k == "organisation") else None,
                )
            )
        created += 1
    db.commit()
    return {"created": created}
