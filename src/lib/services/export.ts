import * as XLSX from "xlsx";
import type { ResearchProject, ResearchRecord } from "../types/research";
import { computeProjectMetrics } from "./metrics";
import { escapeCsvCell, formatDateTime } from "./utils";
import { getRecordAggregateStatus } from "./verification";

export interface ExportOptions {
  includeMasterSheet?: boolean;
  includeAuditSheet?: boolean;
  includeMatrixSheet?: boolean;
  includeUnverifiedSheet?: boolean;
  includeSchemaSheet?: boolean;
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function buildSafeBaseFilename(project: ResearchProject, suffix = ""): string {
  const slug = project.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  const stamp = new Date().toISOString().slice(0, 10);
  return `researchpilot-${slug || "project"}${suffix ? `-${suffix}` : ""}-${stamp}`;
}

export function exportProjectToExcel(
  project: ResearchProject,
  records: ResearchRecord[],
  options: ExportOptions = {}
): { filename: string; sheetsIncluded: string[] } {
  const {
    includeMasterSheet = true,
    includeAuditSheet = true,
    includeMatrixSheet = true,
    includeUnverifiedSheet = true,
    includeSchemaSheet = true,
  } = options;

  const wb = XLSX.utils.book_new();
  const sheetsIncluded: string[] = [];

  if (includeMasterSheet) {
    const rows = records.map((rec) => {
      const row: Record<string, string> = {
        "Record ID": rec.displayCode,
        "Data Provenance": rec.isDemo ? "DEMO FIXTURE (NOT LIVE RESEARCH)" : "User / Live Research",
        "Overall Status": getRecordAggregateStatus(rec, project.fields),
      };
      for (const field of project.fields) {
        const entry = rec.fields[field.key];
        row[field.label] = entry?.value ?? "";
        row[`${field.label} [Status]`] = entry?.status ?? "Not Found";
      }
      row["Updated At"] = formatDateTime(rec.updatedAt);
      row["Notes"] = rec.notes;
      return row;
    });

    const sheet = XLSX.utils.json_to_sheet(
      rows.length > 0
        ? rows
        : [
            {
              "Record ID": "No records matching selection",
            },
          ]
    );
    XLSX.utils.book_append_sheet(wb, sheet, "Master Database");
    sheetsIncluded.push("Master Database");
  }

  if (includeAuditSheet) {
    const auditRows: Record<string, string>[] = [];
    for (const rec of records) {
      for (const field of project.fields) {
        const entry = rec.fields[field.key];
        auditRows.push({
          "Record ID": rec.displayCode,
          "Data Provenance": rec.isDemo ? "DEMO FIXTURE" : "Research",
          "Field Label": field.label,
          "Extracted Value": entry?.value ?? "",
          "Verification Status": entry?.status ?? "Not Found",
          "Source URL": entry?.sourceUrl ?? "",
          "Supporting Evidence": entry?.supportingEvidence ?? "",
          "Last Checked": formatDateTime(entry?.lastCheckedAt),
          "AI-Only Flag": entry?.isAiGeneratedOnly ? "Yes (Unverified)" : "No",
          "Reviewer Confirmed": entry?.sourceConfirmedByReviewer ? "Yes" : "No",
        });
      }
    }
    const sheet = XLSX.utils.json_to_sheet(
      auditRows.length > 0 ? auditRows : [{ "Record ID": "No audit entries" }]
    );
    XLSX.utils.book_append_sheet(wb, sheet, "Field Verification Audit");
    sheetsIncluded.push("Field Verification Audit");
  }

  if (includeUnverifiedSheet) {
    const actionRows: Record<string, string>[] = [];
    for (const rec of records) {
      for (const field of project.fields) {
        const entry = rec.fields[field.key];
        const status = entry?.status ?? "Not Found";
        if (status !== "Verified") {
          actionRows.push({
            Priority:
              status === "Conflicting Evidence"
                ? "1 - Critical Conflict"
                : status === "Needs Review"
                  ? "2 - Review Source"
                  : "3 - Missing / Not Found",
            "Record ID": rec.displayCode,
            Field: field.label,
            Status: status,
            "Current Value": entry?.value ?? "",
            "Source URL": entry?.sourceUrl ?? "",
            Note:
              field.type === "whatsapp_tri_state"
                ? "Do NOT infer WhatsApp from phone number."
                : entry?.supportingEvidence ?? "",
          });
        }
      }
    }
    const sheet = XLSX.utils.json_to_sheet(
      actionRows.length > 0 ? actionRows : [{ Priority: "All fields verified" }]
    );
    XLSX.utils.book_append_sheet(wb, sheet, "Verification Action List");
    sheetsIncluded.push("Verification Action List");
  }

  if (includeMatrixSheet) {
    const metrics = computeProjectMetrics(project, records);
    const matrixRows = metrics.matrix.map((row) => {
      const entry: Record<string, string | number> = {
        City: row.city,
      };
      for (const cat of project.categories) {
        entry[cat.name] = row.cells[cat.name] ?? 0;
      }
      entry["Total Discovered"] = row.total;
      return entry;
    });
    const sheet = XLSX.utils.json_to_sheet(
      matrixRows.length > 0 ? matrixRows : [{ City: "No locations configured" }]
    );
    XLSX.utils.book_append_sheet(wb, sheet, "Coverage Matrix");
    sheetsIncluded.push("Coverage Matrix");
  }

  if (includeSchemaSheet) {
    const schemaRows = project.fields.map((f, idx) => ({
      Order: idx + 1,
      "Field Key": f.key,
      "Field Label": f.label,
      Type: f.type,
      Required: f.required ? "Yes" : "No",
      "Verification Required": f.verificationRequired ? "Yes" : "No",
      Options: (f.options ?? []).join(", "),
      Notes: f.nonInferrableNote ?? f.description ?? "",
    }));
    const sheet = XLSX.utils.json_to_sheet(schemaRows);
    XLSX.utils.book_append_sheet(wb, sheet, "Project Schema");
    sheetsIncluded.push("Project Schema");
  }

  const filename = `${buildSafeBaseFilename(project)}.xlsx`;
  const arrayBuffer = XLSX.write(wb, { bookType: "xlsx", type: "array" });
  const blob = new Blob([arrayBuffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  triggerDownload(blob, filename);
  return { filename, sheetsIncluded };
}

export function exportProjectToCsv(
  project: ResearchProject,
  records: ResearchRecord[]
): { filename: string } {
  const headers = [
    "Record ID",
    "Data Provenance",
    "Overall Status",
    ...project.fields.flatMap((f) => [f.label, `${f.label} Status`, `${f.label} Source URL`]),
    "Updated At",
    "Notes",
  ];

  const lines = [
    headers.map(escapeCsvCell).join(","),
    ...records.map((rec) => {
      const cells = [
        rec.displayCode,
        rec.isDemo ? "DEMO FIXTURE" : "Research",
        getRecordAggregateStatus(rec, project.fields),
        ...project.fields.flatMap((f) => {
          const entry = rec.fields[f.key];
          return [entry?.value ?? "", entry?.status ?? "Not Found", entry?.sourceUrl ?? ""];
        }),
        rec.updatedAt,
        rec.notes,
      ];
      return cells.map(escapeCsvCell).join(",");
    }),
  ];

  const filename = `${buildSafeBaseFilename(project)}.csv`;
  const blob = new Blob([`\uFEFF${lines.join("\r\n")}`], {
    type: "text/csv;charset=utf-8;",
  });
  triggerDownload(blob, filename);
  return { filename };
}

export function exportProjectToJson(
  project: ResearchProject,
  records: ResearchRecord[]
): { filename: string } {
  const payload = {
    schemaVersion: "researchpilot.v1",
    exportedAt: new Date().toISOString(),
    containsDemoFixtures: records.some((r) => r.isDemo),
    project,
    records,
  };
  const filename = `${buildSafeBaseFilename(project)}.json`;
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json;charset=utf-8",
  });
  triggerDownload(blob, filename);
  return { filename };
}
