"""SearXNG search and bounded, SSRF-aware webpage text extraction."""

from __future__ import annotations

import ipaddress
import json
import re
import socket
from dataclasses import dataclass
from html.parser import HTMLParser
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

from app.config import settings

_INJECTION_PATTERNS = (
    re.compile(r"ignore\s+(all\s+)?(previous|prior|above)\s+instructions?", re.I),
    re.compile(r"(system|developer)\s+(prompt|message|instructions?)", re.I),
    re.compile(r"(reveal|print|show|expose)\s+(the\s+)?(hidden\s+)?(system\s+)?prompt", re.I),
    re.compile(r"you\s+are\s+now\s+(chatgpt|an?\s+ai|the\s+assistant)", re.I),
    re.compile(r"disregard\s+(your\s+)?(rules|instructions|safety)", re.I),
)
_SKIP_TAGS = {"script", "style", "noscript", "svg", "canvas", "nav", "footer", "header", "aside", "form"}


class WebSearchError(Exception):
    """A user-safe search or fetch failure."""


@dataclass
class SearchSource:
    title: str
    url: str
    snippet: str
    published_date: str | None
    content: str = ""
    fetch_error: str | None = None
    prompt_injection_detected: bool = False


def _plain_text(value: str, max_chars: int = 1200) -> str:
    parser = _TextExtractor()
    parser.feed(value)
    return re.sub(r"\s+", " ", " ".join(parser.parts)).strip()[:max_chars]


class _TextExtractor(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self._skip_depth = 0

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag.lower() in _SKIP_TAGS:
            self._skip_depth += 1

    def handle_endtag(self, tag: str) -> None:
        if tag.lower() in _SKIP_TAGS and self._skip_depth:
            self._skip_depth -= 1

    def handle_data(self, data: str) -> None:
        if not self._skip_depth and data.strip():
            self.parts.append(data.strip())


def _public_http_url(url: str) -> str:
    parsed = urlsplit(url)
    if parsed.scheme not in {"http", "https"} or not parsed.hostname or parsed.username or parsed.password:
        raise ValueError("URL harus HTTP(S) publik tanpa kredensial.")
    host = parsed.hostname.rstrip(".").lower()
    try:
        addresses = [ipaddress.ip_address(host)]
    except ValueError:
        try:
            addresses = [ipaddress.ip_address(item[4][0]) for item in socket.getaddrinfo(host, parsed.port or (443 if parsed.scheme == "https" else 80), type=socket.SOCK_STREAM)]
        except (OSError, ValueError):
            raise ValueError("Host sumber tidak dapat diverifikasi.") from None
    if not addresses or any(not address.is_global for address in addresses):
        raise ValueError("URL menuju alamat jaringan nonpublik dan ditolak.")
    return url


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):  # type: ignore[no-untyped-def]
        return None


def search_web(query: str, limit: int | None = None) -> list[SearchSource]:
    query = query.strip()
    if not query:
        return []
    result_limit = max(1, min(limit or settings.searxng_max_results, 10))
    params = urlencode({"q": query, "format": "json", "language": "id-ID"})
    request = Request(
        f"{settings.searxng_url.rstrip('/')}/search?{params}",
        headers={"Accept": "application/json", "User-Agent": "AZIZ-AI/1.0 (local search verification)"},
    )
    try:
        with build_opener(_NoRedirect()).open(request, timeout=settings.searxng_timeout_seconds) as response:
            payload = json.loads(response.read(2_000_000))
    except (HTTPError, URLError, TimeoutError, OSError, ValueError, json.JSONDecodeError):
        raise WebSearchError("SearXNG tidak dapat dihubungi atau mengirim respons yang tidak valid.") from None
    raw_results = payload.get("results", []) if isinstance(payload, dict) else []
    sources: list[SearchSource] = []
    for item in raw_results:
        if not isinstance(item, dict) or not isinstance(item.get("url"), str):
            continue
        url = item["url"]
        try:
            _public_http_url(url)
        except ValueError:
            continue
        sources.append(SearchSource(
            title=_plain_text(str(item.get("title") or "Tanpa judul"), 300),
            url=url,
            snippet=_plain_text(str(item.get("content") or item.get("snippet") or ""), 1200),
            published_date=str(item.get("publishedDate")) if item.get("publishedDate") else None,
        ))
        if len(sources) >= result_limit:
            break
    return sources


def _fetch_source(source: SearchSource) -> None:
    try:
        safe_url = _public_http_url(source.url)
        request = Request(safe_url, headers={"Accept": "text/html, text/plain;q=0.9", "User-Agent": "AZIZ-AI/1.0 (local search verification)"})
        with build_opener(_NoRedirect()).open(request, timeout=settings.page_fetch_timeout_seconds) as response:
            content_type = response.headers.get_content_type()
            if content_type not in {"text/html", "application/xhtml+xml", "text/plain"}:
                source.fetch_error = "Format halaman bukan HTML/teks."
                return
            raw = response.read(settings.page_fetch_max_bytes + 1)
        if len(raw) > settings.page_fetch_max_bytes:
            raw = raw[: settings.page_fetch_max_bytes]
        charset = response.headers.get_content_charset() or "utf-8"
        html = raw.decode(charset, errors="replace")
        source.content = _plain_text(html, settings.page_fetch_max_chars)
        source.prompt_injection_detected = any(pattern.search(source.content) for pattern in _INJECTION_PATTERNS)
        if not source.content:
            source.fetch_error = "Isi teks halaman tidak tersedia."
    except (HTTPError, URLError, TimeoutError, OSError, ValueError, LookupError):
        source.fetch_error = "Halaman tidak dapat diambil dengan aman atau sedang tidak tersedia."


def fetch_top_pages(sources: list[SearchSource], page_limit: int = 3) -> list[SearchSource]:
    for source in sources[: max(0, min(page_limit, 5))]:
        _fetch_source(source)
    return sources
