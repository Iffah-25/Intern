import type {
  FieldDefinition,
  FieldRecord,
  ResearchRecord,
  VerificationPolicy,
  VerificationStatus,
} from "../types/research";
import { isValidHttpUrl } from "./utils";

export const DEFAULT_VERIFICATION_POLICY: VerificationPolicy = {
  requireSourceUrlForVerified: true,
  requireEvidenceSnippetForVerified: true,
  rejectAiOnlyAsVerified: true,
  strictWhatsAppNoInference: true,
  requireReviewerConfirmation: true,
};

export interface VerificationValidationResult {
  allowed: boolean;
  errors: string[];
  warnings: string[];
}

/**
 * Enforces strict verification integrity rules across the entire application.
 * AI-generated statements alone, missing source URLs, missing supporting evidence,
 * or phone-number-inferred WhatsApp claims can never pass as Verified.
 */
export function validateFieldVerificationTransition(params: {
  fieldDef: FieldDefinition;
  nextStatus: VerificationStatus;
  value: string;
  sourceUrl: string;
  supportingEvidence: string;
  isAiGeneratedOnly?: boolean;
  sourceConfirmedByReviewer?: boolean;
  policy: VerificationPolicy;
  isDemoFixture?: boolean;
}): VerificationValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  const trimmedValue = params.value.trim();
  const trimmedUrl = params.sourceUrl.trim();
  const trimmedEvidence = params.supportingEvidence.trim();

  if (trimmedUrl && !isValidHttpUrl(trimmedUrl)) {
    errors.push("Source URL must be a valid http:// or https:// web address.");
  }

  if (params.nextStatus === "Verified") {
    if (!trimmedValue) {
      errors.push("A field with an empty value cannot be marked Verified. Use Not Found instead.");
    }

    if (params.policy.requireSourceUrlForVerified && !isValidHttpUrl(trimmedUrl)) {
      errors.push("Verified status requires a valid original Source URL.");
    }

    if (params.policy.requireEvidenceSnippetForVerified && trimmedEvidence.length < 12) {
      errors.push(
        "Verified status requires supporting evidence (at least 12 characters quoting or documenting the source)."
      );
    }

    if (params.policy.rejectAiOnlyAsVerified && params.isAiGeneratedOnly) {
      errors.push(
        "An AI-generated statement cannot be treated as Verified evidence. Provide an independent primary source."
      );
    }

    if (params.policy.requireReviewerConfirmation && !params.sourceConfirmedByReviewer) {
      errors.push(
        "Confirm that you checked the original source directly before setting status to Verified."
      );
    }

    if (params.fieldDef.type === "whatsapp_tri_state") {
      if (!trimmedValue || trimmedValue.toLowerCase() === "unknown") {
        errors.push(
          "WhatsApp Available? cannot be Verified while set to Unknown. Explicitly verify Yes or No via a primary WhatsApp source, or mark Not Found."
        );
      }
      if (/inferred|same as phone|assumed from (phone|number|mobile)/i.test(trimmedEvidence)) {
        errors.push(
          "WhatsApp availability must never be inferred from the existence of a phone number."
        );
      }
    }

    if (params.isDemoFixture) {
      warnings.push(
        "This record is labelled as synthetic demonstration data. Verification here only tests the review workflow."
      );
    }
  }

  if (
    params.fieldDef.type === "whatsapp_tri_state" &&
    (trimmedValue === "Yes" || trimmedValue === "No") &&
    !trimmedUrl &&
    params.nextStatus !== "Not Found"
  ) {
    warnings.push(
      "WhatsApp availability is set without an explicit source URL. Never infer WhatsApp from a phone number."
    );
  }

  return {
    allowed: errors.length === 0,
    errors,
    warnings,
  };
}

/**
 * Computes an aggregate verification state for an entire record based on its required fields.
 */
export function getRecordAggregateStatus(
  record: ResearchRecord,
  fields: FieldDefinition[]
): VerificationStatus {
  const checkedDefs = fields.filter((f) => f.verificationRequired || f.required);
  const pool = checkedDefs.length > 0 ? checkedDefs : fields;
  const statuses = pool.map((f) => record.fields[f.key]?.status ?? "Not Found");

  const primaryField = fields.find((f) => f.key === "full_name") ?? fields[0];
  if (primaryField) {
    const primaryEntry = record.fields[primaryField.key];
    if (!primaryEntry || !primaryEntry.value.trim() || primaryEntry.status === "Not Found") {
      return statuses.includes("Conflicting Evidence") ? "Conflicting Evidence" : "Not Found";
    }
  }

  if (statuses.includes("Conflicting Evidence")) return "Conflicting Evidence";
  if (statuses.includes("Needs Review")) return "Needs Review";
  if (statuses.length > 0 && statuses.every((s) => s === "Verified")) return "Verified";
  if (statuses.every((s) => s === "Not Found")) return "Not Found";
  return "Needs Review";
}

export function isFieldMissing(field: FieldRecord | undefined): boolean {
  if (!field) return true;
  if (field.status === "Not Found") return true;
  const trimmed = (field.value ?? "").trim();
  if (!trimmed) return true;
  if (trimmed.toLowerCase() === "unknown") return true;
  return false;
}
