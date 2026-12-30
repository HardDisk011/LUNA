#!/usr/bin/env python3
"""LUNA Self-Hosted AI gateway.

Lightweight, stdlib-only OpenAI-compatible HTTP server that exposes a local
Ollama instance to the LUNA Self-Hosted Android app over the LAN.

Endpoints:
  GET  /health               status + Ollama reachability
  GET  /v1/models            OpenAI-compatible model list
  POST /v1/chat/completions  OpenAI-compatible chat (streaming SSE + JSON)
  GET  /api/tags             Ollama-compatible model list
  POST /api/chat             Ollama-compatible chat passthrough

Configuration (environment):
  LUNA_SELFHOSTED_HOST   bind address (default 0.0.0.0)
  LUNA_SELFHOSTED_PORT   bind port (default 3210)
  LUNA_SELFHOSTED_OLLAMA Ollama base URL (default http://127.0.0.1:11434)
  LUNA_SELFHOSTED_TOKEN  optional Bearer token (empty = no auth, LAN/trusted VPN only)
"""

from __future__ import annotations

import hmac
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

OLLAMA = os.environ.get("LUNA_SELFHOSTED_OLLAMA", "http://127.0.0.1:11434").rstrip("/")
HOST = os.environ.get("LUNA_SELFHOSTED_HOST", "0.0.0.0")
PORT = int(os.environ.get("LUNA_SELFHOSTED_PORT", "3210"))
TOKEN = os.environ.get("LUNA_SELFHOSTED_TOKEN", "").strip()

HEALTH_TIMEOUT = 3.0
MODEL_TIMEOUT = 10.0
CHAT_TIMEOUT = 1800.0
MAX_BODY_BYTES = 32 * 1024 * 1024


class UpstreamError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status
        self.message = message


def ollama_open(path: str, payload: dict | None = None, timeout: float = CHAT_TIMEOUT):
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {"Content-Type": "application/json"} if data else {}
    req = urllib.request.Request(f"{OLLAMA}{path}", data=data, headers=headers, method="POST" if data else "GET")
    try:
        return urllib.request.urlopen(req, timeout=timeout)
    except urllib.error.HTTPError as exc:
        raw = exc.read().decode("utf-8", "replace")
        try:
            detail = json.loads(raw).get("error") or raw
        except json.JSONDecodeError:
            detail = raw
        raise UpstreamError(exc.code, f"Ollama: {detail}") from exc
    except urllib.error.URLError as exc:
        raise UpstreamError(502, f"Ollama non raggiungibile ({OLLAMA}): {exc.reason}") from exc


def ollama_json(path: str, payload: dict | None = None, timeout: float = MODEL_TIMEOUT) -> dict:
    with ollama_open(path, payload, timeout) as response:
        return json.loads(response.read().decode("utf-8", "replace"))


def ollama_tags() -> list[dict]:
    return ollama_json("/api/tags").get("models", [])


def convert_messages(messages: list[dict]) -> list[dict]:
    out: list[dict] = []
    for item in messages:
        if not isinstance(item, dict):
            continue
        role = item.get("role", "user")
        content = item.get("content", "")
        images: list[str] = []
        if isinstance(content, list):
            text_parts: list[str] = []
            for part in content:
                if not isinstance(part, dict):
                    continue
                kind = part.get("type")
                if kind == "text":
                    text_parts.append(str(part.get("text", "")))
                elif kind == "image_url":
                    ref = part.get("image_url")
                    url = ref.get("url", "") if isinstance(ref, dict) else ""
                    if isinstance(url, str) and url.startswith("data:") and "," in url:
                        images.append(url.split(",", 1)[1])
            content = "\n".join(text_parts)
        entry: dict = {"role": role, "content": str(content)}
        if images:
            entry["images"] = images
        out.append(entry)
    return out


def chat_payload(body: dict) -> dict:
    model = str(body.get("model") or "").strip()
    if not model:
        tags = ollama_tags()
        if not tags:
            raise UpstreamError(400, "Nessun modello installato sul server (esegui: ollama pull qwen2.5:3b)")
        model = tags[0]["name"]
    payload: dict = {
        "model": model,
        "messages": convert_messages(body.get("messages") or []),
        "stream": bool(body.get("stream", False)),
    }
    options: dict = {}
    if isinstance(body.get("temperature"), (int, float)):
        options["temperature"] = float(body["temperature"])
    if isinstance(body.get("top_p"), (int, float)):
        options["top_p"] = float(body["top_p"])
    if isinstance(body.get("max_tokens"), int):
        options["num_predict"] = body["max_tokens"]
    if isinstance(body.get("num_ctx"), int):
        options["num_ctx"] = body["num_ctx"]
    if body.get("stop"):
        options["stop"] = body["stop"]
    if options:
        payload["options"] = options
    fmt = body.get("response_format")
    if isinstance(fmt, dict) and fmt.get("type") == "json_object":
        payload["format"] = "json"
    return payload


def openai_models() -> dict:
    return {
        "object": "list",
        "data": [
            {
                "id": model.get("name", ""),
                "object": "model",
                "created": 0,
                "owned_by": "ollama",
            }
            for model in ollama_tags()
            if model.get("name")
        ],
    }


class Handler(BaseHTTPRequestHandler):
    server_version = "LUNA-SelfHosted/1.0"
    protocol_version = "HTTP/1.0"

    def log_message(self, format: str, *args) -> None:
        sys.stderr.write("[luna-selfhosted] %s - %s\n" % (self.address_string(), format % args))

    def _headers(self, content_type: str = "application/json") -> None:
        self.send_header("Content-Type", content_type)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
        self.send_header("Access-Control-Expose-Headers", "X-LUNA-Server")
        self.send_header("X-LUNA-Server", "selfhosted")
        self.send_header("Connection", "close")

    def _json(self, status: int, payload: dict) -> None:
        raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self._headers()
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _error(self, status: int, message: str) -> None:
        self._json(status, {"error": {"message": message, "type": "server_error"}})

    def _authorized(self) -> bool:
        if not TOKEN:
            return True
        expected = f"Bearer {TOKEN}"
        return hmac.compare_digest(self.headers.get("Authorization", "").strip(), expected)

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self._headers()
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self) -> None:
        path = urllib.parse.urlparse(self.path).path
        if path == "/health" or path == "/":
            try:
                models = ollama_tags()
                self._json(200, {
                    "status": "ok",
                    "service": "luna-selfhosted",
                    "ollama": True,
                    "models": len(models),
                })
            except UpstreamError as exc:
                self._json(503, {
                    "status": "degraded",
                    "service": "luna-selfhosted",
                    "ollama": False,
                    "error": exc.message,
                })
            return
        if not self._authorized():
            self._error(401, "Token non valido.")
            return
        if path in ("/v1/models", "/models"):
            try:
                self._json(200, openai_models())
            except UpstreamError as exc:
                self._error(exc.status, exc.message)
            return
        if path == "/api/tags":
            try:
                self._json(200, {"models": ollama_tags()})
            except UpstreamError as exc:
                self._error(exc.status, exc.message)
            return
        self._error(404, "Endpoint non trovato.")

    def do_POST(self) -> None:
        path = urllib.parse.urlparse(self.path).path
        if path not in ("/v1/chat/completions", "/chat/completions", "/api/chat"):
            self._error(404, "Endpoint non trovato.")
            return
        if not self._authorized():
            self._error(401, "Token non valido.")
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if length < 0 or length > MAX_BODY_BYTES:
                raise UpstreamError(413, "Richiesta troppo grande.")
            body = json.loads(self.rfile.read(length).decode("utf-8")) if length else {}
            if not isinstance(body, dict):
                raise UpstreamError(400, "Richiesta JSON non valida.")
            payload = chat_payload(body)
        except (ValueError, json.JSONDecodeError) as exc:
            self._error(400, f"JSON non valido: {exc}")
            return
        except UpstreamError as exc:
            self._error(exc.status, exc.message)
            return

        completion_id = f"chatcmpl-{uuid.uuid4().hex[:16]}"
        created = int(time.time())
        model = payload["model"]

        if path == "/api/chat":
            try:
                with ollama_open("/api/chat", payload) as upstream:
                    if payload["stream"]:
                        self.send_response(200)
                        self._headers("application/x-ndjson")
                        self.end_headers()
                        for line in upstream:
                            if line.strip():
                                self.wfile.write(line)
                                self.wfile.flush()
                    else:
                        raw = upstream.read()
                        self.send_response(200)
                        self._headers("application/x-ndjson")
                        self.send_header("Content-Length", str(len(raw)))
                        self.end_headers()
                        self.wfile.write(raw)
            except UpstreamError as exc:
                self._error(exc.status, exc.message)
            except OSError as exc:
                self._error(502, f"Errore dal server AI: {exc}")
            return

        if payload["stream"]:
            self.send_response(200)
            self._headers("text/event-stream; charset=utf-8")
            self.end_headers()
            done_sent = False
            try:
                with ollama_open("/api/chat", payload) as upstream:
                    for line in upstream:
                        if not line.strip():
                            continue
                        chunk = json.loads(line.decode("utf-8", "replace"))
                        if chunk.get("error"):
                            raise UpstreamError(502, f"Ollama: {chunk['error']}")
                        message = chunk.get("message") or {}
                        delta: dict = {}
                        text = message.get("content") or ""
                        thinking = message.get("thinking") or ""
                        if thinking:
                            delta["reasoning_content"] = thinking
                        if text:
                            delta["content"] = text
                        if delta:
                            out = {
                                "id": completion_id,
                                "object": "chat.completion.chunk",
                                "created": created,
                                "model": model,
                                "choices": [{"index": 0, "delta": delta, "finish_reason": None}],
                            }
                            self.wfile.write(f"data: {json.dumps(out, ensure_ascii=False)}\n\n".encode("utf-8"))
                            self.wfile.flush()
                        if chunk.get("done"):
                            usage = {
                                "prompt_tokens": chunk.get("prompt_eval_count", 0),
                                "completion_tokens": chunk.get("eval_count", 0),
                                "total_tokens": chunk.get("prompt_eval_count", 0) + chunk.get("eval_count", 0),
                            }
                            final = {
                                "id": completion_id,
                                "object": "chat.completion.chunk",
                                "created": created,
                                "model": model,
                                "choices": [{"index": 0, "delta": {}, "finish_reason": "stop"}],
                                "usage": usage,
                            }
                            self.wfile.write(f"data: {json.dumps(final, ensure_ascii=False)}\n\n".encode("utf-8"))
                            self.wfile.write(b"data: [DONE]\n\n")
                            self.wfile.flush()
                            done_sent = True
                if not done_sent:
                    final = {
                        "id": completion_id,
                        "object": "chat.completion.chunk",
                        "created": created,
                        "model": model,
                        "choices": [{"index": 0, "delta": {}, "finish_reason": "stop"}],
                    }
                    self.wfile.write(f"data: {json.dumps(final, ensure_ascii=False)}\n\n".encode("utf-8"))
                    self.wfile.write(b"data: [DONE]\n\n")
                    self.wfile.flush()
            except (UpstreamError, json.JSONDecodeError, OSError) as exc:
                message = exc.message if isinstance(exc, UpstreamError) else str(exc)
                err = {"error": {"message": message, "type": "server_error"}}
                self.wfile.write(f"data: {json.dumps(err, ensure_ascii=False)}\n\n".encode("utf-8"))
                self.wfile.write(b"data: [DONE]\n\n")
                self.wfile.flush()
            return

        try:
            with ollama_open("/api/chat", payload) as upstream:
                content = ""
                thinking = ""
                usage = {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0}
                for line in upstream:
                    if not line.strip():
                        continue
                    chunk = json.loads(line.decode("utf-8", "replace"))
                    if chunk.get("error"):
                        raise UpstreamError(502, f"Ollama: {chunk['error']}")
                    message = chunk.get("message") or {}
                    content += message.get("content") or ""
                    thinking += message.get("thinking") or ""
                    if chunk.get("done"):
                        prompt = chunk.get("prompt_eval_count", 0)
                        completion = chunk.get("eval_count", 0)
                        usage = {
                            "prompt_tokens": prompt,
                            "completion_tokens": completion,
                            "total_tokens": prompt + completion,
                        }
            reply: dict = {"role": "assistant", "content": content}
            if thinking:
                reply["reasoning_content"] = thinking
            self._json(200, {
                "id": completion_id,
                "object": "chat.completion",
                "created": created,
                "model": model,
                "choices": [{"index": 0, "message": reply, "finish_reason": "stop"}],
                "usage": usage,
            })
        except UpstreamError as exc:
            self._error(exc.status, exc.message)
        except (json.JSONDecodeError, OSError) as exc:
            self._error(502, f"Errore dal server AI: {exc}")


def main() -> None:
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    server.daemon_threads = True
    server.allow_reuse_address = True
    print(f"[luna-selfhosted] listening on http://{HOST}:{PORT} -> Ollama {OLLAMA}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
