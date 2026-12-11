import json
import sys
from pathlib import Path

from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import backend.main as main  # noqa: E402


class FakeResponse:
    def __init__(self, status_code=200, payload=None, content=None, headers=None):
        self.status_code = status_code
        self._payload = payload or {}
        body = content if content is not None else json.dumps(self._payload).encode()
        self.content = body
        self.headers = headers or {"content-type": "application/json"}

    def json(self):
        return json.loads(self.content)

    async def aiter_raw(self):
        yield self.content

    async def aclose(self):
        return None


class FakeClient:
    def __init__(self, *, get_exc=None, request_exc=None, get_response=None, request_response=None):
        self.get_exc = get_exc
        self.request_exc = request_exc
        self.get_response = get_response or FakeResponse(200, {"models": []})
        self.request_response = request_response or FakeResponse(200, {"ok": True})
        self.sent = []

    async def get(self, path, timeout=None):
        if self.get_exc:
            raise self.get_exc
        self.sent.append(("GET", path))
        return self.get_response

    async def request(self, method, path, content=None, headers=None):
        if self.request_exc:
            raise self.request_exc
        self.sent.append((method, path, content, headers))
        return self.request_response

    def build_request(self, method, path, content=None, headers=None):
        self.sent.append((method, path, content, headers))
        return {"method": method, "path": path}

    async def send(self, request, stream=False):
        if self.request_exc:
            raise self.request_exc
        return self.request_response


def make_client(fake):
    app = main.app
    app.state.client = fake
    return TestClient(app, raise_server_exceptions=False)


def test_health_online():
    client = make_client(FakeClient(get_response=FakeResponse(200, {"models": [{"name": "m"}]})))
    res = client.get("/api/health")
    assert res.status_code == 200
    assert res.json()["online"] is True


def test_health_offline_on_connect_error():
    import httpx

    client = make_client(FakeClient(get_exc=httpx.ConnectError("down")))
    res = client.get("/api/health")
    assert res.status_code == 200
    assert res.json()["online"] is False


def test_chat_forwards_json_when_not_streaming():
    fake = FakeClient(request_response=FakeResponse(200, {"message": {"content": "ciao"}}))
    client = make_client(fake)
    res = client.post("/api/chat", json={"model": "m", "messages": [], "stream": False})
    assert res.status_code == 200
    assert res.json()["message"]["content"] == "ciao"
    assert fake.sent[-1][0] == "POST"
    assert fake.sent[-1][1] == "/api/chat"


def test_chat_returns_502_on_connect_error():
    import httpx

    fake = FakeClient(request_exc=httpx.ConnectError("down"))
    client = make_client(fake)
    res = client.post("/api/chat", json={"model": "m", "messages": [], "stream": False})
    assert res.status_code == 502
    assert "Ollama" in res.json()["error"]
