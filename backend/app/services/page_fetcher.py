from __future__ import annotations

import ipaddress
import json
import re
import socket
from dataclasses import dataclass, field
from typing import Any
from urllib.parse import urljoin, urlparse

import httpx
from bs4 import BeautifulSoup

MAX_HTML_BYTES = 1_500_000


@dataclass
class FetchedPage:
    url: str
    title: str
    text: str
    h1_headings: list[str] = field(default_factory=list)
    h2_headings: list[str] = field(default_factory=list)
    h3_headings: list[str] = field(default_factory=list)
    meta_description: str = ""
    emails: list[str] = field(default_factory=list)
    phones: list[str] = field(default_factory=list)
    whatsapp_links: list[str] = field(default_factory=list)
    linkedin_links: list[str] = field(default_factory=list)
    profile_links: list[dict[str, str]] = field(default_factory=list)
    json_ld: list[dict[str, Any]] = field(default_factory=list)
    error: str | None = None


def _is_public_url(url: str) -> bool:
    try:
        parsed = urlparse(url)
        if parsed.scheme not in ("http", "https") or not parsed.hostname:
            return False
        host = parsed.hostname.lower()
        if host in ("localhost", "127.0.0.1", "0.0.0.0", "::1"):
            return False
        infos = socket.getaddrinfo(host, None)
        for info in infos:
            addr = ipaddress.ip_address(info[4][0])
            if not addr.is_global:
                return False
        return True
    except Exception:
        return False


def _extract_emails(text: str, mailto_hrefs: list[str]) -> list[str]:
    found: set[str] = set()
    for href in mailto_hrefs:
        clean = href.replace("mailto:", "").split("?")[0].strip().lower()
        if re.match(r"^[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}$", clean):
            found.add(clean)
    for m in re.findall(r"\b[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}\b", text):
        low = m.lower()
        if not low.endswith((".png", ".jpg", ".jpeg", ".webp", ".svg")):
            found.add(low)
    return sorted(found)[:5]


def _extract_phones(text: str, tel_hrefs: list[str]) -> list[str]:
    found: list[str] = []
    seen_digits: set[str] = set()
    for raw in [
        *tel_hrefs,
        *re.findall(
            r"(?:\+91[\s\-]?)?[6-9]\d{4}[\s\-]?\d{5}|\+91[\s\-]?\d{2,4}[\s\-]?\d{6,8}|0\d{2,4}[\s\-]?\d{6,8}",
            text,
        ),
    ]:
        clean = raw.replace("tel:", "").strip()
        digits = re.sub(r"\D", "", clean)
        if 8 <= len(digits) <= 13 and digits[-8:] not in seen_digits:
            seen_digits.add(digits[-8:])
            found.append(clean)
        if len(found) >= 5:
            break
    return found


def _flatten_json_ld(raw: Any, out: list[dict[str, Any]]) -> None:
    if isinstance(raw, dict):
        if isinstance(raw.get("@graph"), list):
            for item in raw["@graph"]:
                if isinstance(item, dict):
                    out.append(item)
        else:
            out.append(raw)
    elif isinstance(raw, list):
        for item in raw:
            _flatten_json_ld(item, out)


def _is_candidate_profile_link(abs_url: str, anchor_text: str, base_host: str) -> bool:
    parsed = urlparse(abs_url)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        return False
    low_url = abs_url.lower()
    if any(
        bad in low_url
        for bad in (
            "facebook.com",
            "instagram.com",
            "twitter.com",
            "x.com/",
            "youtube.com",
            "wa.me/",
            "whatsapp.com",
            "mailto:",
            "tel:",
            "#",
            "/login",
            "/register",
            "/signup",
            "/cart",
            "/privacy",
            "/terms",
        )
    ):
        return False

    path = parsed.path.lower()
    clean_text = re.sub(r"\s+", " ", anchor_text or "").strip()

    # Reject sidebar links to unrelated medical specialties
    unrelated = (
        "orthopedic",
        "orthopaedic",
        "joint-replacement",
        "cardiology",
        "cardiologist",
        "gynecology",
        "gynaecolog",
        "urology",
        "oncology",
        "dermatolog",
        "dentist",
        "dental",
        "ophthalmolog",
        "pediatric",
        "paediatric",
        "ivf",
    )
    if any(u in path or u in clean_text.lower() for u in unrelated):
        return False

    # Strong personal profile URL slug indicators
    if re.search(r"/(?:dr|doctor|profile|team|therapist|psychologist|psychiatrist|physiotherapist|dietitian|nutritionist|specialist)[/\-_][a-z0-9\-]{3,}", path):
        return True

    # Clinic about/founder pages on same host (when not a multi-hospital directory aggregator)
    if parsed.netloc.lower() == base_host.lower() and not any(
        d in base_host.lower() for d in ("practo.com", "clinicspots.com", "365doctor.in", "lybrate.com", "justdial.com", "apollo247.com")
    ):
        if re.search(r"^/(?:about(?:-us)?|our-team|our-doctors|founder|doctors?)/?$", path):
            return True

    # Anchor text explicitly starts with Dr. / Prof. / Ms. / Mr. and points to a subpage
    if parsed.netloc.lower() == base_host.lower() and path.strip("/") and re.match(
        r"^(?:dr|prof|ms|mr)\.?\s+[a-z]+", clean_text, re.IGNORECASE
    ):
        return True

    return False


def fetch_public_page(url: str, timeout_sec: float = 12.0) -> FetchedPage:
    if not _is_public_url(url):
        return FetchedPage(url=url, title="", text="", error="Blocked non-public or invalid URL")

    headers = {
        "User-Agent": "ResearchPilotBot/1.0 (+public-research-verification)",
        "Accept": "text/html,application/xhtml+xml,text/plain;q=0.9",
    }

    final_url = url
    try:
        with httpx.Client(timeout=httpx.Timeout(timeout_sec), follow_redirects=True) as client:
            with client.stream("GET", url, headers=headers) as resp:
                final_url = str(resp.url)
                if resp.status_code >= 400:
                    return FetchedPage(url=final_url, title="", text="", error=f"HTTP {resp.status_code}")
                content_type = (resp.headers.get("content-type") or "").lower()
                if not any(t in content_type for t in ("text/html", "application/xhtml", "text/plain")):
                    return FetchedPage(
                        url=final_url,
                        title="",
                        text="",
                        error=f"Unsupported content-type: {content_type}",
                    )
                chunks: list[bytes] = []
                total = 0
                for chunk in resp.iter_bytes():
                    chunks.append(chunk)
                    total += len(chunk)
                    if total >= MAX_HTML_BYTES:
                        break
                html = b"".join(chunks).decode(resp.encoding or "utf-8", errors="replace")
    except Exception as exc:
        return FetchedPage(url=url, title="", text="", error=str(exc))

    soup = BeautifulSoup(html, "html.parser")
    base_host = urlparse(final_url).netloc

    mailto_hrefs: list[str] = []
    tel_hrefs: list[str] = []
    whatsapp_links: list[str] = []
    linkedin_links: list[str] = []
    profile_links: list[dict[str, str]] = []
    seen_profile_urls: set[str] = set()

    for a in soup.find_all("a", href=True):
        href = str(a["href"]).strip()
        low = href.lower()
        anchor_text = re.sub(r"\s+", " ", a.get_text(separator=" ") or "").strip()
        if low.startswith("mailto:"):
            mailto_hrefs.append(href)
        elif low.startswith("tel:"):
            tel_hrefs.append(href)
        elif "wa.me/" in low or "api.whatsapp.com/" in low or "whatsapp://send" in low:
            if href not in whatsapp_links:
                whatsapp_links.append(href)
        elif "linkedin.com/in/" in low:
            clean_li = href.split("?")[0]
            if clean_li not in linkedin_links:
                linkedin_links.append(clean_li)
        else:
            abs_href = urljoin(final_url, href).split("#")[0]
            if (
                abs_href.rstrip("/") != final_url.rstrip("/")
                and abs_href not in seen_profile_urls
                and _is_candidate_profile_link(abs_href, anchor_text, base_host)
            ):
                seen_profile_urls.add(abs_href)
                profile_links.append({"url": abs_href, "label": anchor_text[:100]})

    json_ld_objects: list[dict[str, Any]] = []
    for script in soup.find_all("script", type="application/ld+json"):
        try:
            raw_json = json.loads(script.get_text(strip=True))
            _flatten_json_ld(raw_json, json_ld_objects)
        except Exception:
            continue

    meta_desc = ""
    meta_tag = soup.find("meta", attrs={"name": re.compile(r"^description$", re.I)})
    if meta_tag and meta_tag.get("content"):
        meta_desc = str(meta_tag["content"]).strip()[:400]

    for tag in soup(["script", "style", "noscript", "svg", "iframe"]):
        tag.decompose()

    h1_headings = [
        re.sub(r"\s+", " ", h.get_text(separator=" ")).strip()
        for h in soup.find_all("h1")
        if h.get_text(strip=True)
    ][:8]
    h2_headings = [
        re.sub(r"\s+", " ", h.get_text(separator=" ")).strip()
        for h in soup.find_all("h2")
        if h.get_text(strip=True)
    ][:15]
    h3_headings = [
        re.sub(r"\s+", " ", h.get_text(separator=" ")).strip()
        for h in soup.find_all("h3")
        if h.get_text(strip=True)
    ][:15]

    title = (soup.title.string or "").strip() if soup.title and soup.title.string else ""
    text = re.sub(r"\s+", " ", soup.get_text(separator=" ")).strip()[:14000]

    return FetchedPage(
        url=final_url,
        title=title,
        text=text,
        h1_headings=h1_headings,
        h2_headings=h2_headings,
        h3_headings=h3_headings,
        meta_description=meta_desc,
        emails=_extract_emails(text, mailto_hrefs),
        phones=_extract_phones(text, tel_hrefs),
        whatsapp_links=whatsapp_links[:3],
        linkedin_links=linkedin_links[:3],
        profile_links=profile_links[:12],
        json_ld=json_ld_objects[:10],
    )
