import type {
  ActivityEvent,
  DuplicateMatch,
  FieldRecord,
  ProjectDocument,
  ResearchProject,
  ResearchRecord,
  VerificationStatus,
} from "@/lib/types/research";

export type CanonicalStatus =
  | "VERIFIED"
  | "NEEDS_REVIEW"
  | "CONFLICTING_EVIDENCE"
  | "NOT_FOUND";

export function fromCanonicalStatus(raw: string | undefined): VerificationStatus {
  switch ((raw ?? "").toUpperCase().replace(/\s+/g, "_")) {
    case "VERIFIED":
      return "Verified";
    case "NEEDS_REVIEW":
      return "Needs Review";
    case "CONFLICTING_EVIDENCE":
      return "Conflicting Evidence";
    case "NOT_FOUND":
    default:
      return "Not Found";
  }
}

export function toCanonicalStatus(status: VerificationStatus): CanonicalStatus {
  switch (status) {
    case "Verified":
      return "VERIFIED";
    case "Needs Review":
      return "NEEDS_REVIEW";
    case "Conflicting Evidence":
      return "CONFLICTING_EVIDENCE";
    case "Not Found":
    default:
      return "NOT_FOUND";
  }
}

function normalizeRecord(raw: ResearchRecord): ResearchRecord {
  const fields: Record<string, FieldRecord> = {};
  for (const [k, f] of Object.entries(raw.fields ?? {})) {
    fields[k] = {
      ...f,
      status: fromCanonicalStatus(f.status as unknown as string),
      history: (f.history ?? []).map((h) => ({
        ...h,
        previousStatus: h.previousStatus
          ? fromCanonicalStatus(h.previousStatus as unknown as string)
          : undefined,
        newStatus: h.newStatus
          ? fromCanonicalStatus(h.newStatus as unknown as string)
          : undefined,
      })),
    };
  }
  return { ...raw, fields };
}

export interface ResearchJobTask {
  id: string;
  category: string;
  city: string;
  state: string;
  query: string;
  status: string;
  attempts: number;
  urlsFound: number;
  recordsCreated: number;
  errorMessage: string | null;
}

export interface ResearchJob {
  id: string;
  projectId: string;
  title: string;
  status: string;
  categories: string[];
  cities: string[];
  targetCount: number;
  batchSize: number;
  searchProvider: string;
  llmEnabled: boolean;
  totalTasks: number;
  completedTasks: number;
  failedTasks: number;
  progressPercent: number;
  recordsDiscovered: number;
  recordsVerified: number;
  recordsNeedsReview: number;
  duplicateWarnings: number;
  errorMessage: string | null;
  taskLog: Array<{ timestamp: string; message: string }>;
  tasks?: ResearchJobTask[];
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  updatedAt: string;
}

export interface BackendHealth {
  status: string;
  databaseConnected: boolean;
  databaseEngine: string;
  searchProvider: string;
  searchProviderConfigured: boolean;
  llmProvider: string;
  llmProviderConfigured: boolean;
  llmModel: string | null;
  pdfParserAvailable: boolean;
  setupHint: string | null;
}

export interface FrontendHealthProbe {
  status: "ok" | "waking_up" | "misconfigured" | "backend_error" | "backend_offline";
  backendConnected: boolean;
  backendWakingUp?: boolean;
  mode: string;
  fastApiConfigured: boolean;
  databaseConfigured: boolean;
  databaseEngine?: string;
  supabaseConfigured: boolean;
  searchProvider?: string;
  searchProviderConfigured: boolean;
  llmProvider?: string;
  llmProviderConfigured: boolean;
  llmModel?: string | null;
  pdfParserAvailable: boolean;
  setupHint?: string | null;
  checkedAt?: string;
}

export interface PdfExtractionPreview {
  fileName: string;
  pageCount: number;
  characterCount: number;
  extractedTitle: string;
  extractedDescription: string;
  suggestedCategories: string[];
  suggestedLocations: Array<{ city: string; state: string; priority: number }>;
  suggestedFields: Array<{
    key: string;
    label: string;
    type: string;
    required: boolean;
    verificationRequired: boolean;
    options?: string[];
    nonInferrableNote?: string;
    width?: number;
  }>;
  targetHint: number | null;
  rawExcerptCitations: Array<{ page: number; excerpt: string }>;
  parserEngine: string;
  hasReadableText: boolean;
}

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      headers: {
        ...(init?.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
        ...(init?.headers ?? {}),
      },
      cache: "no-store",
      signal: init?.signal ?? AbortSignal.timeout(55000),
    });
  } catch (err) {
    if (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")) {
      throw new Error("Request timed out while waiting for the backend (it may be waking up). Please retry.");
    }
    throw new Error("Network error while communicating with the ResearchPilot API.");
  }

  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    const text = await res.text().catch(() => "");
    if (text) {
      try {
        const errBody = JSON.parse(text);
        msg =
          (typeof errBody.detail === "string"
            ? errBody.detail
            : errBody.detail?.message) ||
          errBody.message ||
          msg;
      } catch {
        if (text.length < 300 && !text.trim().startsWith("<")) {
          msg = text;
        }
      }
    }
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}

export const api = {
  probeHealth: () => apiJson<FrontendHealthProbe>("/api/health"),
  health: () => apiJson<BackendHealth>("/api/v1/health"),

  listProjects: () => apiJson<ResearchProject[]>("/api/v1/projects"),
  createProject: (project: Partial<ResearchProject>) =>
    apiJson<ResearchProject>("/api/v1/projects", {
      method: "POST",
      body: JSON.stringify(project),
    }),
  updateProject: (id: string, patch: Partial<ResearchProject>) =>
    apiJson<ResearchProject>(`/api/v1/projects/${id}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),
  deleteProject: (id: string) =>
    apiJson<{ deleted: boolean }>(`/api/v1/projects/${id}`, { method: "DELETE" }),

  previewPdf: (file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return apiJson<PdfExtractionPreview>("/api/v1/documents/extract-preview", {
      method: "POST",
      body: fd,
    });
  },
  attachAndParsePdf: (projectId: string, file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return apiJson<{ document: ProjectDocument; extraction: PdfExtractionPreview }>(
      `/api/v1/projects/${projectId}/documents/parse`,
      { method: "POST", body: fd }
    );
  },

  listRecords: async (projectId: string) => {
    const rows = await apiJson<ResearchRecord[]>(`/api/v1/projects/${projectId}/records`);
    return rows.map(normalizeRecord);
  },
  createRecord: async (
    projectId: string,
    payload: {
      isDemo?: boolean;
      notes?: string;
      tags?: string[];
      fields: Record<
        string,
        {
          value?: string;
          sourceUrl?: string;
          supportingEvidence?: string;
          status?: VerificationStatus;
        }
      >;
    }
  ) => {
    const fields: Record<string, Record<string, unknown>> = {};
    for (const [k, v] of Object.entries(payload.fields)) {
      fields[k] = {
        value: v.value ?? "",
        sourceUrl: v.sourceUrl ?? "",
        supportingEvidence: v.supportingEvidence ?? "",
        status: v.status ? toCanonicalStatus(v.status) : "NEEDS_REVIEW",
      };
    }
    const rec = await apiJson<ResearchRecord>(`/api/v1/projects/${projectId}/records`, {
      method: "POST",
      body: JSON.stringify({ ...payload, fields }),
    });
    return normalizeRecord(rec);
  },
  updateField: async (
    projectId: string,
    recordId: string,
    fieldKey: string,
    payload: {
      value: string;
      sourceUrl: string;
      supportingEvidence: string;
      status: VerificationStatus;
      sourceConfirmedByReviewer: boolean;
      note?: string;
    }
  ) => {
    const rec = await apiJson<ResearchRecord>(
      `/api/v1/projects/${projectId}/records/${recordId}/fields/${fieldKey}`,
      {
        method: "PATCH",
        body: JSON.stringify({
          ...payload,
          status: toCanonicalStatus(payload.status),
        }),
      }
    );
    return normalizeRecord(rec);
  },
  deleteRecord: (projectId: string, recordId: string) =>
    apiJson<{ deleted: boolean }>(`/api/v1/projects/${projectId}/records/${recordId}`, {
      method: "DELETE",
    }),
  auditAndReresearch: (projectId: string, reresearch = true) =>
    apiJson<{
      totalAudited: number;
      preserved: number;
      recovered: number;
      markedNotFound: number;
      categoriesNormalized: number;
    }>(`/api/v1/projects/${projectId}/records/audit-and-reresearch?reresearch=${reresearch}`, {
      method: "POST",
    }),

  listDuplicates: (projectId: string) =>
    apiJson<DuplicateMatch[]>(`/api/v1/projects/${projectId}/duplicates`),
  mergeDuplicates: async (
    projectId: string,
    keepId: string,
    removeId: string,
    selectedFieldSources: Record<string, "A" | "B">
  ) => {
    const rec = await apiJson<ResearchRecord>(
      `/api/v1/projects/${projectId}/duplicates/merge`,
      {
        method: "POST",
        body: JSON.stringify({ keepId, removeId, selectedFieldSources }),
      }
    );
    return normalizeRecord(rec);
  },
  dismissDuplicate: (projectId: string, recordAId: string, recordBId: string) =>
    apiJson<{ dismissed: boolean }>(`/api/v1/projects/${projectId}/duplicates/dismiss`, {
      method: "POST",
      body: JSON.stringify({ recordAId, recordBId }),
    }),

  listJobs: (projectId: string) =>
    apiJson<ResearchJob[]>(`/api/v1/projects/${projectId}/jobs`),
  createJob: (
    projectId: string,
    payload: {
      title?: string;
      categories: string[];
      cities: string[];
      targetCount: number;
      batchSize: number;
      autoStart?: boolean;
    }
  ) =>
    apiJson<ResearchJob>(`/api/v1/projects/${projectId}/jobs`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  jobAction: (jobId: string, action: "start" | "pause" | "resume" | "retry" | "cancel") =>
    apiJson<ResearchJob>(`/api/v1/jobs/${jobId}/${action}`, { method: "POST" }),

  listActivities: (projectId: string) =>
    apiJson<ActivityEvent[]>(`/api/v1/projects/${projectId}/activities`),

  seedDemoRecords: (projectId: string) =>
    apiJson<{ created: number }>(`/api/v1/projects/${projectId}/seed-demo`, {
      method: "POST",
    }),

  downloadExport: async (
    projectId: string,
    format: "xlsx" | "csv",
    options?: { includeEvidence?: boolean; excludeDemo?: boolean }
  ) => {
    const params = new URLSearchParams();
    params.set("exclude_demo", String(options?.excludeDemo ?? true));
    if (format === "xlsx") {
      params.set("include_evidence", String(options?.includeEvidence ?? true));
    }
    const res = await fetch(`/api/v1/projects/${projectId}/export/${format}?${params}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(55000),
    });
    if (!res.ok) {
      let msg = `Export failed (${res.status})`;
      try {
        const errBody = await res.json();
        msg = errBody.detail || errBody.message || msg;
      } catch {
        // ignore non-json error
      }
      throw new Error(msg);
    }
    const blob = await res.blob();
    const disp = res.headers.get("content-disposition") ?? "";
    const match = disp.match(/filename="?([^"]+)"?/i);
    const filename = match?.[1] ?? `researchpilot-export.${format}`;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return filename;
  },
};
