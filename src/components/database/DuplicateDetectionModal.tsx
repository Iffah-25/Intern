"use client";

import React, { useEffect, useState } from "react";
import { GitMerge, X } from "lucide-react";
import type {
  DuplicateMatch,
  FieldRecord,
  ResearchProject,
  ResearchRecord,
} from "@/lib/types/research";
import { Modal } from "@/components/ui/Overlay";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";

export function DuplicateDetectionModal({
  open,
  onClose,
  matches,
  records,
  project,
  onMerge,
  onDismiss,
}: {
  open: boolean;
  onClose: () => void;
  matches: DuplicateMatch[];
  records: ResearchRecord[];
  project: ResearchProject;
  onMerge: (keepId: string, removeId: string, mergedFields: Record<string, FieldRecord>) => void;
  onDismiss: (aId: string, bId: string) => void;
}) {
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null);
  const [fieldChoices, setFieldChoices] = useState<Record<string, "A" | "B">>({});

  const activeMatch =
    matches.find((m) => m.id === selectedMatchId) ?? matches[0] ?? null;

  const recA = activeMatch ? records.find((r) => r.id === activeMatch.recordAId) : undefined;
  const recB = activeMatch ? records.find((r) => r.id === activeMatch.recordBId) : undefined;

  useEffect(() => {
    if (!activeMatch || !recA || !recB) return;
    const defaults: Record<string, "A" | "B"> = {};
    for (const f of project.fields) {
      const aVal = recA.fields[f.key]?.value ?? "";
      const bVal = recB.fields[f.key]?.value ?? "";
      const aStatus = recA.fields[f.key]?.status ?? "Not Found";
      const bStatus = recB.fields[f.key]?.status ?? "Not Found";
      if (aStatus === "Verified" && bStatus !== "Verified") defaults[f.key] = "A";
      else if (bStatus === "Verified" && aStatus !== "Verified") defaults[f.key] = "B";
      else if (!aVal && bVal) defaults[f.key] = "B";
      else defaults[f.key] = "A";
    }
    setFieldChoices(defaults);
  }, [activeMatch, recA, recB, project.fields]);

  function handleExecuteMerge() {
    if (!recA || !recB) return;
    const mergedFields: Record<string, FieldRecord> = {};
    for (const f of project.fields) {
      const pick = fieldChoices[f.key] ?? "A";
      mergedFields[f.key] = (pick === "A" ? recA.fields[f.key] : recB.fields[f.key]) ?? {
        value: "",
        sourceUrl: "",
        supportingEvidence: "",
        status: "Not Found",
        lastCheckedAt: null,
        isDemoFixture: recA.isDemo || recB.isDemo,
        history: [],
      };
    }
    onMerge(recA.id, recB.id, mergedFields);
    setSelectedMatchId(null);
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Duplicate Detection & Merge"
      subtitle="Matches evaluated using normalized name, email, phone digits, LinkedIn URL, and organisation + city"
      maxWidthClass="max-w-4xl"
      footer={
        <>
          <Button variant="secondary" size="sm" onClick={onClose}>
            Close
          </Button>
          {activeMatch && recA && recB && (
            <>
              <Button
                variant="ghost"
                size="sm"
                iconLeft={<X className="h-3.5 w-3.5" />}
                onClick={() => onDismiss(recA.id, recB.id)}
              >
                Keep Both (Not Duplicate)
              </Button>
              <Button
                variant="primary"
                size="sm"
                iconLeft={<GitMerge className="h-3.5 w-3.5" />}
                onClick={handleExecuteMerge}
              >
                Merge into {recA.displayCode}
              </Button>
            </>
          )}
        </>
      }
    >
      {matches.length === 0 || !activeMatch || !recA || !recB ? (
        <div className="py-10 text-center text-xs text-slate-400">
          No potential duplicate pairs detected in the current project dataset.
        </div>
      ) : (
        <div className="space-y-4">
          {matches.length > 1 && (
            <div className="flex flex-wrap gap-2">
              {matches.map((m) => {
                const a = records.find((r) => r.id === m.recordAId);
                const b = records.find((r) => r.id === m.recordBId);
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setSelectedMatchId(m.id)}
                    className={`rounded-md border px-3 py-1.5 text-xs cursor-pointer ${
                      activeMatch.id === m.id
                        ? "border-cyan-400 bg-cyan-500/12 text-white"
                        : "border-slate-700 bg-[#09101d] text-slate-300"
                    }`}
                  >
                    {a?.displayCode} ↔ {b?.displayCode} ({m.confidence}%)
                  </button>
                );
              })}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/8 px-4 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="warning">{activeMatch.confidence}% match confidence</Badge>
              <span className="text-amber-100">{activeMatch.reasons.join(" · ")}</span>
            </div>
            <span className="text-[11px] text-slate-300">
              Select which value to retain per field
            </span>
          </div>

          <div className="overflow-x-auto rounded-lg border border-slate-800">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 bg-[#09101d] text-[11px] uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="px-3 py-2.5 font-medium">Field</th>
                  <th className="px-3 py-2.5 font-medium">Keep: {recA.displayCode}</th>
                  <th className="px-3 py-2.5 font-medium">Candidate: {recB.displayCode}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {project.fields.map((f) => {
                  const aVal = recA.fields[f.key]?.value || "(empty)";
                  const bVal = recB.fields[f.key]?.value || "(empty)";
                  const pick = fieldChoices[f.key] ?? "A";
                  return (
                    <tr key={f.key}>
                      <td className="px-3 py-2 font-medium text-slate-300 whitespace-nowrap">
                        {f.label}
                      </td>
                      <td className="px-3 py-2">
                        <button
                          type="button"
                          onClick={() => setFieldChoices((prev) => ({ ...prev, [f.key]: "A" }))}
                          className={`w-full rounded-md border px-2.5 py-1.5 text-left text-[11px] transition-colors cursor-pointer ${
                            pick === "A"
                              ? "border-blue-500 bg-blue-500/15 text-white"
                              : "border-slate-800 bg-[#09101d] text-slate-400 hover:border-slate-700"
                          }`}
                        >
                          {aVal}
                        </button>
                      </td>
                      <td className="px-3 py-2">
                        <button
                          type="button"
                          onClick={() => setFieldChoices((prev) => ({ ...prev, [f.key]: "B" }))}
                          className={`w-full rounded-md border px-2.5 py-1.5 text-left text-[11px] transition-colors cursor-pointer ${
                            pick === "B"
                              ? "border-cyan-500 bg-cyan-500/15 text-white"
                              : "border-slate-800 bg-[#09101d] text-slate-400 hover:border-slate-700"
                          }`}
                        >
                          {bVal}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Modal>
  );
}
