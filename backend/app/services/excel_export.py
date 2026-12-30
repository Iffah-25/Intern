from __future__ import annotations

import csv
import io
from typing import Any

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

from .verification import compute_record_aggregate_status

HEADER_FILL = PatternFill("solid", fgColor="0F172A")
HEADER_FONT = Font(color="F8FAFC", bold=True, size=10, name="Calibri")
BODY_FONT = Font(color="0F172A", size=10, name="Calibri")
LINK_FONT = Font(color="1D4ED8", underline="single", size=10, name="Calibri")
THIN_BORDER = Border(
    left=Side(style="thin", color="CBD5E1"),
    right=Side(style="thin", color="CBD5E1"),
    top=Side(style="thin", color="CBD5E1"),
    bottom=Side(style="thin", color="CBD5E1"),
)

STATUS_FILLS = {
    "VERIFIED": PatternFill("solid", fgColor="DCFCE7"),
    "NEEDS_REVIEW": PatternFill("solid", fgColor="FEF3C7"),
    "CONFLICTING_EVIDENCE": PatternFill("solid", fgColor="FFE4E6"),
    "NOT_FOUND": PatternFill("solid", fgColor="F1F5F9"),
}


def _safe_excel_text(value: Any) -> str:
    text = "" if value is None else str(value)
    if text and text[0] in ("=", "+", "-", "@", "\t", "\r"):
        # Avoid Excel formula injection while keeping valid phone numbers readable with a leading apostrophe
        return "'" + text
    return text


def _auto_size_columns(ws, max_width: int = 48, min_width: int = 14) -> None:
    for col_idx in range(1, ws.max_column + 1):
        col_letter = get_column_letter(col_idx)
        longest = 0
        for row_idx in range(1, min(ws.max_row + 1, 250)):
            cell_val = ws.cell(row=row_idx, column=col_idx).value
            if cell_val is not None:
                longest = max(longest, len(str(cell_val)))
        ws.column_dimensions[col_letter].width = max(min_width, min(max_width, longest + 4))


def build_excel_workbook(
    *,
    project_name: str,
    field_defs: list[dict[str, Any]],
    records: list[dict[str, Any]],
    include_evidence: bool = True,
    exclude_demo: bool = True,
) -> bytes:
    """
    Generates a formatted .xlsx workbook with:
    - Sheet 1: Exact requested database columns, one professional per row, frozen header, AutoFilter.
    - Sheet 2 (optional): Evidence sheet containing Record ID, Field Name, Extracted Value,
      Source URL, Supporting Evidence, Verification Status, and Last Checked timestamp.
    Never exports demonstration records as real research when exclude_demo=True.
    """
    filtered = [r for r in records if not r.get("isDemo")] if exclude_demo else list(records)

    wb = Workbook()
    ws = wb.active
    ws.title = "Professionals Database"

    headers = [f["label"] for f in field_defs] + ["Overall Status", "Record ID"]
    if not exclude_demo:
        headers.append("Data Provenance")

    ws.append(headers)
    for col_idx in range(1, len(headers) + 1):
        cell = ws.cell(row=1, column=col_idx)
        cell.fill = HEADER_FILL
        cell.font = HEADER_FONT
        cell.alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)
        cell.border = THIN_BORDER
    ws.row_dimensions[1].height = 28

    primary_key = field_defs[0]["key"] if field_defs else "full_name"
    for row_idx, rec in enumerate(filtered, start=2):
        field_statuses: list[str] = []
        values: list[str] = []
        for f in field_defs:
            f_entry = rec.get("fields", {}).get(f["key"]) or {}
            raw_val = str(f_entry.get("value") or "")
            field_statuses.append(str(f_entry.get("status") or "NOT_FOUND"))
            values.append(_safe_excel_text(raw_val))

        primary_entry = rec.get("fields", {}).get(primary_key) or {}
        missing_primary = (
            not str(primary_entry.get("value") or "").strip()
            or str(primary_entry.get("status") or "") == "NOT_FOUND"
        )
        agg_status = compute_record_aggregate_status(
            field_statuses,
            primary_identity_missing=missing_primary,
        )
        row_data = values + [agg_status, rec.get("displayCode", rec["id"])]
        if not exclude_demo:
            row_data.append("DEMO FIXTURE (NOT REAL)" if rec.get("isDemo") else "Live Research")

        ws.append(row_data)
        ws.row_dimensions[row_idx].height = 22
        for col_idx in range(1, len(row_data) + 1):
            c = ws.cell(row=row_idx, column=col_idx)
            c.font = BODY_FONT
            c.alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)
            c.border = THIN_BORDER
            raw_s = str(c.value or "")
            if raw_s.startswith(("http://", "https://")):
                c.hyperlink = raw_s
                c.font = LINK_FONT

        status_col = len(field_defs) + 1
        status_cell = ws.cell(row=row_idx, column=status_col)
        if agg_status in STATUS_FILLS:
            status_cell.fill = STATUS_FILLS[agg_status]
            status_cell.font = Font(bold=True, size=9, color="0F172A", name="Calibri")

    ws.freeze_panes = "A2"
    last_col_letter = get_column_letter(len(headers))
    ws.auto_filter.ref = f"A1:{last_col_letter}{max(1, ws.max_row)}"
    _auto_size_columns(ws)

    if include_evidence:
        ev_ws = wb.create_sheet(title="Evidence")
        ev_headers = [
            "Record ID",
            "Field Name",
            "Extracted Value",
            "Source URL",
            "Supporting Evidence",
            "Verification Status",
            "Last Checked",
        ]
        if not exclude_demo:
            ev_headers.append("Data Provenance")

        ev_ws.append(ev_headers)
        for col_idx in range(1, len(ev_headers) + 1):
            c = ev_ws.cell(row=1, column=col_idx)
            c.fill = HEADER_FILL
            c.font = HEADER_FONT
            c.alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)
            c.border = THIN_BORDER
        ev_ws.row_dimensions[1].height = 26

        r_idx = 2
        for rec in filtered:
            rec_code = rec.get("displayCode", rec["id"])
            for f in field_defs:
                entry = rec.get("fields", {}).get(f["key"]) or {}
                status = str(entry.get("status") or "NOT_FOUND")
                src_url = str(entry.get("sourceUrl") or "")
                row = [
                    rec_code,
                    f["label"],
                    _safe_excel_text(entry.get("value") or ""),
                    src_url,
                    _safe_excel_text(entry.get("supportingEvidence") or ""),
                    status,
                    str(entry.get("lastCheckedAt") or ""),
                ]
                if not exclude_demo:
                    row.append("DEMO FIXTURE" if rec.get("isDemo") else "Live Research")

                ev_ws.append(row)
                for c_idx in range(1, len(row) + 1):
                    cell = ev_ws.cell(row=r_idx, column=c_idx)
                    cell.font = BODY_FONT
                    cell.alignment = Alignment(horizontal="left", vertical="top", wrap_text=True)
                    cell.border = THIN_BORDER
                if src_url.startswith(("http://", "https://")):
                    u_cell = ev_ws.cell(row=r_idx, column=4)
                    u_cell.hyperlink = src_url
                    u_cell.font = LINK_FONT
                st_cell = ev_ws.cell(row=r_idx, column=6)
                if status in STATUS_FILLS:
                    st_cell.fill = STATUS_FILLS[status]
                r_idx += 1

        ev_ws.freeze_panes = "A2"
        ev_last_col = get_column_letter(len(ev_headers))
        ev_ws.auto_filter.ref = f"A1:{ev_last_col}{max(1, ev_ws.max_row)}"
        _auto_size_columns(ev_ws, max_width=56, min_width=14)

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def build_csv_export(
    *,
    field_defs: list[dict[str, Any]],
    records: list[dict[str, Any]],
    exclude_demo: bool = True,
) -> bytes:
    filtered = [r for r in records if not r.get("isDemo")] if exclude_demo else list(records)
    output = io.StringIO()
    writer = csv.writer(output)
    headers = [f["label"] for f in field_defs] + ["Overall Status", "Record ID"]
    if not exclude_demo:
        headers.append("Data Provenance")
    writer.writerow(headers)

    for rec in filtered:
        statuses = []
        row = []
        for f in field_defs:
            entry = rec.get("fields", {}).get(f["key"]) or {}
            row.append(_safe_excel_text(entry.get("value") or ""))
            statuses.append(str(entry.get("status") or "NOT_FOUND"))
        row.append(compute_record_aggregate_status(statuses))
        row.append(rec.get("displayCode", rec["id"]))
        if not exclude_demo:
            row.append("DEMO FIXTURE" if rec.get("isDemo") else "Live Research")
        writer.writerow(row)

    # UTF-8 BOM for clean Excel opening
    return ("\ufeff" + output.getvalue()).encode("utf-8")
