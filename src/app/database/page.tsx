"use client";

import React, { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Columns3,
  CopyCheck,
  Database,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Plus,
  Search,
  SlidersHorizontal,
} from "lucide-react";
import { useResearch } from "@/lib/store/research-store";
import { detectDuplicates } from "@/lib/services/duplicate-detection";
import { findKeyByPattern } from "@/lib/services/metrics";
import {
  getRecordAggregateStatus,
  isFieldMissing,
} from "@/lib/services/verification";
import { api } from "@/lib/services/api-client";
import {
  exportProjectToCsv,
  exportProjectToExcel,
} from "@/lib/services/export";
import { isValidHttpUrl } from "@/lib/services/utils";
import type { VerificationStatus } from "@/lib/types/research";
import { PageHeader } from "@/components/layout/AppShell";
import { Badge, StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input, Select } from "@/components/ui/Input";
import { EmptyState } from "@/components/ui/States";
import { RecordInspectorDrawer } from "@/components/database/RecordInspectorDrawer";
import { DuplicateDetectionModal } from "@/components/database/DuplicateDetectionModal";
import { AddRecordModal } from "@/components/database/AddRecordModal";

function DatabaseContent() {
  const searchParams = useSearchParams();
  const {
    activeProject,
    activeRecords,
    addRecord,
    deleteRecord,
    mergeRecords,
    dismissDuplicate,
    logExport,
    pushToast,
  } = useResearch();

  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("All");
  const [cityFilter, setCityFilter] = useState("All");
  const [statusFilter, setStatusFilter] = useState<string>("All");
  const [missingOnly, setMissingOnly] = useState(false);
  const [duplicatesOnly, setDuplicatesOnly] = useState(false);
  const [sortKey, setSortKey] = useState<string>("displayCode");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(null);
  const [showDuplicatesModal, setShowDuplicatesModal] = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showColumnMenu, setShowColumnMenu] = useState(false);
  const [hiddenColumns, setHiddenColumns] = useState<Set<string>>(new Set());

  // Sync optional query filters from Workspace Coverage Matrix links
  useEffect(() => {
    const cityParam = searchParams.get("city");
    const catParam = searchParams.get("category");
    if (cityParam) setCityFilter(cityParam);
    if (catParam) setCategoryFilter(catParam);
  }, [searchParams]);

  useEffect(() => {
    setPage(1);
  }, [searchQuery, categoryFilter, cityFilter, statusFilter, missingOnly, duplicatesOnly, activeProject?.id]);

  const duplicateMatches = useMemo(
    () => (activeProject ? detectDuplicates(activeRecords, activeProject) : []),
    [activeRecords, activeProject]
  );

  const duplicateRecordIds = useMemo(() => {
    const ids = new Set<string>();
    for (const m of duplicateMatches) {
      ids.add(m.recordAId);
      ids.add(m.recordBId);
    }
    return ids;
  }, [duplicateMatches]);

  const categoryKey = activeProject
    ? findKeyByPattern(activeProject, /category/i)
    : undefined;
  const cityKey = activeProject
    ? findKeyByPattern(activeProject, /city|location/i)
    : undefined;

  const filteredRecords = useMemo(() => {
    if (!activeProject) return [];
    const q = searchQuery.trim().toLowerCase();

    const filtered = activeRecords.filter((rec) => {
      if (categoryFilter !== "All" && categoryKey) {
        if (
          (rec.fields[categoryKey]?.value ?? "").toLowerCase() !==
          categoryFilter.toLowerCase()
        ) {
          return false;
        }
      }

      if (cityFilter !== "All" && cityKey) {
        if (
          (rec.fields[cityKey]?.value ?? "").toLowerCase() !==
          cityFilter.toLowerCase()
        ) {
          return false;
        }
      }

      if (statusFilter !== "All") {
        const agg = getRecordAggregateStatus(rec, activeProject.fields);
        if (agg !== statusFilter) return false;
      }

      if (missingOnly) {
        const hasMissing = activeProject.fields.some((f) =>
          isFieldMissing(rec.fields[f.key])
        );
        if (!hasMissing) return false;
      }

      if (duplicatesOnly && !duplicateRecordIds.has(rec.id)) {
        return false;
      }

      if (q) {
        const hay = [
          rec.displayCode,
          rec.notes,
          ...activeProject.fields.map((f) => rec.fields[f.key]?.value ?? ""),
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });

    return [...filtered].sort((a, b) => {
      let valA = "";
      let valB = "";
      if (sortKey === "displayCode") {
        valA = a.displayCode;
        valB = b.displayCode;
      } else if (sortKey === "__status") {
        valA = getRecordAggregateStatus(a, activeProject.fields);
        valB = getRecordAggregateStatus(b, activeProject.fields);
      } else {
        valA = a.fields[sortKey]?.value ?? "";
        valB = b.fields[sortKey]?.value ?? "";
      }
      const cmp = valA.localeCompare(valB, undefined, { numeric: true, sensitivity: "base" });
      return sortDir === "asc" ? cmp : -cmp;
    });
  }, [
    activeProject,
    activeRecords,
    searchQuery,
    categoryFilter,
    cityFilter,
    statusFilter,
    missingOnly,
    duplicatesOnly,
    duplicateRecordIds,
    sortKey,
    sortDir,
    categoryKey,
    cityKey,
  ]);

  if (!activeProject) {
    return (
      <EmptyState
        icon={<Database className="h-5 w-5" />}
        title="No active project"
        description="Create or select a research project to inspect its structured database."
        action={
          <Link href="/projects/new">
            <Button variant="primary">Create Research Project</Button>
          </Link>
        }
      />
    );
  }

  const visibleFields = activeProject.fields.filter((f) => !hiddenColumns.has(f.key));
  const totalPages = Math.max(1, Math.ceil(filteredRecords.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedRecords = filteredRecords.slice(
    (safePage - 1) * pageSize,
    safePage * pageSize
  );
  const selectedRecord =
    activeRecords.find((r) => r.id === selectedRecordId) ?? null;

  function toggleSort(key: string) {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("asc");
    }
  }

  async function handleExportExcel() {
    if (!activeProject) return;
    const realCount = activeRecords.filter((r) => !r.isDemo).length;
    try {
      const filename = await api.downloadExport(activeProject.id, "xlsx", {
        includeEvidence: true,
        excludeDemo: true,
      });
      logExport({
        id: `exp_${Date.now()}`,
        projectId: activeProject.id,
        projectName: activeProject.name,
        format: "xlsx",
        filename,
        recordCount: realCount,
        sheetsIncluded: ["Professionals Database", "Evidence"],
        exportedAt: new Date().toISOString(),
        includesDemoRecords: false,
      });
      pushToast({
        title: "Excel workbook exported (Demo records excluded)",
        description: `${filename} downloaded via openpyxl (${realCount} real record(s)).`,
        variant: "success",
      });
    } catch {
      const nonDemo = filteredRecords.filter((r) => !r.isDemo);
      const result = exportProjectToExcel(activeProject, nonDemo);
      pushToast({
        title: "Excel exported locally (Demo excluded)",
        description: `${result.filename} (${nonDemo.length} real record(s)).`,
        variant: "info",
      });
    }
  }

  async function handleExportCsv() {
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
        title: "CSV exported (Demo records excluded)",
        description: `${filename} downloaded (${realCount} real record(s)).`,
        variant: "success",
      });
    } catch {
      const nonDemo = filteredRecords.filter((r) => !r.isDemo);
      const result = exportProjectToCsv(activeProject, nonDemo);
      pushToast({
        title: "CSV exported locally (Demo excluded)",
        description: `${result.filename} (${nonDemo.length} real record(s)).`,
        variant: "info",
      });
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={`Structured Database · ${activeProject.sector}`}
        title="Professional Database"
        description="Search, filter, sort, inspect field-level evidence, resolve duplicates, and export completed Excel or CSV databases."
        actions={
          <>
            <Button
              variant={duplicateMatches.length > 0 ? "subtle" : "secondary"}
              size="sm"
              iconLeft={<CopyCheck className="h-3.5 w-3.5" />}
              onClick={() => setShowDuplicatesModal(true)}
            >
              Duplicates ({duplicateMatches.length})
            </Button>
            <Button
              variant="secondary"
              size="sm"
              iconLeft={<Download className="h-3.5 w-3.5" />}
              onClick={handleExportCsv}
            >
              CSV
            </Button>
            <Button
              variant="secondary"
              size="sm"
              iconLeft={<FileSpreadsheet className="h-3.5 w-3.5 text-emerald-400" />}
              onClick={handleExportExcel}
            >
              Export Excel
            </Button>
            <Button
              variant="primary"
              size="sm"
              iconLeft={<Plus className="h-3.5 w-3.5" />}
              onClick={() => setShowAddModal(true)}
            >
              Add Record
            </Button>
          </>
        }
      />

      {/* Filters Toolbar */}
      <Card className="p-4">
        <div className="grid gap-3 md:grid-cols-12 md:items-end">
          <div className="relative md:col-span-4">
            <label htmlFor="db-search" className="mb-1.5 block text-xs font-medium text-slate-300">
              Search records
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
              <Input
                id="db-search"
                placeholder="Name, clinic, speciality, email, city..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9"
              />
            </div>
          </div>

          <div className="md:col-span-2">
            <Select
              label="Category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
            >
              <option value="All">All Categories</option>
              {activeProject.categories.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name}
                </option>
              ))}
            </Select>
          </div>

          <div className="md:col-span-2">
            <Select
              label="City"
              value={cityFilter}
              onChange={(e) => setCityFilter(e.target.value)}
            >
              <option value="All">All Cities</option>
              {activeProject.locations.map((l) => (
                <option key={l.id} value={l.city}>
                  P{l.priority} · {l.city}
                </option>
              ))}
            </Select>
          </div>

          <div className="md:col-span-2">
            <Select
              label="Verification Status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="All">All Statuses</option>
              <option value="Verified">Verified</option>
              <option value="Needs Review">Needs Review</option>
              <option value="Conflicting Evidence">Conflicting Evidence</option>
              <option value="Not Found">Not Found</option>
            </Select>
          </div>

          <div className="relative md:col-span-2 flex items-center justify-end gap-2">
            <Button
              variant="secondary"
              size="md"
              className="w-full"
              iconLeft={<Columns3 className="h-3.5 w-3.5" />}
              onClick={() => setShowColumnMenu((v) => !v)}
            >
              Columns
            </Button>
            {showColumnMenu && (
              <div className="absolute right-0 top-11 z-30 w-60 rounded-lg border border-slate-700 bg-[#0d1629] p-3 shadow-2xl">
                <div className="mb-2 flex items-center justify-between text-[11px] font-semibold text-slate-200">
                  <span>Visible Columns</span>
                  <button
                    type="button"
                    onClick={() => setShowColumnMenu(false)}
                    className="text-slate-400 hover:text-white cursor-pointer"
                  >
                    Done
                  </button>
                </div>
                <div className="max-h-60 space-y-1.5 overflow-y-auto">
                  {activeProject.fields.map((f) => {
                    const checked = !hiddenColumns.has(f.key);
                    return (
                      <label
                        key={f.key}
                        className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            setHiddenColumns((prev) => {
                              const next = new Set(prev);
                              if (next.has(f.key)) next.delete(f.key);
                              else next.add(f.key);
                              return next;
                            });
                          }}
                          className="accent-blue-500"
                        />
                        <span className="truncate">{f.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-800/80 pt-3">
          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300">
            <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-500">
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Quick filters:
            </span>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={missingOnly}
                onChange={(e) => setMissingOnly(e.target.checked)}
                className="accent-amber-500"
              />
              Has missing fields
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={duplicatesOnly}
                onChange={(e) => setDuplicatesOnly(e.target.checked)}
                className="accent-cyan-500"
              />
              Flagged duplicates ({duplicateRecordIds.size})
            </label>
            {(searchQuery ||
              categoryFilter !== "All" ||
              cityFilter !== "All" ||
              statusFilter !== "All" ||
              missingOnly ||
              duplicatesOnly) && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setCategoryFilter("All");
                  setCityFilter("All");
                  setStatusFilter("All");
                  setMissingOnly(false);
                  setDuplicatesOnly(false);
                }}
                className="text-[11px] font-medium text-cyan-400 hover:text-cyan-300 cursor-pointer"
              >
                Reset filters
              </button>
            )}
          </div>

          <div className="font-mono text-[11px] text-slate-400 tabular-nums">
            Showing {filteredRecords.length} of {activeRecords.length} records
          </div>
        </div>
      </Card>

      {/* Main Data Table */}
      <Card className="overflow-hidden">
        {paginatedRecords.length === 0 ? (
          <EmptyState
            icon={<Database className="h-5 w-5" />}
            title={
              activeRecords.length === 0
                ? "No records collected yet"
                : "No records match your current filters"
            }
            description={
              activeRecords.length === 0
                ? "Add records manually or configure a discovery plan to queue Phase 2 automated research workers."
                : "Relax your search query or reset filters to view all available entries."
            }
            action={
              <Button
                variant="primary"
                size="sm"
                iconLeft={<Plus className="h-3.5 w-3.5" />}
                onClick={() => setShowAddModal(true)}
              >
                Add Record Manually
              </Button>
            }
            className="border-0 rounded-none"
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="border-b border-slate-800 bg-[#09101d] text-[11px] uppercase tracking-wider text-slate-400">
                  <tr>
                    <th className="sticky left-0 z-10 bg-[#09101d] px-4 py-3 font-medium whitespace-nowrap border-r border-slate-800/70">
                      <button
                        type="button"
                        onClick={() => toggleSort("displayCode")}
                        className="inline-flex items-center gap-1 hover:text-white cursor-pointer"
                      >
                        ID
                        <SortIcon active={sortKey === "displayCode"} dir={sortDir} />
                      </button>
                    </th>
                    <th className="px-4 py-3 font-medium whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleSort("__status")}
                        className="inline-flex items-center gap-1 hover:text-white cursor-pointer"
                      >
                        Status
                        <SortIcon active={sortKey === "__status"} dir={sortDir} />
                      </button>
                    </th>
                    {visibleFields.map((field) => (
                      <th
                        key={field.key}
                        style={{ minWidth: field.width ?? 160 }}
                        className="px-4 py-3 font-medium whitespace-nowrap"
                      >
                        <button
                          type="button"
                          onClick={() => toggleSort(field.key)}
                          className="inline-flex items-center gap-1 hover:text-white cursor-pointer"
                        >
                          {field.label}
                          <SortIcon active={sortKey === field.key} dir={sortDir} />
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {paginatedRecords.map((rec) => {
                    const aggStatus = getRecordAggregateStatus(rec, activeProject.fields);
                    const isDup = duplicateRecordIds.has(rec.id);
                    return (
                      <tr
                        key={rec.id}
                        onClick={() => setSelectedRecordId(rec.id)}
                        className="group cursor-pointer transition-colors hover:bg-blue-500/6"
                      >
                        <td className="sticky left-0 z-10 bg-[#0d1525] group-hover:bg-[#111c33] px-4 py-3 border-r border-slate-800/70 whitespace-nowrap">
                          <div className="flex flex-col gap-1">
                            <span className="font-mono text-[11px] font-semibold text-cyan-300">
                              {rec.displayCode}
                            </span>
                            <div className="flex items-center gap-1">
                              {rec.isDemo && (
                                <span className="rounded border border-dashed border-cyan-500/35 px-1 py-px text-[9px] font-medium uppercase tracking-wider text-cyan-300">
                                  Demo
                                </span>
                              )}
                              {isDup && (
                                <span className="rounded bg-amber-500/15 px-1 py-px text-[9px] font-medium uppercase tracking-wider text-amber-300">
                                  Dup
                                </span>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <StatusBadge status={aggStatus} />
                        </td>
                        {visibleFields.map((field) => {
                          const cell = rec.fields[field.key];
                          const val = (cell?.value ?? "").trim();
                          const status: VerificationStatus = cell?.status ?? "Not Found";
                          const isUrl = field.type === "url" && isValidHttpUrl(val);

                          return (
                            <td
                              key={field.key}
                              className="px-4 py-3 max-w-[260px] align-top"
                            >
                              {!val ? (
                                <span className="text-[11px] italic text-slate-600">
                                  Not Found
                                </span>
                              ) : isUrl ? (
                                <a
                                  href={val}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  className="inline-flex items-center gap-1 truncate max-w-[220px] font-mono text-[11px] text-cyan-400 hover:text-cyan-300"
                                >
                                  <span className="truncate">{val}</span>
                                  <ExternalLink className="h-3 w-3 shrink-0" />
                                </a>
                              ) : field.type === "whatsapp_tri_state" ? (
                                <Badge
                                  variant={
                                    val === "Yes" && status === "Verified"
                                      ? "success"
                                      : val === "Unknown" || val === "Not Found"
                                        ? "neutral"
                                        : "warning"
                                  }
                                >
                                  {val}
                                </Badge>
                              ) : (
                                <div className="space-y-1">
                                  <div className="truncate text-slate-200">{val}</div>
                                  {status === "Conflicting Evidence" && (
                                    <span className="inline-block text-[10px] font-medium text-rose-400">
                                      Conflict flagged
                                    </span>
                                  )}
                                  {cell?.isAiGeneratedOnly && (
                                    <span className="inline-block text-[10px] font-medium text-amber-400">
                                      AI-only unverified
                                    </span>
                                  )}
                                </div>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Pagination Footer */}
            <div className="flex flex-col gap-3 border-t border-slate-800 bg-[#09101d] px-4 py-3 text-xs text-slate-400 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2">
                <span>Rows per page</span>
                <select
                  aria-label="Rows per page"
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setPage(1);
                  }}
                  className="h-7 rounded border border-slate-700 bg-[#0d1525] px-2 font-mono text-[11px] text-slate-200"
                >
                  <option value={10}>10</option>
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                </select>
                <span className="ml-2 font-mono text-[11px] tabular-nums">
                  Page {safePage} of {totalPages}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <Button
                  variant="secondary"
                  size="xs"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  iconLeft={<ChevronLeft className="h-3.5 w-3.5" />}
                >
                  Previous
                </Button>
                <Button
                  variant="secondary"
                  size="xs"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  iconRight={<ChevronRight className="h-3.5 w-3.5" />}
                >
                  Next
                </Button>
              </div>
            </div>
          </>
        )}
      </Card>

      {/* Modals & Drawers */}
      <RecordInspectorDrawer
        record={selectedRecord}
        project={activeProject}
        open={Boolean(selectedRecord)}
        onClose={() => setSelectedRecordId(null)}
        onDelete={async (id) => {
          try {
            await deleteRecord(id);
            pushToast({
              title: "Record deleted",
              description: "Removed entry from database.",
              variant: "info",
            });
          } catch (err) {
            pushToast({
              title: "Could not delete record",
              description: err instanceof Error ? err.message : "Backend error.",
              variant: "error",
            });
          }
        }}
      />

      <DuplicateDetectionModal
        open={showDuplicatesModal}
        onClose={() => setShowDuplicatesModal(false)}
        matches={duplicateMatches}
        records={activeRecords}
        project={activeProject}
        onMerge={async (keepId, removeId, mergedFields) => {
          try {
            await mergeRecords(keepId, removeId, mergedFields);
            pushToast({
              title: "Records merged",
              description: "Selected field values retained and duplicate removed.",
              variant: "success",
            });
          } catch (err) {
            pushToast({
              title: "Merge failed",
              description: err instanceof Error ? err.message : "Backend error.",
              variant: "error",
            });
          }
        }}
        onDismiss={async (aId, bId) => {
          try {
            await dismissDuplicate(aId, bId);
            pushToast({
              title: "Duplicate dismissed",
              description: "Pair marked as distinct entities.",
              variant: "info",
            });
          } catch (err) {
            pushToast({
              title: "Could not dismiss duplicate",
              description: err instanceof Error ? err.message : "Backend error.",
              variant: "error",
            });
          }
        }}
      />

      <AddRecordModal
        open={showAddModal}
        onClose={() => setShowAddModal(false)}
        project={activeProject}
        existingCount={activeRecords.length}
        onCreate={async (rec) => {
          await addRecord(rec);
          pushToast({
            title: "Record added",
            description: `${rec.displayCode} created as Needs Review / Not Found.`,
            variant: "success",
          });
        }}
      />
    </div>
  );
}

function SortIcon({ active, dir }: { active: boolean; dir: "asc" | "desc" }) {
  if (!active) return <ArrowUpDown className="h-3 w-3 text-slate-600" />;
  return dir === "asc" ? (
    <ArrowUp className="h-3 w-3 text-cyan-400" />
  ) : (
    <ArrowDown className="h-3 w-3 text-cyan-400" />
  );
}

export default function DatabasePage() {
  return (
    <Suspense
      fallback={
        <div className="py-20 text-center text-xs text-slate-400">
          Loading database view...
        </div>
      }
    >
      <DatabaseContent />
    </Suspense>
  );
}
