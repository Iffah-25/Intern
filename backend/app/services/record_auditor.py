from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from sqlalchemy.orm import Session

from ..config import Settings, load_settings
from ..models import ActivityEvent, FieldAuditHistory, RecordField, ResearchProject, ResearchRecord
from .duplicates import normalize_text
from .extractor import extract_structured_record
from .name_validation import (
    clean_organisation_candidate,
    is_directory_or_listicle_url,
    normalize_category_to_assignment,
    validate_extracted_record,
    validate_person_name,
)
from .page_fetcher import fetch_public_page
from .search_providers import SearchResult


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _update_field_with_audit(
    db: Session,
    rf: RecordField,
    *,
    new_val: str,
    new_status: str,
    source_url: str,
    evidence: str,
    actor: str,
    note: str,
) -> None:
    prev_val = rf.value
    prev_status = rf.status
    rf.value = new_val
    rf.status = new_status
    rf.source_url = source_url
    rf.supporting_evidence = evidence
    rf.last_checked_at = _utcnow()
    rf.source_confirmed_by_reviewer = False
    rf.is_ai_generated_only = False
    db.add(
        FieldAuditHistory(
            record_field_id=rf.id,
            actor=actor,
            action="status_changed" if prev_status != new_status else "edited",
            previous_value=prev_val,
            new_value=new_val or None,
            previous_status=prev_status,
            new_status=new_status,
            note=note,
        )
    )


def audit_and_reresearch_project(
    db: Session,
    project: ResearchProject,
    *,
    reresearch: bool = True,
    settings: Settings | None = None,
) -> dict[str, Any]:
    """
    Audits all non-demo records in a project:
    - Preserves valid individual professionals (normalizing assignment category names).
    - Identifies records with directory/listicle/non-person Full Names or mismatched cities.
    - Re-researches their source URLs (and individual profile sub-links if directory) to recover
      verifiable individual professionals without inventing names.
    - Marks unresolved invalid records as NOT_FOUND with clear audit evidence so they are
      never treated as valid or verified professionals.
    """
    cfg = settings or load_settings()
    field_defs = list(project.fields or [])
    allowed_categories = [c["name"] for c in (project.categories or []) if c.get("name")]
    loc_map = {l["city"].lower(): (l["city"], l.get("state", "")) for l in (project.locations or [])}

    records = (
        db.query(ResearchRecord)
        .filter(ResearchRecord.project_id == project.id, ResearchRecord.is_demo.is_(False))
        .order_by(ResearchRecord.display_code)
        .all()
    )

    # Track valid existing person identities to avoid turning a directory lead into a duplicate
    valid_identities: set[tuple[str, str]] = set()
    for r in records:
        fmap = {rf.field_key: rf for rf in r.field_rows}
        fn = (fmap.get("full_name").value if fmap.get("full_name") else "").strip()
        ct = (fmap.get("city").value if fmap.get("city") else "").strip()
        ok, _, _ = validate_person_name(fn, allowed_categories=allowed_categories)
        if ok:
            valid_identities.add((normalize_text(fn), normalize_text(ct)))

    preserved_count = 0
    category_normalized_count = 0
    reresearched_recovered_count = 0
    marked_not_found_count = 0
    details: list[dict[str, str]] = []

    for rec in records:
        fmap = {rf.field_key: rf for rf in rec.field_rows}
        fn_rf = fmap.get("full_name")
        cat_rf = fmap.get("professional_category")
        spec_rf = fmap.get("speciality")
        org_rf = fmap.get("organisation")
        city_rf = fmap.get("city")
        src_rf = fmap.get("source_link") or fmap.get("website_url")

        raw_name = (fn_rf.value if fn_rf else "").strip()
        raw_cat = (cat_rf.value if cat_rf else "").strip()
        raw_spec = (spec_rf.value if spec_rf else "").strip()
        raw_org = (org_rf.value if org_rf else "").strip()
        raw_city = (city_rf.value if city_rf else "").strip()
        raw_src = (src_rf.value if src_rf else "").strip()

        # Always normalize category to exact assignment category when clearly mappable
        if cat_rf and allowed_categories and raw_cat not in allowed_categories:
            norm_cat = normalize_category_to_assignment(raw_cat, allowed_categories)
            if norm_cat:
                _update_field_with_audit(
                    db,
                    cat_rf,
                    new_val=norm_cat,
                    new_status="NEEDS_REVIEW",
                    source_url=cat_rf.source_url or raw_src,
                    evidence=cat_rf.supporting_evidence or f"Normalized category '{raw_cat}' to assignment value '{norm_cat}'.",
                    actor="Data Quality Auditor",
                    note=f"Normalized category '{raw_cat}' → '{norm_cat}'.",
                )
                raw_cat = norm_cat
                category_normalized_count += 1

        # Clean invalid tagline organisations on any record
        if org_rf and raw_org and not clean_organisation_candidate(raw_org):
            _update_field_with_audit(
                db,
                org_rf,
                new_val="",
                new_status="NOT_FOUND",
                source_url="",
                evidence=f"Cleared non-organisation tagline '{raw_org}'.",
                actor="Data Quality Auditor",
                note="Cleared invalid tagline from organisation field.",
            )
            raw_org = ""

        # Check if Full Name is valid and URL does not contradict city
        ok_name, cleaned_name, name_reason = validate_person_name(
            raw_name,
            speciality=raw_spec,
            organisation=raw_org,
            allowed_categories=allowed_categories,
        )

        url_city_conflict = False
        if raw_src and raw_city:
            src_low = raw_src.lower()
            city_low = raw_city.lower()
            for unrelated in ("guwahati", "jaipur", "lucknow", "patna", "bhopal", "surat", "kochi", "chandigarh"):
                if unrelated in src_low and unrelated not in city_low:
                    url_city_conflict = True
                    break

        if ok_name and not url_city_conflict:
            preserved_count += 1
            if fn_rf and cleaned_name != raw_name:
                fn_rf.value = cleaned_name
            details.append({"displayCode": rec.display_code, "action": "preserved", "name": cleaned_name})
            continue

        # Invalid record detected — attempt honest re-research from its source URL
        recovered_payload: dict[str, dict[str, Any]] | None = None
        recovered_url = raw_src

        if reresearch and raw_src.startswith(("http://", "https://")) and not url_city_conflict:
            page = fetch_public_page(raw_src, timeout_sec=cfg.http_timeout_sec)
            target_city_val = raw_city or (project.locations[0]["city"] if project.locations else "")
            state_val = loc_map.get(target_city_val.lower(), ("", ""))[1]
            cat_for_query = normalize_category_to_assignment(raw_cat, allowed_categories) or (
                allowed_categories[0] if allowed_categories else raw_cat
            )

            if page.text:
                sr = SearchResult(
                    title=page.title,
                    url=page.url or raw_src,
                    snippet=page.meta_description,
                    provider="reresearch",
                )
                ext = extract_structured_record(
                    search_result=sr,
                    page=page,
                    category=cat_for_query,
                    city=target_city_val,
                    state=state_val,
                    field_defs=field_defs,
                    settings=cfg,
                    allowed_categories=allowed_categories,
                )
                ok_ext, _ = validate_extracted_record(
                    fields=ext,
                    field_defs=field_defs,
                    allowed_categories=allowed_categories,
                    target_city=target_city_val,
                )
                cand_fn = str((ext.get("full_name") or {}).get("value") or "").strip()
                cand_ct = str((ext.get("city") or {}).get("value") or target_city_val).strip()
                if ok_ext and (normalize_text(cand_fn), normalize_text(cand_ct)) not in valid_identities:
                    recovered_payload = ext
                    recovered_url = sr.url
                elif (is_directory_or_listicle_url(raw_src) or not ok_ext) and page.profile_links:
                    for pl in page.profile_links[:3]:
                        sub_page = fetch_public_page(pl["url"], timeout_sec=cfg.http_timeout_sec)
                        if not sub_page.text:
                            continue
                        sub_sr = SearchResult(
                            title=sub_page.title or pl.get("label") or "",
                            url=sub_page.url or pl["url"],
                            snippet=sub_page.meta_description,
                            provider="reresearch",
                        )
                        sub_ext = extract_structured_record(
                            search_result=sub_sr,
                            page=sub_page,
                            category=cat_for_query,
                            city=target_city_val,
                            state=state_val,
                            field_defs=field_defs,
                            settings=cfg,
                            allowed_categories=allowed_categories,
                        )
                        sub_ok, _ = validate_extracted_record(
                            fields=sub_ext,
                            field_defs=field_defs,
                            allowed_categories=allowed_categories,
                            target_city=target_city_val,
                        )
                        sub_fn = str((sub_ext.get("full_name") or {}).get("value") or "").strip()
                        sub_ct = str((sub_ext.get("city") or {}).get("value") or target_city_val).strip()
                        if sub_ok and (normalize_text(sub_fn), normalize_text(sub_ct)) not in valid_identities:
                            recovered_payload = sub_ext
                            recovered_url = sub_sr.url
                            break

        if recovered_payload:
            new_fn = str((recovered_payload.get("full_name") or {}).get("value") or "").strip()
            new_ct = str((recovered_payload.get("city") or {}).get("value") or raw_city).strip()
            valid_identities.add((normalize_text(new_fn), normalize_text(new_ct)))
            for f_def in field_defs:
                k = f_def["key"]
                cand = recovered_payload.get(k)
                if not cand or k not in fmap:
                    continue
                rf = fmap[k]
                # Preserve existing valid contact info on same page if re-research only updated name/profile
                if cand["value"] or k in ("full_name", "organisation", "source_link"):
                    _update_field_with_audit(
                        db,
                        rf,
                        new_val=str(cand.get("value") or ""),
                        new_status=str(cand.get("status") or "NOT_FOUND"),
                        source_url=str(cand.get("sourceUrl") or recovered_url),
                        evidence=str(cand.get("supportingEvidence") or ""),
                        actor="Re-research Auditor",
                        note=f"Re-researched invalid lead ('{raw_name}') → '{new_fn}' from {recovered_url}"[:300],
                    )
            rec.notes = f"Re-researched invalid lead ('{raw_name}') and extracted individual '{new_fn}' from {recovered_url}."
            reresearched_recovered_count += 1
            details.append({"displayCode": rec.display_code, "action": "recovered", "name": new_fn})
        else:
            # No verifiable individual professional found — clear invalid title & mark NOT_FOUND
            reason_msg = (
                f"Rejected invalid record: source URL ({raw_src}) conflicts with assigned city '{raw_city}'."
                if url_city_conflict
                else f"Rejected non-person title '{raw_name}' ({name_reason}): no verifiable individual professional found on source page."
            )
            if fn_rf:
                _update_field_with_audit(
                    db,
                    fn_rf,
                    new_val="",
                    new_status="NOT_FOUND",
                    source_url=raw_src,
                    evidence=reason_msg,
                    actor="Data Quality Auditor",
                    note=reason_msg[:300],
                )
            if url_city_conflict and org_rf:
                _update_field_with_audit(
                    db,
                    org_rf,
                    new_val="",
                    new_status="NOT_FOUND",
                    source_url=raw_src,
                    evidence=reason_msg,
                    actor="Data Quality Auditor",
                    note="Cleared mismatched city listing title.",
                )
            rec.notes = reason_msg
            marked_not_found_count += 1
            details.append({"displayCode": rec.display_code, "action": "marked_not_found", "previousName": raw_name})

    db.add(
        ActivityEvent(
            project_id=project.id,
            type="record_updated",
            title="Data quality audit & re-research completed",
            detail=(
                f"Preserved {preserved_count} valid, recovered {reresearched_recovered_count} individual(s), "
                f"marked {marked_not_found_count} unresolved non-person lead(s) as NOT_FOUND, normalized {category_normalized_count} categories."
            ),
            actor="Data Quality Auditor",
            is_demo=False,
        )
    )
    db.commit()

    return {
        "totalAudited": len(records),
        "preserved": preserved_count,
        "recovered": reresearched_recovered_count,
        "markedNotFound": marked_not_found_count,
        "categoriesNormalized": category_normalized_count,
        "details": details,
    }
