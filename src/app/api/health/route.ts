import { NextResponse } from "next/server";

const BACKEND_BASE = (
  process.env.RESEARCHPILOT_FASTAPI_URL || "http://127.0.0.1:8000"
).replace(/\/+$/, "");

/**
 * Server-side health & readiness probe.
 * Queries the FastAPI backend and returns boolean flags only — never exposes secret values.
 */
export async function GET() {
  try {
    const res = await fetch(`${BACKEND_BASE}/api/v1/health`, {
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return NextResponse.json({
      status: "ok",
      backendConnected: true,
      mode: `FastAPI + ${String(data.databaseEngine || "sqlite").toUpperCase()}`,
      fastApiConfigured: true,
      databaseConfigured: Boolean(data.databaseConnected),
      databaseEngine: data.databaseEngine || "sqlite",
      supabaseConfigured: Boolean(process.env.SUPABASE_URL),
      searchProvider: data.searchProvider || "tavily",
      searchProviderConfigured: Boolean(data.searchProviderConfigured),
      llmProvider: data.llmProvider || "openai",
      llmProviderConfigured: Boolean(data.llmProviderConfigured),
      llmModel: data.llmModel || null,
      pdfParserAvailable: Boolean(data.pdfParserAvailable),
      setupHint: data.setupHint || null,
      checkedAt: new Date().toISOString(),
    });
  } catch {
    return NextResponse.json({
      status: "backend_offline",
      backendConnected: false,
      mode: "FastAPI Offline",
      fastApiConfigured: Boolean(process.env.RESEARCHPILOT_FASTAPI_URL),
      databaseConfigured: Boolean(process.env.DATABASE_URL),
      supabaseConfigured: Boolean(process.env.SUPABASE_URL),
      searchProviderConfigured: Boolean(process.env.SEARCH_PROVIDER_API_KEY),
      llmProviderConfigured: Boolean(process.env.LLM_PROVIDER_API_KEY),
      pdfParserAvailable: false,
      setupHint:
        "Start the Python backend: cd backend && .venv\\Scripts\\uvicorn app.main:app --port 8000",
      checkedAt: new Date().toISOString(),
    });
  }
}
