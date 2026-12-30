import { NextRequest, NextResponse } from "next/server";
import { buildBackendUrl, resolveBackendBaseUrl } from "@/lib/server/backend-url";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const PROXY_TIMEOUT_MS = 55000;

function isTimeoutError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  return (
    err.name === "TimeoutError" ||
    err.name === "AbortError" ||
    /timeout|aborted|timed out/i.test(err.message)
  );
}

async function proxy(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  const resolved = resolveBackendBaseUrl();
  if (!resolved.ok) {
    return NextResponse.json(
      {
        error: "backend_not_configured",
        message: resolved.message,
      },
      { status: 500 }
    );
  }

  const { path } = await context.params;
  const joinedPath = (path ?? [])
    .map((segment) => segment.replace(/^\/+|\/+$/g, ""))
    .filter(Boolean)
    .join("/");
  const search = req.nextUrl.search || "";
  const targetUrl = buildBackendUrl(resolved.baseUrl, `/api/v1/${joinedPath}`, search);

  const headers = new Headers();
  const contentType = req.headers.get("content-type");
  if (contentType) headers.set("content-type", contentType);
  const accept = req.headers.get("accept");
  if (accept) headers.set("accept", accept);

  const method = req.method;
  const hasBody = method !== "GET" && method !== "HEAD" && method !== "DELETE";
  const body = hasBody ? await req.arrayBuffer() : undefined;

  try {
    const upstream = await fetch(targetUrl, {
      method,
      headers,
      body,
      cache: "no-store",
      signal: AbortSignal.timeout(PROXY_TIMEOUT_MS),
    });

    const respHeaders = new Headers();
    const outType = upstream.headers.get("content-type");
    if (outType) respHeaders.set("content-type", outType);
    const disp = upstream.headers.get("content-disposition");
    if (disp) respHeaders.set("content-disposition", disp);
    respHeaders.set("cache-control", "no-store");

    // If Render proxy returns a cold-start gateway HTML/text error, normalize to structured JSON
    if (
      (upstream.status === 502 || upstream.status === 503 || upstream.status === 504) &&
      (!outType || !outType.includes("application/json"))
    ) {
      return NextResponse.json(
        {
          error: "backend_waking_up",
          wakingUp: true,
          upstreamStatus: upstream.status,
          message:
            "Render backend is waking up or temporarily unavailable. Please retry in a few seconds.",
        },
        { status: 503 }
      );
    }

    const data = await upstream.arrayBuffer();
    return new NextResponse(data, {
      status: upstream.status,
      headers: respHeaders,
    });
  } catch (err) {
    if (isTimeoutError(err)) {
      return NextResponse.json(
        {
          error: "backend_timeout",
          wakingUp: true,
          message:
            "The FastAPI backend timed out while waking up or processing the request. Please retry.",
        },
        { status: 504 }
      );
    }

    const isRemote =
      !resolved.baseUrl.includes("127.0.0.1") &&
      !resolved.baseUrl.includes("localhost");

    return NextResponse.json(
      {
        error: "backend_unreachable",
        message: isRemote
          ? "Unable to reach the configured FastAPI backend service. Verify the Render deployment is live."
          : "Local FastAPI backend is not reachable at http://127.0.0.1:8000. Start it with: cd backend && uvicorn app.main:app --port 8000",
      },
      { status: 503 }
    );
  }
}

export const GET = proxy;
export const POST = proxy;
export const PUT = proxy;
export const PATCH = proxy;
export const DELETE = proxy;
