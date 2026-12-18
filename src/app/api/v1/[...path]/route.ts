import { NextRequest, NextResponse } from "next/server";

const BACKEND_BASE = (
  process.env.RESEARCHPILOT_FASTAPI_URL || "http://127.0.0.1:8000"
).replace(/\/+$/, "");

async function proxy(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  const { path } = await context.params;
  const search = req.nextUrl.search || "";
  const targetUrl = `${BACKEND_BASE}/api/v1/${path.join("/")}${search}`;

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
    });

    const respHeaders = new Headers();
    const outType = upstream.headers.get("content-type");
    if (outType) respHeaders.set("content-type", outType);
    const disp = upstream.headers.get("content-disposition");
    if (disp) respHeaders.set("content-disposition", disp);

    const data = await upstream.arrayBuffer();
    return new NextResponse(data, {
      status: upstream.status,
      headers: respHeaders,
    });
  } catch {
    return NextResponse.json(
      {
        error: "backend_unreachable",
        message:
          "ResearchPilot FastAPI backend is not reachable at " +
          BACKEND_BASE +
          ". Start it with: cd backend && uvicorn app.main:app --port 8000",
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
