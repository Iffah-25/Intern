from __future__ import annotations

import threading
import time
from datetime import datetime, timezone
from typing import Any

from ..config import load_settings, search_is_configured
from ..db import SessionLocal
from ..models import (
    ActivityEvent,
    FieldAuditHistory,
    JobTask,
    RecordField,
    ResearchJob,
    ResearchProject,
    ResearchRecord,
    new_id,
)
from .duplicates import detect_project_duplicates, normalize_text
from .extractor import extract_structured_record
from .name_validation import is_directory_or_listicle_url, validate_extracted_record
from .page_fetcher import fetch_public_page
from .search_providers import (
    SearchProviderNotConfiguredError,
    SearchResult,
    build_targeted_queries,
    execute_web_search,
)
from .verification import compute_record_aggregate_status, field_dict_from_model

_LOCK = threading.Lock()
_ACTIVE_THREADS: dict[str, threading.Thread] = {}
_PAUSE_FLAGS: dict[str, threading.Event] = {}
_CANCEL_FLAGS: dict[str, threading.Event] = {}


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _append_log(job: ResearchJob, message: str) -> None:
    logs = list(job.task_log or [])
    logs.insert(0, {"timestamp": _utcnow().isoformat(), "message": message})
    job.task_log = logs[:60]


def _serialize_record_for_dup(rec: ResearchRecord) -> dict[str, Any]:
    return {
        "id": rec.id,
        "displayCode": rec.display_code,
        "duplicateDismissedWith": list(rec.duplicate_dismissed_with or []),
        "fields": {rf.field_key: field_dict_from_model(rf) for rf in rec.field_rows},
    }


def _recompute_job_counts(db, job: ResearchJob, project: ResearchProject) -> None:
    tasks = db.query(JobTask).filter(JobTask.job_id == job.id).all()
    job.total_tasks = len(tasks)
    job.completed_tasks = sum(1 for t in tasks if t.status == "COMPLETED")
    job.failed_tasks = sum(1 for t in tasks if t.status == "FAILED")

    records = db.query(ResearchRecord).filter(
        ResearchRecord.project_id == project.id,
        ResearchRecord.is_demo.is_(False),
    ).all()
    job.records_discovered = len(records)

    primary_key = (project.fields[0]["key"] if project.fields else "full_name")
    verified = 0
    needs_review = 0
    for rec in records:
        statuses = [rf.status for rf in rec.field_rows]
        primary_rf = next((rf for rf in rec.field_rows if rf.field_key == primary_key), None)
        missing_primary = not primary_rf or not (primary_rf.value or "").strip() or primary_rf.status == "NOT_FOUND"
        agg = compute_record_aggregate_status(statuses, primary_identity_missing=missing_primary)
        if agg == "VERIFIED":
            verified += 1
        elif agg in ("NEEDS_REVIEW", "CONFLICTING_EVIDENCE"):
            needs_review += 1
    job.records_verified = verified
    job.records_needs_review = needs_review

    serialized = [_serialize_record_for_dup(r) for r in records]
    dup_matches = detect_project_duplicates(serialized, list(project.fields or []))
    job.duplicate_warnings = len(dup_matches)


def _identity_signature(extracted: dict[str, dict[str, Any]], primary_key: str) -> tuple[str, str, str]:
    name_norm = normalize_text(str((extracted.get(primary_key) or {}).get("value") or ""))
    org_norm = normalize_text(str((extracted.get("organisation") or {}).get("value") or ""))
    city_norm = normalize_text(str((extracted.get("city") or {}).get("value") or ""))
    return (name_norm, org_norm, city_norm)


def create_job_with_tasks(
    db,
    project: ResearchProject,
    *,
    title: str | None,
    categories: list[str],
    cities: list[str],
    target_count: int,
    batch_size: int,
) -> ResearchJob:
    settings = load_settings()
    chosen_cats = categories or [c["name"] for c in (project.categories or [])]
    chosen_cities = cities or [l["city"] for l in (project.locations or [])]

    loc_map = {l["city"]: l.get("state", "") for l in (project.locations or [])}
    job = ResearchJob(
        id=new_id("job"),
        project_id=project.id,
        title=title or f"Research run · {len(chosen_cats)} categories × {len(chosen_cities)} cities",
        status="QUEUED" if search_is_configured(settings) else "CONFIG_REQUIRED",
        categories=chosen_cats,
        cities=chosen_cities,
        target_count=target_count,
        batch_size=batch_size,
        search_provider=settings.search_provider,
        llm_enabled=bool(settings.llm_api_key),
    )

    if not search_is_configured(settings):
        job.error_message = (
            "Web search provider is not configured. Add SEARCH_PROVIDER and SEARCH_API_KEY "
            "(or TAVILY_API_KEY / BRAVE_API_KEY / SERPAPI_API_KEY / GOOGLE_CSE_API_KEY + GOOGLE_CSE_CX) "
            "to backend/.env, restart FastAPI, and click Start / Retry."
        )
        _append_log(job, "Paused: awaiting search provider credentials in backend/.env.")

    db.add(job)
    db.flush()

    combos = [(cat, city) for cat in chosen_cats for city in chosen_cities]
    per_combo = max(1, (target_count + max(1, len(combos)) - 1) // max(1, len(combos)))
    seq = 0
    for cat, city in combos:
        state = loc_map.get(city, "")
        for q in build_targeted_queries(cat, city, state)[:2]:
            task = JobTask(
                id=new_id("task"),
                job_id=job.id,
                sequence_index=seq,
                category=cat,
                city=city,
                state=state,
                query=q,
                target_for_task=max(1, (per_combo + 1) // 2),
                status="PENDING",
            )
            db.add(task)
            seq += 1

    job.total_tasks = seq
    _append_log(job, f"Generated {seq} targeted query tasks across {len(chosen_cats)} categories and {len(chosen_cities)} cities.")
    db.add(
        ActivityEvent(
            project_id=project.id,
            type="discovery_queued",
            title=f"Research job created: {job.title}",
            detail=f"{seq} queries · target {target_count} records · batch size {batch_size}",
            actor="Research Engine",
            is_demo=False,
        )
    )
    db.commit()
    db.refresh(job)
    return job


def _run_job_loop(job_id: str) -> None:
    pause_flag = _PAUSE_FLAGS.setdefault(job_id, threading.Event())
    cancel_flag = _CANCEL_FLAGS.setdefault(job_id, threading.Event())
    settings = load_settings()

    db = SessionLocal()
    try:
        job = db.query(ResearchJob).filter(ResearchJob.id == job_id).first()
        if not job:
            return
        project = db.query(ResearchProject).filter(ResearchProject.id == job.project_id).first()
        if not project:
            job.status = "FAILED"
            job.error_message = "Associated project was deleted."
            db.commit()
            return

        if not search_is_configured(settings):
            job.status = "CONFIG_REQUIRED"
            job.error_message = (
                "Search provider credentials are missing in backend/.env. "
                "Set SEARCH_PROVIDER and SEARCH_API_KEY (or TAVILY_API_KEY / BRAVE_API_KEY / SERPAPI_API_KEY) "
                "and restart the backend."
            )
            _append_log(job, "Execution blocked: no web search provider configured.")
            db.commit()
            return

        job.status = "RUNNING"
        job.error_message = None
        if not job.started_at:
            job.started_at = _utcnow()
        _append_log(job, f"Started batched execution using {settings.search_provider} (batch={job.batch_size}).")
        db.commit()

        field_defs = list(project.fields or [])
        allowed_categories = [c["name"] for c in (project.categories or []) if c.get("name")]
        primary_key = field_defs[0]["key"] if field_defs else "full_name"

        # Track existing source URLs, LinkedIn URLs, and person+org+city identities to prevent duplicates
        existing_records = db.query(ResearchRecord).filter(
            ResearchRecord.project_id == project.id,
            ResearchRecord.is_demo.is_(False),
        ).all()
        seen_urls: set[str] = set()
        seen_linkedin: set[str] = set()
        seen_identities: set[tuple[str, str]] = set()
        for rec in existing_records:
            fmap = {rf.field_key: (rf.value or "").strip() for rf in rec.field_rows}
            for url_key in ("source_link", "website_url"):
                if fmap.get(url_key):
                    seen_urls.add(fmap[url_key].rstrip("/").lower())
            if fmap.get("linkedin_url"):
                seen_linkedin.add(fmap["linkedin_url"].rstrip("/").lower())
            n_norm = normalize_text(fmap.get(primary_key, ""))
            c_norm = normalize_text(fmap.get("city", ""))
            if n_norm:
                seen_identities.add((n_norm, c_norm))

        pending_tasks = (
            db.query(JobTask)
            .filter(JobTask.job_id == job_id, JobTask.status.in_(["PENDING", "PAUSED"]))
            .order_by(JobTask.sequence_index)
            .all()
        )

        for task_idx, task in enumerate(pending_tasks):
            if cancel_flag.is_set():
                job.status = "CANCELLED"
                _append_log(job, "Job cancelled by user.")
                db.commit()
                return

            if pause_flag.is_set():
                task.status = "PAUSED"
                job.status = "PAUSED"
                _append_log(job, f"Paused cleanly before task #{task.sequence_index + 1}.")
                _recompute_job_counts(db, job, project)
                db.commit()
                return

            current_non_demo = db.query(ResearchRecord).filter(
                ResearchRecord.project_id == project.id,
                ResearchRecord.is_demo.is_(False),
            ).count()
            if current_non_demo >= job.target_count:
                task.status = "COMPLETED"
                db.commit()
                continue

            task.status = "RUNNING"
            task.attempts += 1
            task.error_message = None
            db.commit()

            try:
                results = execute_web_search(
                    task.query,
                    settings,
                    max_results=min(settings.max_results_per_query, max(task.target_for_task * 2, 5)),
                )
                task.urls_found = len(results)
                created_here = 0
                skipped_here = 0

                for sr in results:
                    if cancel_flag.is_set() or pause_flag.is_set() or created_here >= task.target_for_task:
                        break
                    norm_url = sr.url.strip().rstrip("/").lower()
                    if norm_url in seen_urls:
                        continue
                    seen_urls.add(norm_url)

                    # Step 1 & 2: Treat search result as discovery lead, open actual page
                    page = fetch_public_page(sr.url, timeout_sec=settings.http_timeout_sec)
                    if page.error and not page.text:
                        skipped_here += 1
                        continue

                    candidate_extractions: list[tuple[SearchResult, Any, dict[str, dict[str, Any]]]] = []
                    extracted = extract_structured_record(
                        search_result=sr,
                        page=page,
                        category=task.category,
                        city=task.city,
                        state=task.state,
                        field_defs=field_defs,
                        settings=settings,
                        allowed_categories=allowed_categories,
                    )
                    is_ok, validation_errs = validate_extracted_record(
                        fields=extracted,
                        field_defs=field_defs,
                        allowed_categories=allowed_categories,
                        target_city=task.city,
                    )

                    if is_ok:
                        candidate_extractions.append((sr, page, extracted))
                    elif (is_directory_or_listicle_url(sr.url) or not (extracted.get(primary_key) or {}).get("value")) and page.profile_links:
                        # Follow up to 3 individual practitioner profile links from directory/team pages
                        for pl in page.profile_links[:3]:
                            if cancel_flag.is_set() or pause_flag.is_set() or created_here + len(candidate_extractions) >= task.target_for_task:
                                break
                            pl_url = pl["url"].strip()
                            pl_norm = pl_url.rstrip("/").lower()
                            if pl_norm in seen_urls:
                                continue
                            seen_urls.add(pl_norm)
                            time.sleep(min(0.8, settings.request_delay_sec))
                            sub_page = fetch_public_page(pl_url, timeout_sec=settings.http_timeout_sec)
                            if sub_page.error and not sub_page.text:
                                continue
                            sub_sr = SearchResult(
                                title=sub_page.title or pl.get("label") or sr.title,
                                url=sub_page.url or pl_url,
                                snippet=sub_page.meta_description or sr.snippet,
                                provider=sr.provider,
                            )
                            sub_ext = extract_structured_record(
                                search_result=sub_sr,
                                page=sub_page,
                                category=task.category,
                                city=task.city,
                                state=task.state,
                                field_defs=field_defs,
                                settings=settings,
                                allowed_categories=allowed_categories,
                            )
                            sub_ok, _ = validate_extracted_record(
                                fields=sub_ext,
                                field_defs=field_defs,
                                allowed_categories=allowed_categories,
                                target_city=task.city,
                            )
                            if sub_ok:
                                candidate_extractions.append((sub_sr, sub_page, sub_ext))
                    else:
                        skipped_here += 1
                        _append_log(job, f"Skipped lead ({validation_errs[0] if validation_errs else 'unverified identity'}): {sr.url}")
                        continue

                    for cand_sr, cand_page, cand_ext in candidate_extractions:
                        if created_here >= task.target_for_task:
                            break
                        name_norm, _, city_norm = _identity_signature(cand_ext, primary_key)
                        li_val = str((cand_ext.get("linkedin_url") or {}).get("value") or "").strip().rstrip("/").lower()

                        if name_norm and (name_norm, city_norm) in seen_identities:
                            skipped_here += 1
                            continue
                        if li_val and li_val in seen_linkedin:
                            skipped_here += 1
                            continue

                        if name_norm:
                            seen_identities.add((name_norm, city_norm))
                        if li_val:
                            seen_linkedin.add(li_val)

                        next_seq = db.query(ResearchRecord).filter(
                            ResearchRecord.project_id == project.id
                        ).count() + 1
                        display_code = f"RP-{next_seq:03d}"
                        while db.query(ResearchRecord).filter(
                            ResearchRecord.project_id == project.id,
                            ResearchRecord.display_code == display_code,
                        ).first():
                            next_seq += 1
                            display_code = f"RP-{next_seq:03d}"

                        rec = ResearchRecord(
                            id=new_id("rec"),
                            project_id=project.id,
                            display_code=display_code,
                            is_demo=False,
                            tags=[task.city, task.category],
                            notes=f"Discovered via {cand_sr.provider} query: {task.query}" + (f" (fetch warning: {cand_page.error})" if cand_page.error else ""),
                        )
                        db.add(rec)
                        db.flush()

                        for f_def in field_defs:
                            key = f_def["key"]
                            data = cand_ext.get(key) or {
                                "value": "",
                                "sourceUrl": "",
                                "supportingEvidence": "",
                                "status": "NOT_FOUND",
                                "isAiGeneratedOnly": False,
                            }
                            rf = RecordField(
                                id=new_id("fld"),
                                record_id=rec.id,
                                field_key=key,
                                value=str(data.get("value") or ""),
                                source_url=str(data.get("sourceUrl") or ""),
                                supporting_evidence=str(data.get("supportingEvidence") or ""),
                                status=str(data.get("status") or "NOT_FOUND"),
                                last_checked_at=_utcnow(),
                                is_demo_fixture=False,
                                is_ai_generated_only=bool(data.get("isAiGeneratedOnly", False)),
                                source_confirmed_by_reviewer=False,
                            )
                            db.add(rf)
                            db.flush()
                            db.add(
                                FieldAuditHistory(
                                    record_field_id=rf.id,
                                    actor=f"Search ({cand_sr.provider})",
                                    action="extracted",
                                    new_value=rf.value or None,
                                    new_status=rf.status,
                                    note=f"Extracted from {cand_sr.url}"[:300],
                                )
                            )

                        created_here += 1
                        task.records_created += 1
                        time.sleep(settings.request_delay_sec)

                task.status = "PAUSED" if pause_flag.is_set() else "COMPLETED"
                _append_log(
                    job,
                    f"[{task.city} · {task.category}] {len(results)} lead(s) checked, {created_here} verified candidate(s) stored, {skipped_here} non-person/duplicate lead(s) skipped.",
                )
                _recompute_job_counts(db, job, project)
                db.commit()

                if pause_flag.is_set():
                    job.status = "PAUSED"
                    db.commit()
                    return

                if (task_idx + 1) % job.batch_size == 0:
                    time.sleep(settings.request_delay_sec)

            except SearchProviderNotConfiguredError as exc:
                task.status = "FAILED"
                task.error_message = str(exc)
                job.status = "CONFIG_REQUIRED"
                job.error_message = str(exc)
                _append_log(job, f"Stopped: {exc}")
                db.commit()
                return
            except Exception as exc:
                task.status = "FAILED"
                task.error_message = str(exc)
                _append_log(job, f"Failed task [{task.city} · {task.category}]: {exc}")
                _recompute_job_counts(db, job, project)
                db.commit()

        _recompute_job_counts(db, job, project)
        job.completed_at = _utcnow()
        job.status = "COMPLETED_WITH_ERRORS" if job.failed_tasks > 0 else "COMPLETED"
        _append_log(job, f"Finished: {job.completed_tasks}/{job.total_tasks} tasks completed, {job.failed_tasks} failed.")
        db.add(
            ActivityEvent(
                project_id=project.id,
                type="record_added",
                title=f"Research job finished: {job.status}",
                detail=f"{job.records_discovered} real records stored · {job.duplicate_warnings} duplicate warnings · {job.failed_tasks} failed tasks",
                actor="Research Engine",
                is_demo=False,
            )
        )
        db.commit()
    finally:
        db.close()
        with _LOCK:
            _ACTIVE_THREADS.pop(job_id, None)


def start_or_resume_job(job_id: str) -> None:
    with _LOCK:
        pause_ev = _PAUSE_FLAGS.setdefault(job_id, threading.Event())
        cancel_ev = _CANCEL_FLAGS.setdefault(job_id, threading.Event())
        pause_ev.clear()
        cancel_ev.clear()
        existing = _ACTIVE_THREADS.get(job_id)
        if existing and existing.is_alive():
            return
        t = threading.Thread(target=_run_job_loop, args=(job_id,), daemon=True, name=f"rp-job-{job_id}")
        _ACTIVE_THREADS[job_id] = t
        t.start()


def request_pause(job_id: str) -> None:
    with _LOCK:
        _PAUSE_FLAGS.setdefault(job_id, threading.Event()).set()


def request_cancel(job_id: str) -> None:
    with _LOCK:
        _CANCEL_FLAGS.setdefault(job_id, threading.Event()).set()
