"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  CheckCircle2,
  FileUp,
  Info,
  Plus,
  Trash2,
} from "lucide-react";
import { PROJECT_TEMPLATES } from "@/data/templates/nbric-healthcare";
import { useResearch } from "@/lib/store/research-store";
import { api, type PdfExtractionPreview } from "@/lib/services/api-client";
import {
  formatFileSize,
  generateId,
  sanitizeSlugKey,
} from "@/lib/services/utils";
import type {
  CategoryDefinition,
  FieldDefinition,
  FieldType,
  ProjectDocument,
  ResearchProject,
  TargetLocation,
} from "@/lib/types/research";
import { PageHeader } from "@/components/layout/AppShell";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { Input, Select, Textarea } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";

const DEFAULT_BLANK_FIELDS: FieldDefinition[] = [
  { key: "entity_name", label: "Entity / Full Name", type: "text", required: true, verificationRequired: true, width: 220 },
  { key: "professional_category", label: "Category", type: "select", required: true, verificationRequired: true, options: [], width: 180 },
  { key: "city", label: "City", type: "select", required: true, verificationRequired: true, options: [], width: 140 },
  { key: "state", label: "State / Region", type: "text", required: false, verificationRequired: false, width: 140 },
  { key: "email", label: "Email Address", type: "email", required: false, verificationRequired: true, width: 220 },
  { key: "source_link", label: "Primary Source URL", type: "url", required: true, verificationRequired: true, width: 240 },
];

export default function NewProjectPage() {
  const router = useRouter();
  const { createProject, attachAndParsePdf, pushToast } = useResearch();

  const [creationMode, setCreationMode] = useState<"manual" | "pdf">("manual");
  const [name, setName] = useState("");
  const [client, setClient] = useState("");
  const [sector, setSector] = useState("");
  const [description, setDescription] = useState("");
  const [targetTotalRecords, setTargetTotalRecords] = useState(100);

  const [categories, setCategories] = useState<CategoryDefinition[]>([
    { id: generateId("cat"), name: "", targetCount: 25 },
  ]);
  const [locations, setLocations] = useState<TargetLocation[]>([
    { id: generateId("loc"), city: "", state: "", priority: 1, targetCount: 25 },
  ]);
  const [fields, setFields] = useState<FieldDefinition[]>(DEFAULT_BLANK_FIELDS);
  const [uploadedDocs, setUploadedDocs] = useState<ProjectDocument[]>([]);
  const [uploadedFiles, setUploadedFiles] = useState<Map<string, File>>(new Map());
  const [pdfPreview, setPdfPreview] = useState<PdfExtractionPreview | null>(null);
  const [parsingPdf, setParsingPdf] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  function loadTemplate(templateId: string) {
    const found = PROJECT_TEMPLATES.find((t) => t.id === templateId);
    if (!found) return;
    const tpl = structuredClone(found.template);
    setName(tpl.name);
    setClient(tpl.client);
    setSector(tpl.sector);
    setDescription(tpl.description);
    setTargetTotalRecords(tpl.targetTotalRecords);
    setCategories(tpl.categories);
    setLocations(tpl.locations);
    setFields(tpl.fields);
    setFormError(null);
    pushToast({
      title: `Loaded "${found.label}" template`,
      description: "You can customize any category, city, target, or database field before creating.",
      variant: "info",
    });
  }

  async function handlePdfFiles(fileList: FileList | null) {
    setPdfError(null);
    if (!fileList || fileList.length === 0) return;
    const file = fileList[0];
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      setPdfError("Please attach a valid PDF document (.pdf).");
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      setPdfError("Maximum file size is 25 MB.");
      return;
    }

    setParsingPdf(true);
    try {
      const parsed = await api.previewPdf(file);
      setPdfPreview(parsed);
      const doc: ProjectDocument = {
        id: generateId("doc"),
        fileName: file.name,
        fileSizeBytes: file.size,
        mimeType: "application/pdf",
        uploadedAt: new Date().toISOString(),
        pageCountEstimate: parsed.pageCount,
        parsingStatus: parsed.hasReadableText ? "Parsed" : "Pending Backend Parser",
        notes: `Extracted ${parsed.suggestedCategories.length} categories, ${parsed.suggestedLocations.length} cities, ${parsed.suggestedFields.length} fields across ${parsed.pageCount} page(s).`,
      };
      setUploadedDocs((prev) => [doc, ...prev]);
      setUploadedFiles((prev) => {
        const next = new Map(prev);
        next.set(doc.id, file);
        return next;
      });

      if (parsed.extractedTitle && !name.trim()) setName(parsed.extractedTitle);
      if (parsed.extractedDescription && !description.trim()) setDescription(parsed.extractedDescription);
      if (parsed.targetHint) setTargetTotalRecords(parsed.targetHint);
      if (parsed.suggestedCategories.length > 0) {
        setCategories(
          parsed.suggestedCategories.map((c) => ({
            id: generateId("cat"),
            name: c,
            targetCount: Math.max(5, Math.round((parsed.targetHint || 100) / parsed.suggestedCategories.length)),
          }))
        );
      }
      if (parsed.suggestedLocations.length > 0) {
        setLocations(
          parsed.suggestedLocations.map((l) => ({
            id: generateId("loc"),
            city: l.city,
            state: l.state,
            priority: l.priority,
            targetCount: Math.max(5, Math.round((parsed.targetHint || 100) / parsed.suggestedLocations.length)),
          }))
        );
      }
      if (parsed.suggestedFields.length > 0) {
        setFields(
          parsed.suggestedFields.map((f) => ({
            ...f,
            type: f.type as FieldType,
          }))
        );
      }

      pushToast({
        title: "PDF instructions extracted",
        description: `Parsed ${parsed.pageCount} page(s). Review and edit extracted categories, cities, and fields below.`,
        variant: "success",
      });
    } catch (err) {
      setPdfError(
        err instanceof Error
          ? err.message
          : "Could not extract PDF instructions. Ensure the FastAPI backend is running."
      );
    } finally {
      setParsingPdf(false);
    }
  }

  function moveLocation(idx: number, direction: -1 | 1) {
    const nextIdx = idx + direction;
    if (nextIdx < 0 || nextIdx >= locations.length) return;
    const copy = [...locations];
    const [moved] = copy.splice(idx, 1);
    copy.splice(nextIdx, 0, moved);
    setLocations(copy.map((loc, i) => ({ ...loc, priority: i + 1 })));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setFormError("Project name is required.");
      return;
    }

    const cleanCategories = categories
      .map((c) => ({ ...c, name: c.name.trim() }))
      .filter((c) => c.name.length > 0);
    if (cleanCategories.length === 0) {
      setFormError("Add at least one research category.");
      return;
    }

    const cleanLocations = locations
      .map((l, i) => ({
        ...l,
        city: l.city.trim(),
        state: l.state.trim(),
        priority: i + 1,
      }))
      .filter((l) => l.city.length > 0);
    if (cleanLocations.length === 0) {
      setFormError("Add at least one target city or location.");
      return;
    }

    const cleanFields = fields
      .map((f) => ({
        ...f,
        label: f.label.trim(),
        key: f.key.trim() || sanitizeSlugKey(f.label),
      }))
      .filter((f) => f.label.length > 0 && f.key.length > 0)
      .map((f) => {
        if (f.key === "professional_category") {
          return { ...f, options: cleanCategories.map((c) => c.name) };
        }
        if (f.key === "city") {
          return { ...f, options: cleanLocations.map((l) => l.city) };
        }
        return f;
      });

    if (cleanFields.length === 0) {
      setFormError("Define at least one database field.");
      return;
    }

    const uniqueKeys = new Set(cleanFields.map((f) => f.key));
    if (uniqueKeys.size !== cleanFields.length) {
      setFormError("Each database field must have a unique key.");
      return;
    }

    const now = new Date().toISOString();
    const project: ResearchProject = {
      id: generateId("proj"),
      name: trimmedName,
      client: client.trim() || "Internal Research",
      sector: sector.trim() || "General Market Research",
      description:
        description.trim() ||
        "Custom market research workspace configured with strict source verification rules.",
      status: "Active",
      isDemoWorkspace: false,
      targetTotalRecords: Math.max(1, Number(targetTotalRecords) || 100),
      categories: cleanCategories,
      locations: cleanLocations,
      fields: cleanFields,
      documents: uploadedDocs,
      createdAt: now,
      updatedAt: now,
    };

    setSubmitting(true);
    try {
      const created = await createProject(project);
      if (created && uploadedDocs.length > 0) {
        for (const doc of uploadedDocs) {
          const fileObj = uploadedFiles.get(doc.id);
          if (fileObj) {
            try {
              await attachAndParsePdf(created.id, fileObj);
            } catch {
              // Project was created; continue if attachment fails transiently
            }
          }
        }
      }
      pushToast({
        title: "Research project created",
        description: `"${project.name}" persisted in database with ${project.fields.length} configurable fields.`,
        variant: "success",
      });
      router.push("/workspace");
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : "Failed to save project. Ensure the FastAPI backend is running."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Project Setup"
        title="Create Research Project"
        description="Configure any market research engagement manually or attach an assignment PDF brief to stage for backend parsing."
        actions={
          <Link href="/projects">
            <Button variant="ghost" size="sm" iconLeft={<ArrowLeft className="h-3.5 w-3.5" />}>
              Back to Projects
            </Button>
          </Link>
        }
      />

      {/* Quick Starter Templates Bar */}
      <Card>
        <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="text-xs font-semibold text-slate-200">
              Load a starter configuration (optional)
            </div>
            <p className="text-[11px] text-slate-400">
              Pre-populate categories, priority cities, and fields — fully editable before saving.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {PROJECT_TEMPLATES.map((tpl) => (
              <Button
                key={tpl.id}
                variant="subtle"
                size="xs"
                onClick={() => loadTemplate(tpl.id)}
              >
                {tpl.label}
              </Button>
            ))}
          </div>
        </CardContent>
      </Card>

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Creation Mode Tabs */}
        <div className="flex gap-2 rounded-lg border border-slate-800 bg-[#0b1222] p-1 w-fit">
          <button
            type="button"
            onClick={() => setCreationMode("manual")}
            className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
              creationMode === "manual"
                ? "bg-blue-600 text-white"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Manual Configuration
          </button>
          <button
            type="button"
            onClick={() => setCreationMode("pdf")}
            className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
              creationMode === "pdf"
                ? "bg-blue-600 text-white"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Upload Assignment PDF
          </button>
        </div>

        {/* PDF Dropzone */}
        {(creationMode === "pdf" || uploadedDocs.length > 0) && (
          <Card>
            <CardHeader
              title="Assignment PDF Upload"
              subtitle="Attach the client brief PDF. Metadata is staged locally without fake AI parsing."
            />
            <CardContent className="space-y-4">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  handlePdfFiles(e.dataTransfer.files);
                }}
                className={`flex flex-col items-center justify-center rounded-xl border border-dashed px-6 py-10 text-center transition-colors ${
                  isDragging
                    ? "border-cyan-400 bg-cyan-500/10"
                    : "border-slate-700 bg-[#09101d] hover:border-slate-500"
                }`}
              >
                <FileUp className="h-7 w-7 text-cyan-400" />
                <p className="mt-3 text-sm font-medium text-slate-200">
                  Drag and drop your assignment PDF here
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  PDF format only · Max 25 MB · Staged for FastAPI document extraction worker
                </p>
                <label className="mt-4 inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-700 bg-[#121c30] px-3.5 py-2 text-xs font-medium text-slate-100 hover:bg-[#192642]">
                  Select PDF File
                  <input
                    type="file"
                    accept="application/pdf,.pdf"
                    className="sr-only"
                    onChange={(e) => handlePdfFiles(e.target.files)}
                  />
                </label>
              </div>

              {pdfError && (
                <p className="text-xs text-rose-400">{pdfError}</p>
              )}

              <div className="flex items-start gap-2.5 rounded-lg border border-cyan-500/25 bg-cyan-500/5 p-3 text-[11px] leading-relaxed text-slate-300">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan-400" />
                <span>
                  {parsingPdf
                    ? "Extracting text and instructions from PDF via FastAPI pypdf worker..."
                    : "PDF extraction runs against FastAPI POST /api/v1/documents/extract-preview. Review every detected category, city, target count, and field before saving."}
                </span>
              </div>

              {pdfPreview && pdfPreview.rawExcerptCitations.length > 0 && (
                <div className="rounded-lg border border-slate-800 bg-[#09101d] p-3.5 space-y-2">
                  <div className="text-[11px] font-semibold text-cyan-300">
                    Extracted Instruction Excerpts ({pdfPreview.pageCount} page{pdfPreview.pageCount === 1 ? "" : "s"})
                  </div>
                  <ul className="max-h-40 space-y-1.5 overflow-y-auto text-[11px] text-slate-300">
                    {pdfPreview.rawExcerptCitations.map((c, idx) => (
                      <li key={idx} className="leading-relaxed">
                        <span className="mr-2 rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-cyan-300">
                          p.{c.page}
                        </span>
                        {c.excerpt}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {uploadedDocs.length > 0 && (
                <ul className="space-y-2">
                  {uploadedDocs.map((doc) => (
                    <li
                      key={doc.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-[#09101d] px-3.5 py-2.5"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-xs font-medium text-slate-100">
                          {doc.fileName}
                        </div>
                        <div className="mt-0.5 flex items-center gap-2 text-[11px] text-slate-400">
                          <span>{formatFileSize(doc.fileSizeBytes)}</span>
                          <Badge variant="cyan">{doc.parsingStatus}</Badge>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setUploadedDocs((prev) => prev.filter((d) => d.id !== doc.id))
                        }
                        className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-rose-300 cursor-pointer"
                        aria-label="Remove attached PDF"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        )}

        {/* Core Metadata */}
        <Card>
          <CardHeader
            title="Project Details & Research Targets"
            subtitle="Define scope, client context, and total target entity volume"
          />
          <CardContent className="grid gap-4 md:grid-cols-2">
            <Input
              label="Project Name *"
              placeholder="e.g., Enterprise SaaS Vendors India Q1"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <Input
              label="Client / Organisation"
              placeholder="e.g., NBRIC, Strategy Team, Internal"
              value={client}
              onChange={(e) => setClient(e.target.value)}
            />
            <Input
              label="Sector / Domain"
              placeholder="e.g., Healthcare, Renewable Energy, FinTech"
              value={sector}
              onChange={(e) => setSector(e.target.value)}
            />
            <Input
              label="Total Research Target (Records)"
              type="number"
              min={1}
              max={100000}
              value={targetTotalRecords}
              onChange={(e) => setTargetTotalRecords(Number(e.target.value))}
            />
            <div className="md:col-span-2">
              <Textarea
                label="Project Description & Inclusion Criteria"
                rows={3}
                placeholder="Describe target entities, inclusion/exclusion rules, and acceptable primary sources..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
          </CardContent>
        </Card>

        {/* Categories */}
        <Card>
          <CardHeader
            title="Research Categories"
            subtitle="Define any entity categories or vertical segments for this project"
            action={
              <Button
                variant="secondary"
                size="xs"
                iconLeft={<Plus className="h-3.5 w-3.5" />}
                onClick={() =>
                  setCategories((prev) => [
                    ...prev,
                    { id: generateId("cat"), name: "", targetCount: 20 },
                  ])
                }
              >
                Add Category
              </Button>
            }
          />
          <CardContent className="space-y-2.5">
            {categories.map((cat, idx) => (
              <div key={cat.id} className="flex flex-col gap-2 sm:flex-row sm:items-end">
                <div className="flex-1">
                  <Input
                    label={idx === 0 ? "Category Name" : undefined}
                    placeholder="e.g., Psychologists, Solar EPC Vendors..."
                    value={cat.name}
                    onChange={(e) =>
                      setCategories((prev) =>
                        prev.map((c) =>
                          c.id === cat.id ? { ...c, name: e.target.value } : c
                        )
                      )
                    }
                  />
                </div>
                <div className="w-full sm:w-32">
                  <Input
                    label={idx === 0 ? "Target Quota" : undefined}
                    type="number"
                    min={0}
                    value={cat.targetCount ?? 0}
                    onChange={(e) =>
                      setCategories((prev) =>
                        prev.map((c) =>
                          c.id === cat.id
                            ? { ...c, targetCount: Number(e.target.value) }
                            : c
                        )
                      )
                    }
                  />
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={categories.length <= 1}
                  onClick={() =>
                    setCategories((prev) => prev.filter((c) => c.id !== cat.id))
                  }
                  aria-label="Remove category"
                  className="text-slate-400 hover:text-rose-300"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>

        {/* Locations */}
        <Card>
          <CardHeader
            title="Target Cities & Priority Order"
            subtitle="Order determines research sequencing and reporting matrix priority"
            action={
              <Button
                variant="secondary"
                size="xs"
                iconLeft={<Plus className="h-3.5 w-3.5" />}
                onClick={() =>
                  setLocations((prev) => [
                    ...prev,
                    {
                      id: generateId("loc"),
                      city: "",
                      state: "",
                      priority: prev.length + 1,
                      targetCount: 20,
                    },
                  ])
                }
              >
                Add Location
              </Button>
            }
          />
          <CardContent className="space-y-2.5">
            {locations.map((loc, idx) => (
              <div
                key={loc.id}
                className="flex flex-col gap-2 rounded-lg border border-slate-800/75 bg-[#09101d] p-2.5 sm:flex-row sm:items-center"
              >
                <span className="inline-flex h-7 w-9 shrink-0 items-center justify-center rounded bg-slate-800/90 font-mono text-[11px] font-semibold text-cyan-300 tabular-nums">
                  P{idx + 1}
                </span>
                <div className="flex-1">
                  <Input
                    aria-label="Target city"
                    placeholder="City (e.g., Mumbai)"
                    value={loc.city}
                    onChange={(e) =>
                      setLocations((prev) =>
                        prev.map((l) =>
                          l.id === loc.id ? { ...l, city: e.target.value } : l
                        )
                      )
                    }
                  />
                </div>
                <div className="flex-1">
                  <Input
                    aria-label="State or region"
                    placeholder="State / Region (e.g., Maharashtra)"
                    value={loc.state}
                    onChange={(e) =>
                      setLocations((prev) =>
                        prev.map((l) =>
                          l.id === loc.id ? { ...l, state: e.target.value } : l
                        )
                      )
                    }
                  />
                </div>
                <div className="w-full sm:w-28">
                  <Input
                    aria-label="City target quota"
                    type="number"
                    min={0}
                    value={loc.targetCount}
                    onChange={(e) =>
                      setLocations((prev) =>
                        prev.map((l) =>
                          l.id === loc.id
                            ? { ...l, targetCount: Number(e.target.value) }
                            : l
                        )
                      )
                    }
                  />
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveLocation(idx, -1)}
                    className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white disabled:opacity-30 cursor-pointer"
                    aria-label="Move priority up"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === locations.length - 1}
                    onClick={() => moveLocation(idx, 1)}
                    className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white disabled:opacity-30 cursor-pointer"
                    aria-label="Move priority down"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={locations.length <= 1}
                    onClick={() =>
                      setLocations((prev) =>
                        prev
                          .filter((l) => l.id !== loc.id)
                          .map((l, i) => ({ ...l, priority: i + 1 }))
                      )
                    }
                    className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-rose-300 disabled:opacity-30 cursor-pointer"
                    aria-label="Remove location"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        {/* Database Schema Fields */}
        <Card>
          <CardHeader
            title="Required Database Fields Schema"
            subtitle="Every field automatically tracks Value, Source URL, Evidence, Status, and Last Checked Timestamp"
            action={
              <Button
                variant="secondary"
                size="xs"
                iconLeft={<Plus className="h-3.5 w-3.5" />}
                onClick={() =>
                  setFields((prev) => [
                    ...prev,
                    {
                      key: `custom_field_${prev.length + 1}`,
                      label: "",
                      type: "text",
                      required: false,
                      verificationRequired: true,
                      width: 190,
                    },
                  ])
                }
              >
                Add Field
              </Button>
            }
          />
          <CardContent className="space-y-2.5">
            {fields.map((field, idx) => (
              <div
                key={`${idx}_${field.key}`}
                className="grid gap-2.5 rounded-lg border border-slate-800/75 bg-[#09101d] p-3 md:grid-cols-12 md:items-center"
              >
                <div className="md:col-span-4">
                  <Input
                    aria-label="Field label"
                    placeholder="Column Label"
                    value={field.label}
                    onChange={(e) => {
                      const nextLabel = e.target.value;
                      setFields((prev) =>
                        prev.map((f, i) =>
                          i === idx
                            ? {
                                ...f,
                                label: nextLabel,
                                key: sanitizeSlugKey(nextLabel) || f.key,
                              }
                            : f
                        )
                      );
                    }}
                  />
                </div>
                <div className="md:col-span-2">
                  <Input
                    aria-label="Field key"
                    placeholder="key"
                    className="font-mono text-xs"
                    value={field.key}
                    onChange={(e) =>
                      setFields((prev) =>
                        prev.map((f, i) =>
                          i === idx
                            ? { ...f, key: sanitizeSlugKey(e.target.value) }
                            : f
                        )
                      )
                    }
                  />
                </div>
                <div className="md:col-span-3">
                  <Select
                    aria-label="Field type"
                    value={field.type}
                    onChange={(e) =>
                      setFields((prev) =>
                        prev.map((f, i) =>
                          i === idx ? { ...f, type: e.target.value as FieldType } : f
                        )
                      )
                    }
                  >
                    <option value="text">Text</option>
                    <option value="select">Category / Enum</option>
                    <option value="email">Email</option>
                    <option value="phone">Phone Number</option>
                    <option value="url">URL / Source Link</option>
                    <option value="whatsapp_tri_state">
                      WhatsApp (Non-Inferrable Tri-State)
                    </option>
                  </Select>
                </div>
                <div className="flex items-center justify-between gap-2 md:col-span-3">
                  <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={field.required}
                      onChange={(e) =>
                        setFields((prev) =>
                          prev.map((f, i) =>
                            i === idx ? { ...f, required: e.target.checked } : f
                          )
                        )
                      }
                      className="rounded border-slate-600 bg-slate-900 accent-blue-500"
                    />
                    Required
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={field.verificationRequired}
                      onChange={(e) =>
                        setFields((prev) =>
                          prev.map((f, i) =>
                            i === idx
                              ? { ...f, verificationRequired: e.target.checked }
                              : f
                          )
                        )
                      }
                      className="rounded border-slate-600 bg-slate-900 accent-cyan-500"
                    />
                    Verify
                  </label>
                  <button
                    type="button"
                    disabled={fields.length <= 1}
                    onClick={() =>
                      setFields((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-rose-300 disabled:opacity-30 cursor-pointer"
                    aria-label="Remove field"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        {formError && (
          <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
            {formError}
          </div>
        )}

        <div className="flex items-center justify-end gap-3 border-t border-slate-800 pt-5">
          <Link href="/projects">
            <Button variant="secondary">Cancel</Button>
          </Link>
          <Button
            type="submit"
            variant="primary"
            size="lg"
            loading={submitting}
            iconLeft={<CheckCircle2 className="h-4 w-4" />}
          >
            Create Project Workspace
          </Button>
        </div>
      </form>
    </div>
  );
}
