import type { DuplicateMatch, ResearchProject, ResearchRecord } from "../types/research";
import { normalizePhoneDigits, normalizeTextForMatch } from "./utils";

function tokenJaccard(a: string, b: string): number {
  const cleanA = new Set(
    a
      .toLowerCase()
      .replace(/\[demo\]|\(sample\)/g, "")
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((t) => t.length > 2)
  );
  const cleanB = new Set(
    b
      .toLowerCase()
      .replace(/\[demo\]|\(sample\)/g, "")
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((t) => t.length > 2)
  );
  if (cleanA.size === 0 || cleanB.size === 0) return 0;
  let intersect = 0;
  for (const token of cleanA) {
    if (cleanB.has(token)) intersect += 1;
  }
  const union = cleanA.size + cleanB.size - intersect;
  return union === 0 ? 0 : intersect / union;
}

function getFieldValue(record: ResearchRecord, key: string): string {
  return (record.fields[key]?.value ?? "").trim();
}

/**
 * Domain-agnostic duplicate detector using available primary identity keys:
 * full_name/name, email, phone, organization/clinic, city, linkedin_url/source_url.
 */
export function detectDuplicates(
  records: ResearchRecord[],
  project: ResearchProject
): DuplicateMatch[] {
  const matches: DuplicateMatch[] = [];
  const nameKey =
    project.fields.find((f) => /full_name|name|entity/.test(f.key))?.key ??
    project.fields[0]?.key ??
    "full_name";
  const emailKey = project.fields.find((f) => f.type === "email" || /email/.test(f.key))?.key;
  const phoneKey = project.fields.find((f) => f.type === "phone" || /phone|contact/.test(f.key))?.key;
  const orgKey = project.fields.find((f) => /clinic|hospital|org|company/.test(f.key))?.key;
  const cityKey = project.fields.find((f) => /city|location/.test(f.key))?.key;
  const linkedinKey = project.fields.find((f) => /linkedin/.test(f.key))?.key;

  for (let i = 0; i < records.length; i += 1) {
    for (let j = i + 1; j < records.length; j += 1) {
      const a = records[i];
      const b = records[j];

      if (
        a.duplicateDismissedWith?.includes(b.id) ||
        b.duplicateDismissedWith?.includes(a.id)
      ) {
        continue;
      }

      const reasons: string[] = [];
      let score = 0;

      const nameA = getFieldValue(a, nameKey);
      const nameB = getFieldValue(b, nameKey);
      const normNameA = normalizeTextForMatch(nameA);
      const normNameB = normalizeTextForMatch(nameB);
      const jaccard = tokenJaccard(nameA, nameB);

      if (normNameA && normNameB && normNameA === normNameB) {
        score += 55;
        reasons.push("Exact normalized name match");
      } else if (jaccard >= 0.65) {
        score += Math.round(jaccard * 45);
        reasons.push(`High name similarity (${Math.round(jaccard * 100)}%)`);
      }

      if (emailKey) {
        const eA = getFieldValue(a, emailKey).toLowerCase();
        const eB = getFieldValue(b, emailKey).toLowerCase();
        if (eA && eB && eA === eB) {
          score += 50;
          reasons.push("Identical email address");
        }
      }

      if (phoneKey) {
        const pA = normalizePhoneDigits(getFieldValue(a, phoneKey));
        const pB = normalizePhoneDigits(getFieldValue(b, phoneKey));
        if (pA && pB && pA === pB) {
          score += 45;
          reasons.push("Matching contact phone digits");
        }
      }

      if (linkedinKey) {
        const lA = getFieldValue(a, linkedinKey).toLowerCase().replace(/\/+$/, "");
        const lB = getFieldValue(b, linkedinKey).toLowerCase().replace(/\/+$/, "");
        if (lA && lB && lA === lB) {
          score += 60;
          reasons.push("Identical LinkedIn URL");
        }
      }

      if (orgKey && cityKey) {
        const oA = normalizeTextForMatch(getFieldValue(a, orgKey));
        const oB = normalizeTextForMatch(getFieldValue(b, orgKey));
        const cA = normalizeTextForMatch(getFieldValue(a, cityKey));
        const cB = normalizeTextForMatch(getFieldValue(b, cityKey));
        if (oA && oB && oA === oB && cA && cB && cA === cB) {
          score += 30;
          reasons.push("Same organisation and city");
        } else if (cA && cB && cA === cB && jaccard >= 0.5) {
          score += 15;
          reasons.push("Same city with overlapping name");
        }
      }

      if (score >= 55 && reasons.length > 0) {
        matches.push({
          id: `dup_${a.id}_${b.id}`,
          recordAId: a.id,
          recordBId: b.id,
          confidence: Math.min(99, score),
          reasons,
        });
      }
    }
  }

  return matches.sort((x, y) => y.confidence - x.confidence);
}
