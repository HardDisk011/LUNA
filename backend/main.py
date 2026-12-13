from __future__ import annotations

import html
import ipaddress
import json
import os
import re
from contextlib import asynccontextmanager
from pathlib import Path
from typing import AsyncIterator
from urllib.parse import parse_qs, unquote, urlparse

import httpx
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles

OLLAMA_HOST = os.environ.get("OLLAMA_HOST", "http://127.0.0.1:11434").rstrip("/")
ROOT = Path(__file__).resolve().parent.parent
DIST = Path(os.environ.get("LUNA_DIST", ROOT / "dist")).resolve()

TIMEOUT = httpx.Timeout(connect=10.0, read=None, write=60.0, pool=None)
CONNECT_ERROR = "Ollama non e' raggiungibile. Avvia Ollama e riprova."

WEB_TIMEOUT = httpx.Timeout(connect=8.0, read=20.0, write=20.0, pool=20.0)
MAX_WEB_BYTES = 3_000_000
MAX_WEB_TEXT = 12000
BLOCKED_HOSTS = {"localhost", "metadata.google.internal", "metadata"}

_SRIPT_RE = re.compile(r"(?is)<(script|style|noscript|template|svg)[^>]*>.*?</\1>")
_TAG_RE = re.compile(r"(?s)<[^>]+>")
_WS_RE = re.compile(r"[ \t\r\f\v]+")
_BLANK_RE = re.compile(r"\n\s*\n\s*\n+")
_TITLE_RE = re.compile(r"(?is)<title[^>]*>(.*?)</title>")
_DDG_RESULT_RE = re.compile(
    r'(?is)<a[^>]+class="[^"]*result__a[^"]*"[^>]+href="(?P<href>[^"]+)"[^>]*>(?P<title>.*?)</a>'
)
_DDG_SNIPPET_RE = re.compile(r'(?is)<a[^>]+class="[^"]*result__snippet[^"]*"[^>]*>(?P<snippet>.*?)</a>')


def _safe_url(raw: str) -> str:
    candidate = (raw or "").strip()
    if not candidate:
        raise HTTPException(status_code=400, detail="URL mancante.")
    if "://" not in candidate:
        candidate = f"https://{candidate}"
    parsed = urlparse(candidate)
    if parsed.scheme not in {"http", "https"}:
        raise HTTPException(status_code=400, detail="Sono ammessi solo URL http/https.")
    host = (parsed.hostname or "").lower()
    if not host:
        raise HTTPException(status_code=400, detail="Host non valido.")
    if host in BLOCKED_HOSTS:
        raise HTTPException(status_code=400, detail="Host non consentito.")
    try:
        address = ipaddress.ip_address(host)
        if address.is_private or address.is_loopback or address.is_reserved or address.is_link_local:
            raise HTTPException(status_code=400, detail="Indirizzo privato non consentito.")
    except ValueError:
        pass
    return candidate


def _clean_html(markup: str) -> str:
    text = _SRIPT_RE.sub(" ", markup)
    text = _TAG_RE.sub(" ", text)
    text = html.unescape(text)
    text = _WS_RE.sub(" ", text)
    text = _BLANK_RE.sub("\n\n", text)
    return text.strip()


def _extract_title(markup: str) -> str:
    match = _TITLE_RE.search(markup)
    return _clean_html(match.group(1)) if match else ""


def _parse_ddg_html(markup: str, limit: int = 6) -> list[dict[str, str]]:
    titles = list(_DDG_RESULT_RE.finditer(markup))
    snippets = list(_DDG_SNIPPET_RE.finditer(markup))
    results: list[dict[str, str]] = []
    for index, match in enumerate(titles[:limit]):
        href = html.unescape(match.group("href"))
        if href.startswith("//"):
            href = f"https:{href}"
        if href.startswith("/"):
            query = parse_qs(urlparse(href).query).get("uddg")
            href = unquote(query[0]) if query else href
        title = _clean_html(match.group("title"))
        snippet = _clean_html(snippets[index].group("snippet")) if index < len(snippets) else ""
        if title and href:
            results.append({"title": title, "url": href, "snippet": snippet})
    return results



@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.client = httpx.AsyncClient(base_url=OLLAMA_HOST, timeout=TIMEOUT)
    try:
        yield
    finally:
        await app.state.client.aclose()


app = FastAPI(title="L.U.N.A. API", version="2.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[origin.strip() for origin in os.environ.get("LUNA_CORS", "*").split(",")],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


def get_client(request: Request) -> httpx.AsyncClient:
    return request.app.state.client


async def forward_json(request: Request, method: str, path: str) -> Response:
    client = get_client(request)
    body = await request.body()
    headers = {"content-type": request.headers.get("content-type", "application/json")}
    try:
        upstream = await client.request(method, path, content=body, headers=headers)
    except httpx.ConnectError:
        return JSONResponse({"error": CONNECT_ERROR}, status_code=502)
    except httpx.HTTPError as exc:
        return JSONResponse({"error": f"Errore di comunicazione con Ollama: {exc}"}, status_code=502)

    return Response(
        content=upstream.content,
        status_code=upstream.status_code,
        media_type=upstream.headers.get("content-type", "application/json"),
    )


async def forward_stream(request: Request, path: str) -> Response:
    client = get_client(request)
    body = await request.body()
    upstream_request = client.build_request(
        "POST", path, content=body, headers={"content-type": "application/json"}
    )
    try:
        upstream = await client.send(upstream_request, stream=True)
    except httpx.ConnectError:
        return JSONResponse({"error": CONNECT_ERROR}, status_code=502)
    except httpx.HTTPError as exc:
        return JSONResponse({"error": f"Errore di comunicazione con Ollama: {exc}"}, status_code=502)

    async def chunks() -> AsyncIterator[bytes]:
        try:
            async for chunk in upstream.aiter_raw():
                yield chunk
        finally:
            await upstream.aclose()

    return StreamingResponse(
        chunks(),
        status_code=upstream.status_code,
        media_type=upstream.headers.get("content-type", "application/x-ndjson"),
    )


@app.get("/api/health")
async def health(request: Request):
    client = get_client(request)
    try:
        response = await client.get("/api/tags", timeout=5.0)
        return {"online": response.status_code == 200, "ollama": OLLAMA_HOST}
    except httpx.HTTPError:
        return {"online": False, "ollama": OLLAMA_HOST}


@app.get("/api/tags")
async def tags(request: Request):
    return await forward_json(request, "GET", "/api/tags")


@app.get("/api/ps")
async def ps(request: Request):
    return await forward_json(request, "GET", "/api/ps")


@app.post("/api/chat")
async def chat(request: Request):
    body = await request.body()
    streaming = True
    try:
        payload = json.loads(body) if body else {}
        streaming = bool(payload.get("stream", True))
    except ValueError:
        streaming = True

    if streaming:
        return await forward_stream(request, "/api/chat")
    return await forward_json(request, "POST", "/api/chat")


@app.post("/api/embed")
async def embed(request: Request):
    return await forward_json(request, "POST", "/api/embed")


@app.post("/api/pull")
async def pull(request: Request):
    return await forward_stream(request, "/api/pull")


@app.delete("/api/delete")
async def delete(request: Request):
    return await forward_json(request, "DELETE", "/api/delete")


@app.post("/api/tools/fetch")
async def tools_fetch(request: Request):
    try:
        payload = await request.json()
    except ValueError:
        raise HTTPException(status_code=400, detail="Corpo JSON non valido.")
    url = _safe_url(str(payload.get("url", "")))
    headers = {
        "User-Agent": "L.U.N.A./2.0 (+local study assistant)",
        "Accept": "text/html,application/xhtml+xml,text/plain,application/json;q=0.8,*/*;q=0.5",
    }
    try:
        async with httpx.AsyncClient(follow_redirects=True, timeout=WEB_TIMEOUT, headers=headers) as client:
            response = await client.get(url)
    except httpx.HTTPError as exc:
        return JSONResponse({"error": f"Impossibile scaricare la pagina: {exc}"}, status_code=502)

    if response.status_code >= 400:
        return JSONResponse(
            {"error": f"La pagina ha risposto {response.status_code}."},
            status_code=502,
        )

    raw = response.content[:MAX_WEB_BYTES]
    content_type = response.headers.get("content-type", "")
    try:
        markup = raw.decode(response.encoding or "utf-8", errors="replace")
    except (LookupError, TypeError):
        markup = raw.decode("utf-8", errors="replace")

    if "html" in content_type or "<html" in markup[:500].lower():
        title = _extract_title(markup)
        text = _clean_html(markup)
    else:
        title = ""
        text = markup.strip()

    return {
        "url": str(response.url),
        "title": title,
        "text": text[:MAX_WEB_TEXT],
        "truncated": len(text) > MAX_WEB_TEXT,
    }


@app.get("/api/tools/search")
async def tools_search(q: str = "", limit: int = 6):
    query = q.strip()
    if not query:
        return {"results": []}
    headers = {"User-Agent": "Mozilla/5.0 (compatible; LUNA/2.0; +local)"}
    try:
        async with httpx.AsyncClient(follow_redirects=True, timeout=WEB_TIMEOUT, headers=headers) as client:
            response = await client.get("https://html.duckduckgo.com/html/", params={"q": query})
        results = _parse_ddg_html(response.text, max(1, min(limit, 10)))
    except httpx.HTTPError:
        results = []
    return {"query": query, "results": results}


if (DIST / "assets").is_dir():
    app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")


@app.get("/{full_path:path}", include_in_schema=False)
async def serve_spa(full_path: str):
    if full_path.startswith("api"):
        raise HTTPException(status_code=404, detail="Not found")

    target = (DIST / full_path).resolve()
    if full_path and DIST in target.parents and target.is_file():
        return FileResponse(target)

    index = DIST / "index.html"
    if index.is_file():
        return FileResponse(index)

    raise HTTPException(
        status_code=404,
        detail="Frontend non compilato. Esegui `npm run build` prima di avviare il server.",
    )
