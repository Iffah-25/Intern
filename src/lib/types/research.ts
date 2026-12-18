export type VerificationStatus =
  | "Verified"
  | "Needs Review"
  | "Not Found"
  | "Conflicting Evidence";

export type FieldType =
  | "text"
  | "select"
  | "email"
  | "phone"
  | "url"
  | "whatsapp_tri_state";

export type ProjectStatus =
  | "Active"
  | "Template"
  | "Draft"
  | "Completed"
  | "Archived";

export type WhatsAppValue = "Unknown" | "Yes" | "No" | "Not Found";

export interface TargetLocation {
  id: string;
  city: string;
  state: string;
  priority: number;
  targetCount: number;
}

export interface CategoryDefinition {
  id: string;
  name: string;
  description?: string;
  targetCount?: number;
}

export interface FieldDefinition {
  key: string;
  label: string;
  type: FieldType;
  required: boolean;
  verificationRequired: boolean;
  options?: string[];
  description?: string;
  /** Enforces explicit verification rule preventing automatic inference from another field. */
  nonInferrableNote?: string;
  width?: number;
}

export interface ProjectDocument {
  id: string;
  fileName: string;
  fileSizeBytes: number;
  mimeType: string;
  uploadedAt: string;
  pageCountEstimate?: number | null;
  parsingStatus: "Pending Backend Parser" | "Manual Mapping Active" | "Parsed";
  notes?: string;
}

export interface ResearchProject {
  id: string;
  name: string;
  client: string;
  sector: string;
  description: string;
  status: ProjectStatus;
  isDemoWorkspace: boolean;
  templateId?: string;
  targetTotalRecords: number;
  categories: CategoryDefinition[];
  locations: TargetLocation[];
  fields: FieldDefinition[];
  documents: ProjectDocument[];
  createdAt: string;
  updatedAt: string;
}

export interface ConflictingCandidate {
  id: string;
  value: string;
  sourceUrl: string;
  supportingEvidence: string;
  retrievedAt: string;
}

export interface FieldAuditEntry {
  id: string;
  timestamp: string;
  actor: string;
  action: "extracted" | "edited" | "status_changed" | "conflict_flagged" | "demo_loaded";
  previousValue?: string | null;
  newValue?: string | null;
  previousStatus?: VerificationStatus;
  newStatus?: VerificationStatus;
  note?: string;
}

export interface FieldRecord {
  /** Extracted value for this field. Empty string or null means missing / not found. */
  value: string;
  /** Original authoritative source URL (must be http/https). */
  sourceUrl: string;
  /** Direct verbatim excerpt or factual observation backing the value. */
  supportingEvidence: string;
  status: VerificationStatus;
  /** ISO-8601 timestamp of last manual or automated verification check. */
  lastCheckedAt: string | null;
  /** Marks whether this field came from clearly labelled synthetic demonstration data. */
  isDemoFixture: boolean;
  /** Optional explicit AI-generated flag — policy prohibits treating AI statements alone as Verified. */
  isAiGeneratedOnly?: boolean;
  /** Human confirmation flag required before transitioning a field to Verified. */
  sourceConfirmedByReviewer?: boolean;
  /** Alternative candidate values when status is Conflicting Evidence. */
  conflictingCandidates?: ConflictingCandidate[];
  history: FieldAuditEntry[];
}

export interface ResearchRecord {
  id: string;
  projectId: string;
  /** Clear provenance flag separating synthetic demonstration records from real collected research. */
  isDemo: boolean;
  /** Identifier in the UI (e.g. RP-DEMO-001). */
  displayCode: string;
  fields: Record<string, FieldRecord>;
  tags: string[];
  notes: string;
  createdAt: string;
  updatedAt: string;
  duplicateDismissedWith?: string[];
}

export interface ActivityEvent {
  id: string;
  projectId: string;
  timestamp: string;
  type:
    | "project_created"
    | "record_added"
    | "record_updated"
    | "field_verified"
    | "conflict_flagged"
    | "duplicate_merged"
    | "export_completed"
    | "document_attached"
    | "discovery_queued";
  title: string;
  detail: string;
  actor: string;
  isDemo?: boolean;
}

export interface DiscoveryJobPlan {
  id: string;
  projectId: string;
  title: string;
  category: string;
  city: string;
  state: string;
  sourceChannels: string[];
  queryTemplate: string;
  targetCount: number;
  priority: "High" | "Medium" | "Low";
  status: "Queued (Awaiting Backend)" | "Draft";
  createdAt: string;
}

export interface ExportHistoryEntry {
  id: string;
  projectId: string;
  projectName: string;
  format: "xlsx" | "csv" | "json";
  filename: string;
  recordCount: number;
  sheetsIncluded: string[];
  exportedAt: string;
  includesDemoRecords: boolean;
}

export interface VerificationPolicy {
  requireSourceUrlForVerified: boolean;
  requireEvidenceSnippetForVerified: boolean;
  rejectAiOnlyAsVerified: boolean;
  strictWhatsAppNoInference: boolean;
  requireReviewerConfirmation: boolean;
}

export interface DuplicateMatch {
  id: string;
  recordAId: string;
  recordBId: string;
  confidence: number;
  reasons: string[];
}

export interface ResearchPilotState {
  projects: ResearchProject[];
  records: ResearchRecord[];
  activities: ActivityEvent[];
  discoveryJobs: DiscoveryJobPlan[];
  exportHistory: ExportHistoryEntry[];
  activeProjectId: string;
  policy: VerificationPolicy;
}
