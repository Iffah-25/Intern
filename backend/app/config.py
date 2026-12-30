from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from dotenv import dotenv_values

BACKEND_DIR = Path(__file__).resolve().parents[1]
ROOT_DIR = BACKEND_DIR.parent
DEFAULT_BACKEND_ENV_PATH = BACKEND_DIR / ".env"
DEFAULT_ROOT_ENV_PATH = ROOT_DIR / ".env"


@dataclass(frozen=True)
class Settings:
    database_url: str
    cors_origins: list[str]
    search_provider: str
    search_api_key: str
    google_cse_cx: str
    llm_provider: str
    llm_api_key: str
    llm_model: str
    request_delay_sec: float
    batch_size: int
    http_timeout_sec: float
    max_results_per_query: int
    env_file_path: str
    env_file_found: bool


def _resolve_env_file() -> Path:
    override_path = os.getenv("RESEARCHPILOT_ENV_FILE", "").strip()
    if override_path:
        return Path(override_path).expanduser()
    return DEFAULT_BACKEND_ENV_PATH


def _clean_env_value(raw: str | None) -> str:
    if raw is None:
        return ""
    val = str(raw).strip()
    if len(val) >= 2 and ((val[0] == '"' and val[-1] == '"') or (val[0] == "'" and val[-1] == "'")):
        val = val[1:-1].strip()
    return val


def _read_merged_env() -> tuple[dict[str, str], Path, bool]:
    """
    Loads values from backend/.env reliably regardless of CWD, using root/.env
    only as a lower-priority fallback. Non-empty process environment variables
    still take precedence, while empty strings in os.environ never shadow real
    values configured in backend/.env.
    """
    env_path = _resolve_env_file()
    merged: dict[str, str] = {}

    if not os.getenv("RESEARCHPILOT_ENV_FILE", "").strip() and DEFAULT_ROOT_ENV_PATH.is_file():
        for k, v in dotenv_values(DEFAULT_ROOT_ENV_PATH).items():
            cleaned = _clean_env_value(v)
            if cleaned:
                merged[k] = cleaned

    env_file_found = env_path.is_file()
    if env_file_found:
        for k, v in dotenv_values(env_path).items():
            cleaned = _clean_env_value(v)
            if cleaned:
                merged[k] = cleaned

    for k, v in os.environ.items():
        cleaned = _clean_env_value(v)
        if cleaned:
            merged[k] = cleaned

    return merged, env_path, env_file_found


def _resolve_database_url(raw_db: str) -> str:
    db_url = raw_db.strip() or "sqlite:///./researchpilot.db"
    if db_url.startswith("postgres://"):
        db_url = db_url.replace("postgres://", "postgresql://", 1)
    # Resolve relative SQLite paths against BACKEND_DIR so CWD does not split DB files.
    if db_url.startswith("sqlite:///./"):
        rel = db_url[len("sqlite:///./"):]
        abs_path = (BACKEND_DIR / rel).resolve().as_posix()
        return f"sqlite:///{abs_path}"
    if db_url.startswith("sqlite:///") and not db_url.startswith("sqlite:////"):
        rest = db_url[len("sqlite:///"):]
        # Windows drive letters (e.g. C:/...) or :memory: stay untouched; bare filenames resolve to BACKEND_DIR.
        if rest != ":memory:" and not (len(rest) >= 2 and rest[1] == ":") and not rest.startswith("/"):
            abs_path = (BACKEND_DIR / rest).resolve().as_posix()
            return f"sqlite:///{abs_path}"
    return db_url


def load_settings() -> Settings:
    env, env_path, env_file_found = _read_merged_env()

    raw_db = _resolve_database_url(env.get("DATABASE_URL", "sqlite:///./researchpilot.db"))

    cors_raw = env.get(
        "CORS_ORIGINS",
        "http://localhost:3000,http://127.0.0.1:3000,https://intern-three-xi.vercel.app",
    )
    cors_origins = [c.strip() for c in cors_raw.split(",") if c.strip()]

    # Search provider & key resolution (SEARCH_PROVIDER + SEARCH_API_KEY, with TAVILY_API_KEY etc. fallback)
    explicit_search_provider = env.get("SEARCH_PROVIDER", "").lower()
    generic_search_key = env.get("SEARCH_API_KEY", "")
    tavily_key = env.get("TAVILY_API_KEY", "")
    serpapi_key = env.get("SERPAPI_API_KEY", "")
    brave_key = env.get("BRAVE_API_KEY", "")
    google_key = env.get("GOOGLE_CSE_API_KEY", "")
    google_cx = env.get("GOOGLE_CSE_CX", "")

    provider_specific_keys = {
        "tavily": tavily_key,
        "serpapi": serpapi_key,
        "brave": brave_key,
        "google_cse": google_key,
    }

    search_provider = explicit_search_provider
    search_api_key = generic_search_key

    if not search_api_key:
        if explicit_search_provider and provider_specific_keys.get(explicit_search_provider):
            search_api_key = provider_specific_keys[explicit_search_provider]
        elif tavily_key:
            search_provider = "tavily"
            search_api_key = tavily_key
        elif serpapi_key:
            search_provider = "serpapi"
            search_api_key = serpapi_key
        elif brave_key:
            search_provider = "brave"
            search_api_key = brave_key
        elif google_key:
            search_provider = "google_cse"
            search_api_key = google_key

    if not search_provider:
        search_provider = "tavily"

    # LLM provider & key resolution (LLM_PROVIDER + LLM_API_KEY, with GEMINI_API_KEY etc. fallback)
    explicit_llm_provider = env.get("LLM_PROVIDER", "").lower()
    generic_llm_key = env.get("LLM_API_KEY", "")
    openai_key = env.get("OPENAI_API_KEY", "")
    gemini_key = env.get("GEMINI_API_KEY", "")
    anthropic_key = env.get("ANTHROPIC_API_KEY", "")

    llm_specific_keys = {
        "openai": openai_key,
        "gemini": gemini_key,
        "anthropic": anthropic_key,
    }

    llm_provider = explicit_llm_provider
    llm_api_key = generic_llm_key

    if not llm_api_key:
        if explicit_llm_provider and llm_specific_keys.get(explicit_llm_provider):
            llm_api_key = llm_specific_keys[explicit_llm_provider]
        elif gemini_key:
            llm_provider = "gemini"
            llm_api_key = gemini_key
        elif openai_key:
            llm_provider = "openai"
            llm_api_key = openai_key
        elif anthropic_key:
            llm_provider = "anthropic"
            llm_api_key = anthropic_key
    elif not llm_provider:
        if gemini_key and llm_api_key == gemini_key:
            llm_provider = "gemini"
        elif anthropic_key and llm_api_key == anthropic_key:
            llm_provider = "anthropic"
        else:
            llm_provider = "openai"

    if not llm_provider:
        llm_provider = "openai"

    llm_model = env.get("LLM_MODEL", "")
    if not llm_model:
        if llm_provider == "gemini":
            llm_model = "gemini-2.5-flash"
        elif llm_provider == "anthropic":
            llm_model = "claude-3-5-sonnet-latest"
        else:
            llm_model = "gpt-4o-mini"

    return Settings(
        database_url=raw_db,
        cors_origins=cors_origins,
        search_provider=search_provider,
        search_api_key=search_api_key,
        google_cse_cx=google_cx,
        llm_provider=llm_provider,
        llm_api_key=llm_api_key,
        llm_model=llm_model,
        request_delay_sec=max(0.2, float(env.get("RESEARCH_REQUEST_DELAY_SEC", "1.2"))),
        batch_size=max(1, min(20, int(env.get("RESEARCH_BATCH_SIZE", "5")))),
        http_timeout_sec=max(4.0, float(env.get("RESEARCH_HTTP_TIMEOUT_SEC", "12"))),
        max_results_per_query=max(1, min(20, int(env.get("RESEARCH_MAX_RESULTS_PER_QUERY", "8")))),
        env_file_path=str(env_path),
        env_file_found=env_file_found,
    )


def search_is_configured(s: Settings) -> bool:
    if not s.search_api_key:
        return False
    if s.search_provider == "google_cse" and not s.google_cse_cx:
        return False
    return s.search_provider in ("tavily", "serpapi", "brave", "google_cse")


def get_startup_diagnostics(s: Settings) -> dict[str, Any]:
    """Safe diagnostic summary for startup logs and health checks — never includes secrets."""
    return {
        "envFileFound": s.env_file_found,
        "envFileName": Path(s.env_file_path).name,
        "databaseEngine": "sqlite" if s.database_url.startswith("sqlite") else "postgresql",
        "searchProvider": s.search_provider,
        "searchCredentialsDetected": search_is_configured(s),
        "llmProvider": s.llm_provider,
        "llmModel": s.llm_model,
        "llmCredentialsDetected": bool(s.llm_api_key),
    }
