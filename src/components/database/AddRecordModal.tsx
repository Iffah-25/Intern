"use client";

import React, { useState } from "react";
import { Plus } from "lucide-react";
import type { FieldRecord, ResearchProject, ResearchRecord } from "@/lib/types/research";
import { generateId } from "@/lib/services/utils";
import { Modal } from "@/components/ui/Overlay";
import { Button } from "@/components/ui/Button";
import { Input, Select, Textarea } from "@/components/ui/Input";

export function AddRecordModal({
  open,
  onClose,
  project,
  existingCount,
  onCreate,
}: {
  open: boolean;
  onClose: () => void;
  project: ResearchProject;
  existingCount: number;
  onCreate: (record: ResearchRecord) => Promise<void>;
}) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [sourceUrl, setSourceUrl] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const firstRequired = project.fields.find((f) => f.required) ?? project.fields[0];
    if (firstRequired && !(values[firstRequired.key] ?? "").trim()) {
      setError(`${firstRequired.label} is required.`);
      return;
    }

    const now = new Date().toISOString();
    const fields: Record<string, FieldRecord> = {};

    for (const f of project.fields) {
      const rawVal =
        f.type === "whatsapp_tri_state"
          ? values[f.key] || "Unknown"
          : (values[f.key] ?? "").trim();

      const hasValue = Boolean(rawVal) && rawVal !== "Unknown" && rawVal !== "Not Found";
      fields[f.key] = {
        value: rawVal,
        sourceUrl: hasValue ? sourceUrl.trim() : "",
        supportingEvidence: hasValue
          ? "Manually entered record — awaiting independent primary source verification."
          : f.type === "whatsapp_tri_state"
            ? "Unconfirmed. WhatsApp availability is never inferred from a phone number."
            : "",
        // Strict rule: new records enter as Needs Review or Not Found — never auto-Verified.
        status: hasValue ? "Needs Review" : "Not Found",
        lastCheckedAt: null,
        isDemoFixture: false,
        sourceConfirmedByReviewer: false,
        history: [
          {
            id: generateId("hist"),
            timestamp: now,
            actor: "Analyst",
            action: "extracted",
            newValue: rawVal || null,
            newStatus: hasValue ? "Needs Review" : "Not Found",
            note: "Manual entry created via Database modal.",
          },
        ],
      };
    }

    const record: ResearchRecord = {
      id: generateId("rec"),
      projectId: project.id,
      isDemo: false,
      displayCode: `RP-${String(existingCount + 1).padStart(3, "0")}`,
      fields,
      tags: ["Manual Entry"],
      notes: notes.trim(),
      createdAt: now,
      updatedAt: now,
    };

    setSaving(true);
    try {
      await onCreate(record);
      setValues({});
      setSourceUrl("");
      setNotes("");
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save record.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add Record Manually"
      subtitle="All newly entered fields start as Needs Review or Not Found — never automatically Verified."
      maxWidthClass="max-w-2xl"
      footer={
        <>
          <Button variant="secondary" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            size="sm"
            type="submit"
            form="add-record-form"
            loading={saving}
            iconLeft={<Plus className="h-3.5 w-3.5" />}
          >
            Save Record
          </Button>
        </>
      }
    >
      <form id="add-record-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="grid gap-3.5 sm:grid-cols-2">
          {project.fields.map((f) => {
            if (f.type === "select" && f.options?.length) {
              return (
                <Select
                  key={f.key}
                  label={`${f.label}${f.required ? " *" : ""}`}
                  value={values[f.key] ?? ""}
                  onChange={(e) =>
                    setValues((prev) => ({ ...prev, [f.key]: e.target.value }))
                  }
                >
                  <option value="">-- Select --</option>
                  {f.options.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </Select>
              );
            }
            if (f.type === "whatsapp_tri_state") {
              return (
                <Select
                  key={f.key}
                  label={f.label}
                  hint="Never infer from phone number"
                  value={values[f.key] ?? "Unknown"}
                  onChange={(e) =>
                    setValues((prev) => ({ ...prev, [f.key]: e.target.value }))
                  }
                >
                  <option value="Unknown">Unknown (Unconfirmed)</option>
                  <option value="Yes">Yes (Only if explicitly published)</option>
                  <option value="No">No</option>
                  <option value="Not Found">Not Found</option>
                </Select>
              );
            }
            return (
              <Input
                key={f.key}
                label={`${f.label}${f.required ? " *" : ""}`}
                value={values[f.key] ?? ""}
                onChange={(e) =>
                  setValues((prev) => ({ ...prev, [f.key]: e.target.value }))
                }
                placeholder={f.type === "url" ? "https://..." : ""}
              />
            );
          })}
        </div>

        <Input
          label="Initial Source URL (Applied to non-empty fields)"
          placeholder="https://official-website-or-google-maps-link"
          value={sourceUrl}
          onChange={(e) => setSourceUrl(e.target.value)}
        />

        <Textarea
          label="Research Notes"
          rows={2}
          placeholder="Context or follow-up items for the reviewer..."
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />

        {error && <p className="text-xs text-rose-400">{error}</p>}
      </form>
    </Modal>
  );
}
