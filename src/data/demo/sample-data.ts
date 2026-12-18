import type {
  ActivityEvent,
  DiscoveryJobPlan,
  FieldRecord,
  ResearchProject,
  ResearchRecord,
  VerificationStatus,
} from "@/lib/types/research";
import { NBRIC_HEALTHCARE_TEMPLATE } from "../templates/nbric-healthcare";

export const DEMO_PROJECT_ID = "proj_nbric_demo_001";
export const DEMO_SAAS_PROJECT_ID = "proj_b2b_draft_002";

const BASE_TIME = "2026-12-18T09:15:00.000Z";

function makeField(
  value: string,
  status: VerificationStatus,
  sourceUrl: string,
  supportingEvidence: string,
  options?: {
    lastCheckedAt?: string | null;
    isAiGeneratedOnly?: boolean;
    conflictingCandidates?: FieldRecord["conflictingCandidates"];
  }
): FieldRecord {
  return {
    value,
    status,
    sourceUrl,
    supportingEvidence,
    lastCheckedAt: options?.lastCheckedAt ?? (status === "Not Found" ? null : BASE_TIME),
    isDemoFixture: true,
    isAiGeneratedOnly: options?.isAiGeneratedOnly ?? false,
    sourceConfirmedByReviewer: false,
    conflictingCandidates: options?.conflictingCandidates,
    history: [
      {
        id: `hist_${Math.random().toString(36).slice(2, 9)}`,
        timestamp: BASE_TIME,
        actor: "Demo Fixture Loader",
        action: "demo_loaded",
        newValue: value || null,
        newStatus: status,
        note: "Synthetic demonstration placeholder. Not live-verified research.",
      },
    ],
  };
}

/**
 * Initial clearly labelled demonstration projects.
 * Notice: No fabricated real personal details, no fake live Verified statuses,
 * and zero inferred WhatsApp availability from phone numbers.
 */
export const INITIAL_PROJECTS: ResearchProject[] = [
  {
    ...NBRIC_HEALTHCARE_TEMPLATE,
    id: DEMO_PROJECT_ID,
    status: "Active",
    isDemoWorkspace: true,
    createdAt: "2026-12-14T10:00:00.000Z",
    updatedAt: "2026-12-18T11:20:00.000Z",
  },
  {
    id: DEMO_SAAS_PROJECT_ID,
    name: "Industrial Cold-Chain Logistics Directory (Blank Draft)",
    client: "Demo Generic Workspace",
    sector: "Logistics & Supply Chain",
    description:
      "Empty draft project configured for non-healthcare research to demonstrate configurable categories, cities, and custom field schemas.",
    status: "Draft",
    isDemoWorkspace: true,
    targetTotalRecords: 80,
    categories: [
      { id: "cat_cc1", name: "Cold Storage Operators", targetCount: 40 },
      { id: "cat_cc2", name: "Refrigerated Fleet Providers", targetCount: 40 },
    ],
    locations: [
      { id: "loc_cc1", city: "Pune", state: "Maharashtra", priority: 1, targetCount: 40 },
      { id: "loc_cc2", city: "Ahmedabad", state: "Gujarat", priority: 2, targetCount: 40 },
    ],
    fields: [
      { key: "company_name", label: "Company Name", type: "text", required: true, verificationRequired: true, width: 220 },
      { key: "professional_category", label: "Category", type: "select", required: true, verificationRequired: true, options: ["Cold Storage Operators", "Refrigerated Fleet Providers"], width: 200 },
      { key: "city", label: "City", type: "select", required: true, verificationRequired: true, options: ["Pune", "Ahmedabad"], width: 140 },
      { key: "state", label: "State", type: "text", required: true, verificationRequired: true, width: 140 },
      { key: "website_url", label: "Website Source Link", type: "url", required: true, verificationRequired: true, width: 240 },
    ],
    documents: [],
    createdAt: "2026-12-16T14:30:00.000Z",
    updatedAt: "2026-12-16T14:30:00.000Z",
  },
];

interface DemoSeedRow {
  id: string;
  code: string;
  name: string;
  category: string;
  speciality: string;
  org: string;
  city: string;
  state: string;
  email: string;
  emailStatus: VerificationStatus;
  phone: string;
  phoneStatus: VerificationStatus;
  whatsappValue: string;
  whatsappStatus: VerificationStatus;
  whatsappNote: string;
  linkedin: string;
  linkedinStatus: VerificationStatus;
  sourceLink: string;
  conflictSpec?: {
    fieldKey: string;
    valueA: string;
    sourceA: string;
    evidenceA: string;
    valueB: string;
    sourceB: string;
    evidenceB: string;
  };
  aiOnlySpeciality?: boolean;
  notes: string;
  updatedAt: string;
}

const DEMO_SEED_ROWS: DemoSeedRow[] = [
  {
    id: "rec_demo_001",
    code: "DEMO-001",
    name: "[DEMO] Dr. Kavita Deshmukh (Sample)",
    category: "Psychologists",
    speciality: "Clinical Psychology & CBT (Sample Fixture)",
    org: "Harbourline Mind Centre (Demo Fixture)",
    city: "Mumbai",
    state: "Maharashtra",
    email: "desk@harbourline-demo.example",
    emailStatus: "Needs Review",
    phone: "+91 00000 00101",
    phoneStatus: "Needs Review",
    whatsappValue: "Unknown",
    whatsappStatus: "Not Found",
    whatsappNote: "No explicit published WhatsApp link located. Never inferred from contact number.",
    linkedin: "",
    linkedinStatus: "Not Found",
    sourceLink: "https://example.org/researchpilot-demo/mumbai/psychologist-001",
    notes: "Synthetic RFC-2606 demonstration record. Replace with real sourced data during Phase 2.",
    updatedAt: "2026-12-18T10:12:00.000Z",
  },
  {
    id: "rec_demo_002",
    code: "DEMO-002",
    name: "[DEMO] Dr. Kavita Deshmukh (Duplicate Fixture)",
    category: "Psychologists",
    speciality: "Counselling Psychology (Sample Fixture)",
    org: "Harbourline Mind Centre (Demo Fixture)",
    city: "Mumbai",
    state: "Maharashtra",
    email: "desk@harbourline-demo.example",
    emailStatus: "Needs Review",
    phone: "+91 00000 00101",
    phoneStatus: "Needs Review",
    whatsappValue: "Unknown",
    whatsappStatus: "Not Found",
    whatsappNote: "WhatsApp not confirmed — phone existence alone is insufficient.",
    linkedin: "",
    linkedinStatus: "Not Found",
    sourceLink: "https://example.org/researchpilot-demo/mumbai/psychologist-001-dup",
    notes: "Intentional synthetic duplicate record to demonstrate the Duplicate Detection & Merge workflow.",
    updatedAt: "2026-12-18T10:15:00.000Z",
  },
  {
    id: "rec_demo_003",
    code: "DEMO-003",
    name: "[DEMO] Dr. Rohan Malhotra (Sample)",
    category: "Psychiatrists",
    speciality: "Mood Disorders & Adult Psychiatry (Sample Fixture)",
    org: "Capital NeuroCare Hospital (Demo Fixture)",
    city: "Delhi NCR",
    state: "Delhi / Haryana / UP",
    email: "appointments@capital-demo.example",
    emailStatus: "Needs Review",
    phone: "+91 00000 00103",
    phoneStatus: "Needs Review",
    whatsappValue: "Unknown",
    whatsappStatus: "Needs Review",
    whatsappNote: "Directory snippet mentions phone desk only; WhatsApp channel unconfirmed.",
    linkedin: "https://example.org/researchpilot-demo/profiles/demo-003",
    linkedinStatus: "Needs Review",
    sourceLink: "https://example.org/researchpilot-demo/delhi/psychiatrist-003",
    conflictSpec: {
      fieldKey: "organisation",
      valueA: "Capital NeuroCare Hospital (Demo Fixture)",
      sourceA: "https://example.org/researchpilot-demo/delhi/psychiatrist-003-hospital",
      evidenceA: "Synthetic directory page A lists primary practice in Gurugram wing.",
      valueB: "East Delhi Mental Health Clinic (Demo Fixture)",
      sourceB: "https://example.org/researchpilot-demo/delhi/psychiatrist-003-clinic",
      evidenceB: "Synthetic listing B lists South Delhi clinic as current affiliation.",
    },
    notes: "Includes conflicting affiliation fixture for triage testing in the Verification Queue.",
    updatedAt: "2026-12-18T09:42:00.000Z",
  },
  {
    id: "rec_demo_004",
    code: "DEMO-004",
    name: "[DEMO] Dr. Meera Nair (Sample)",
    category: "Sleep Specialists",
    speciality: "Somnology & Obstructive Sleep Apnoea (Sample Fixture)",
    org: "Indiranagar Sleep Institute (Demo Fixture)",
    city: "Bengaluru",
    state: "Karnataka",
    email: "",
    emailStatus: "Not Found",
    phone: "+91 00000 00104",
    phoneStatus: "Needs Review",
    whatsappValue: "Unknown",
    whatsappStatus: "Not Found",
    whatsappNote: "No official WhatsApp contact published on fixture source.",
    linkedin: "",
    linkedinStatus: "Not Found",
    sourceLink: "https://example.org/researchpilot-demo/bengaluru/sleep-004",
    aiOnlySpeciality: true,
    notes: "Demonstrates AI-only flag blocking automatic verification without a primary source excerpt.",
    updatedAt: "2026-12-18T09:10:00.000Z",
  },
  {
    id: "rec_demo_005",
    code: "DEMO-005",
    name: "[DEMO] Ananya Rao (Sample)",
    category: "Nutritionists / Dietitians",
    speciality: "Clinical Renal & Metabolic Nutrition (Sample Fixture)",
    org: "Deccan Nutrition Practice (Demo Fixture)",
    city: "Hyderabad",
    state: "Telangana",
    email: "care@deccan-demo.example",
    emailStatus: "Needs Review",
    phone: "+91 00000 00105",
    phoneStatus: "Needs Review",
    whatsappValue: "Unknown",
    whatsappStatus: "Not Found",
    whatsappNote: "Must not infer WhatsApp availability from mobile/landline listing.",
    linkedin: "https://example.org/researchpilot-demo/profiles/demo-005",
    linkedinStatus: "Needs Review",
    sourceLink: "https://example.org/researchpilot-demo/hyderabad/nutrition-005",
    notes: "Synthetic fixture representing partial contact extraction awaiting source check.",
    updatedAt: "2026-12-17T18:20:00.000Z",
  },
  {
    id: "rec_demo_006",
    code: "DEMO-006",
    name: "[DEMO] Vikram Kulkarni (Sample)",
    category: "Physiotherapists",
    speciality: "Sports Rehabilitation & Orthopaedics (Sample Fixture)",
    org: "Deccan Motion Physio Clinic (Demo Fixture)",
    city: "Pune",
    state: "Maharashtra",
    email: "clinic@motion-demo.example",
    emailStatus: "Needs Review",
    phone: "+91 00000 00106",
    phoneStatus: "Conflicting Evidence",
    whatsappValue: "Unknown",
    whatsappStatus: "Not Found",
    whatsappNote: "Unverified. Phone number itself has conflicting listings across sources.",
    linkedin: "",
    linkedinStatus: "Not Found",
    sourceLink: "https://example.org/researchpilot-demo/pune/physio-006",
    conflictSpec: {
      fieldKey: "contact_number",
      valueA: "+91 00000 00106",
      sourceA: "https://example.org/researchpilot-demo/pune/physio-006-site",
      evidenceA: "Synthetic website header shows clinic line ending 0106.",
      valueB: "+91 00000 00199",
      sourceB: "https://example.org/researchpilot-demo/pune/physio-006-maps",
      evidenceB: "Synthetic map fixture lists branch reception ending 0199.",
    },
    notes: "Demonstrates phone conflict triage inside the Verification Queue.",
    updatedAt: "2026-12-17T16:40:00.000Z",
  },
  {
    id: "rec_demo_007",
    code: "DEMO-007",
    name: "[DEMO] Dr. Subhashree Banerjee (Sample)",
    category: "Psychiatrists",
    speciality: "Geriatric & Neuropsychiatry (Sample Fixture)",
    org: "Ballygunge Wellness Centre (Demo Fixture)",
    city: "Kolkata",
    state: "West Bengal",
    email: "",
    emailStatus: "Not Found",
    phone: "",
    phoneStatus: "Not Found",
    whatsappValue: "Not Found",
    whatsappStatus: "Not Found",
    whatsappNote: "No public phone or WhatsApp channel found in fixture.",
    linkedin: "",
    linkedinStatus: "Not Found",
    sourceLink: "https://example.org/researchpilot-demo/kolkata/psychiatrist-007",
    notes: "Demonstrates honest Not Found tracking for missing contact channels.",
    updatedAt: "2026-12-17T14:15:00.000Z",
  },
  {
    id: "rec_demo_008",
    code: "DEMO-008",
    name: "[DEMO] Dr. Siddharth Iyer (Sample)",
    category: "Physiotherapists",
    speciality: "Neuro-Rehabilitation (Sample Fixture)",
    org: "Adyar Spine & Mobility (Demo Fixture)",
    city: "Chennai",
    state: "Tamil Nadu",
    email: "hello@adyar-demo.example",
    emailStatus: "Needs Review",
    phone: "+91 00000 00108",
    phoneStatus: "Needs Review",
    whatsappValue: "Unknown",
    whatsappStatus: "Not Found",
    whatsappNote: "Explicitly awaiting verification against official WhatsApp link.",
    linkedin: "",
    linkedinStatus: "Not Found",
    sourceLink: "https://example.org/researchpilot-demo/chennai/physio-008",
    notes: "Synthetic fixture representing Chennai priority tier 5 coverage.",
    updatedAt: "2026-12-17T12:05:00.000Z",
  },
  {
    id: "rec_demo_009",
    code: "DEMO-009",
    name: "[DEMO] Neha Shah (Sample)",
    category: "Nutritionists / Dietitians",
    speciality: "Paediatric & Women's Health Nutrition (Sample Fixture)",
    org: "Navrangpura Diet Studio (Demo Fixture)",
    city: "Ahmedabad",
    state: "Gujarat",
    email: "info@navrangpura-demo.example",
    emailStatus: "Needs Review",
    phone: "+91 00000 00109",
    phoneStatus: "Needs Review",
    whatsappValue: "Unknown",
    whatsappStatus: "Not Found",
    whatsappNote: "Not confirmed. Never infer WhatsApp presence from a mobile number.",
    linkedin: "",
    linkedinStatus: "Not Found",
    sourceLink: "https://example.org/researchpilot-demo/ahmedabad/nutrition-009",
    notes: "Synthetic fixture representing Ahmedabad priority tier 8 coverage.",
    updatedAt: "2026-12-16T19:55:00.000Z",
  },
  {
    id: "rec_demo_010",
    code: "DEMO-010",
    name: "[DEMO] Dr. Arvind Menon (Sample)",
    category: "Sleep Specialists",
    speciality: "Insomnia CBT-I & Pulmonology (Sample Fixture)",
    org: "Bandra Rest & Respiratory Clinic (Demo Fixture)",
    city: "Mumbai",
    state: "Maharashtra",
    email: "",
    emailStatus: "Not Found",
    phone: "+91 00000 00110",
    phoneStatus: "Needs Review",
    whatsappValue: "Unknown",
    whatsappStatus: "Not Found",
    whatsappNote: "Awaiting explicit WhatsApp confirmation.",
    linkedin: "https://example.org/researchpilot-demo/profiles/demo-010",
    linkedinStatus: "Needs Review",
    sourceLink: "https://example.org/researchpilot-demo/mumbai/sleep-010",
    notes: "Synthetic fixture demonstrating Mumbai sleep specialist record.",
    updatedAt: "2026-12-16T17:30:00.000Z",
  },
  {
    id: "rec_demo_011",
    code: "DEMO-011",
    name: "[DEMO] Priya Chatterjee (Sample)",
    category: "Psychologists",
    speciality: "Child & Adolescent Counselling (Sample Fixture)",
    org: "Koramangala Mind Practice (Demo Fixture)",
    city: "Bengaluru",
    state: "Karnataka",
    email: "frontdesk@koramangala-demo.example",
    emailStatus: "Needs Review",
    phone: "+91 00000 00111",
    phoneStatus: "Needs Review",
    whatsappValue: "Unknown",
    whatsappStatus: "Not Found",
    whatsappNote: "No published WhatsApp indicator on fixture.",
    linkedin: "",
    linkedinStatus: "Not Found",
    sourceLink: "https://example.org/researchpilot-demo/bengaluru/psychologist-011",
    notes: "Synthetic fixture awaiting Phase 2 primary source inspection.",
    updatedAt: "2026-12-16T15:10:00.000Z",
  },
  {
    id: "rec_demo_012",
    code: "DEMO-012",
    name: "[DEMO] Dr. Harshvardhan Joshi (Sample)",
    category: "Psychiatrists",
    speciality: "Addiction & Community Psychiatry (Sample Fixture)",
    org: "Banjara Hills NeuroHealth (Demo Fixture)",
    city: "Hyderabad",
    state: "Telangana",
    email: "records@banjara-demo.example",
    emailStatus: "Needs Review",
    phone: "+91 00000 00112",
    phoneStatus: "Needs Review",
    whatsappValue: "Unknown",
    whatsappStatus: "Not Found",
    whatsappNote: "Tri-state set to Unknown until explicitly verified.",
    linkedin: "",
    linkedinStatus: "Not Found",
    sourceLink: "https://example.org/researchpilot-demo/hyderabad/psychiatrist-012",
    notes: "Synthetic fixture — RFC-2606 placeholder URLs only.",
    updatedAt: "2026-12-16T11:45:00.000Z",
  },
];

export const INITIAL_DEMO_RECORDS: ResearchRecord[] = DEMO_SEED_ROWS.map((row) => {
  const fields: Record<string, FieldRecord> = {
    full_name: makeField(
      row.name,
      "Needs Review",
      row.sourceLink,
      "Synthetic demo fixture name awaiting live Phase 2 verification."
    ),
    professional_category: makeField(
      row.category,
      "Needs Review",
      row.sourceLink,
      "Mapped from NBRIC demonstration category taxonomy."
    ),
    speciality: makeField(
      row.speciality,
      "Needs Review",
      row.aiOnlySpeciality ? "" : row.sourceLink,
      row.aiOnlySpeciality
        ? "Draft summary generated by mock extractor without primary citation — blocked from Verified status by policy."
        : "Synthetic clinic profile excerpt mentioning focus area.",
      { isAiGeneratedOnly: row.aiOnlySpeciality }
    ),
    organisation: makeField(
      row.org,
      row.conflictSpec?.fieldKey === "organisation" ? "Conflicting Evidence" : "Needs Review",
      row.sourceLink,
      "Synthetic clinic affiliation placeholder.",
      row.conflictSpec?.fieldKey === "organisation"
        ? {
            conflictingCandidates: [
              {
                id: `${row.id}_c1`,
                value: row.conflictSpec.valueA,
                sourceUrl: row.conflictSpec.sourceA,
                supportingEvidence: row.conflictSpec.evidenceA,
                retrievedAt: BASE_TIME,
              },
              {
                id: `${row.id}_c2`,
                value: row.conflictSpec.valueB,
                sourceUrl: row.conflictSpec.sourceB,
                supportingEvidence: row.conflictSpec.evidenceB,
                retrievedAt: BASE_TIME,
              },
            ],
          }
        : undefined
    ),
    city: makeField(row.city, "Needs Review", row.sourceLink, "City listed in synthetic demo fixture."),
    state: makeField(row.state, "Needs Review", row.sourceLink, "State mapped to priority city configuration."),
    email: makeField(
      row.email,
      row.emailStatus,
      row.email ? row.sourceLink : "",
      row.email ? "RFC-2606 .example demo placeholder address." : "No published email found in demo fixture."
    ),
    contact_number: makeField(
      row.phone,
      row.phoneStatus,
      row.phone ? row.sourceLink : "",
      row.phone ? "Placeholder non-routable number for UI demonstration only." : "No contact number listed.",
      row.conflictSpec?.fieldKey === "contact_number"
        ? {
            conflictingCandidates: [
              {
                id: `${row.id}_p1`,
                value: row.conflictSpec.valueA,
                sourceUrl: row.conflictSpec.sourceA,
                supportingEvidence: row.conflictSpec.evidenceA,
                retrievedAt: BASE_TIME,
              },
              {
                id: `${row.id}_p2`,
                value: row.conflictSpec.valueB,
                sourceUrl: row.conflictSpec.sourceB,
                supportingEvidence: row.conflictSpec.evidenceB,
                retrievedAt: BASE_TIME,
              },
            ],
          }
        : undefined
    ),
    whatsapp_available: makeField(
      row.whatsappValue,
      row.whatsappStatus,
      "",
      row.whatsappNote
    ),
    linkedin_url: makeField(
      row.linkedin,
      row.linkedinStatus,
      row.linkedin,
      row.linkedin
        ? "Placeholder example.org URL demonstrating LinkedIn verification field."
        : "No public LinkedIn profile confirmed."
    ),
    source_link: makeField(
      row.sourceLink,
      "Needs Review",
      row.sourceLink,
      "RFC-2606 example.org placeholder URL — replace with official clinic or Google Maps link."
    ),
  };

  return {
    id: row.id,
    projectId: DEMO_PROJECT_ID,
    isDemo: true,
    displayCode: row.code,
    fields,
    tags: ["Demo Fixture", row.city],
    notes: row.notes,
    createdAt: row.updatedAt,
    updatedAt: row.updatedAt,
  };
});

export const INITIAL_ACTIVITIES: ActivityEvent[] = [
  {
    id: "act_001",
    projectId: DEMO_PROJECT_ID,
    timestamp: "2026-12-18T11:20:00.000Z",
    type: "conflict_flagged",
    title: "2 conflicting field fixtures queued for review",
    detail: "DEMO-003 (organisation) and DEMO-006 (contact number) demonstrate side-by-side conflict resolution.",
    actor: "Verification Policy Engine",
    isDemo: true,
  },
  {
    id: "act_002",
    projectId: DEMO_PROJECT_ID,
    timestamp: "2026-12-18T10:15:00.000Z",
    type: "record_added",
    title: "12 clearly labelled demonstration fixtures loaded",
    detail: "All sample records use RFC-2606 .example placeholders with 0 records falsely marked live-verified.",
    actor: "Demo Fixture Loader",
    isDemo: true,
  },
  {
    id: "act_003",
    projectId: DEMO_PROJECT_ID,
    timestamp: "2026-12-16T14:30:00.000Z",
    type: "project_created",
    title: "Non-healthcare draft template created",
    detail: "Industrial Cold-Chain Logistics Directory configured with custom categories and fields.",
    actor: "Workspace Setup",
    isDemo: true,
  },
  {
    id: "act_004",
    projectId: DEMO_PROJECT_ID,
    timestamp: "2026-12-14T10:00:00.000Z",
    type: "document_attached",
    title: "NBRIC Healthcare template brief initialized",
    detail: "5 categories, 8 priority cities, and 11 strict verification fields configured.",
    actor: "System Template",
    isDemo: true,
  },
];

export const INITIAL_DISCOVERY_JOBS: DiscoveryJobPlan[] = [
  {
    id: "job_demo_001",
    projectId: DEMO_PROJECT_ID,
    title: "Mumbai — Psychologists initial source scan",
    category: "Psychologists",
    city: "Mumbai",
    state: "Maharashtra",
    sourceChannels: ["Official Clinic Websites", "Google Maps Places API", "Hospital Directories"],
    queryTemplate: 'clinical psychologist clinic "Mumbai" official website contact',
    targetCount: 15,
    priority: "High",
    status: "Queued (Awaiting Backend)",
    createdAt: "2026-12-18T08:40:00.000Z",
  },
  {
    id: "job_demo_002",
    projectId: DEMO_PROJECT_ID,
    title: "Delhi NCR — Sleep Specialists registry sweep",
    category: "Sleep Specialists",
    city: "Delhi NCR",
    state: "Delhi / Haryana / UP",
    sourceChannels: ["Hospital Directories", "Official Clinic Websites", "Public LinkedIn Indexing"],
    queryTemplate: 'sleep specialist somnologist clinic "Delhi NCR" OR "Gurugram" OR "Noida"',
    targetCount: 10,
    priority: "Medium",
    status: "Draft",
    createdAt: "2026-12-18T08:50:00.000Z",
  },
];
