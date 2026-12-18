/**
 * Phase 2 Integration Contracts — Python FastAPI + PostgreSQL / Supabase
 *
 * These interfaces formalize the REST request/response envelopes expected
 * between the Next.js frontend (or its server-side route handlers) and the
 * future Python FastAPI research orchestration backend.
 *
 * No API keys or provider credentials are ever placed in frontend code.
 */

import type {
  DiscoveryJobPlan,
  FieldRecord,
  ProjectDocument,
  ResearchProject,
  ResearchRecord,
  VerificationStatus,
} from "./research";

export interface BackendHealthResponse {
  status: "connected" | "disconnected" | "degraded";
  service: "researchpilot-fastapi";
  version: string | null;
  databaseConnected: boolean;
  searchProviderConfigured: boolean;
  llmProviderConfigured: boolean;
  pdfParserAvailable: boolean;
  checkedAt: string;
}

export interface ParsePdfAssignmentRequest {
  projectId: string;
  document: Pick<ProjectDocument, "id" | "fileName" | "mimeType" | "fileSizeBytes">;
  /** Server-side object storage key once uploaded via signed URL. */
  storageObjectKey: string;
}

export interface ParsePdfAssignmentResponse {
  documentId: string;
  extractedTitle?: string;
  extractedDescription?: string;
  suggestedCategories: string[];
  suggestedLocations: Array<{ city: string; state: string; priority: number }>;
  suggestedFields: Array<{ key: string; label: string; type: string; required: boolean }>;
  targetHints?: number;
  rawExcerptCitations: Array<{ page: number; excerpt: string }>;
  parserEngine: string;
  parsedAt: string;
}

export interface StartDiscoveryJobRequest {
  plan: DiscoveryJobPlan;
  maxResults: number;
  deduplicateAgainstExisting: boolean;
  dryRun?: boolean;
}

export interface DiscoveryJobStatusResponse {
  jobId: string;
  state: "queued" | "running" | "awaiting_verification" | "completed" | "failed";
  progressPercent: number;
  candidatesFound: number;
  recordsCreated: number;
  errors: string[];
  updatedAt: string;
}

export interface StructuredExtractionCandidate {
  projectId: string;
  entityFields: Record<string, Pick<FieldRecord, "value" | "sourceUrl" | "supportingEvidence">>;
  extractionModel: string;
  extractedAt: string;
  /** Always enters the system as Needs Review; LLM extraction is never auto-Verified. */
  initialStatus: "Needs Review";
}

export interface UpdateFieldVerificationRequest {
  projectId: string;
  recordId: string;
  fieldKey: string;
  value: string;
  sourceUrl: string;
  supportingEvidence: string;
  status: VerificationStatus;
  sourceConfirmedByReviewer: boolean;
  reviewerNote?: string;
}

export interface PaginatedRecordsResponse {
  items: ResearchRecord[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ProjectBundleResponse {
  project: ResearchProject;
  records: ResearchRecord[];
  generatedAt: string;
}

export const FASTAPI_ENDPOINTS = {
  health: "/api/v1/health",
  projects: "/api/v1/projects",
  projectById: (id: string) => `/api/v1/projects/${id}`,
  parsePdf: (id: string) => `/api/v1/projects/${id}/documents/parse`,
  records: (id: string) => `/api/v1/projects/${id}/records`,
  verifyField: (projectId: string, recordId: string, fieldKey: string) =>
    `/api/v1/projects/${projectId}/records/${recordId}/fields/${fieldKey}`,
  discoveryJobs: (id: string) => `/api/v1/projects/${id}/discovery-jobs`,
  exportXlsx: (id: string) => `/api/v1/projects/${id}/export/xlsx`,
} as const;
