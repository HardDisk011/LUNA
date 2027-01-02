#!/usr/bin/env python3
"""LUNA Self-Hosted server: AI gateway, synced workspace state, web app and admin dashboard.

Lightweight, stdlib-only HTTP server that exposes a local (or remote) Ollama
instance to every LUNA device connected to the same server, stores chat sessions,
notes and flashcards on the server so they stay identical across devices, and
serves both the LUNA web app and the admin dashboard.

Endpoints:
  GET    /health                status + Ollama reachability (unauthenticated)
  GET    /api/info              public server capabilities (unauthenticated)
  GET    /pair                  pairing page (accepts #token=...)
  GET    /api/qr.svg?text=...   QR code SVG for pairing (authenticated)
  GET    /                      LUNA web app (bundled)
  GET    /app/...               LUNA web app assets (bundled)
  GET    /admin                 Web admin dashboard
  GET    /api/state             full synced workspace state (authenticated)
  POST   /api/state             merge items / tombstones (authenticated)
  DELETE /api/state/item        delete one item everywhere (authenticated)
  POST   /api/pull              pull an Ollama model (authenticated)
  GET    /v1/models             OpenAI-compatible model list
  POST   /v1/chat/completions   OpenAI-compatible chat (streaming SSE + JSON)
  POST   /v1/embeddings         OpenAI-compatible embeddings
  GET    /api/tags              Ollama-compatible model list
  GET    /api/ps               Ollama-compatible running models
  POST   /api/chat              Ollama-compatible chat passthrough (NDJSON)
  POST   /api/generate          Ollama-compatible generate passthrough
  POST   /api/embeddings        Ollama-compatible embeddings
  DELETE /api/delete            Ollama-compatible model deletion

Configuration (environment):
  LUNA_SELFHOSTED_HOST       bind address (default 0.0.0.0)
  LUNA_SELFHOSTED_PORT       bind port (default 3210)
  LUNA_SELFHOSTED_OLLAMA     Ollama base URL (default http://127.0.0.1:11434)
  LUNA_SELFHOSTED_TOKEN      optional Bearer token (empty = no auth, LAN/VPN only)
  LUNA_SELFHOSTED_DATA_DIR   persistent state directory (default: <server dir>/data)
  LUNA_SELFHOSTED_WEB_DIR    bundled web app directory (default: <server dir>/web)
  LUNA_SELFHOSTED_VERSION    version shown in the dashboard
"""

from __future__ import annotations

import hmac
import importlib.util
import json
import mimetypes
import os
import re
import sqlite3
import sys
import threading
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
VERSION = os.environ.get("LUNA_SELFHOSTED_VERSION", "2.4.0")
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.environ.get("LUNA_SELFHOSTED_DATA_DIR", os.path.join(SCRIPT_DIR, "data"))
WEB_DIR = os.environ.get("LUNA_SELFHOSTED_WEB_DIR", os.path.join(SCRIPT_DIR, "web"))
QR_HELPER = os.path.join(SCRIPT_DIR, "luna_qr.py")

HEALTH_TIMEOUT = 3.0
MODEL_TIMEOUT = 10.0
CHAT_TIMEOUT = 1800.0
MAX_BODY_BYTES = 32 * 1024 * 1024
COLLECTIONS = ("sessions", "notes", "cards")
TOMBSTONE_TTL_MS = 90 * 86_400_000

STARTED_AT = time.time()
METRICS_LOCK = threading.Lock()
METRICS = {"requests": 0, "chat_requests": 0, "errors": 0, "clients": {}}


class UpstreamError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status
        self.message = message


class ClientDisconnected(Exception):
    """The peer closed the connection while a response was streaming."""


def ollama_open(path: str, payload: dict | None = None, timeout: float = CHAT_TIMEOUT, method: str | None = None):
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {"Content-Type": "application/json"} if data else {}
    verb = method or ("POST" if data else "GET")
    req = urllib.request.Request(f"{OLLAMA}{path}", data=data, headers=headers, method=verb)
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
        raise UpstreamError(502, f"Ollama unreachable ({OLLAMA}): {exc.reason}") from exc


def ollama_json(path: str, payload: dict | None = None, timeout: float = MODEL_TIMEOUT, method: str | None = None) -> dict:
    with ollama_open(path, payload, timeout, method) as response:
        return json.loads(response.read().decode("utf-8", "replace"))


def ollama_tags() -> list[dict]:
    return ollama_json("/api/tags").get("models", [])


class StateStore:
    """SQLite-backed, last-write-wins sync store for workspace data."""

    def __init__(self, data_dir: str):
        os.makedirs(data_dir, exist_ok=True)
        self.path = os.path.join(data_dir, "luna-state.sqlite3")
        self.lock = threading.RLock()
        self.db = sqlite3.connect(self.path, check_same_thread=False)
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.execute("PRAGMA busy_timeout=5000")
        with self.lock:
            self.db.execute(
                "CREATE TABLE IF NOT EXISTS items ("
                "collection TEXT NOT NULL, id TEXT NOT NULL, updated_at INTEGER NOT NULL, "
                "deleted INTEGER NOT NULL DEFAULT 0, payload TEXT NOT NULL DEFAULT '{}', "
                "PRIMARY KEY (collection, id))"
            )
            self.db.execute("CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value INTEGER NOT NULL)")
            self.db.execute("INSERT OR IGNORE INTO meta(key, value) VALUES ('rev', 0)")
            self.db.commit()

    def _bump(self, cursor: sqlite3.Cursor, delta: int = 1) -> int:
        cursor.execute("UPDATE meta SET value = value + ? WHERE key = 'rev'", (delta,))
        return int(cursor.execute("SELECT value FROM meta WHERE key = 'rev'").fetchone()[0])

    def rev(self) -> int:
        with self.lock:
            return int(self.db.execute("SELECT value FROM meta WHERE key = 'rev'").fetchone()[0])

    def snapshot(self) -> dict:
        with self.lock:
            rev = int(self.db.execute("SELECT value FROM meta WHERE key = 'rev'").fetchone()[0])
            rows = self.db.execute(
                "SELECT collection, id, updated_at, deleted, payload FROM items ORDER BY updated_at"
            ).fetchall()
        out: dict = {"rev": rev, "updatedAt": int(time.time() * 1000)}
        tombstones: dict = {name: [] for name in COLLECTIONS}
        for collection, item_id, updated_at, deleted, payload in rows:
            if collection not in COLLECTIONS:
                continue
            if deleted:
                tombstones[collection].append({"id": item_id, "updatedAt": updated_at})
            else:
                try:
                    out.setdefault(collection, []).append(json.loads(payload))
                except json.JSONDecodeError:
                    continue
        for name in COLLECTIONS:
            out.setdefault(name, [])
        out["tombstones"] = tombstones
        out["stats"] = {
            "rev": rev,
            "sessions": len(out["sessions"]),
            "messages": sum(len(item.get("messages") or []) for item in out["sessions"]),
            "notes": len(out["notes"]),
            "cards": len(out["cards"]),
            "storageBytes": os.path.getsize(self.path) if os.path.exists(self.path) else 0,
        }
        return out

    def merge(self, body: dict) -> dict:
        now = int(time.time() * 1000)
        changes = 0
        with self.lock:
            cursor = self.db.cursor()
            cursor.execute("BEGIN IMMEDIATE")
            try:
                incoming = body.get("items") if isinstance(body.get("items"), dict) else {}
                for collection in COLLECTIONS:
                    entries = incoming.get(collection)
                    if not isinstance(entries, list):
                        continue
                    for entry in entries:
                        if not isinstance(entry, dict) or not isinstance(entry.get("id"), str):
                            continue
                        item_id = entry["id"]
                        ts = entry.get("updatedAt", entry.get("updated_at"))
                        ts = int(ts) if isinstance(ts, (int, float)) else now
                        row = cursor.execute(
                            "SELECT updated_at, deleted FROM items WHERE collection=? AND id=?",
                            (collection, item_id),
                        ).fetchone()
                        if row and (ts < row[0] or (ts == row[0] and not row[1])):
                            continue
                        cursor.execute(
                            "INSERT INTO items(collection,id,updated_at,deleted,payload) VALUES(?,?,?,0,?) "
                            "ON CONFLICT(collection,id) DO UPDATE SET "
                            "updated_at=excluded.updated_at, deleted=0, payload=excluded.payload",
                            (collection, item_id, ts, json.dumps(entry, ensure_ascii=False)),
                        )
                        changes += 1
                deleted = body.get("deleted") if isinstance(body.get("deleted"), dict) else {}
                for collection in COLLECTIONS:
                    ids = deleted.get(collection)
                    if not isinstance(ids, list):
                        continue
                    for item_id in ids:
                        if not isinstance(item_id, str):
                            continue
                        row = cursor.execute(
                            "SELECT updated_at FROM items WHERE collection=? AND id=?",
                            (collection, item_id),
                        ).fetchone()
                        if row and row[0] > now:
                            continue
                        cursor.execute(
                            "INSERT INTO items(collection,id,updated_at,deleted,payload) VALUES(?,?,?,1,'{}') "
                            "ON CONFLICT(collection,id) DO UPDATE SET "
                            "updated_at=excluded.updated_at, deleted=1, payload='{}'",
                            (collection, item_id, now),
                        )
                        changes += 1
                cursor.execute(
                    "DELETE FROM items WHERE deleted=1 AND updated_at < ?",
                    (now - TOMBSTONE_TTL_MS,),
                )
                rev = self._bump(cursor, max(1, changes))
                self.db.commit()
            except Exception:
                self.db.rollback()
                raise
        result = self.snapshot()
        result["applied"] = changes
        return result

    def delete_item(self, collection: str, item_id: str) -> dict:
        return self.merge({"deleted": {collection: [item_id]}})

    def stats(self) -> dict:
        return self.snapshot()["stats"]


STORE = StateStore(DATA_DIR)


def qr_matrix(text: str):
    """Load the stdlib QR helper if available; return None otherwise."""
    if not os.path.isfile(QR_HELPER):
        return None
    spec = importlib.util.spec_from_file_location("luna_qr", QR_HELPER)
    if not spec or not spec.loader:
        return None
    module = importlib.util.module_from_spec(spec)
    try:
        spec.loader.exec_module(module)
        return module.qr_matrix(text, "M")
    except Exception:
        return None


def qr_svg(text: str) -> str | None:
    matrix = qr_matrix(text)
    if not matrix:
        return None
    size = len(matrix)
    scale = 4
    margin = 4
    dim = (size + margin * 2) * scale
    rects = []
    for r, row in enumerate(matrix):
        for c, dark in enumerate(row):
            if dark:
                rects.append(
                    f'<rect x="{(c + margin) * scale}" y="{(r + margin) * scale}" '
                    f'width="{scale}" height="{scale}"/>'
                )
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {dim} {dim}" '
        f'width="{dim}" height="{dim}" role="img" aria-label="LUNA pairing QR code">'
        f'<rect width="{dim}" height="{dim}" fill="#0c0d10"/>'
        f'<g fill="#eef0f4">{"".join(rects)}</g></svg>'
    )


PING_HTML = """<!doctype html>
<html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>LUNA Self-Hosted · Pairing</title>
<style>
:root{color-scheme:dark}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0c10;color:#eef0f4;font:15px/1.6 system-ui,-apple-system,sans-serif;padding:24px}
main{max-width:520px;width:100%;border:1px solid #262932;background:#12141a;border-radius:16px;padding:32px}
.eyebrow{font:11px/1 ui-monospace,monospace;letter-spacing:.18em;text-transform:uppercase;color:#a7adbb}
h1{font:normal 38px/1.1 Georgia,serif;margin:14px 0 18px}strong{color:#fff}
a{color:#d7e0f0;text-decoration:none;border-bottom:1px solid #5c6474}
a:hover{border-color:#d7e0f0}.row{display:flex;flex-wrap:wrap;gap:12px;margin-top:24px}
.btn{display:inline-block;padding:10px 16px;border:1px solid #3a3f4b;border-radius:8px;background:#1a1d25}
code{font:12px ui-monospace,monospace;color:#c9d1e0;word-break:break-all}
.ok{color:#9de0b0}.warn{color:#f0c785}
</style>
<main>
<div class="eyebrow">// LUNA SELF-HOSTED · SERVER</div>
<h1>Connect this device</h1>
<p id="msg">Save the access token from this link to connect the LUNA app to this server. All chats, notes and flashcards are then stored on your server and stay identical on every connected device.</p>
<p class="row"><a class="btn" id="web" href="/">Open LUNA Web App →</a><a class="btn" href="/admin">Admin Dashboard</a></p>
<p id="status"></p>
</main>
<script>
(function(){
  var hash=location.hash.slice(1);
  var params=new URLSearchParams(hash);
  var token=params.get('token');
  var out=document.getElementById('status');
  var msg=document.getElementById('msg');
  if(token){
    try{localStorage.setItem('luna-selfhosted-token',token);localStorage.setItem('luna-selfhosted-host',location.origin);}catch(e){}
    msg.innerHTML='Access token saved on this browser. Open the <strong>LUNA Web App</strong> or the <strong>Admin Dashboard</strong> to continue.';
    out.className='ok';out.textContent='Pairing complete · token stored locally';
    history.replaceState(null,'',location.pathname);
  }else{
    try{if(localStorage.getItem('luna-selfhosted-token')){out.className='ok';out.textContent='A token is already saved on this browser.';}}catch(e){}
  }
})();
</script>
</html>"""

ADMIN_HTML = """<!doctype html>
<html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>LUNA Self-Hosted · Admin</title>
<style>
:root{color-scheme:dark;--bg:#0b0c10;--surface:#12141a;--surface2:#181b22;--line:#262932;--ink:#eef0f4;--muted:#9aa1b0;--accent:#dbe3f2}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.55 Inter,system-ui,-apple-system,sans-serif}
a{color:var(--ink)}button,input,select{font:inherit;color:inherit}
.wrap{max-width:1120px;margin:0 auto;padding:28px 22px 80px}
.top{display:flex;align-items:flex-end;justify-content:space-between;gap:20px;border-bottom:1px solid var(--line);padding-bottom:20px;flex-wrap:wrap}
.eyebrow{font:11px/1 ui-monospace,monospace;letter-spacing:.18em;text-transform:uppercase;color:var(--muted)}
h1{font:normal 40px/1.1 Georgia,serif;margin:8px 0 0}h2{font:normal 26px/1.2 Georgia,serif;margin:0 0 14px}
nav{display:flex;gap:6px;flex-wrap:wrap;margin:24px 0}
nav button{background:none;border:1px solid transparent;color:var(--muted);padding:8px 14px;border-radius:8px;cursor:pointer}
nav button.active,nav button:hover{background:var(--surface2);border-color:var(--line);color:var(--ink)}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px}
.card{border:1px solid var(--line);background:var(--surface);border-radius:12px;padding:18px}
.metric .k{font:11px/1 ui-monospace,monospace;letter-spacing:.12em;text-transform:uppercase;color:var(--muted)}
.metric .v{font:normal 30px/1.2 Georgia,serif;margin-top:10px}
.panel{border:1px solid var(--line);background:var(--surface);border-radius:12px;padding:20px;margin-top:16px}
.row{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
button.btn{background:var(--surface2);border:1px solid var(--line);border-radius:8px;padding:8px 14px;cursor:pointer}
button.btn:hover{border-color:#4a5060}
button.btn.primary{background:var(--ink);color:#0b0c10;border-color:var(--ink);font-weight:600}
button.btn.danger{color:#f2a6a6;border-color:#4a2e33}
input,select{background:var(--bg);border:1px solid var(--line);border-radius:8px;padding:9px 12px;outline:none}
input:focus,select:focus{border-color:#6c7486}
table{width:100%;border-collapse:collapse;margin-top:10px}td,th{text-align:left;padding:10px 8px;border-bottom:1px solid var(--line);vertical-align:top}
th{font:11px/1 ui-monospace,monospace;letter-spacing:.1em;text-transform:uppercase;color:var(--muted);font-weight:400}
small,.muted{color:var(--muted)}code{font:12px ui-monospace,monospace;word-break:break-all}
.msg{margin-top:12px;font-size:13px;min-height:18px}.err{color:#f2a6a6}.ok{color:#9de0b0}
.login{max-width:420px;margin:12vh auto}.hidden{display:none}
pre{white-space:pre-wrap;word-break:break-word;background:var(--bg);border:1px solid var(--line);border-radius:8px;padding:12px;max-height:260px;overflow:auto;font-size:12px}
.qr{background:#fff;border-radius:8px;padding:8px;width:172px;height:172px}
.qr svg{width:100%;height:100%;display:block}
@media(max-width:640px){h1{font-size:32px}.wrap{padding:20px 14px}}
</style>
<div class="wrap">
<div class="top">
  <div><div class="eyebrow">// LUNA SELF-HOSTED · CONTROL PANEL</div><h1>Server dashboard</h1></div>
  <div class="row"><a class="btn" href="/">Open LUNA Web App →</a><button class="btn" id="logout">Disconnect</button></div>
</div>

<section id="login" class="panel login">
  <h2>Access the server</h2>
  <p class="muted">Enter the Bearer token generated by the installer (or found in <code>luna.env</code>).</p>
  <div class="row" style="margin-top:16px"><input id="tokenInput" type="password" placeholder="Access token" style="flex:1;min-width:180px" autocomplete="off"><button class="btn primary" id="loginBtn">Sign in</button></div>
  <div class="msg" id="loginMsg"></div>
</section>

<div id="app" class="hidden">
  <nav>
    <button class="active" data-tab="overview">Overview</button>
    <button data-tab="models">Models</button>
    <button data-tab="chats">Chats &amp; data</button>
    <button data-tab="pairing">Pair devices</button>
  </nav>

  <section id="tab-overview">
    <div class="grid" id="metrics"></div>
    <div class="panel">
      <h2>Server status</h2>
      <div id="statusRows"></div>
      <div class="msg" id="overviewMsg"></div>
    </div>
  </section>

  <section id="tab-models" class="hidden">
    <div class="panel">
      <h2>Installed models</h2>
      <div class="row"><input id="pullModel" placeholder="e.g. qwen2.5:3b" style="min-width:220px"><button class="btn primary" id="pullBtn">Pull model</button><button class="btn" id="refreshModels">Refresh</button></div>
      <div class="msg" id="modelsMsg"></div>
      <table><thead><tr><th>Model</th><th>Size</th><th>Modified</th><th></th></tr></thead><tbody id="modelRows"></tbody></table>
    </div>
    <div class="panel"><h2>Running models</h2><pre id="psBox"></pre></div>
  </section>

  <section id="tab-chats" class="hidden">
    <div class="panel">
      <h2>Synced workspace</h2>
      <div class="row">
        <button class="btn" id="refreshData">Refresh</button>
        <button class="btn" id="exportData">Export JSON</button>
        <button class="btn" id="importData">Import JSON</button>
        <input type="file" id="importFile" accept="application/json" class="hidden">
      </div>
      <div class="msg" id="dataMsg"></div>
      <table><thead><tr><th>Session</th><th>Messages</th><th>Updated</th><th>Model</th><th></th></tr></thead><tbody id="sessionRows"></tbody></table>
      <div id="previewBox" class="hidden" style="margin-top:16px"><h2>Session preview</h2><pre id="preview"></pre></div>
    </div>
  </section>

  <section id="tab-pairing" class="hidden">
    <div class="panel">
      <h2>Connect devices</h2>
      <p class="muted">Scan this QR with the LUNA Selfhosted app, or copy the pairing link into Settings → Quick pairing (QR). Desktop and web clients can also sign in with the server token directly.</p>
      <div class="row" style="margin-top:18px;align-items:flex-start">
        <div id="qrBox" class="qr"></div>
        <div style="flex:1;min-width:260px">
          <div class="eyebrow">Pairing link</div>
          <pre id="pairLink"></pre>
          <div class="row" style="margin-top:10px"><button class="btn" id="copyLink">Copy link</button><a class="btn" href="/pair">Pairing page</a></div>
        </div>
      </div>
    </div>
  </section>
</div>
</div>
<script>
const $=id=>document.getElementById(id);
let token=localStorage.getItem('luna-admin-token')||localStorage.getItem('luna-selfhosted-token')||'';
let rev=0, snapshot=null;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function api(path,opts={}){
  const headers=Object.assign({},opts.headers||{});
  if(token)headers.Authorization='Bearer '+token;
  if(opts.body && typeof opts.body!=='string'){headers['Content-Type']='application/json';opts.body=JSON.stringify(opts.body);}
  const r=await fetch(path,Object.assign({},opts,{headers}));
  if(r.status===401){throw new Error('Invalid access token');}
  const ct=r.headers.get('content-type')||'';
  const data=ct.includes('application/json')?await r.json():await r.text();
  if(!r.ok)throw new Error((data&&data.error&&(data.error.message||data.error))||('HTTP '+r.status));
  return data;
}
function show(id,text,cls){$(id).textContent=text||'';$(id).className='msg '+(cls||'');}
function bytes(n){return n>1048576?(n/1048576).toFixed(1)+' MB':n>1024?(n/1024).toFixed(1)+' KB':n+' B';}
function fmt(ts){return ts?new Date(ts).toLocaleString():'—';}
function fmtSize(n){return n?bytes(n):'—';}
function unlock(){ $('login').classList.add('hidden');$('app').classList.remove('hidden'); }
function lock(){ localStorage.removeItem('luna-admin-token');localStorage.removeItem('luna-selfhosted-token');token='';$('app').classList.add('hidden');$('login').classList.remove('hidden'); }
$('loginBtn').onclick=async()=>{
  token=$('tokenInput').value.trim();show('loginMsg','Checking token…');
  try{ await api('/api/state'); localStorage.setItem('luna-admin-token',token);unlock();await refreshAll(); }
  catch(e){ show('loginMsg',e.message,'err'); }
};
$('tokenInput').addEventListener('keydown',e=>{if(e.key==='Enter')$('loginBtn').click();});
$('logout').onclick=lock;
document.querySelectorAll('nav button').forEach(btn=>btn.onclick=()=>{
  document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('active',b===btn));
  ['overview','models','chats','pairing'].forEach(t=>$('tab-'+t).classList.toggle('hidden',t!==btn.dataset.tab));
  if(btn.dataset.tab==='models')loadModels();
  if(btn.dataset.tab==='chats')loadData();
  if(btn.dataset.tab==='pairing')loadPairing();
});
async function loadData(){try{snapshot=await api('/api/state');rev=snapshot.rev;renderData();}catch(e){show('dataMsg',e.message,'err');}}
function renderData(){
  const rows=(snapshot.sessions||[]).slice().sort((a,b)=>(b.updatedAt||0)-(a.updatedAt||0));
  $('sessionRows').innerHTML=rows.length?rows.map(s=>`<tr>
    <td><a href="#" data-preview="${esc(s.id)}">${esc(s.title||'Untitled')}</a></td>
    <td>${(s.messages||[]).length}</td><td>${fmt(s.updatedAt)}</td><td>${esc(s.model||'—')}</td>
    <td><button class="btn danger" data-del="${esc(s.id)}">Delete</button></td></tr>`).join(''):'<tr><td colspan="5" class="muted">No sessions stored yet.</td></tr>';
  $('sessionRows').querySelectorAll('[data-preview]').forEach(a=>a.onclick=e=>{
    e.preventDefault();const s=snapshot.sessions.find(x=>x.id===a.dataset.preview);
    $('previewBox').classList.remove('hidden');
    $('preview').textContent=(s.messages||[]).map(m=>`[${m.role}] ${m.content}`).join('\\n\\n');
  });
  $('sessionRows').querySelectorAll('[data-del]').forEach(b=>b.onclick=async()=>{
    if(!confirm('Delete this session on all devices?'))return;
    try{ await api('/api/state/item?collection=sessions&id='+encodeURIComponent(b.dataset.del),{method:'DELETE'});await loadData();await refreshAll(); }
    catch(e){show('dataMsg',e.message,'err');}
  });
}
$('refreshData').onclick=loadData;
$('exportData').onclick=async()=>{
  const data=await api('/api/state');
  const blob=new Blob([JSON.stringify({version:1,exportedAt:Date.now(),items:{sessions:data.sessions,notes:data.notes,cards:data.cards}},null,2)],{type:'application/json'});
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='luna-server-backup.json';a.click();
};
$('importData').onclick=()=>$('importFile').click();
$('importFile').onchange=async e=>{
  const file=e.target.files[0];if(!file)return;
  try{
    const parsed=JSON.parse(await file.text());
    const res=await api('/api/state',{method:'POST',body:{items:parsed.items||{sessions:parsed.sessions||[],notes:parsed.notes||[],cards:parsed.cards||[]}}});
    snapshot=res;rev=res.rev;renderData();show('dataMsg','Imported '+res.applied+' items.','ok');
  }catch(err){show('dataMsg',err.message,'err');}
  e.target.value='';
};
async function loadModels(){
  try{
    const [tags,ps]=await Promise.all([api('/api/tags'),api('/api/ps')]);
    const models=tags.models||[];
    $('modelRows').innerHTML=models.length?models.map(m=>`<tr><td><code>${esc(m.name)}</code></td><td>${fmtSize(m.size)}</td><td>${fmt(m.modified_at)}</td><td><button class="btn danger" data-rm="${esc(m.name)}">Delete</button></td></tr>`).join(''):'<tr><td colspan="4" class="muted">No models installed.</td></tr>';
    $('modelRows').querySelectorAll('[data-rm]').forEach(b=>b.onclick=async()=>{
      if(!confirm('Delete model '+b.dataset.rm+' from Ollama?'))return;
      try{await api('/api/delete',{method:'DELETE',body:{model:b.dataset.rm}});show('modelsMsg','Model deleted.','ok');await loadModels();}
      catch(e){show('modelsMsg',e.message,'err');}
    });
    $('psBox').textContent=JSON.stringify(ps,null,2);
  }catch(e){show('modelsMsg',e.message,'err');}
}
$('pullBtn').onclick=async()=>{
  const model=$('pullModel').value.trim();if(!model){show('modelsMsg','Enter a model name.','err');return;}
  show('modelsMsg','Pulling '+model+'… this may take a few minutes.');
  try{await api('/api/pull',{method:'POST',body:{model}});show('modelsMsg','Model '+model+' ready.','ok');await loadModels();}
  catch(e){show('modelsMsg',e.message,'err');}
};
$('refreshModels').onclick=loadModels;
async function loadPairing(){
  const pair=location.origin+'/pair'+(token?'#token='+encodeURIComponent(token):'');
  $('pairLink').textContent=pair;
  try{
    const r=await fetch('/api/qr.svg?text='+encodeURIComponent(pair),{headers:{Authorization:'Bearer '+token}});
    if(r.ok){const svg=await r.text();$('qrBox').innerHTML=svg;}
  }catch(e){}
}
$('copyLink').onclick=async()=>{try{await navigator.clipboard.writeText($('pairLink').textContent);show('dataMsg','Pairing link copied.','ok');}catch(e){show('dataMsg','Copy failed.','err');}};
async function refreshAll(){
  try{
    const [info,state]=await Promise.all([api('/api/info'),api('/api/state')]);
    snapshot=state;rev=state.rev;renderData();
    const s=state.stats||{};
    $('metrics').innerHTML=[
      ['Ollama',info.ollama?'Online':'Offline'],['Models',info.models??'—'],
      ['Sessions',s.sessions??'—'],['Messages',s.messages??'—'],
      ['Notes',s.notes??'—'],['Flashcards',s.cards??'—'],
      ['Sync revision',rev],['Uptime',Math.floor((info.uptime||0)/60)+' min']
    ].map(([k,v])=>`<div class="card metric"><div class="k">${k}</div><div class="v">${esc(v)}</div></div>`).join('');
    $('statusRows').innerHTML=`<div><strong>Version:</strong> ${esc(info.version||'—')} · <strong>Service:</strong> ${esc(info.service||'luna-selfhosted')}</div>
      <div><strong>Ollama upstream:</strong> <code>${esc(info.ollamaUrl||'—')}</code></div>
      <div><strong>Authentication:</strong> ${info.hasToken?'Bearer token enabled':'Disabled (LAN/VPN only)'}</div>
      <div><strong>Web app:</strong> ${info.web?'Bundled':'Missing'} · <strong>Database:</strong> ${bytes(s.storageBytes||0)}</div>
      <div><strong>Requests:</strong> ${info.requests??0} total · ${info.chatRequests??0} chat · ${Object.keys(info.clients||{}).length} device(s) seen</div>`;
  }catch(e){show('overviewMsg',e.message,'err');}
}
if(token){unlock();refreshAll();}
</script>
</html>"""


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
            raise UpstreamError(400, "No model installed on the server (run: ollama pull qwen2.5:3b)")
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


def embedding_payload(body: dict) -> dict:
    """Translate an OpenAI /api/embeddings request into Ollama's /api/embed format."""
    model = str(body.get("model") or "").strip()
    if not model:
        tags = ollama_tags()
        if not tags:
            raise UpstreamError(400, "No model installed on the server (run: ollama pull nomic-embed-text)")
        model = tags[0]["name"]
    raw_input = body.get("input", body.get("prompt"))
    if isinstance(raw_input, str):
        texts = [raw_input]
    elif isinstance(raw_input, list) and all(isinstance(item, str) for item in raw_input):
        texts = raw_input
    else:
        raise UpstreamError(400, "Invalid embeddings input: expected a string or a list of strings")
    if not texts:
        raise UpstreamError(400, "Empty embeddings input")
    return {"model": model, "input": texts}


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
    server_version = "LUNA-SelfHosted/2.0"
    protocol_version = "HTTP/1.0"

    def log_message(self, format: str, *args) -> None:
        sys.stderr.write("[luna-selfhosted] %s - %s\n" % (self.address_string(), format % args))

    def _track(self, chat: bool = False) -> None:
        with METRICS_LOCK:
            METRICS["requests"] += 1
            if chat:
                METRICS["chat_requests"] += 1
            METRICS["clients"][self.address_string()] = int(time.time())

    def _headers(self, content_type: str = "application/json") -> None:
        self.send_header("Content-Type", content_type)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
        self.send_header("Access-Control-Expose-Headers", "X-LUNA-Server")
        self.send_header("X-LUNA-Server", "selfhosted")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Connection", "close")

    def _raw(self, status: int, raw: bytes, content_type: str = "application/json") -> None:
        self.send_response(status)
        self._headers(content_type)
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _json(self, status: int, payload: dict) -> None:
        self._raw(status, json.dumps(payload, ensure_ascii=False).encode("utf-8"))

    def _error(self, status: int, message: str) -> None:
        with METRICS_LOCK:
            METRICS["errors"] += 1
        self._json(status, {"error": {"message": message, "type": "server_error"}})

    def _authorized(self) -> bool:
        if not TOKEN:
            return True
        expected = f"Bearer {TOKEN}"
        return hmac.compare_digest(self.headers.get("Authorization", "").strip(), expected)

    def _read_json(self) -> dict:
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            raise UpstreamError(400, "Invalid Content-Length")
        if length < 0 or length > MAX_BODY_BYTES:
            raise UpstreamError(413, "Request body too large")
        if not length:
            return {}
        try:
            body = json.loads(self.rfile.read(length).decode("utf-8"))
        except (ValueError, UnicodeDecodeError):
            raise UpstreamError(400, "Invalid JSON body")
        if not isinstance(body, dict):
            raise UpstreamError(400, "Invalid JSON body")
        return body

    def _write_sse(self, text: str) -> None:
        try:
            self.wfile.write(text.encode("utf-8"))
            self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, OSError) as exc:
            raise ClientDisconnected from exc

    def _stream_ndjson(self, path: str, payload: dict) -> None:
        self.send_response(200)
        self._headers("application/x-ndjson")
        self.end_headers()
        with ollama_open(path, payload) as upstream:
            for line in upstream:
                if not line.strip():
                    continue
                try:
                    self.wfile.write(line)
                    self.wfile.flush()
                except (BrokenPipeError, ConnectionResetError, OSError):
                    return  # Client stopped generation; leaving `with` closes the upstream stream.

    def _serve_html(self, html: str) -> None:
        self._raw(200, html.encode("utf-8"), "text/html; charset=utf-8")

    def _serve_web(self, rel: str) -> None:
        """Serve the bundled LUNA web app, injecting the server origin for auto-setup."""
        rel = rel.lstrip("/")
        if rel in ("", "index.html", "app", "app/"):
            rel = "index.html"
        elif rel.startswith("app/"):
            rel = rel[4:]
        target = os.path.abspath(os.path.join(WEB_DIR, rel))
        if target != os.path.abspath(WEB_DIR) and not target.startswith(os.path.abspath(WEB_DIR) + os.sep):
            self._error(404, "Endpoint not found")
            return
        if not os.path.isfile(target):
            # SPA client-side route fallback.
            index = os.path.join(WEB_DIR, "index.html")
            if not os.path.isfile(index):
                self._serve_html(PING_HTML.replace(
                    "Connect this device",
                    "LUNA Web App not bundled",
                ))
                return
            target = index
        mime = mimetypes.guess_type(target)[0] or "application/octet-stream"
        if mime.startswith("text/") or mime == "application/javascript":
            mime += "; charset=utf-8"
        try:
            with open(target, "rb") as handle:
                data = handle.read()
        except OSError:
            self._error(404, "Endpoint not found")
            return
        if os.path.basename(target) == "index.html":
            config = json.dumps({
                "host": self.headers.get("Host", f"127.0.0.1:{PORT}"),
                "origin": f"http://{self.headers.get('Host', f'127.0.0.1:{PORT}')}",
                "version": VERSION,
                "hasToken": bool(TOKEN),
            })
            inject = (
                f'<script>window.__LUNA_SELFHOSTED__={config};'
                "try{localStorage.setItem('luna-selfhosted-host',window.__LUNA_SELFHOSTED__.origin);"
                "var h=location.hash.slice(1);if(h.startsWith('token=')){"
                "localStorage.setItem('luna-selfhosted-token',decodeURIComponent(h.slice(6)));"
                "history.replaceState(null,'',location.pathname);}}catch(e){}</script>"
            )
            text = data.decode("utf-8", "replace").replace("</head>", inject + "</head>", 1)
            data = text.encode("utf-8")
            mime = "text/html; charset=utf-8"
        self._raw(200, data, mime)

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self._headers()
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self) -> None:
        self._track()
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        if path in ("/", "/app", "/pair", "/admin", "/health", "/api/info", "/api/qr.svg") or (
            path.startswith("/app/") and not path.startswith("/api/")
        ):
            if path == "/health":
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
            if path == "/api/info":
                try:
                    models = ollama_tags()
                    ollama_ok, model_count = True, len(models)
                except UpstreamError:
                    ollama_ok, model_count = False, 0
                with METRICS_LOCK:
                    stats = {
                        "requests": METRICS["requests"],
                        "chatRequests": METRICS["chat_requests"],
                        "errors": METRICS["errors"],
                        "clients": dict(METRICS["clients"]),
                    }
                self._json(200, {
                    "service": "luna-selfhosted",
                    "version": VERSION,
                    "ollama": ollama_ok,
                    "ollamaUrl": OLLAMA,
                    "models": model_count,
                    "hasToken": bool(TOKEN),
                    "web": os.path.isfile(os.path.join(WEB_DIR, "index.html")),
                    "uptime": int(time.time() - STARTED_AT),
                    "stats": stats,
                })
                return
            if path == "/pair":
                self._serve_html(PING_HTML)
                return
            if path == "/admin":
                self._serve_html(ADMIN_HTML)
                return
            if path == "/api/qr.svg":
                if not self._authorized():
                    self._error(401, "Invalid token")
                    return
                text = urllib.parse.parse_qs(parsed.query).get("text", [""])[0][:400]
                svg = qr_svg(text) if text else None
                if not svg:
                    self._error(404, "QR helper not available")
                    return
                self._raw(200, svg.encode("utf-8"), "image/svg+xml")
                return
            self._serve_web(path)
            return
        if not self._authorized():
            self._error(401, "Invalid token")
            return
        if path == "/api/state":
            self._json(200, STORE.snapshot())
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
        if path == "/api/ps":
            try:
                self._json(200, ollama_json("/api/ps"))
            except UpstreamError as exc:
                self._error(exc.status, exc.message)
            return
        self._error(404, "Endpoint not found")

    def do_DELETE(self) -> None:
        if not self._authorized():
            self._error(401, "Invalid token")
            return
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        if path == "/api/state/item":
            qs = urllib.parse.parse_qs(parsed.query)
            collection = qs.get("collection", [""])[0]
            item_id = qs.get("id", [""])[0]
            if collection not in COLLECTIONS or not item_id:
                self._error(400, "Invalid collection or item id")
                return
            self._json(200, STORE.delete_item(collection, item_id))
            return
        if path != "/api/delete":
            self._error(404, "Endpoint not found")
            return
        try:
            body = self._read_json()
            if not body.get("model"):
                raise UpstreamError(400, "Missing model name")
            result = ollama_json("/api/delete", body, method="DELETE")
            self._json(200, result or {"status": "ok"})
        except UpstreamError as exc:
            self._error(exc.status, exc.message)

    def do_POST(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        if path not in (
            "/api/state",
            "/api/pull",
            "/v1/chat/completions",
            "/chat/completions",
            "/api/chat",
            "/api/generate",
            "/v1/embeddings",
            "/embeddings",
            "/api/embeddings",
        ):
            self._error(404, "Endpoint not found")
            return
        if not self._authorized():
            self._error(401, "Invalid token")
            return
        try:
            body = self._read_json()
        except UpstreamError as exc:
            self._error(exc.status, exc.message)
            return

        if path == "/api/state":
            try:
                self._json(200, STORE.merge(body))
            except (ValueError, sqlite3.Error) as exc:
                self._error(400, f"Invalid state: {exc}")
            return

        if path == "/api/pull":
            model = str(body.get("model") or "").strip()
            if not model or len(model) > 200:
                self._error(400, "Invalid model name")
                return
            try:
                result = ollama_json("/api/pull", {"name": model, "stream": False}, timeout=CHAT_TIMEOUT)
                self._json(200, result)
            except UpstreamError as exc:
                self._error(exc.status, exc.message)
            return

        if path in ("/v1/embeddings", "/embeddings", "/api/embeddings"):
            try:
                payload = embedding_payload(body)
                data = ollama_json("/api/embed", payload)
                vectors = data.get("embeddings") or []
                if path == "/api/embeddings":
                    if not vectors:
                        raise UpstreamError(502, "Ollama returned no embedding")
                    self._json(200, {"embedding": vectors[0]})
                else:
                    self._json(200, {
                        "object": "list",
                        "model": payload["model"],
                        "data": [
                            {"object": "embedding", "index": index, "embedding": vector}
                            for index, vector in enumerate(vectors)
                        ],
                        "usage": {"prompt_tokens": 0, "total_tokens": 0},
                    })
            except UpstreamError as exc:
                self._error(exc.status, exc.message)
            except (KeyError, TypeError, ValueError):
                self._error(502, "Invalid embeddings response from Ollama")
            return

        if path == "/api/generate":
            generate = {"model": body.get("model"), "prompt": body.get("prompt", ""), "stream": bool(body.get("stream", False))}
            if body.get("system"):
                generate["system"] = body["system"]
            if isinstance(body.get("options"), dict):
                generate["options"] = body["options"]
            if not generate["model"]:
                generate.pop("model")
            try:
                if generate["stream"]:
                    self._stream_ndjson("/api/generate", generate)
                else:
                    result = ollama_json("/api/generate", generate)
                    raw = json.dumps(result, ensure_ascii=False).encode("utf-8")
                    self.send_response(200)
                    self._headers()
                    self.send_header("Content-Length", str(len(raw)))
                    self.end_headers()
                    self.wfile.write(raw)
            except UpstreamError as exc:
                self._error(exc.status, exc.message)
            except ClientDisconnected:
                pass
            return

        self._track(chat=True)
        try:
            payload = chat_payload(body)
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
                                try:
                                    self.wfile.write(line)
                                    self.wfile.flush()
                                except (BrokenPipeError, ConnectionResetError, OSError):
                                    return  # Stop reading; `with` closes the upstream stream.
                    else:
                        raw = upstream.read()
                        self.send_response(200)
                        self._headers("application/x-ndjson")
                        self.send_header("Content-Length", str(len(raw)))
                        self.end_headers()
                        self.wfile.write(raw)
            except UpstreamError as exc:
                self._error(exc.status, exc.message)
            except ClientDisconnected:
                pass
            except OSError as exc:
                self._error(502, f"AI server error: {exc}")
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
                            self._write_sse(f"data: {json.dumps(out, ensure_ascii=False)}\n\n")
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
                            self._write_sse(f"data: {json.dumps(final, ensure_ascii=False)}\n\n")
                            self._write_sse("data: [DONE]\n\n")
                            done_sent = True
                if not done_sent:
                    final = {
                        "id": completion_id,
                        "object": "chat.completion.chunk",
                        "created": created,
                        "model": model,
                        "choices": [{"index": 0, "delta": {}, "finish_reason": "stop"}],
                    }
                    self._write_sse(f"data: {json.dumps(final, ensure_ascii=False)}\n\n")
                    self._write_sse("data: [DONE]\n\n")
            except ClientDisconnected:
                pass
            except (UpstreamError, json.JSONDecodeError, OSError) as exc:
                message = exc.message if isinstance(exc, UpstreamError) else str(exc)
                err = {"error": {"message": message, "type": "server_error"}}
                self._write_sse(f"data: {json.dumps(err, ensure_ascii=False)}\n\n")
                self._write_sse("data: [DONE]\n\n")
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
            self._error(502, f"AI server error: {exc}")


def main(argv: list[str] | None = None) -> None:
    args = sys.argv[1:] if argv is None else argv
    if "--qr" in args:
        from luna_qr import qr_ascii

        link = os.environ.get("LUNA_SELFHOSTED_PAIR_URL") or f"http://<server-ip>:{PORT}/pair#token={TOKEN}"
        print(qr_ascii(link))
        print("Scan with the LUNA Selfhosted app (Settings -> Quick pairing), or enter:", link)
        return
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    server.daemon_threads = True
    server.allow_reuse_address = True
    print(f"[luna-selfhosted] listening on http://{HOST}:{PORT} -> Ollama {OLLAMA}", flush=True)
    print(f"[luna-selfhosted] data: {DATA_DIR} · web: {WEB_DIR} · admin: /admin", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
