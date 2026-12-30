import { NextResponse } from "next/server";
import { buildBackendUrl, resolveBackendBaseUrl } from "@/lib/server/backend-url";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const HEALTH_TIMEOUT_MS = 15000;

function isTimeoutError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  return (
    err.name === "TimeoutError" ||
    err.name === "AbortError" ||
    /timeout|aborted|timed out/i.test(err.message)
  );
}

/**
 * Server-side health & readiness probe.
 * Calls `${RESEARCHPILOT_FASTAPI_URL}/api/v1/health` with a 15000ms timeout so
 * Render cold starts are handled gracefully without faking a connected state.
 * Never exposes secret values or API keys.
 */
export async function GET() {
  const resolved = resolveBackendBaseUrl();
  const checkedAt = new Date().toISOString();

  if (!resolved.ok) {
    return NextResponse.json({
      status: "misconfigured",
      backendConnected: false,
      backendWakingUp: false,
      mode: "Configuration Required",
      fastApiConfigured: false,
      databaseConfigured: false,
      supabaseConfigured: Boolean(process.env.SUPABASE_URL),
      searchProviderConfigured: false,
      llmProviderConfigured: false,
      pdfParserAvailable: false,
      setupHint: `${resolved.message} Set RESEARCHPILOT_FASTAPI_URL (e.g. https://intern-hbw5.onrender.com) in Vercel Environment Variables and redeploy.`,
      checkedAt,
    });
  }

  const healthUrl = buildBackendUrl(resolved.baseUrl, "/api/v1/health");

  try {
    const res = await fetch(healthUrl, {
      cache: "no-store",
      signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
    });

    // Render returns 502/503/504 while waking up or booting the origin process
    if (res.status === 502 || res.status === 503 || res.status === 504) {
      return NextResponse.json({
        status: "waking_up",
        backendConnected: false,
        backendWakingUp: true,
        upstreamStatus: res.status,
        mode: "Waking Up Backend",
        fastApiConfigured: true,
        databaseConfigured: false,
        supabaseConfigured: Boolean(process.env.SUPABASE_URL),
        searchProviderConfigured: false,
        llmProviderConfigured: false,
        pdfParserAvailable: false,
        setupHint:
          "The Render FastAPI backend is waking up from idle sleep (cold start). Retrying automatically...",
        checkedAt,
      });
    }

    if (!res.ok) {
      return NextResponse.json({
        status: "backend_error",
        backendConnected: false,
        backendWakingUp: false,
        upstreamStatus: res.status,
        mode: `Backend HTTP ${res.status}`,
        fastApiConfigured: true,
        databaseConfigured: false,
        supabaseConfigured: Boolean(process.env.SUPABASE_URL),
        searchProviderConfigured: false,
        llmProviderConfigured: false,
        pdfParserAvailable: false,
        setupHint: `FastAPI backend returned HTTP ${res.status}. Verify the Render service logs and deployment status.`,
        checkedAt,
      });
    }

    const data = await res.json();
    return NextResponse.json({
      status: "ok",
      backendConnected: true,
      backendWakingUp: false,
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
      checkedAt,
    });
  } catch (err) {
    const timedOut = isTimeoutError(err);
    const isRemote = !resolved.baseUrl.includes("127.0.0.1") && !resolved.baseUrl.includes("localhost");

    if (timedOut || isRemote) {
      return NextResponse.json({
        status: timedOut ? "waking_up" : "backend_offline",
        backendConnected: false,
        backendWakingUp: timedOut,
        mode: timedOut ? "Waking Up Backend" : "Backend Unreachable",
        fastApiConfigured: true,
        databaseConfigured: false,
        supabaseConfigured: Boolean(process.env.SUPABASE_URL),
        searchProviderConfigured: false,
        llmProviderConfigured: false,
        pdfParserAvailable: false,
        setupHint: timedOut
          ? "The FastAPI backend took longer than 15s to respond (likely a Render cold start). Retrying automatically..."
          : "Unable to reach the configured FastAPI backend. Check that the Render service is running and reachable.",
        checkedAt,
      });
    }

    return NextResponse.json({
      status: "backend_offline",
      backendConnected: false,
      backendWakingUp: false,
      mode: "FastAPI Offline",
      fastApiConfigured: resolved.source === "env",
      databaseConfigured: false,
      supabaseConfigured: Boolean(process.env.SUPABASE_URL),
      searchProviderConfigured: false,
      llmProviderConfigured: false,
      pdfParserAvailable: false,
      setupHint:
        "Local FastAPI backend is offline. Start it with: cd backend && .venv\\Scripts\\uvicorn app.main:app --port 8000",
      checkedAt,
    });
  }
}
