import type {
  ResearchProject,
  ResearchRecord,
  VerificationStatus,
} from "../types/research";
import { getRecordAggregateStatus, isFieldMissing } from "./verification";

export interface ProjectMetrics {
  totalRecords: number;
  demoRecords: number;
  targetTotal: number;
  progressPercent: number;
  verifiedRecords: number;
  liveVerifiedRecords: number;
  needsReviewRecords: number;
  conflictingRecords: number;
  notFoundRecords: number;
  missingFieldsTotal: number;
  whatsappUnknownCount: number;
  totalFieldsEvaluated: number;
  fieldStatusCounts: Record<VerificationStatus, number>;
  cityBreakdown: Array<{
    city: string;
    state: string;
    priority: number;
    target: number;
    discovered: number;
    verified: number;
    needsReview: number;
    conflicting: number;
    notFound: number;
    completionPct: number;
  }>;
  categoryBreakdown: Array<{
    category: string;
    target: number;
    discovered: number;
    verified: number;
    needsReview: number;
    conflicting: number;
    notFound: number;
  }>;
  matrix: Array<{
    city: string;
    cells: Record<string, number>;
    total: number;
  }>;
}

export function findKeyByPattern(
  project: ResearchProject,
  pattern: RegExp
): string | undefined {
  return project.fields.find((f) => pattern.test(f.key) || pattern.test(f.label))?.key;
}

export function computeProjectMetrics(
  project: ResearchProject,
  allRecords: ResearchRecord[]
): ProjectMetrics {
  const records = allRecords.filter((r) => r.projectId === project.id);
  const categoryKey = findKeyByPattern(project, /category/i);
  const cityKey = findKeyByPattern(project, /city|location/i);
  const whatsappKey = findKeyByPattern(project, /whatsapp/i);

  let verifiedRecords = 0;
  let liveVerifiedRecords = 0;
  let needsReviewRecords = 0;
  let conflictingRecords = 0;
  let notFoundRecords = 0;
  let missingFieldsTotal = 0;
  let whatsappUnknownCount = 0;
  let totalFieldsEvaluated = 0;

  const fieldStatusCounts: Record<VerificationStatus, number> = {
    Verified: 0,
    "Needs Review": 0,
    "Not Found": 0,
    "Conflicting Evidence": 0,
  };

  for (const record of records) {
    const agg = getRecordAggregateStatus(record, project.fields);
    if (agg === "Verified") {
      verifiedRecords += 1;
      if (!record.isDemo) liveVerifiedRecords += 1;
    } else if (agg === "Conflicting Evidence") {
      conflictingRecords += 1;
    } else if (agg === "Not Found") {
      notFoundRecords += 1;
    } else {
      needsReviewRecords += 1;
    }

    for (const def of project.fields) {
      totalFieldsEvaluated += 1;
      const cell = record.fields[def.key];
      const status: VerificationStatus = cell?.status ?? "Not Found";
      fieldStatusCounts[status] += 1;
      if (isFieldMissing(cell)) {
        missingFieldsTotal += 1;
      }
    }

    if (whatsappKey) {
      const wa = record.fields[whatsappKey]?.value?.trim().toLowerCase() ?? "";
      if (!wa || wa === "unknown" || wa === "not found") {
        whatsappUnknownCount += 1;
      }
    }
  }

  const cityBreakdown = project.locations.map((loc) => {
    const locRecords = cityKey
      ? records.filter(
          (r) => (r.fields[cityKey]?.value ?? "").trim().toLowerCase() === loc.city.toLowerCase()
        )
      : [];
    let verified = 0;
    let needsReview = 0;
    let conflicting = 0;
    let notFound = 0;

    for (const rec of locRecords) {
      const st = getRecordAggregateStatus(rec, project.fields);
      if (st === "Verified") verified += 1;
      else if (st === "Conflicting Evidence") conflicting += 1;
      else if (st === "Not Found") notFound += 1;
      else needsReview += 1;
    }

    return {
      city: loc.city,
      state: loc.state,
      priority: loc.priority,
      target: loc.targetCount,
      discovered: locRecords.length,
      verified,
      needsReview,
      conflicting,
      notFound,
      completionPct: loc.targetCount > 0 ? Math.min(100, Math.round((locRecords.length / loc.targetCount) * 100)) : 0,
    };
  });

  const categoryBreakdown = project.categories.map((cat) => {
    const catRecords = categoryKey
      ? records.filter(
          (r) =>
            (r.fields[categoryKey]?.value ?? "").trim().toLowerCase() ===
            cat.name.toLowerCase()
        )
      : [];

    let verified = 0;
    let needsReview = 0;
    let conflicting = 0;
    let notFound = 0;

    for (const rec of catRecords) {
      const st = getRecordAggregateStatus(rec, project.fields);
      if (st === "Verified") verified += 1;
      else if (st === "Conflicting Evidence") conflicting += 1;
      else if (st === "Not Found") notFound += 1;
      else needsReview += 1;
    }

    return {
      category: cat.name,
      target: cat.targetCount ?? 0,
      discovered: catRecords.length,
      verified,
      needsReview,
      conflicting,
      notFound,
    };
  });

  const matrix = project.locations.map((loc) => {
    const cells: Record<string, number> = {};
    let total = 0;
    for (const cat of project.categories) {
      const count = records.filter((r) => {
        const cMatch = cityKey
          ? (r.fields[cityKey]?.value ?? "").trim().toLowerCase() === loc.city.toLowerCase()
          : false;
        const catMatch = categoryKey
          ? (r.fields[categoryKey]?.value ?? "").trim().toLowerCase() === cat.name.toLowerCase()
          : false;
        return cMatch && catMatch;
      }).length;
      cells[cat.name] = count;
      total += count;
    }
    return { city: loc.city, cells, total };
  });

  const targetTotal = Math.max(1, project.targetTotalRecords);
  const progressPercent = Math.min(100, Math.round((records.length / targetTotal) * 100));

  return {
    totalRecords: records.length,
    demoRecords: records.filter((r) => r.isDemo).length,
    targetTotal: project.targetTotalRecords,
    progressPercent,
    verifiedRecords,
    liveVerifiedRecords,
    needsReviewRecords,
    conflictingRecords,
    notFoundRecords,
    missingFieldsTotal,
    whatsappUnknownCount,
    totalFieldsEvaluated,
    fieldStatusCounts,
    cityBreakdown,
    categoryBreakdown,
    matrix,
  };
}
