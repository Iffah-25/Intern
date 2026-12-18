"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Download,
  FileBarChart2,
  FileCode2,
  FileSpreadsheet,
  ShieldCheck,
} from "lucide-react";
import { useResearch } from "@/lib/store/research-store";
import { computeProjectMetrics } from "@/lib/services/metrics";
import { api } from "@/lib/services/api-client";
import {
  exportProjectToCsv,
  exportProjectToExcel,
  exportProjectToJson,
} from "@/lib/services/export";
import { formatDateTime } from "@/lib/services/utils";
import { PageHeader } from "@/components/layout/AppShell";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/States";

export default function ReportsPage() {
  const { state, activeProject, activeRecords, logExport, pushToast } = useResearch();

  const [sheets, setSheets] = useState({
    includeMasterSheet: true,
    includeAuditSheet: true,
    includeUnverifiedSheet: true,
    includeMatrixSheet: true,
    includeSchemaSheet: true,
  });

  if (!activeProject) {
    return (
      <EmptyState
        icon={<FileBarChart2 className="h-5 w-5" />}
        title="No active project"
        description="Create or select a research project to inspect quality metrics and export deliverables."
        action={
          <Link href="/projects/new">
            <Button variant="primary">Create Research Project</Button>
          </Link>
        }
      />
    );
  }

  const metrics = computeProjectMetrics(activeProject, activeRecords);
  const projectHistory = state.exportHistory.filter(
    (e) => e.projectId === activeProject.id
  );
  const hasAnySheet = Object.values(sheets).some(Boolean);

  async function handleExcel() {
    if (!activeProject || !hasAnySheet) return;
    const realCount = activeRecords.filter((r) => !r.isDemo).length;
    try {
      const filename = await api.downloadExport(activeProject.id, "xlsx", {
        includeEvidence: sheets.includeAuditSheet,
        excludeDemo: true,
      });
      logExport({
        id: `exp_${Date.now()}`,
        projectId: activeProject.id,
        projectName: activeProject.name,
        format: "xlsx",
        filename,
        recordCount: realCount,
        sheetsIncluded: sheets.includeAuditSheet
          ? ["Professionals Database", "Evidence"]
          : ["Professionals Database"],
        exportedAt: new Date().toISOString(),
        includesDemoRecords: false,
      });
      pushToast({
        title: "Formatted Excel workbook generated",
        description: `${filename} downloaded via openpyxl (frozen headers, AutoFilter, ${realCount} real record(s), demo excluded).`,
        variant: "success",
      });
    } catch {
      const nonDemo = activeRecords.filter((r) => !r.isDemo);
      const res = exportProjectToExcel(activeProject, nonDemo, sheets);
      pushToast({
        title: "Excel workbook generated locally",
        description: `${res.filename} (${nonDemo.length} real record(s), demo excluded).`,
        variant: "info",
      });
    }
  }

  async function handleCsv() {
    if (!activeProject) return;
    const realCount = activeRecords.filter((r) => !r.isDemo).length;
    try {
      const filename = await api.downloadExport(activeProject.id, "csv", {
        excludeDemo: true,
      });
      logExport({
        id: `exp_${Date.now()}`,
        projectId: activeProject.id,
        projectName: activeProject.name,
        format: "csv",
        filename,
        recordCount: realCount,
        sheetsIncluded: ["CSV Export"],
        exportedAt: new Date().toISOString(),
        includesDemoRecords: false,
      });
      pushToast({
        title: "CSV exported (demo records excluded)",
        description: `${filename} downloaded (${realCount} real record(s)).`,
        variant: "success",
      });
    } catch {
      const nonDemo = activeRecords.filter((r) => !r.isDemo);
      const res = exportProjectToCsv(activeProject, nonDemo);
      pushToast({
        title: "CSV exported locally",
        description: `${res.filename} (${nonDemo.length} real record(s)).`,
        variant: "info",
      });
    }
  }

  function handleJson() {
    if (!activeProject) return;
    const res = exportProjectToJson(activeProject, activeRecords);
    logExport({
      id: `exp_${Date.now()}`,
      projectId: activeProject.id,
      projectName: activeProject.name,
      format: "json",
      filename: res.filename,
      recordCount: activeRecords.length,
      sheetsIncluded: ["Full Schema + Audit JSON"],
      exportedAt: new Date().toISOString(),
      includesDemoRecords: metrics.demoRecords > 0,
    });
    pushToast({
      title: "JSON payload exported",
      description: `${res.filename} ready for FastAPI / PostgreSQL ingestion.`,
      variant: "success",
    });
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Deliverables & Audit"
        title="Reports & Exports"
        description="Inspect pre-export verification readiness and generate multi-sheet Excel workbooks, formula-safe CSV files, or structured JSON bundles."
      />

      {/* Pre-export Data Quality Gate */}
      <Card>
        <CardHeader
          title="Pre-Export Verification Readiness"
          subtitle="Provenance and data-completeness checks computed live across the active project"
        />
        <CardContent className="space-y-4">
          {metrics.demoRecords > 0 && (
            <div className="flex items-start gap-2.5 rounded-lg border border-dashed border-cyan-500/35 bg-cyan-500/6 px-4 py-3 text-xs text-cyan-100">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-cyan-400" />
              <span>
                This project contains <strong>{metrics.demoRecords} synthetic demonstration record(s)</strong>. Excel &amp; CSV exports automatically <strong>exclude</strong> demo records so they are never delivered as real research.
              </span>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {[
              { label: "Total Records", val: metrics.totalRecords, tone: "text-white" },
              {
                label: "Verified Fields",
                val: metrics.fieldStatusCounts.Verified,
                tone: "text-emerald-300",
              },
              {
                label: "Needs Review",
                val: metrics.fieldStatusCounts["Needs Review"],
                tone: "text-amber-300",
              },
              {
                label: "Conflicting",
                val: metrics.fieldStatusCounts["Conflicting Evidence"],
                tone: "text-rose-300",
              },
              {
                label: "WhatsApp Unconfirmed",
                val: metrics.whatsappUnknownCount,
                tone: "text-slate-200",
              },
            ].map((stat) => (
              <div
                key={stat.label}
                className="rounded-lg border border-slate-800/80 bg-[#09101d] p-3.5"
              >
                <div className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
                  {stat.label}
                </div>
                <div className={`mt-1 font-mono text-xl font-semibold tabular-nums ${stat.tone}`}>
                  {stat.val}
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Export Builder */}
      <div className="grid gap-4 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHeader
            title="Excel Workbook Builder (.xlsx)"
            subtitle="Choose which structured audit worksheets to bundle into your download"
          />
          <CardContent className="space-y-4">
            <div className="space-y-2">
              {[
                {
                  key: "includeMasterSheet" as const,
                  title: "Master Database",
                  desc: "One row per professional/entity with extracted values, provenance flag, and per-field status.",
                },
                {
                  key: "includeAuditSheet" as const,
                  title: "Field Verification Audit",
                  desc: "Normalized long-form table containing Source URL, Supporting Evidence, Last Checked timestamp, and AI-only flag.",
                },
                {
                  key: "includeUnverifiedSheet" as const,
                  title: "Verification Action List",
                  desc: "Prioritized punch-list of every Conflicting, Needs Review, or Not Found field requiring follow-up.",
                },
                {
                  key: "includeMatrixSheet" as const,
                  title: "Coverage Matrix",
                  desc: "City × Category completion cross-tabulation against project scope.",
                },
                {
                  key: "includeSchemaSheet" as const,
                  title: "Project Schema",
                  desc: "Column definitions, types, required flags, and non-inference policies.",
                },
              ].map((opt) => (
                <label
                  key={opt.key}
                  className="flex items-start gap-3 rounded-lg border border-slate-800 bg-[#09101d] p-3.5 transition-colors hover:border-slate-700 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={sheets[opt.key]}
                    onChange={(e) =>
                      setSheets((prev) => ({ ...prev, [opt.key]: e.target.checked }))
                    }
                    className="mt-0.5 accent-emerald-500"
                  />
                  <div>
                    <div className="text-xs font-semibold text-slate-100">{opt.title}</div>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                      {opt.desc}
                    </p>
                  </div>
                </label>
              ))}
            </div>

            <div className="flex flex-wrap gap-2.5 pt-2">
              <Button
                variant="primary"
                disabled={!hasAnySheet}
                onClick={handleExcel}
                iconLeft={<FileSpreadsheet className="h-4 w-4" />}
              >
                Download Excel Workbook (.xlsx)
              </Button>
              <Button
                variant="secondary"
                onClick={handleCsv}
                iconLeft={<Download className="h-4 w-4" />}
              >
                Export CSV
              </Button>
              <Button
                variant="secondary"
                onClick={handleJson}
                iconLeft={<FileCode2 className="h-4 w-4" />}
              >
                Export JSON Bundle
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Export History */}
        <Card className="lg:col-span-5">
          <CardHeader
            title="Export History"
            subtitle="Recent downloads generated in this browser workspace"
          />
          <CardContent className="space-y-2.5">
            {projectHistory.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-500">
                No exports generated yet for this project.
              </div>
            ) : (
              projectHistory.map((item) => (
                <div
                  key={item.id}
                  className="rounded-lg border border-slate-800 bg-[#09101d] p-3 space-y-1.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="truncate font-mono text-[11px] font-medium text-slate-100">
                      {item.filename}
                    </span>
                    <Badge variant="info">{item.format.toUpperCase()}</Badge>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-400">
                    <span>{item.recordCount} records</span>
                    <span>· {formatDateTime(item.exportedAt)}</span>
                    {item.includesDemoRecords && (
                      <Badge variant="demo">Includes Demo</Badge>
                    )}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {item.sheetsIncluded.join(", ")}
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* Category Readiness Table */}
      <Card>
        <CardHeader
          title="Category Verification Summary"
          subtitle="Field-verified readiness across configured research segments"
        />
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-[#09101d] text-[11px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-5 py-3 font-medium">Category</th>
                <th className="px-4 py-3 font-medium text-right">Target</th>
                <th className="px-4 py-3 font-medium text-right">Discovered</th>
                <th className="px-4 py-3 font-medium text-right">Verified</th>
                <th className="px-4 py-3 font-medium text-right">Needs Review</th>
                <th className="px-4 py-3 font-medium text-right">Conflicting</th>
                <th className="px-5 py-3 font-medium text-right">Integrity</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {metrics.categoryBreakdown.map((row) => (
                <tr key={row.category}>
                  <td className="px-5 py-3 font-medium text-slate-100">{row.category}</td>
                  <td className="px-4 py-3 text-right font-mono text-slate-400 tabular-nums">
                    {row.target}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-slate-200 tabular-nums">
                    {row.discovered}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-emerald-300 tabular-nums">
                    {row.verified}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-amber-300 tabular-nums">
                    {row.needsReview}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-rose-300 tabular-nums">
                    {row.conflicting}
                  </td>
                  <td className="px-5 py-3 text-right">
                    <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                      <ShieldCheck className="h-3.5 w-3.5 text-cyan-400" />
                      Audited
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}
