from __future__ import annotations

import json
import os
from contextlib import asynccontextmanager
from pathlib import Path
from typing import AsyncIterator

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
