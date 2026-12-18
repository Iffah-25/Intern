"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Compass,
  Database,
  FileText,
  FileUp,
  Layers,
  ShieldCheck,
} from "lucide-react";
import { useResearch } from "@/lib/store/research-store";
import { computeProjectMetrics } from "@/lib/services/metrics";
import { formatDateTime, formatFileSize } from "@/lib/services/utils";
import { PageHeader } from "@/components/layout/AppShell";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/States";
import { ResearchExecutionPanel } from "@/components/research/ResearchExecutionPanel";

const PIPELINE_STAGES = [
  {
    step: "01",
    name: "Assignment Parsing",
    detail: "Extracts categories, geographies, target counts, and required schema from PDF briefs.",
    state: "Manual Schema Active",
    backendNote: "FastAPI PDF worker (Phase 2)",
  },
  {
    step: "02",
    name: "Source Discovery",
    detail: "Queries Google Places/Maps, official websites, directories, and public registries.",
    state: "Awaiting Backend",
    backendNote: "Search API connectors (Phase 2)",
  },
  {
    step: "03",
    name: "Structured Extraction",
    detail: "Maps raw source pages to typed fields with verbatim excerpts and source URLs.",
    state: "Awaiting Backend",
    backendNote: "LLM extraction pipeline (Phase 2)",
  },
  {
    step: "04",
    name: "Field Verification",
    detail: "Enforces URL + evidence + reviewer sign-off; blocks inferred WhatsApp claims.",
    state: "Active Policy Engine",
    backendNote: "Live in Phase 1",
  },
  {
    step: "05",
    name: "Excel & Audit Export",
    detail: "Generates multi-sheet .xlsx database with full field-level audit provenance.",
    state: "Active Exporter",
    backendNote: "Live in Phase 1",
  },
];

export default function WorkspacePage() {
  const { activeProject, activeRecords, attachAndParsePdf, pushToast } = useResearch();
  const [selectedCell, setSelectedCell] = useState<{ city: string; category: string } | null>(null);

  if (!activeProject) {
    return (
      <EmptyState
        icon={<Layers className="h-5 w-5" />}
        title="Select or create a project"
        description="Open a project from Research Projects to inspect its requirements matrix and pipeline readiness."
        action={
          <Link href="/projects/new">
            <Button variant="primary">Create Research Project</Button>
          </Link>
        }
      />
    );
  }

  const metrics = computeProjectMetrics(activeProject, activeRecords);

  async function handleAttachPdf(e: React.ChangeEvent<HTMLInputElement>) {
    if (!activeProject) return;
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      await attachAndParsePdf(activeProject.id, file);
      pushToast({
        title: "PDF parsed and attached",
        description: `${file.name} extracted and stored in SQLite.`,
        variant: "success",
      });
    } catch (err) {
      pushToast({
        title: "PDF parsing failed",
        description: err instanceof Error ? err.message : "Ensure FastAPI backend is running.",
        variant: "error",
      });
    }
    e.target.value = "";
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Operational Workspace"
        title="Research Workspace"
        description={`Requirements brief, Category × City coverage matrix, and pipeline stage status for ${activeProject.name}.`}
        actions={
          <>
            <Link href="/discovery">
              <Button variant="secondary" size="sm" iconLeft={<Compass className="h-3.5 w-3.5" />}>
                Discovery Planner
              </Button>
            </Link>
            <Link href="/database">
              <Button variant="primary" size="sm" iconLeft={<Database className="h-3.5 w-3.5" />}>
                Open Database
              </Button>
            </Link>
          </>
        }
      />

      {/* Live Background Research Execution */}
      <ResearchExecutionPanel />

      {/* Pipeline Stage Readiness */}
      <Card>
        <CardHeader
          title="Research Pipeline Architecture"
          subtitle="Clear separation between active Phase 1 engines and Phase 2 FastAPI workers"
        />
        <CardContent>
          <div className="grid gap-3 md:grid-cols-5">
            {PIPELINE_STAGES.map((stage) => {
              const isLive = stage.backendNote === "Live in Phase 1";
              return (
                <div
                  key={stage.step}
                  className="flex flex-col justify-between rounded-lg border border-slate-800/90 bg-[#09101d] p-3.5"
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[11px] font-semibold text-cyan-400">
                        {stage.step}
                      </span>
                      <Badge variant={isLive ? "success" : "neutral"}>
                        {isLive ? "Active" : "Standby"}
                      </Badge>
                    </div>
                    <h3 className="mt-2.5 text-xs font-semibold text-slate-100">
                      {stage.name}
                    </h3>
                    <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
                      {stage.detail}
                    </p>
                  </div>
                  <div className="mt-3 border-t border-slate-800/80 pt-2 text-[10px] font-medium text-slate-500">
                    {stage.backendNote}
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* Main Split: Coverage Matrix + Brief/Documents */}
      <div className="grid gap-4 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <Card>
            <CardHeader
              title="City × Category Coverage Matrix"
              subtitle="Click any cell to jump directly into the filtered Database view"
            />
            <CardContent className="overflow-x-auto p-0">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800 bg-[#09101d] text-[11px] uppercase tracking-wider text-slate-400">
                  <tr>
                    <th className="sticky left-0 bg-[#09101d] px-4 py-3 font-medium">
                      Priority · City
                    </th>
                    {activeProject.categories.map((cat) => (
                      <th key={cat.id} className="px-3 py-3 font-medium whitespace-nowrap">
                        {cat.name}
                      </th>
                    ))}
                    <th className="px-4 py-3 text-right font-medium">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/75">
                  {metrics.matrix.map((row, rIdx) => {
                    const loc = activeProject.locations[rIdx];
                    return (
                      <tr key={row.city} className="hover:bg-slate-800/20">
                        <td className="sticky left-0 bg-[#0d1525] px-4 py-3 whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[10px] text-cyan-400">
                              P{loc?.priority ?? rIdx + 1}
                            </span>
                            <span className="font-medium text-slate-100">{row.city}</span>
                          </div>
                        </td>
                        {activeProject.categories.map((cat) => {
                          const count = row.cells[cat.name] ?? 0;
                          const active =
                            selectedCell?.city === row.city &&
                            selectedCell?.category === cat.name;
                          return (
                            <td key={cat.id} className="px-3 py-2.5">
                              <button
                                type="button"
                                onClick={() => setSelectedCell({ city: row.city, category: cat.name })}
                                className={`flex h-8 w-full min-w-[68px] items-center justify-center rounded-md border font-mono text-xs tabular-nums transition-colors cursor-pointer ${
                                  active
                                    ? "border-cyan-400 bg-cyan-500/20 text-white"
                                    : count > 0
                                      ? "border-blue-500/35 bg-blue-500/12 text-blue-200 hover:border-blue-400"
                                      : "border-slate-800/80 bg-[#090f1d] text-slate-500 hover:border-slate-600"
                                }`}
                              >
                                {count}
                              </button>
                            </td>
                          );
                        })}
                        <td className="px-4 py-3 text-right font-mono font-semibold text-slate-200 tabular-nums">
                          {row.total}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              {selectedCell && (
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 bg-[#091224] px-5 py-3">
                  <div className="text-xs text-slate-300">
                    Selected slice:{" "}
                    <span className="font-semibold text-white">{selectedCell.category}</span>{" "}
                    in <span className="font-semibold text-white">{selectedCell.city}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Link
                      href={`/database?city=${encodeURIComponent(selectedCell.city)}&category=${encodeURIComponent(selectedCell.category)}`}
                    >
                      <Button variant="primary" size="xs" iconRight={<ArrowRight className="h-3 w-3" />}>
                        Inspect in Database
                      </Button>
                    </Link>
                    <Link href="/discovery">
                      <Button variant="secondary" size="xs">
                        Plan Discovery Job
                      </Button>
                    </Link>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Assignment Documents & Schema Guardrails */}
        <div className="space-y-4">
          <Card>
            <CardHeader
              title="Assignment Briefs & PDFs"
              subtitle="Reference source documents attached to this workspace"
              action={
                <label className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md border border-slate-700 bg-[#121c30] px-2.5 text-[11px] font-medium text-slate-200 hover:bg-[#192642]">
                  <FileUp className="h-3 w-3" />
                  Attach PDF
                  <input
                    type="file"
                    accept="application/pdf,.pdf"
                    className="sr-only"
                    onChange={handleAttachPdf}
                  />
                </label>
              }
            />
            <CardContent className="space-y-2.5">
              {activeProject.documents.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No PDF brief attached yet. Upload an assignment PDF to stage it for backend requirement parsing.
                </p>
              ) : (
                activeProject.documents.map((doc) => (
                  <div
                    key={doc.id}
                    className="rounded-lg border border-slate-800 bg-[#09101d] p-3"
                  >
                    <div className="flex items-start gap-2.5">
                      <FileText className="mt-0.5 h-4 w-4 shrink-0 text-cyan-400" />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-medium text-slate-100">
                          {doc.fileName}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-[10px] text-slate-400">
                          {doc.fileSizeBytes > 0 && (
                            <span>{formatFileSize(doc.fileSizeBytes)}</span>
                          )}
                          <span>{formatDateTime(doc.uploadedAt)}</span>
                          <Badge variant="cyan">{doc.parsingStatus}</Badge>
                        </div>
                        {doc.notes && (
                          <p className="mt-1.5 text-[11px] leading-relaxed text-slate-400">
                            {doc.notes}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader
              title="Configured Schema Rules"
              subtitle={`${activeProject.fields.length} columns · field-level verification enabled`}
            />
            <CardContent className="space-y-2 max-h-[300px] overflow-y-auto">
              {activeProject.fields.map((field) => (
                <div
                  key={field.key}
                  className="flex items-start justify-between gap-2 rounded-lg border border-slate-800/75 bg-[#09101d] px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="truncate text-xs font-medium text-slate-200">
                      {field.label}
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 font-mono text-[10px] text-slate-500">
                      <span>{field.key}</span>
                      <span>· {field.type}</span>
                    </div>
                    {field.nonInferrableNote && (
                      <div className="mt-1 flex items-center gap-1 text-[10px] text-amber-300">
                        <ShieldCheck className="h-3 w-3 shrink-0" />
                        <span>Strict non-inference rule</span>
                      </div>
                    )}
                  </div>
                  {field.required && <Badge variant="info">Req</Badge>}
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
