from __future__ import annotations

from dataclasses import dataclass
from typing import Any
import httpx

from ..config import Settings, search_is_configured


class SearchProviderNotConfiguredError(RuntimeError):
    """Raised when live web search is requested without valid backend API credentials."""


@dataclass
class SearchResult:
    title: str
    url: str
    snippet: str
    provider: str


def build_targeted_queries(category: str, city: str, state: str = "") -> list[str]:
    loc = f"{city}" if not state else f"{city} {state.split('/')[0].strip()}"
    singular = category.rstrip("s") if category.endswith("s") and "/" not in category else category
    return [
        f'"{city}" {singular} clinic doctor profile contact website',
        f'{category} "{city}" official clinic team practitioner bio',
        f'{category} {loc} site:linkedin.com/in/',
    ]


def execute_web_search(
    query: str,
    settings: Settings,
    max_results: int | None = None,
) -> list[SearchResult]:
    if not search_is_configured(settings):
        raise SearchProviderNotConfiguredError(
            "Web search provider is not configured. Set SEARCH_PROVIDER (tavily | serpapi | brave | google_cse) "
            "and SEARCH_API_KEY (or TAVILY_API_KEY / SERPAPI_API_KEY / BRAVE_API_KEY / GOOGLE_CSE_API_KEY + GOOGLE_CSE_CX) "
            "in backend/.env and restart the FastAPI server."
        )

    limit = max_results or settings.max_results_per_query
    timeout = httpx.Timeout(settings.http_timeout_sec)

    with httpx.Client(timeout=timeout, follow_redirects=True) as client:
        provider = settings.search_provider
        if provider == "tavily":
            resp = client.post(
                "https://api.tavily.com/search",
                json={
                    "api_key": settings.search_api_key,
                    "query": query,
                    "max_results": limit,
                    "search_depth": "basic",
                    "include_answer": False,
                },
            )
            resp.raise_for_status()
            data = resp.json()
            return [
                SearchResult(
                    title=str(item.get("title") or "").strip(),
                    url=str(item.get("url") or "").strip(),
                    snippet=str(item.get("content") or "").strip(),
                    provider="tavily",
                )
                for item in (data.get("results") or [])
                if item.get("url")
            ]

        if provider == "brave":
            resp = client.get(
                "https://api.search.brave.com/res/v1/web/search",
                params={"q": query, "count": min(20, limit)},
                headers={
                    "Accept": "application/json",
                    "X-Subscription-Token": settings.search_api_key,
                },
            )
            resp.raise_for_status()
            data = resp.json()
            web_results = (data.get("web") or {}).get("results") or []
            return [
                SearchResult(
                    title=str(item.get("title") or "").strip(),
                    url=str(item.get("url") or "").strip(),
                    snippet=str(item.get("description") or "").strip(),
                    provider="brave",
                )
                for item in web_results
                if item.get("url")
            ]

        if provider == "serpapi":
            resp = client.get(
                "https://serpapi.com/search.json",
                params={
                    "q": query,
                    "api_key": settings.search_api_key,
                    "num": limit,
                    "engine": "google",
                },
            )
            resp.raise_for_status()
            data = resp.json()
            return [
                SearchResult(
                    title=str(item.get("title") or "").strip(),
                    url=str(item.get("link") or "").strip(),
                    snippet=str(item.get("snippet") or "").strip(),
                    provider="serpapi",
                )
                for item in (data.get("organic_results") or [])
                if item.get("link")
            ]

        if provider == "google_cse":
            resp = client.get(
                "https://www.googleapis.com/customsearch/v1",
                params={
                    "q": query,
                    "key": settings.search_api_key,
                    "cx": settings.google_cse_cx,
                    "num": min(10, limit),
                },
            )
            resp.raise_for_status()
            data = resp.json()
            return [
                SearchResult(
                    title=str(item.get("title") or "").strip(),
                    url=str(item.get("link") or "").strip(),
                    snippet=str(item.get("snippet") or "").strip(),
                    provider="google_cse",
                )
                for item in (data.get("items") or [])
                if item.get("link")
            ]

    raise SearchProviderNotConfiguredError(f"Unsupported SEARCH_PROVIDER: {settings.search_provider}")
