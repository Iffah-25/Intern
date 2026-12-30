"use client";

import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  History,
  Save,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import type {
  FieldDefinition,
  ResearchProject,
  ResearchRecord,
  VerificationStatus,
} from "@/lib/types/research";
import { useResearch } from "@/lib/store/research-store";
import {
  getRecordAggregateStatus,
  validateFieldVerificationTransition,
} from "@/lib/services/verification";
import { formatDateTime, isValidHttpUrl } from "@/lib/services/utils";
import { Badge, StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Drawer } from "@/components/ui/Overlay";
import { Input, Select, Textarea } from "@/components/ui/Input";

function FieldEditorCard({
  record,
  fieldDef,
}: {
  record: ResearchRecord;
  fieldDef: FieldDefinition;
}) {
  const { state, updateField, pushToast } = useResearch();
  const current = record.fields[fieldDef.key];

  const [value, setValue] = useState(current?.value ?? "");
  const [sourceUrl, setSourceUrl] = useState(current?.sourceUrl ?? "");
  const [evidence, setEvidence] = useState(current?.supportingEvidence ?? "");
  const [status, setStatus] = useState<VerificationStatus>(
    current?.status ?? "Not Found"
  );
  const [confirmed, setConfirmed] = useState(
    Boolean(current?.sourceConfirmedByReviewer)
  );
  const [errors, setErrors] = useState<string[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setValue(current?.value ?? "");
    setSourceUrl(current?.sourceUrl ?? "");
    setEvidence(current?.supportingEvidence ?? "");
    setStatus(current?.status ?? "Not Found");
    setConfirmed(Boolean(current?.sourceConfirmedByReviewer));
    setErrors([]);
    setWarnings([]);
  }, [
    record.id,
    fieldDef.key,
    current?.value,
    current?.sourceUrl,
    current?.supportingEvidence,
    current?.status,
    current?.sourceConfirmedByReviewer,
  ]);

  const isDirty =
    value !== (current?.value ?? "") ||
    sourceUrl !== (current?.sourceUrl ?? "") ||
    evidence !== (current?.supportingEvidence ?? "") ||
    status !== (current?.status ?? "Not Found") ||
    confirmed !== Boolean(current?.sourceConfirmedByReviewer);

  async function handleSave() {
    const check = validateFieldVerificationTransition({
      fieldDef,
      nextStatus: status,
      value,
      sourceUrl,
      supportingEvidence: evidence,
      isAiGeneratedOnly: current?.isAiGeneratedOnly && sourceUrl === current?.sourceUrl,
      sourceConfirmedByReviewer: confirmed,
      policy: state.policy,
      isDemoFixture: record.isDemo,
    });

    setWarnings(check.warnings);
    if (!check.allowed) {
      setErrors(check.errors);
      pushToast({
        title: "Verification rule blocked update",
        description: check.errors[0],
        variant: "error",
      });
      return;
    }

    setErrors([]);
    setSaving(true);
    try {
      await updateField({
        recordId: record.id,
        fieldKey: fieldDef.key,
        value: value.trim(),
        sourceUrl: sourceUrl.trim(),
        supportingEvidence: evidence.trim(),
        status,
        sourceConfirmedByReviewer: confirmed,
        note: record.isDemo
          ? "Updated during demonstration review."
          : "Updated via Record Inspector.",
      });

      pushToast({
        title: `${fieldDef.label} saved`,
        description: `Status set to ${status}.`,
        variant: status === "Verified" ? "success" : "info",
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to persist field update.";
      setErrors([msg]);
      pushToast({
        title: "Could not save field",
        description: msg,
        variant: "error",
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rounded-xl border border-slate-800/90 bg-[#0d1525] p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="text-xs font-semibold text-slate-100">
              {fieldDef.label}
            </h4>
            {fieldDef.required && (
              <span className="text-[10px] font-medium uppercase tracking-wider text-slate-500">
                Required
              </span>
            )}
            {current?.isAiGeneratedOnly && (
              <Badge variant="warning">AI-Only Unverified</Badge>
            )}
          </div>
          <p className="mt-0.5 font-mono text-[10px] text-slate-500">
            Last checked: {formatDateTime(current?.lastCheckedAt)}
          </p>
        </div>
        <StatusBadge status={current?.status ?? "Not Found"} />
      </div>

      {fieldDef.nonInferrableNote && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/8 px-3 py-2 text-[11px] text-amber-200">
          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
          <span>{fieldDef.nonInferrableNote}</span>
        </div>
      )}

      {current?.conflictingCandidates && current.conflictingCandidates.length > 0 && (
        <div className="space-y-2 rounded-lg border border-rose-500/30 bg-rose-500/6 p-3">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-rose-200">
            <AlertTriangle className="h-3.5 w-3.5 text-rose-400" />
            Conflicting source candidates detected
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {current.conflictingCandidates.map((cand) => (
              <div
                key={cand.id}
                className="rounded-md border border-slate-700/70 bg-[#09101d] p-2.5 text-[11px]"
              >
                <div className="font-medium text-slate-100 break-words">{cand.value}</div>
                <p className="mt-1 text-slate-400 leading-relaxed">
                  {cand.supportingEvidence}
                </p>
                <div className="mt-2 flex items-center justify-between gap-2">
                  {isValidHttpUrl(cand.sourceUrl) && (
                    <a
                      href={cand.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-cyan-400 hover:text-cyan-300"
                    >
                      Source
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setValue(cand.value);
                      setSourceUrl(cand.sourceUrl);
                      setEvidence(cand.supportingEvidence);
                      setStatus("Needs Review");
                    }}
                    className="rounded border border-slate-700 px-2 py-0.5 text-[10px] font-medium text-slate-200 hover:border-cyan-400 hover:text-cyan-200 cursor-pointer"
                  >
                    Use candidate
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        {fieldDef.type === "select" && fieldDef.options?.length ? (
          <Select
            label="Extracted Value"
            value={value}
            onChange={(e) => setValue(e.target.value)}
          >
            <option value="">-- Not recorded --</option>
            {fieldDef.options.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </Select>
        ) : fieldDef.type === "whatsapp_tri_state" ? (
          <Select
            label="WhatsApp Available? (Do Not Infer)"
            value={value || "Unknown"}
            onChange={(e) => setValue(e.target.value)}
          >
            <option value="Unknown">Unknown (Unconfirmed)</option>
            <option value="Yes">Yes (Explicitly Confirmed)</option>
            <option value="No">No (Explicitly Confirmed)</option>
            <option value="Not Found">Not Found</option>
          </Select>
        ) : (
          <Input
            label="Extracted Value"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="Leave empty if not found"
          />
        )}

        <Select
          label="Verification Status"
          value={status}
          onChange={(e) => setStatus(e.target.value as VerificationStatus)}
        >
          <option value="Needs Review">Needs Review</option>
          <option value="Verified">Verified</option>
          <option value="Not Found">Not Found</option>
          <option value="Conflicting Evidence">Conflicting Evidence</option>
        </Select>
      </div>

      <div className="space-y-2">
        <div className="flex items-end gap-2">
          <div className="flex-1">
            <Input
              label="Original Source URL"
              placeholder="https://official-clinic-or-directory.example/profile"
              value={sourceUrl}
              onChange={(e) => setSourceUrl(e.target.value)}
              className="font-mono text-xs"
            />
          </div>
          {isValidHttpUrl(sourceUrl) && (
            <a
              href={sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-9 shrink-0 items-center gap-1 rounded-lg border border-slate-700 bg-[#121c30] px-2.5 text-xs text-cyan-300 hover:border-cyan-400"
              title="Open source URL in new tab"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
        </div>

        <Textarea
          label="Supporting Evidence"
          rows={2}
          placeholder="Direct quote or factual observation from the cited primary source..."
          value={evidence}
          onChange={(e) => setEvidence(e.target.value)}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <label className="inline-flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
            className="rounded border-slate-600 bg-slate-900 accent-emerald-500"
          />
          I directly checked the cited primary source (not AI-generated only)
        </label>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowHistory((v) => !v)}
            className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] text-slate-400 hover:bg-slate-800 hover:text-slate-200 cursor-pointer"
          >
            <History className="h-3 w-3" />
            History ({current?.history.length ?? 0})
          </button>
          <Button
            variant={isDirty ? "primary" : "secondary"}
            size="xs"
            disabled={!isDirty}
            loading={saving}
            onClick={handleSave}
            iconLeft={
              status === "Verified" ? (
                <CheckCircle2 className="h-3.5 w-3.5" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )
            }
          >
            Save Field
          </Button>
        </div>
      </div>

      {errors.length > 0 && (
        <ul className="space-y-1 rounded-lg border border-rose-500/35 bg-rose-500/8 px-3 py-2 text-[11px] text-rose-200">
          {errors.map((err) => (
            <li key={err}>{err}</li>
          ))}
        </ul>
      )}

      {warnings.length > 0 && errors.length === 0 && (
        <ul className="space-y-1 rounded-lg border border-amber-500/30 bg-amber-500/8 px-3 py-2 text-[11px] text-amber-200">
          {warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}

      {showHistory && current && (
        <div className="border-t border-slate-800 pt-3 space-y-1.5">
          {current.history.map((h) => (
            <div
              key={h.id}
              className="flex items-start justify-between gap-2 text-[10px] text-slate-400"
            >
              <div>
                <span className="font-medium text-slate-300">{h.actor}</span>{" "}
                <span>· {h.action.replace(/_/g, " ")}</span>
                {h.newStatus && (
                  <span className="text-cyan-300"> → {h.newStatus}</span>
                )}
                {h.note && <div className="text-slate-500">{h.note}</div>}
              </div>
              <span className="shrink-0 font-mono text-slate-500 tabular-nums">
                {formatDateTime(h.timestamp)}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function RecordInspectorDrawer({
  record,
  project,
  open,
  onClose,
  onDelete,
}: {
  record: ResearchRecord | null;
  project: ResearchProject;
  open: boolean;
  onClose: () => void;
  onDelete: (id: string) => void;
}) {
  if (!record) {
    return (
      <Drawer open={false} onClose={onClose} title="Record Inspector">
        {null}
      </Drawer>
    );
  }

  const nameKey = project.fields[0]?.key ?? "full_name";
  const displayName = record.fields[nameKey]?.value || record.displayCode;
  const aggStatus = getRecordAggregateStatus(record, project.fields);

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={displayName}
      subtitle={`${record.displayCode} · Updated ${formatDateTime(record.updatedAt)}`}
      badge={
        <>
          {record.isDemo && <Badge variant="demo">Demo Fixture</Badge>}
          <StatusBadge status={aggStatus} />
        </>
      }
      widthClass="max-w-3xl"
      footer={
        <>
          <Button
            variant="danger"
            size="sm"
            iconLeft={<Trash2 className="h-3.5 w-3.5" />}
            onClick={() => {
              onDelete(record.id);
              onClose();
            }}
          >
            Delete Record
          </Button>
          <Button variant="secondary" size="sm" onClick={onClose}>
            Close Inspector
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {record.isDemo && (
          <div className="rounded-lg border border-dashed border-cyan-500/35 bg-cyan-500/5 px-3.5 py-2.5 text-[11px] leading-relaxed text-cyan-100/90">
            <strong>Synthetic Demonstration Fixture:</strong> Uses RFC-2606 placeholder domains and non-routable sample numbers. Saving a field updates your local session to test the verification workflow without fabricating live research.
          </div>
        )}

        {record.notes && (
          <div className="rounded-lg border border-slate-800 bg-[#09101d] px-3.5 py-2.5 text-xs text-slate-300">
            <span className="font-medium text-slate-400">Notes: </span>
            {record.notes}
          </div>
        )}

        <div className="space-y-3">
          {project.fields.map((fieldDef) => (
            <FieldEditorCard
              key={fieldDef.key}
              record={record}
              fieldDef={fieldDef}
            />
          ))}
        </div>
      </div>
    </Drawer>
  );
}
