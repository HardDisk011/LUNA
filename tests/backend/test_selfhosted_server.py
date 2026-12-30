"""Tests for the LUNA self-hosted OpenAI/Ollama gateway."""

from __future__ import annotations

import importlib.util
import json
import threading
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
GATEWAY_PATH = ROOT / "scripts" / "luna-selfhosted-server.py"
spec = importlib.util.spec_from_file_location("luna_selfhosted_server", GATEWAY_PATH)
assert spec and spec.loader
gateway = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gateway)


class FakeOllama:
    def __init__(self):
        self.down = False
        self.models = [{"name": "qwen2.5:3b", "size": 1234, "modified_at": "2026-01-01"}]
        self.last_payload: dict = {}
        self.omit_done = False
        self.fail_stream = False


class FakeOllamaHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.0"

    def log_message(self, format, *args):
        pass

    def _send(self, status: int, data: bytes, content_type: str = "application/json"):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.path != "/api/tags":
            self._send(404, b'{"error":"not found"}')
            return
        if self.server.fake.down:
            self._send(500, b'{"error":"ollama down"}')
            return
        self._send(200, json.dumps({"models": self.server.fake.models}).encode())

    def do_POST(self):
        if self.path != "/api/chat":
            self._send(404, b'{"error":"not found"}')
            return
        length = int(self.headers.get("Content-Length", "0"))
        payload = json.loads(self.rfile.read(length).decode()) if length else {}
        self.server.fake.last_payload = payload
        if self.server.fake.down:
            self._send(502, b'{"error":"ollama down"}')
            return

        def chunk(content: str = "", thinking: str = "", done: bool = False) -> bytes:
            return (json.dumps({
                "message": {"content": content, "thinking": thinking},
                "done": done,
                "prompt_eval_count": 5 if done else 0,
                "eval_count": 2 if done else 0,
            }) + "\n").encode()

        if payload.get("stream"):
            self.send_response(200)
            self.send_header("Content-Type", "application/x-ndjson")
            self.end_headers()
            self.wfile.write(chunk("Ciao ", "ragionamento"))
            self.wfile.flush()
            if self.server.fake.fail_stream:
                self.wfile.write(b'{"error":"upstream cut"}\n')
                self.wfile.flush()
                return
            self.wfile.write(chunk("mondo"))
            self.wfile.flush()
            if not self.server.fake.omit_done:
                self.wfile.write(chunk(done=True))
                self.wfile.flush()
            return

        data = chunk("Ciao mondo", "ragionamento", done=True)
        self._send(200, data, "application/x-ndjson")


@pytest.fixture
def gateway_server(tmp_path, monkeypatch):
    fake = FakeOllama()
    ollama = ThreadingHTTPServer(("127.0.0.1", 0), FakeOllamaHandler)
    ollama.daemon_threads = True
    ollama.fake = fake
    threading.Thread(target=ollama.serve_forever, daemon=True).start()

    server = ThreadingHTTPServer(("127.0.0.1", 0), gateway.Handler)
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, daemon=True).start()

    monkeypatch.setattr(gateway, "OLLAMA", f"http://127.0.0.1:{ollama.server_port}")
    monkeypatch.setattr(gateway, "TOKEN", "secret123")

    yield f"http://127.0.0.1:{server.server_port}", fake

    server.shutdown()
    server.server_close()
    ollama.shutdown()
    ollama.server_close()


def call(base: str, method: str, path: str, body=None, token: str | None = None, raw: bool = False):
    data = None if body is None else json.dumps(body).encode()
    headers = {}
    if data is not None:
        headers["Content-Type"] = "application/json"
    if token:
        headers["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(f"{base}{path}", data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=5) as response:
            text = response.read().decode("utf-8")
            return response.status, dict(response.headers), (text if raw else json.loads(text))
    except urllib.error.HTTPError as exc:
        text = exc.read().decode("utf-8")
        return exc.code, dict(exc.headers), (text if raw else json.loads(text))


def sse_events(text: str) -> list[dict | str]:
    events = []
    for line in text.splitlines():
        if line.startswith("data: "):
            payload = line[6:]
            events.append("[DONE]" if payload == "[DONE]" else json.loads(payload))
    return events


def test_health_and_cors(gateway_server):
    base, fake = gateway_server
    status, headers, body = call(base, "GET", "/health")
    assert status == 200
    assert body == {"status": "ok", "service": "luna-selfhosted", "ollama": True, "models": 1}
    assert headers.get("Access-Control-Allow-Origin") == "*"
    assert headers.get("X-LUNA-Server") == "selfhosted"

    fake.down = True
    status, _, body = call(base, "GET", "/health")
    assert status == 503
    assert body["ollama"] is False


def test_models_require_token_when_configured(gateway_server):
    base, _ = gateway_server
    for path in ("/v1/models", "/api/tags"):
        assert call(base, "GET", path)[0] == 401
        status, _, body = call(base, "GET", path, token="secret123")
        assert status == 200
        assert (body.get("data") or body.get("models"))[0]["id" if path == "/v1/models" else "name"] == "qwen2.5:3b"
    assert call(base, "GET", "/health")[0] == 200  # health stays available for monitoring


def test_non_stream_chat(gateway_server):
    base, fake = gateway_server
    status, _, body = call(
        base,
        "POST",
        "/v1/chat/completions",
        {
            "model": "qwen2.5:3b",
            "messages": [{"role": "user", "content": "ciao"}],
            "temperature": 0.4,
            "response_format": {"type": "json_object"},
        },
        token="secret123",
    )
    assert status == 200
    assert body["object"] == "chat.completion"
    assert body["choices"][0]["message"]["content"] == "Ciao mondo"
    assert body["choices"][0]["message"]["reasoning_content"] == "ragionamento"
    assert body["usage"]["total_tokens"] == 7
    assert fake.last_payload["options"] == {"temperature": 0.4}
    assert fake.last_payload["format"] == "json"


def test_streaming_chat_emits_sse_and_done(gateway_server):
    base, _ = gateway_server
    status, headers, text = call(
        base,
        "POST",
        "/v1/chat/completions",
        {"model": "qwen2.5:3b", "messages": [{"role": "user", "content": "ciao"}], "stream": True},
        token="secret123",
        raw=True,
    )
    assert status == 200
    assert headers["Content-Type"].startswith("text/event-stream")
    events = sse_events(text)
    assert events[-1] == "[DONE]"
    assert events[0]["choices"][0]["delta"]["content"] == "Ciao "
    assert events[0]["choices"][0]["delta"]["reasoning_content"] == "ragionamento"
    assert any(event.get("usage", {}).get("total_tokens") == 7 for event in events if isinstance(event, dict))


def test_streaming_chat_always_closes_with_done(gateway_server):
    base, fake = gateway_server
    body = {"model": "qwen2.5:3b", "messages": [], "stream": True}
    fake.omit_done = True
    _, _, text = call(base, "POST", "/v1/chat/completions", body, token="secret123", raw=True)
    assert sse_events(text)[-1] == "[DONE]"

    fake.fail_stream = True
    _, _, text = call(base, "POST", "/v1/chat/completions", body, token="secret123", raw=True)
    events = sse_events(text)
    assert events[-1] == "[DONE]"
    assert any(isinstance(event, dict) and "error" in event for event in events)


def test_ollama_chat_passthrough_streams_ndjson(gateway_server):
    base, _ = gateway_server
    status, headers, text = call(
        base,
        "POST",
        "/api/chat",
        {"model": "qwen2.5:3b", "messages": [], "stream": True},
        token="secret123",
        raw=True,
    )
    assert status == 200
    assert headers["Content-Type"] == "application/x-ndjson"
    assert len([line for line in text.splitlines() if line.strip()]) == 3


def test_invalid_request_and_upstream_error(gateway_server):
    base, fake = gateway_server
    req = urllib.request.Request(
        f"{base}/v1/chat/completions",
        data=b"{invalid",
        headers={"Content-Type": "application/json", "Authorization": "Bearer secret123"},
        method="POST",
    )
    with pytest.raises(urllib.error.HTTPError) as exc:
        urllib.request.urlopen(req, timeout=5)
    assert exc.value.code == 400

    fake.down = True
    status, _, body = call(
        base,
        "POST",
        "/v1/chat/completions",
        {"model": "qwen2.5:3b", "messages": []},
        token="secret123",
    )
    assert status == 502
    assert body["error"]["message"] == "Ollama: ollama down"


def test_convert_messages_and_chat_payload(monkeypatch):
    messages = [
        {"role": "user", "content": [
            {"type": "text", "text": "Descrivi"},
            {"type": "image_url", "image_url": {"url": "data:image/png;base64,AAAA"}},
        ]},
        "ignored",
    ]
    converted = gateway.convert_messages(messages)
    assert converted == [{"role": "user", "content": "Descrivi", "images": ["AAAA"]}]

    monkeypatch.setattr(gateway, "ollama_tags", lambda: [{"name": "fallback:latest"}])
    payload = gateway.chat_payload({"messages": messages, "max_tokens": 128, "stop": ["END"]})
    assert payload["model"] == "fallback:latest"
    assert payload["options"] == {"num_predict": 128, "stop": ["END"]}

    monkeypatch.setattr(gateway, "ollama_tags", lambda: [])
    with pytest.raises(gateway.UpstreamError) as exc:
        gateway.chat_payload({"messages": []})
    assert exc.value.status == 400


def test_unreachable_ollama_returns_502(gateway_server, monkeypatch):
    base, _ = gateway_server
    monkeypatch.setattr(gateway, "OLLAMA", "http://127.0.0.1:1")
    status, _, body = call(base, "GET", "/v1/models", token="secret123")
    assert status == 502
    assert "Ollama non raggiungibile" in body["error"]["message"]
