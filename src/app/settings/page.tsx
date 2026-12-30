"use client";

import React, { useEffect, useState } from "react";
import {
  Database,
  KeyRound,
  RotateCcw,
  Server,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { useResearch } from "@/lib/store/research-store";
import { FASTAPI_ENDPOINTS } from "@/lib/types/api-contracts";
import { PageHeader } from "@/components/layout/AppShell";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";

interface HealthFlags {
  status?: string;
  mode: string;
  backendConnected?: boolean;
  backendWakingUp?: boolean;
  databaseEngine?: string;
  searchProvider?: string;
  llmProvider?: string;
  llmModel?: string | null;
  setupHint?: string | null;
  fastApiConfigured: boolean;
  databaseConfigured: boolean;
  supabaseConfigured: boolean;
  searchProviderConfigured: boolean;
  llmProviderConfigured: boolean;
}

export default function SettingsPage() {
  const { state, updatePolicy, resetToDemoSeed, clearAllRecords, pushToast } =
    useResearch();
  const [health, setHealth] = useState<HealthFlags | null>(null);
  const [healthError, setHealthError] = useState(false);

  useEffect(() => {
    fetch("/api/health")
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("health"))))
      .then((data: HealthFlags) => setHealth(data))
      .catch(() => setHealthError(true));
  }, []);

  const integrations = [
    {
      label: "Python FastAPI Research Backend",
      envKey: "RESEARCHPILOT_FASTAPI_URL",
      configured: Boolean(health?.fastApiConfigured),
      detail: "Orchestrates PDF parsing, source discovery workers, and background extraction jobs.",
    },
    {
      label: "PostgreSQL / Supabase Database",
      envKey: "DATABASE_URL / SUPABASE_URL",
      configured: Boolean(health?.databaseConfigured || health?.supabaseConfigured),
      detail: "Stores projects, dynamic schemas, field evidence revisions, and audit logs.",
    },
    {
      label: "External Search API Provider",
      envKey: "SEARCH_PROVIDER / SEARCH_API_KEY (or TAVILY_API_KEY)",
      configured: Boolean(health?.searchProviderConfigured),
      detail: health?.searchProviderConfigured
        ? `Active backend search provider: ${health.searchProvider}.`
        : "Server-side only key in backend/.env for live public web search.",
    },
    {
      label: "LLM Structured Extraction Provider",
      envKey: "LLM_PROVIDER / LLM_API_KEY (or GEMINI_API_KEY)",
      configured: Boolean(health?.llmProviderConfigured),
      detail: health?.llmProviderConfigured
        ? `Active backend extractor: ${health.llmProvider}${health.llmModel ? ` (${health.llmModel})` : ""}.`
        : "Optional server-side key in backend/.env for structured JSON field extraction.",
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Platform Governance"
        title="Settings & Integration Architecture"
        description="Configure verification guardrails, inspect server-side Phase 2 readiness, and manage local workspace state. No API keys are ever stored in frontend code."
      />

      {/* Security Notice */}
      <div className="flex items-start gap-3 rounded-xl border border-slate-700/80 bg-[#0d1525] p-4 text-xs leading-relaxed text-slate-300">
        <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-cyan-400" />
        <div>
          <span className="font-semibold text-white">Zero Client-Side Secrets Policy:</span>{" "}
          Provider API keys, database URLs, and Supabase service role credentials are read exclusively on the server (or inside the Phase 2 Python FastAPI service). The status check below returns boolean readiness flags only via{" "}
          <code className="font-mono text-cyan-300">GET /api/health</code>.
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Verification Policy */}
        <Card>
          <CardHeader
            title="Verification Integrity Policies"
            subtitle="Guardrails enforced across Record Inspector and Verification Queue"
          />
          <CardContent className="space-y-3">
            {[
              {
                key: "requireSourceUrlForVerified" as const,
                title: "Require Source URL for Verified status",
                desc: "Blocks marking any field Verified without a valid http:// or https:// primary source URL.",
                locked: false,
              },
              {
                key: "requireEvidenceSnippetForVerified" as const,
                title: "Require Supporting Evidence snippet",
                desc: "Requires documented excerpt or factual observation (minimum 12 characters).",
                locked: false,
              },
              {
                key: "rejectAiOnlyAsVerified" as const,
                title: "Reject AI-only statements as Verified",
                desc: "Prevents LLM-generated summaries without primary source citations from passing verification.",
                locked: false,
              },
              {
                key: "requireReviewerConfirmation" as const,
                title: "Require explicit reviewer confirmation",
                desc: "Reviewer must confirm they directly checked the original source.",
                locked: false,
              },
              {
                key: "strictWhatsAppNoInference" as const,
                title: "Never infer WhatsApp availability from phone number",
                desc: "Enforced platform invariant. WhatsApp remains Unknown / Not Found without explicit published evidence.",
                locked: true,
              },
            ].map((rule) => (
              <div
                key={rule.key}
                className="flex items-start justify-between gap-4 rounded-lg border border-slate-800 bg-[#09101d] p-3.5"
              >
                <div>
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
                    <span>{rule.title}</span>
                    {rule.locked && <Badge variant="warning">Locked On</Badge>}
                  </div>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                    {rule.desc}
                  </p>
                </div>
                <input
                  type="checkbox"
                  aria-label={rule.title}
                  checked={state.policy[rule.key]}
                  disabled={rule.locked}
                  onChange={(e) =>
                    updatePolicy({ [rule.key]: e.target.checked })
                  }
                  className="mt-1 h-4 w-4 shrink-0 accent-cyan-500 disabled:opacity-70"
                />
              </div>
            ))}
          </CardContent>
        </Card>

        {/* Backend Readiness */}
        <Card>
          <CardHeader
            title="Phase 2 Backend Readiness"
            subtitle="Server-side environment check (no secrets exposed)"
            action={
              <Badge
                variant={
                  healthError
                    ? "danger"
                    : health?.backendConnected
                      ? "success"
                      : health?.backendWakingUp
                        ? "warning"
                        : "cyan"
                }
              >
                {healthError ? "Health Unavailable" : health?.mode ?? "Checking..."}
              </Badge>
            }
          />
          <CardContent className="space-y-3">
            {integrations.map((item) => (
              <div
                key={item.envKey}
                className="flex items-start justify-between gap-3 rounded-lg border border-slate-800 bg-[#09101d] p-3.5"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
                    <Server className="h-3.5 w-3.5 text-slate-500" />
                    <span className="truncate">{item.label}</span>
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
                    {item.detail}
                  </p>
                  <code className="mt-1.5 inline-block font-mono text-[10px] text-slate-500">
                    env: {item.envKey}
                  </code>
                </div>
                <Badge variant={item.configured ? "success" : "neutral"}>
                  {item.configured ? "Configured" : "Pending"}
                </Badge>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      {/* API Contracts Reference */}
      <Card>
        <CardHeader
          title="FastAPI REST Contract Reference"
          subtitle="Endpoints prepared inside src/lib/types/api-contracts.ts and backend/schema.sql"
        />
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-[#09101d] text-[11px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-5 py-2.5 font-medium">Operation</th>
                <th className="px-5 py-2.5 font-medium">Endpoint Contract</th>
                <th className="px-5 py-2.5 font-medium">Phase 2 Responsibility</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 font-mono text-[11px]">
              <tr>
                <td className="px-5 py-2.5 font-sans text-slate-200">Backend Health</td>
                <td className="px-5 py-2.5 text-cyan-300">GET {FASTAPI_ENDPOINTS.health}</td>
                <td className="px-5 py-2.5 font-sans text-slate-400">DB & provider readiness probe</td>
              </tr>
              <tr>
                <td className="px-5 py-2.5 font-sans text-slate-200">PDF Assignment Parse</td>
                <td className="px-5 py-2.5 text-cyan-300">POST {FASTAPI_ENDPOINTS.parsePdf(":id")}</td>
                <td className="px-5 py-2.5 font-sans text-slate-400">Extracts brief requirements with page citations</td>
              </tr>
              <tr>
                <td className="px-5 py-2.5 font-sans text-slate-200">Discovery Worker Jobs</td>
                <td className="px-5 py-2.5 text-cyan-300">POST {FASTAPI_ENDPOINTS.discoveryJobs(":id")}</td>
                <td className="px-5 py-2.5 font-sans text-slate-400">Runs authorized search & creates Needs Review rows</td>
              </tr>
              <tr>
                <td className="px-5 py-2.5 font-sans text-slate-200">Field Verification Patch</td>
                <td className="px-5 py-2.5 text-cyan-300">PATCH {FASTAPI_ENDPOINTS.verifyField(":pid", ":rid", ":key")}</td>
                <td className="px-5 py-2.5 font-sans text-slate-400">Persists evidence, URL, status, and audit event</td>
              </tr>
              <tr>
                <td className="px-5 py-2.5 font-sans text-slate-200">Server-Side Excel Export</td>
                <td className="px-5 py-2.5 text-cyan-300">GET {FASTAPI_ENDPOINTS.exportXlsx(":id")}</td>
                <td className="px-5 py-2.5 font-sans text-slate-400">Streaming multi-sheet workbook for large DBs</td>
              </tr>
            </tbody>
          </table>
        </CardContent>
      </Card>

      {/* Workspace Data Management */}
      <Card>
        <CardHeader
          title="Local Workspace Data Controls"
          subtitle="Manage Phase 1 browser-persisted demonstration fixtures"
        />
        <CardContent className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 text-xs text-slate-400">
            <Database className="h-4 w-4 text-slate-500" />
            <span>
              Currently storing{" "}
              <strong className="text-slate-200">{state.projects.length} project(s)</strong>{" "}
              and{" "}
              <strong className="text-slate-200">{state.records.length} record(s)</strong>{" "}
              in{" "}
              <strong className="text-cyan-300">
                {health?.backendConnected
                  ? (health.databaseEngine || "sqlite").toUpperCase()
                  : "disconnected"}
              </strong>
              .
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              iconLeft={<RotateCcw className="h-3.5 w-3.5" />}
              onClick={resetToDemoSeed}
            >
              Load Optional Demo Fixtures
            </Button>
            <Button
              variant="danger"
              size="sm"
              iconLeft={<Trash2 className="h-3.5 w-3.5" />}
              onClick={() => {
                clearAllRecords();
                pushToast({
                  title: "All records cleared",
                  description: "Project schemas preserved with 0 records. Reset demo dataset anytime.",
                  variant: "warning",
                });
              }}
            >
              Clear Records
            </Button>
          </div>
        </CardContent>
      </Card>

      <div className="flex items-center gap-2 text-[11px] text-slate-500">
        <ShieldCheck className="h-3.5 w-3.5 text-cyan-400" />
        <span>
          Schema DDL available at{" "}
          <code className="font-mono text-slate-400">backend/schema.sql</code> and FastAPI handoff notes in{" "}
          <code className="font-mono text-slate-400">backend/README.md</code>.
        </span>
      </div>
    </div>
  );
}
