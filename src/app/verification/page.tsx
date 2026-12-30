"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Search,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { useResearch } from "@/lib/store/research-store";
import { api } from "@/lib/services/api-client";
import { validateFieldVerificationTransition } from "@/lib/services/verification";
import { findKeyByPattern } from "@/lib/services/metrics";
import { formatDateTime, isValidHttpUrl } from "@/lib/services/utils";
import type {
  FieldDefinition,
  FieldRecord,
  ResearchRecord,
  VerificationStatus,
} from "@/lib/types/research";
import { PageHeader } from "@/components/layout/AppShell";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { Badge, StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input, Select, Textarea } from "@/components/ui/Input";
import { EmptyState } from "@/components/ui/States";

interface QueueItem {
  id: string;
  record: ResearchRecord;
  fieldDef: FieldDefinition;
  field: FieldRecord;
  status: VerificationStatus;
  priorityRank: number;
  cityValue: string;
  categoryValue: string;
  displayName: string;
}

const PRIORITY_RANK: Record<VerificationStatus, number> = {
  "Conflicting Evidence": 0,
  "Needs Review": 1,
  "Not Found": 2,
  Verified: 3,
};

export default function VerificationQueuePage() {
  const { state, activeProject, activeRecords, updateField, refreshActiveProject, pushToast } = useResearch();
  const [auditing, setAuditing] = useState(false);

  const [statusFilter, setStatusFilter] = useState<string>("Actionable");
  const [fieldFilter, setFieldFilter] = useState<string>("All");
  const [cityFilter, setCityFilter] = useState<string>("All");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedQueueId, setSelectedQueueId] = useState<string | null>(null);

  const [editValue, setEditValue] = useState("");
  const [editSourceUrl, setEditSourceUrl] = useState("");
  const [editEvidence, setEditEvidence] = useState("");
  const [editStatus, setEditStatus] = useState<VerificationStatus>("Needs Review");
  const [confirmed, setConfirmed] = useState(false);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [savingDecision, setSavingDecision] = useState(false);

  const queueItems = useMemo<QueueItem[]>(() => {
    if (!activeProject) return [];
    const nameKey = activeProject.fields[0]?.key ?? "full_name";
    const cityKey = findKeyByPattern(activeProject, /city|location/i);
    const catKey = findKeyByPattern(activeProject, /category/i);
    const items: QueueItem[] = [];

    for (const rec of activeRecords) {
      for (const def of activeProject.fields) {
        const field: FieldRecord = rec.fields[def.key] ?? {
          value: "",
          sourceUrl: "",
          supportingEvidence: "",
          status: "Not Found",
          lastCheckedAt: null,
          isDemoFixture: rec.isDemo,
          history: [],
        };
        items.push({
          id: `${rec.id}__${def.key}`,
          record: rec,
          fieldDef: def,
          field,
          status: field.status,
          priorityRank: PRIORITY_RANK[field.status],
          cityValue: cityKey ? rec.fields[cityKey]?.value ?? "" : "",
          categoryValue: catKey ? rec.fields[catKey]?.value ?? "" : "",
          displayName: rec.fields[nameKey]?.value || rec.displayCode,
        });
      }
    }

    return items.sort((a, b) => {
      if (a.priorityRank !== b.priorityRank) return a.priorityRank - b.priorityRank;
      return a.record.displayCode.localeCompare(b.record.displayCode);
    });
  }, [activeProject, activeRecords]);

  const counts = useMemo(() => {
    return {
      conflicts: queueItems.filter((i) => i.status === "Conflicting Evidence").length,
      review: queueItems.filter((i) => i.status === "Needs Review").length,
      notFound: queueItems.filter((i) => i.status === "Not Found").length,
      verified: queueItems.filter((i) => i.status === "Verified").length,
    };
  }, [queueItems]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return queueItems.filter((item) => {
      if (statusFilter === "Actionable" && item.status === "Verified") return false;
      if (
        statusFilter !== "All" &&
        statusFilter !== "Actionable" &&
        item.status !== statusFilter
      ) {
        return false;
      }
      if (fieldFilter !== "All" && item.fieldDef.key !== fieldFilter) return false;
      if (cityFilter !== "All" && item.cityValue !== cityFilter) return false;
      if (q) {
        const hay = `${item.record.displayCode} ${item.displayName} ${item.fieldDef.label} ${item.field.value} ${item.cityValue}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [queueItems, statusFilter, fieldFilter, cityFilter, searchQuery]);

  const selectedItem =
    filteredItems.find((i) => i.id === selectedQueueId) ?? filteredItems[0] ?? null;

  useEffect(() => {
    if (!selectedItem) return;
    setEditValue(selectedItem.field.value);
    setEditSourceUrl(selectedItem.field.sourceUrl);
    setEditEvidence(selectedItem.field.supportingEvidence);
    setEditStatus(selectedItem.field.status);
    setConfirmed(Boolean(selectedItem.field.sourceConfirmedByReviewer));
    setValidationErrors([]);
  }, [selectedItem]);

  if (!activeProject) {
    return (
      <EmptyState
        icon={<ShieldCheck className="h-5 w-5" />}
        title="No active project"
        description="Create or select a research project to triage its verification queue."
        action={
          <Link href="/projects/new">
            <Button variant="primary">Create Research Project</Button>
          </Link>
        }
      />
    );
  }

  async function applyDecision(nextStatus: VerificationStatus) {
    if (!selectedItem) return;

    const check = validateFieldVerificationTransition({
      fieldDef: selectedItem.fieldDef,
      nextStatus,
      value: editValue,
      sourceUrl: editSourceUrl,
      supportingEvidence: editEvidence,
      isAiGeneratedOnly:
        selectedItem.field.isAiGeneratedOnly &&
        editSourceUrl === selectedItem.field.sourceUrl,
      sourceConfirmedByReviewer: confirmed,
      policy: state.policy,
      isDemoFixture: selectedItem.record.isDemo,
    });

    if (!check.allowed) {
      setValidationErrors(check.errors);
      pushToast({
        title: "Cannot apply status",
        description: check.errors[0],
        variant: "error",
      });
      return;
    }

    setValidationErrors([]);
    const idx = filteredItems.findIndex((i) => i.id === selectedItem.id);
    setSavingDecision(true);

    try {
      await updateField({
        recordId: selectedItem.record.id,
        fieldKey: selectedItem.fieldDef.key,
        value: editValue.trim(),
        sourceUrl: editSourceUrl.trim(),
        supportingEvidence: editEvidence.trim(),
        status: nextStatus,
        sourceConfirmedByReviewer: confirmed,
        note: `Reviewed in Verification Queue → ${nextStatus}.`,
      });

      pushToast({
        title: `${selectedItem.record.displayCode} · ${selectedItem.fieldDef.label}`,
        description: `Marked ${nextStatus}.`,
        variant: nextStatus === "Verified" ? "success" : "info",
      });

      const nextCandidate = filteredItems[idx + 1] ?? filteredItems[0];
      if (nextCandidate && nextCandidate.id !== selectedItem.id) {
        setSelectedQueueId(nextCandidate.id);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to save verification status.";
      setValidationErrors([msg]);
      pushToast({
        title: "Could not save status",
        description: msg,
        variant: "error",
      });
    } finally {
      setSavingDecision(false);
    }
  }

  async function handleAuditInvalid() {
    if (!activeProject) return;
    setAuditing(true);
    try {
      const res = await api.auditAndReresearch(activeProject.id, true);
      await refreshActiveProject();
      pushToast({
        title: "Name & data quality audit completed",
        description: `Preserved ${res.preserved}, recovered ${res.recovered} individual(s), marked ${res.markedNotFound} unresolved as Not Found, normalized ${res.categoriesNormalized} category labels.`,
        variant: "success",
      });
    } catch (err) {
      pushToast({
        title: "Audit failed",
        description: err instanceof Error ? err.message : "Backend error.",
        variant: "error",
      });
    } finally {
      setAuditing(false);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Source Integrity & Audit"
        title="Verification Queue"
        description="Inspect extracted values, original source URLs, and supporting evidence. AI-generated statements and phone-inferred WhatsApp claims are strictly blocked from Verified status."
        actions={
          <Button
            variant="secondary"
            size="sm"
            loading={auditing}
            onClick={handleAuditInvalid}
          >
            Audit &amp; Re-research Invalid Names
          </Button>
        }
      />

      {/* Queue Metrics Strip */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => setStatusFilter("Conflicting Evidence")}
          className="rounded-xl border border-rose-500/25 bg-[#121322] p-4 text-left transition-colors hover:border-rose-500/50 cursor-pointer"
        >
          <div className="text-[11px] font-medium uppercase tracking-wider text-rose-300">
            Conflicting Evidence
          </div>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-white tabular-nums">
            {counts.conflicts}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400">Priority 1 · Resolve source mismatch</div>
        </button>
        <button
          type="button"
          onClick={() => setStatusFilter("Needs Review")}
          className="rounded-xl border border-amber-500/25 bg-[#141722] p-4 text-left transition-colors hover:border-amber-500/50 cursor-pointer"
        >
          <div className="text-[11px] font-medium uppercase tracking-wider text-amber-300">
            Needs Review
          </div>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-white tabular-nums">
            {counts.review}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400">Priority 2 · Confirm primary source</div>
        </button>
        <button
          type="button"
          onClick={() => setStatusFilter("Not Found")}
          className="rounded-xl border border-slate-700/80 bg-[#0d1525] p-4 text-left transition-colors hover:border-slate-500 cursor-pointer"
        >
          <div className="text-[11px] font-medium uppercase tracking-wider text-slate-300">
            Not Found
          </div>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-white tabular-nums">
            {counts.notFound}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400">Priority 3 · Requires source discovery</div>
        </button>
        <button
          type="button"
          onClick={() => setStatusFilter("Verified")}
          className="rounded-xl border border-emerald-500/25 bg-[#0d1a22] p-4 text-left transition-colors hover:border-emerald-500/50 cursor-pointer"
        >
          <div className="text-[11px] font-medium uppercase tracking-wider text-emerald-300">
            Verified Fields
          </div>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-white tabular-nums">
            {counts.verified}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400">Backed by URL + evidence + sign-off</div>
        </button>
      </div>

      {/* Filters */}
      <Card className="p-4">
        <div className="grid gap-3 md:grid-cols-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
            <Input
              aria-label="Search verification queue"
              placeholder="Search record, field, or value..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9"
            />
          </div>
          <Select
            aria-label="Filter queue by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="Actionable">All Actionable (Unverified)</option>
            <option value="Conflicting Evidence">Conflicting Evidence</option>
            <option value="Needs Review">Needs Review</option>
            <option value="Not Found">Not Found</option>
            <option value="Verified">Verified</option>
            <option value="All">All Fields</option>
          </Select>
          <Select
            aria-label="Filter queue by field"
            value={fieldFilter}
            onChange={(e) => setFieldFilter(e.target.value)}
          >
            <option value="All">All Database Fields</option>
            {activeProject.fields.map((f) => (
              <option key={f.key} value={f.key}>
                {f.label}
              </option>
            ))}
          </Select>
          <Select
            aria-label="Filter queue by city"
            value={cityFilter}
            onChange={(e) => setCityFilter(e.target.value)}
          >
            <option value="All">All Cities</option>
            {activeProject.locations.map((l) => (
              <option key={l.id} value={l.city}>
                {l.city}
              </option>
            ))}
          </Select>
        </div>
      </Card>

      {/* Split Triage Workspace */}
      {filteredItems.length === 0 ? (
        <EmptyState
          icon={<CheckCircle2 className="h-5 w-5 text-emerald-400" />}
          title="No queue items match this filter"
          description="Try switching to All Actionable or All Fields to inspect other records."
          action={
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setStatusFilter("All");
                setFieldFilter("All");
                setCityFilter("All");
                setSearchQuery("");
              }}
            >
              Show All Fields
            </Button>
          }
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-12">
          {/* Left Scrollable Queue */}
          <Card className="lg:col-span-5 flex flex-col overflow-hidden max-h-[680px]">
            <div className="border-b border-slate-800 bg-[#09101d] px-4 py-3 text-xs font-medium text-slate-300 flex items-center justify-between">
              <span>Queue Items ({filteredItems.length})</span>
              <span className="text-[11px] text-slate-500">Sorted by severity</span>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-slate-800/75">
              {filteredItems.slice(0, 80).map((item) => {
                const isSelected = selectedItem?.id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedQueueId(item.id)}
                    className={`w-full px-4 py-3.5 text-left transition-colors cursor-pointer ${
                      isSelected
                        ? "bg-blue-500/12 border-l-2 border-l-cyan-400"
                        : "hover:bg-slate-800/35 border-l-2 border-l-transparent"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[11px] font-semibold text-cyan-300">
                            {item.record.displayCode}
                          </span>
                          <span className="truncate text-[11px] text-slate-400">
                            {item.cityValue}
                          </span>
                        </div>
                        <div className="mt-0.5 truncate text-xs font-medium text-slate-100">
                          {item.fieldDef.label}
                        </div>
                      </div>
                      <StatusBadge status={item.status} />
                    </div>
                    <div className="mt-1.5 flex items-center justify-between gap-2">
                      <span className="truncate text-[11px] text-slate-400">
                        {item.field.value || "(Empty / Not Found)"}
                      </span>
                      {item.field.isAiGeneratedOnly && (
                        <Badge variant="warning">AI-only</Badge>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </Card>

          {/* Right Evidence Inspector */}
          {selectedItem && (
            <Card className="lg:col-span-7 flex flex-col">
              <CardHeader
                title={`${selectedItem.displayName} — ${selectedItem.fieldDef.label}`}
                subtitle={`${selectedItem.record.displayCode} · ${selectedItem.categoryValue} · Last checked: ${formatDateTime(selectedItem.field.lastCheckedAt)}`}
                action={<StatusBadge status={selectedItem.status} />}
              />
              <CardContent className="space-y-4">
                {selectedItem.record.isDemo && (
                  <div className="rounded-lg border border-dashed border-cyan-500/35 bg-cyan-500/6 px-3.5 py-2.5 text-[11px] text-cyan-100">
                    Synthetic Demonstration Fixture (RFC-2606 placeholders). Changes update your local browser session to exercise verification rules.
                  </div>
                )}

                {selectedItem.fieldDef.nonInferrableNote && (
                  <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/8 px-3.5 py-2.5 text-[11px] text-amber-200">
                    <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                    <span>{selectedItem.fieldDef.nonInferrableNote}</span>
                  </div>
                )}

                {selectedItem.field.isAiGeneratedOnly && (
                  <div className="flex items-start gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-[11px] text-amber-100">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                    <span>
                      <strong>Policy Guard:</strong> This value is flagged as AI-generated without a primary citation. It cannot be marked Verified until backed by an independent source URL and human confirmation.
                    </span>
                  </div>
                )}

                {selectedItem.field.conflictingCandidates &&
                  selectedItem.field.conflictingCandidates.length > 0 && (
                    <div className="space-y-2 rounded-lg border border-rose-500/30 bg-rose-500/6 p-3.5">
                      <div className="text-xs font-semibold text-rose-200">
                        Conflicting Source Candidates
                      </div>
                      <div className="grid gap-2.5 sm:grid-cols-2">
                        {selectedItem.field.conflictingCandidates.map((cand) => (
                          <div
                            key={cand.id}
                            className="rounded-lg border border-slate-700/80 bg-[#09101d] p-3 text-[11px] space-y-2"
                          >
                            <div className="font-semibold text-slate-100 break-words">
                              {cand.value}
                            </div>
                            <p className="text-slate-400 leading-relaxed">
                              {cand.supportingEvidence}
                            </p>
                            <div className="flex items-center justify-between pt-1">
                              {isValidHttpUrl(cand.sourceUrl) && (
                                <a
                                  href={cand.sourceUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-cyan-400 hover:text-cyan-300"
                                >
                                  Inspect source
                                  <ExternalLink className="h-3 w-3" />
                                </a>
                              )}
                              <Button
                                variant="subtle"
                                size="xs"
                                onClick={() => {
                                  setEditValue(cand.value);
                                  setEditSourceUrl(cand.sourceUrl);
                                  setEditEvidence(cand.supportingEvidence);
                                }}
                              >
                                Adopt value
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                <div className="grid gap-3 sm:grid-cols-2">
                  {selectedItem.fieldDef.type === "whatsapp_tri_state" ? (
                    <Select
                      label="WhatsApp Available? (Strict Tri-State)"
                      value={editValue || "Unknown"}
                      onChange={(e) => setEditValue(e.target.value)}
                    >
                      <option value="Unknown">Unknown (Unconfirmed)</option>
                      <option value="Yes">Yes (Explicitly Confirmed)</option>
                      <option value="No">No (Explicitly Confirmed)</option>
                      <option value="Not Found">Not Found</option>
                    </Select>
                  ) : selectedItem.fieldDef.type === "select" &&
                    selectedItem.fieldDef.options?.length ? (
                    <Select
                      label="Extracted Value"
                      value={editValue}
                      onChange={(e) => setEditValue(e.target.value)}
                    >
                      <option value="">-- Empty --</option>
                      {selectedItem.fieldDef.options.map((o) => (
                        <option key={o} value={o}>
                          {o}
                        </option>
                      ))}
                    </Select>
                  ) : (
                    <Input
                      label="Extracted Value"
                      value={editValue}
                      onChange={(e) => setEditValue(e.target.value)}
                      placeholder="Empty if not found"
                    />
                  )}

                  <Select
                    label="Target Status"
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as VerificationStatus)}
                  >
                    <option value="Needs Review">Needs Review</option>
                    <option value="Verified">Verified</option>
                    <option value="Conflicting Evidence">Conflicting Evidence</option>
                    <option value="Not Found">Not Found</option>
                  </Select>
                </div>

                <div className="flex items-end gap-2">
                  <div className="flex-1">
                    <Input
                      label="Original Source URL"
                      placeholder="https://official-primary-source.example/page"
                      className="font-mono text-xs"
                      value={editSourceUrl}
                      onChange={(e) => setEditSourceUrl(e.target.value)}
                    />
                  </div>
                  {isValidHttpUrl(editSourceUrl) && (
                    <a
                      href={editSourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-700 bg-[#121c30] px-3 text-xs text-cyan-300 hover:border-cyan-400"
                    >
                      Open
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                </div>

                <Textarea
                  label="Supporting Evidence"
                  rows={3}
                  placeholder="Quote or factual observation directly from the cited primary source..."
                  value={editEvidence}
                  onChange={(e) => setEditEvidence(e.target.value)}
                />

                <label className="flex items-center gap-2 rounded-lg border border-slate-800 bg-[#09101d] px-3.5 py-2.5 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={confirmed}
                    onChange={(e) => setConfirmed(e.target.checked)}
                    className="accent-emerald-500"
                  />
                  I verified this value directly against the cited primary source (not AI-generated only)
                </label>

                {validationErrors.length > 0 && (
                  <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-[11px] text-rose-200 space-y-1">
                    {validationErrors.map((err) => (
                      <div key={err}>{err}</div>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-4">
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={() => applyDecision("Conflicting Evidence")}
                    >
                      Flag Conflict
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => applyDecision("Not Found")}
                    >
                      Mark Not Found
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => applyDecision("Needs Review")}
                    >
                      Keep Needs Review
                    </Button>
                  </div>
                  <Button
                    variant="primary"
                    size="sm"
                    loading={savingDecision}
                    iconLeft={<CheckCircle2 className="h-4 w-4" />}
                    onClick={() => applyDecision("Verified")}
                  >
                    Mark Verified
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
