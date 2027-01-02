"""Tests for self-hosted state sync, bundled web app and admin dashboard."""

from __future__ import annotations

import importlib.util
import json
import threading
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
GATEWAY_PATH = ROOT / "scripts" / "luna-selfhosted-server.py"
spec = importlib.util.spec_from_file_location("luna_selfhosted_sync", GATEWAY_PATH)
assert spec and spec.loader
gateway = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gateway)


def req(base: str, method: str, path: str, body=None, token: str | None = None):
    data = None if body is None else json.dumps(body).encode()
    headers = {}
    if data is not None:
        headers["Content-Type"] = "application/json"
    if token:
        headers["Authorization"] = f"Bearer {token}"
    request = urllib.request.Request(f"{base}{path}", data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(request, timeout=5) as response:
            text = response.read().decode("utf-8")
            ctype = response.headers.get("Content-Type", "")
            return response.status, ctype, (json.loads(text) if "application/json" in ctype else text)
    except urllib.error.HTTPError as exc:
        text = exc.read().decode("utf-8")
        ctype = exc.headers.get("Content-Type", "")
        return exc.code, ctype, (json.loads(text) if "application/json" in ctype else text)


@pytest.fixture
def server(tmp_path, monkeypatch):
    web = tmp_path / "web"
    web.mkdir()
    (web / "index.html").write_text("<!doctype html><html><head></head><body>LUNA</body></html>", encoding="utf-8")
    (web / "app.js").write_text("console.log('luna')", encoding="utf-8")

    monkeypatch.setattr(gateway, "WEB_DIR", str(web))
    monkeypatch.setattr(gateway, "DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setattr(gateway, "QR_HELPER", str(ROOT / "scripts" / "luna_qr.py"))
    monkeypatch.setattr(gateway, "TOKEN", "test-token")
    monkeypatch.setattr(gateway, "STORE", gateway.StateStore(str(tmp_path / "data")))

    httpd = ThreadingHTTPServer(("127.0.0.1", 0), gateway.Handler)
    httpd.daemon_threads = True
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{httpd.server_port}"
    httpd.shutdown()
    httpd.server_close()


def test_state_requires_token(server):
    assert req(server, "GET", "/api/state")[0] == 401
    assert req(server, "POST", "/api/state", {"items": {}})[0] == 401
    assert req(server, "DELETE", "/api/state/item?collection=sessions&id=a")[0] == 401


def test_state_merge_syncs_across_devices(server):
    base = server
    status, _, state = req(base, "POST", "/api/state", {
        "items": {
            "sessions": [{"id": "s1", "title": "From desktop", "updatedAt": 1000, "messages": []}],
            "notes": [{"id": "n1", "title": "Note", "updatedAt": 1000}],
        }
    }, token="test-token")
    assert status == 200
    assert state["applied"] == 2
    assert state["rev"] >= 1
    assert state["sessions"][0]["title"] == "From desktop"
    assert state["notes"][0]["id"] == "n1"

    # A second device pulls the same state.
    status, _, pulled = req(base, "GET", "/api/state", token="test-token")
    assert status == 200
    assert pulled["rev"] == state["rev"]
    assert pulled["sessions"][0]["id"] == "s1"

    # Older write from another device cannot overwrite newer state.
    _, _, state = req(base, "POST", "/api/state", {
        "items": {"sessions": [{"id": "s1", "title": "Stale", "updatedAt": 900}]}
    }, token="test-token")
    assert state["sessions"][0]["title"] == "From desktop"

    # Newer write wins.
    _, _, state = req(base, "POST", "/api/state", {
        "items": {"sessions": [{"id": "s1", "title": "From phone", "updatedAt": 2000}]}
    }, token="test-token")
    assert state["sessions"][0]["title"] == "From phone"

    # Deletion propagates via tombstone.
    _, _, state = req(base, "DELETE", "/api/state/item?collection=sessions&id=s1", token="test-token")
    assert state["sessions"] == []
    assert {"id": "s1", "updatedAt": state["tombstones"]["sessions"][0]["updatedAt"]} == state["tombstones"]["sessions"][0]

    # An older client re-pushing an old item cannot resurrect it.
    _, _, state = req(base, "POST", "/api/state", {
        "items": {"sessions": [{"id": "s1", "title": "Zombie", "updatedAt": 1500}]}
    }, token="test-token")
    assert state["sessions"] == []


def test_state_stats_and_validation(server):
    base = server
    req(base, "POST", "/api/state", {
        "items": {
            "sessions": [{"id": "s1", "title": "Chat", "updatedAt": 1000, "messages": [
                {"role": "user", "content": "ciao"}, {"role": "assistant", "content": "ciao!"}]}],
            "cards": [{"id": "c1", "front": "a", "back": "b", "updatedAt": 1000}],
        }
    }, token="test-token")
    status, _, body = req(base, "GET", "/api/state", token="test-token")
    assert status == 200
    assert body["stats"]["sessions"] == 1
    assert body["stats"]["messages"] == 2
    assert body["stats"]["cards"] == 1
    assert body["stats"]["storageBytes"] > 0
    assert req(base, "DELETE", "/api/state/item?collection=bogus&id=s1", token="test-token")[0] == 400


def test_web_app_admin_pairing_and_info(server):
    base = server
    status, ctype, html = req(base, "GET", "/")
    assert status == 200
    assert "text/html" in ctype
    assert "window.__LUNA_SELFHOSTED__" in html
    assert "LUNA" in html

    status, _, js = req(base, "GET", "/app/app.js")
    assert status == 200
    assert "console.log" in js

    status, _, admin = req(base, "GET", "/admin")
    assert status == 200
    assert "Server dashboard" in admin
    assert "/api/state" in admin

    status, _, pair = req(base, "GET", "/pair")
    assert status == 200
    assert "luna-selfhosted-token" in pair

    status, _, info = req(base, "GET", "/api/info")
    assert status == 200
    assert info["web"] is True
    assert info["hasToken"] is True
    assert info["version"] == gateway.VERSION

    # Path traversal is blocked (401 without token, 404 with token).
    assert req(base, "GET", "/../../etc/passwd")[0] == 401
    assert req(base, "GET", "/../../etc/passwd", token="test-token")[0] == 404

    # QR endpoint requires auth and returns an SVG.
    assert req(base, "GET", "/api/qr.svg?text=http://example.com/pair#token=x")[0] == 401
    status, ctype, svg = req(base, "GET", "/api/qr.svg?text=http://example.com/pair#token=x", token="test-token")
    assert status == 200
    assert "image/svg+xml" in ctype
    assert svg.startswith("<svg")
    assert "<rect" in svg
