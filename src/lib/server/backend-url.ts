/**
 * Server-side helper for resolving and validating the FastAPI backend URL.
 * Never import this module in client components.
 */

const LOCAL_DEV_DEFAULT = "http://127.0.0.1:8000";

export type BackendUrlResolution =
  | { ok: true; baseUrl: string; source: "env" | "local_dev_default" }
  | { ok: false; reason: "missing_in_production" | "localhost_in_vercel" | "invalid_url"; message: string };

function cleanRawUrl(raw: string): string {
  let trimmed = raw.trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    trimmed = trimmed.slice(1, -1).trim();
  }
  // Remove trailing slashes and accidental /api/v1 or /api suffixes
  trimmed = trimmed.replace(/\/+$/, "");
  trimmed = trimmed.replace(/\/api\/v1$/i, "").replace(/\/api$/i, "");
  return trimmed.replace(/\/+$/, "");
}

function isLocalHostname(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return h === "localhost" || h === "127.0.0.1" || h === "0.0.0.0" || h === "::1";
}

export function resolveBackendBaseUrl(): BackendUrlResolution {
  const rawEnv = process.env.RESEARCHPILOT_FASTAPI_URL ?? "";
  const isVercel = Boolean(process.env.VERCEL || process.env.VERCEL_ENV);
  const isProduction = isVercel || process.env.NODE_ENV === "production";

  if (!rawEnv.trim()) {
    if (isProduction) {
      return {
        ok: false,
        reason: "missing_in_production",
        message:
          "RESEARCHPILOT_FASTAPI_URL is not configured in the production server environment.",
      };
    }
    return {
      ok: true,
      baseUrl: LOCAL_DEV_DEFAULT,
      source: "local_dev_default",
    };
  }

  const cleaned = cleanRawUrl(rawEnv);
  let parsed: URL;
  try {
    parsed = new URL(cleaned);
  } catch {
    return {
      ok: false,
      reason: "invalid_url",
      message: "RESEARCHPILOT_FASTAPI_URL is not a valid http:// or https:// URL.",
    };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return {
      ok: false,
      reason: "invalid_url",
      message: "RESEARCHPILOT_FASTAPI_URL must start with http:// or https://.",
    };
  }

  if (isVercel && isLocalHostname(parsed.hostname)) {
    return {
      ok: false,
      reason: "localhost_in_vercel",
      message:
        "RESEARCHPILOT_FASTAPI_URL cannot point to localhost/127.0.0.1 in Vercel production.",
    };
  }

  return {
    ok: true,
    baseUrl: cleaned,
    source: "env",
  };
}

/**
 * Joins a base URL and path cleanly without duplicate slashes and preserves query string.
 */
export function buildBackendUrl(
  baseUrl: string,
  path: string,
  search = ""
): string {
  const cleanBase = baseUrl.replace(/\/+$/, "");
  const cleanPath = path.replace(/^\/+/, "");
  const query = search ? (search.startsWith("?") ? search : `?${search}`) : "";
  return `${cleanBase}/${cleanPath}${query}`;
}
