from __future__ import annotations

import asyncio
import hashlib
import json
import os
import re
import shutil
import signal
import subprocess
import sys
import tarfile
import time
import uuid
import zipfile
from dataclasses import dataclass
from pathlib import Path
from typing import AsyncIterator, Optional

import httpx

from .catalog import CATALOG, CHAT_MODELS, EMBED_MODELS, ModelSpec, find_model, installed_models
from .paths import downloads_dir, logs_dir, models_dir, runtime_dir
from .system import architecture, recommended_context, recommended_model, system_info

GITHUB_API = "https://api.github.com/repos/ggml-org/llama.cpp/releases"
USER_AGENT = "LUNA/2.0 (+local desktop app)"
DOWNLOAD_TIMEOUT = httpx.Timeout(connect=20.0, read=180.0, write=60.0, pool=30.0)
HEALTH_TIMEOUT = 180.0


class EngineError(RuntimeError):
    pass


@dataclass
class RunningServer:
    process: asyncio.subprocess.Process
    port: int
    model_id: str
    model_name: str
    context: int
    log_path: Path
    log_handle: object
    started_at: float


def _asset_suffix() -> str:
    arch = architecture()
    if sys.platform == "darwin":
        if arch == "arm64":
            return "macos-arm64"
        if arch == "x64":
            return "macos-x64"
    if os.name == "nt":
        return "win-cpu-x64"
    raise EngineError(f"Piattaforma non ancora supportata: {sys.platform}/{arch}")


def _safe_extract_tar(archive: Path, destination: Path) -> None:
    destination = destination.resolve()
    with tarfile.open(archive, "r:gz") as tar:
        for member in tar.getmembers():
            target = (destination / member.name).resolve()
            if target != destination and destination not in target.parents:
                raise EngineError("Archivio llama.cpp non sicuro.")
            if member.issym() or member.islnk():
                link_target = (target.parent / member.linkname).resolve()
                if link_target != destination and destination not in link_target.parents:
                    raise EngineError("Archivio llama.cpp non sicuro.")
        tar.extractall(destination)


def _safe_extract_zip(archive: Path, destination: Path) -> None:
    destination = destination.resolve()
    with zipfile.ZipFile(archive) as bundle:
        for member in bundle.infolist():
            target = (destination / member.filename).resolve()
            if target != destination and destination not in target.parents:
                raise EngineError("Archivio llama.cpp non sicuro.")
        bundle.extractall(destination)


def _sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def _sanitize_tag(tag: str) -> str:
    return re.sub(r"[^A-Za-z0-9._-]+", "-", tag).strip("-") or "latest"


class EngineManager:
    def __init__(self) -> None:
        self.chat: Optional[RunningServer] = None
        self.embedding: Optional[RunningServer] = None
        self.embedding_error: Optional[str] = None
        self.last_error: Optional[str] = None
        self.starting = False
        self.started_at: Optional[float] = None
        self._lock = asyncio.Lock()
        self._jobs: dict[str, dict] = {}
        self._tasks: dict[str, asyncio.Task] = {}
        self._download_keys: dict[str, str] = {}

    def binary(self) -> Optional[Path]:
        custom = os.environ.get("LUNA_LLAMA_SERVER")
        if custom:
            candidate = Path(custom).expanduser()
            if candidate.is_file():
                return candidate
        name = "llama-server.exe" if os.name == "nt" else "llama-server"
        try:
            found = sorted(
                runtime_dir().rglob(name),
                key=lambda item: item.stat().st_mtime,
                reverse=True,
            )
        except OSError:
            return None
        return found[0] if found else None

    def runtime_meta(self) -> dict:
        binary = self.binary()
        if not binary:
            return {}
        for folder in (binary.parent, binary.parent.parent):
            meta = folder / "runtime.json"
            if meta.is_file():
                try:
                    return json.loads(meta.read_text("utf-8"))
                except (OSError, ValueError):
                    return {}
        return {"tag": binary.parent.name, "binary": str(binary)}

    def installed_chat(self) -> list[ModelSpec]:
        return [item for item in CHAT_MODELS if item.installed()]

    def installed_embedding(self) -> list[ModelSpec]:
        return [item for item in EMBED_MODELS if item.installed()]

    def runtime_ready(self) -> bool:
        return self.binary() is not None

    @staticmethod
    def _running(server: Optional[RunningServer]) -> bool:
        return bool(server and server.process.returncode is None)

    def _log_tail(self, lines: int = 40) -> list[str]:
        server = self.chat
        if not server or not server.log_path.is_file():
            return []
        try:
            content = server.log_path.read_text("utf-8", errors="replace").splitlines()
        except OSError:
            return []
        return content[-lines:]

    def status(self) -> dict:
        chat = self.chat if self._running(self.chat) else None
        embedding = self.embedding if self._running(self.embedding) else None
        if self.starting:
            state = "starting"
        elif chat:
            state = "running"
        elif self.last_error or self.embedding_error:
            state = "error"
        else:
            state = "stopped"
        meta = self.runtime_meta()
        info = system_info()
        return {
            "provider": "llamacpp",
            "status": state,
            "model_id": chat.model_id if chat else None,
            "model_name": chat.model_name if chat else None,
            "context": chat.context if chat else info["recommended_context"],
            "port": chat.port if chat else None,
            "embedding": {
                "running": bool(embedding),
                "model_id": embedding.model_id if embedding else None,
                "port": embedding.port if embedding else None,
                "error": self.embedding_error,
            },
            "binary": str(self.binary()) if self.binary() else None,
            "runtime_tag": meta.get("tag"),
            "runtime_ready": self.runtime_ready(),
            "data_dir": info["data_dir"],
            "models_dir": str(models_dir()),
            "ram_gb": info["ram_gb"],
            "architecture": info["architecture"],
            "recommended_model": info["recommended_model"],
            "installed_chat": [item.id for item in self.installed_chat()],
            "installed_embedding": [item.id for item in self.installed_embedding()],
            "error": self.last_error or self.embedding_error,
            "log_tail": self._log_tail(),
            "jobs": [dict(job) for job in list(self._jobs.values())[-10:]],
        }

    def models(self) -> list[dict]:
        return [item.to_dict() for item in CATALOG]

    def get_job(self, job_id: str) -> Optional[dict]:
        job = self._jobs.get(job_id)
        return dict(job) if job else None

    def _new_job(self, kind: str, **extra) -> dict:
        job = {
            "id": f"{kind}-{uuid.uuid4().hex[:10]}",
            "kind": kind,
            "status": "queued",
            "received": 0,
            "total": 0,
            "percent": 0,
            "error": None,
            "created_at": time.time(),
            **extra,
        }
        self._jobs[job["id"]] = job
        return job

    def _track(self, job: dict, coroutine) -> dict:
        task = asyncio.create_task(coroutine)
        self._tasks[job["id"]] = task

        def done(completed: asyncio.Task) -> None:
            self._tasks.pop(job["id"], None)
            self._download_keys.pop(job.get("key", ""), None)
            if completed.cancelled():
                job["status"] = "cancelled"

        task.add_done_callback(done)
        return dict(job)

    def _progress(self, job: dict, received: int, total: int) -> None:
        job["received"] = received
        if total > 0:
            job["total"] = total
            job["percent"] = min(100, round(received * 100 / total, 1))

    async def _download(self, url: str, destination: Path, job: dict) -> Optional[str]:
        destination.parent.mkdir(parents=True, exist_ok=True)
        part = destination.with_suffix(destination.suffix + ".part")
        offset = part.stat().st_size if part.is_file() else 0
        headers = {"User-Agent": USER_AGENT}
        if offset:
            headers["Range"] = f"bytes={offset}-"
        async with httpx.AsyncClient(follow_redirects=True, timeout=DOWNLOAD_TIMEOUT) as client:
            async with client.stream("GET", url, headers=headers) as response:
                if response.status_code not in (200, 206):
                    raise EngineError(f"Download non riuscito (HTTP {response.status_code}).")
                if offset and response.status_code != 206:
                    offset = 0
                total = int(response.headers.get("content-length") or 0) + offset
                job["total"] = total
                mode = "ab" if offset else "wb"
                with part.open(mode) as handle:
                    received = offset
                    last_update = 0.0
                    async for chunk in response.aiter_bytes(1024 * 1024):
                        if not chunk:
                            continue
                        handle.write(chunk)
                        received += len(chunk)
                        now = time.monotonic()
                        if now - last_update > 0.25:
                            self._progress(job, received, total)
                            last_update = now
                self._progress(job, received, total)
        os.replace(part, destination)

    async def _pick_release(self) -> dict:
        suffix = _asset_suffix()
        async with httpx.AsyncClient(timeout=httpx.Timeout(30.0), headers={"User-Agent": USER_AGENT}) as client:
            for page in range(1, 4):
                response = await client.get(GITHUB_API, params={"per_page": 30, "page": page})
                if response.status_code != 200:
                    raise EngineError(f"GitHub ha risposto {response.status_code}.")
                for release in response.json():
                    tag = str(release.get("tag_name") or "")
                    for asset in release.get("assets") or []:
                        name = str(asset.get("name") or "")
                        lower = name.lower()
                        if suffix in lower and lower.endswith((".tar.gz", ".zip")) and "bin" in lower:
                            return {
                                "tag": tag,
                                "name": name,
                                "url": asset.get("browser_download_url"),
                                "size": int(asset.get("size") or 0),
                                "digest": asset.get("digest"),
                            }
        raise EngineError(
            "Nessun binario llama.cpp trovato per questa piattaforma. "
            "Puoi impostare LUNA_LLAMA_SERVER con il percorso di llama-server."
        )

    def start_runtime_download(self) -> dict:
        if self.runtime_ready():
            job = self._new_job("runtime", status="success", percent=100)
            job["binary"] = str(self.binary())
            return dict(job)
        key = "runtime"
        existing = self._download_keys.get(key)
        if existing and self._jobs.get(existing, {}).get("status") in {"queued", "downloading"}:
            return dict(self._jobs[existing])
        job = self._new_job("runtime", key=key)
        self._download_keys[key] = job["id"]
        return self._track(job, self._download_runtime(job))

    async def _download_runtime(self, job: dict) -> None:
        try:
            job["status"] = "downloading"
            job["stage"] = "Cerco l'ultima versione di llama.cpp…"
            release = await self._pick_release()
            tag = _sanitize_tag(str(release["tag"]))
            job.update({"tag": release["tag"], "asset": release["name"], "total": release["size"]})
            self._progress(job, 0, release["size"])
            extension = ".zip" if str(release["name"]).endswith(".zip") else ".tar.gz"
            archive = downloads_dir() / f"llama-{tag}{extension}"
            job["stage"] = "Scarico il motore llama.cpp…"
            await self._download(str(release["url"]), archive, job)
            digest = release.get("digest")
            if digest and digest.startswith("sha256:"):
                job["stage"] = "Verifico il download…"
                actual = await asyncio.to_thread(_sha256_file, archive)
                if actual.lower() != digest.split(":", 1)[1].lower():
                    raise EngineError("Il checksum del motore non corrisponde.")
            job["stage"] = "Installo il motore…"
            tmp = downloads_dir() / f"extract-{uuid.uuid4().hex}"
            tmp.mkdir(parents=True, exist_ok=True)
            try:
                if extension == ".zip":
                    _safe_extract_zip(archive, tmp)
                else:
                    _safe_extract_tar(archive, tmp)
                entries = list(tmp.iterdir())
                source = entries[0] if len(entries) == 1 and entries[0].is_dir() else tmp
                target = runtime_dir() / f"llama-{tag}"
                if target.exists():
                    name = "llama-server.exe" if os.name == "nt" else "llama-server"
                    if not list(target.rglob(name)):
                        shutil.rmtree(target)
                    else:
                        job["status"] = "success"
                        job["percent"] = 100
                        job["binary"] = str(next(target.rglob(name)))
                        job["stage"] = "Motore già installato."
                        return
                if target.exists():
                    shutil.rmtree(target)
                shutil.move(str(source), str(target))
                (target / "runtime.json").write_text(
                    json.dumps(
                        {
                            "tag": release["tag"],
                            "asset": release["name"],
                            "installed_at": time.time(),
                            "digest": digest,
                        },
                        indent=2,
                    ),
                    "utf-8",
                )
                binary_name = "llama-server.exe" if os.name == "nt" else "llama-server"
                binary = next(target.rglob(binary_name), None)
                if not binary:
                    raise EngineError("llama-server non trovato nell'archivio scaricato.")
                binary.chmod(binary.stat().st_mode | 0o111)
                job["binary"] = str(binary)
                job["stage"] = "Motore pronto."
                job["status"] = "success"
                job["percent"] = 100
            finally:
                shutil.rmtree(tmp, ignore_errors=True)
                try:
                    archive.unlink()
                except OSError:
                    pass
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            job["status"] = "error"
            job["error"] = str(exc)

    def start_model_download(self, model_id: str) -> dict:
        spec = find_model(model_id)
        if not spec:
            raise EngineError(f"Modello sconosciuto: {model_id}")
        if spec.installed():
            job = self._new_job("model", status="success", percent=100, model_id=spec.id)
            return dict(job)
        key = f"model:{spec.id}"
        existing = self._download_keys.get(key)
        if existing and self._jobs.get(existing, {}).get("status") in {"queued", "downloading"}:
            return dict(self._jobs[existing])
        free = shutil.disk_usage(models_dir()).free
        if free < spec.size * 1.05:
            raise EngineError(
                f"Spazio insufficiente: servono circa {spec.size / 1e9:.1f} GB liberi."
            )
        job = self._new_job(
            "model",
            key=key,
            model_id=spec.id,
            model_name=spec.name,
            total=spec.size,
        )
        self._download_keys[key] = job["id"]
        return self._track(job, self._download_model(job, spec))

    async def _download_model(self, job: dict, spec: ModelSpec) -> None:
        try:
            job["status"] = "downloading"
            job["stage"] = f"Scarico {spec.name}…"
            destination = spec.path
            await self._download(spec.url, destination, job)
            job["stage"] = "Verifico il modello…"
            actual = await asyncio.to_thread(_sha256_file, destination)
            if actual.lower() != spec.sha256.lower():
                destination.unlink(missing_ok=True)
                raise EngineError("Il checksum del modello non corrisponde. Download ripetuto.")
            job["status"] = "success"
            job["percent"] = 100
            job["stage"] = f"{spec.name} è pronto."
            job["path"] = str(destination)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            job["status"] = "error"
            job["error"] = str(exc)

    def delete_model(self, model_id: str) -> bool:
        spec = find_model(model_id)
        if not spec:
            return False
        removed = False
        for path in (spec.path, spec.path.with_suffix(spec.path.suffix + ".part")):
            try:
                path.unlink()
                removed = True
            except OSError:
                pass
        return removed

    async def _free_port(self) -> int:
        server = await asyncio.start_server(lambda _reader, _writer: None, "127.0.0.1", 0)
        try:
            socket = server.sockets[0]
            return int(socket.getsockname()[1])
        finally:
            server.close()
            await server.wait_closed()

    async def _wait_health(self, port: int, process: asyncio.subprocess.Process, log_path: Path) -> None:
        deadline = time.monotonic() + HEALTH_TIMEOUT
        url = f"http://127.0.0.1:{port}/health"
        async with httpx.AsyncClient(timeout=httpx.Timeout(3.0)) as client:
            while time.monotonic() < deadline:
                if process.returncode is not None:
                    tail = ""
                    if log_path.is_file():
                        tail = "\n".join(log_path.read_text("utf-8", errors="replace").splitlines()[-12:])
                    raise EngineError(f"llama-server si è chiuso durante l'avvio.\n{tail}".strip())
                try:
                    response = await client.get(url)
                    if response.status_code == 200:
                        return
                except httpx.HTTPError:
                    pass
                await asyncio.sleep(0.4)
        raise EngineError("llama-server non ha completato l'avvio in tempo.")

    async def _start_server(self, spec: ModelSpec, kind: str) -> RunningServer:
        binary = self.binary()
        if not binary:
            raise EngineError("Motore llama.cpp non installato. Scaricalo dalle impostazioni del motore.")
        if not spec.installed():
            raise EngineError(f"Il modello {spec.name} non è installato.")
        port = await self._free_port()
        context = min(spec.context, recommended_context(spec))
        log_path = logs_dir() / f"llama-{kind}.log"
        log_handle = log_path.open("ab")
        gpu_layers = os.environ.get("LUNA_GPU_LAYERS", "0" if os.name == "nt" else "999")
        args = [
            str(binary),
            "-m",
            str(spec.path),
            "--host",
            "127.0.0.1",
            "--port",
            str(port),
            "--ctx-size",
            str(context),
            "--n-gpu-layers",
            gpu_layers,
            "--jinja",
            "--no-webui",
            "--alias",
            spec.id,
            "--parallel",
            "1",
        ]
        if kind == "embedding":
            args.extend(["--embeddings", "--pooling", "mean"])
        creationflags = 0
        if os.name == "nt":
            creationflags = getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
        process = await asyncio.create_subprocess_exec(
            *args,
            cwd=str(binary.parent),
            stdout=log_handle,
            stderr=log_handle,
            stdin=asyncio.subprocess.DEVNULL,
            start_new_session=os.name != "nt",
            creationflags=creationflags,
        )
        try:
            await self._wait_health(port, process, log_path)
        except Exception:
            await self._terminate(process)
            log_handle.close()
            raise
        return RunningServer(
            process=process,
            port=port,
            model_id=spec.id,
            model_name=spec.name,
            context=context,
            log_path=log_path,
            log_handle=log_handle,
            started_at=time.time(),
        )

    async def _terminate(self, process: asyncio.subprocess.Process) -> None:
        if process.returncode is not None:
            return
        try:
            if os.name == "nt":
                process.terminate()
            else:
                os.killpg(os.getpgid(process.pid), signal.SIGTERM)
        except (ProcessLookupError, PermissionError, OSError):
            try:
                process.terminate()
            except ProcessLookupError:
                return
        try:
            await asyncio.wait_for(process.wait(), timeout=8)
        except asyncio.TimeoutError:
            try:
                if os.name == "nt":
                    process.kill()
                else:
                    os.killpg(os.getpgid(process.pid), signal.SIGKILL)
            except (ProcessLookupError, PermissionError, OSError):
                process.kill()
            await process.wait()

    async def _stop_server(self, kind: str) -> None:
        server = self.chat if kind == "chat" else self.embedding
        if kind == "chat":
            self.chat = None
        else:
            self.embedding = None
        if not server:
            return
        await self._terminate(server.process)
        try:
            server.log_handle.close()
        except OSError:
            pass

    async def _start_embedding_unlocked(self, spec: Optional[ModelSpec] = None) -> None:
        if self._running(self.embedding):
            return
        spec = spec or (self.installed_embedding()[0] if self.installed_embedding() else None)
        if not spec:
            return
        self.embedding_error = None
        try:
            self.embedding = await self._start_server(spec, "embedding")
        except Exception as exc:
            self.embedding_error = f"Embedding non disponibile: {exc}"
            self.embedding = None

    async def _start_chat_unlocked(self, model_id: Optional[str] = None) -> None:
        chat_models = self.installed_chat()
        if not chat_models:
            raise EngineError("Nessun modello di chat installato. Scarica un modello per iniziare.")
        requested = find_model(model_id) if model_id else None
        if requested and requested.kind != "chat":
            requested = None
        if not requested or not requested.installed():
            preferred = recommended_model()
            requested = next((item for item in chat_models if item.id == preferred.id), chat_models[0])
        self.starting = True
        self.last_error = None
        try:
            await self._stop_server("chat")
            self.chat = await self._start_server(requested, "chat")
            self.started_at = time.time()
            await self._start_embedding_unlocked()
        except Exception as exc:
            self.last_error = str(exc)
            self.chat = None
            raise
        finally:
            self.starting = False

    async def ensure_chat(self, model_id: Optional[str] = None) -> RunningServer:
        async with self._lock:
            requested = find_model(model_id) if model_id else None
            if self._running(self.chat):
                if not requested or self.chat.model_id == requested.id:
                    await self._start_embedding_unlocked()
                    return self.chat
            await self._start_chat_unlocked(model_id)
            if not self.chat:
                raise EngineError(self.last_error or "Motore locale non disponibile.")
            return self.chat

    async def start(self, model_id: Optional[str] = None) -> dict:
        async with self._lock:
            await self._start_chat_unlocked(model_id)
        return self.status()

    async def stop(self) -> dict:
        async with self._lock:
            await self._stop_server("chat")
            await self._stop_server("embedding")
            self.last_error = None
            self.embedding_error = None
        return self.status()

    async def ensure_embedding(self) -> RunningServer:
        async with self._lock:
            if self._running(self.embedding):
                return self.embedding
            if not self.installed_embedding():
                raise EngineError("Modello di embedding non installato. Scarica Nomic Embed v1.5.")
            await self._start_embedding_unlocked()
            if not self._running(self.embedding):
                raise EngineError(self.embedding_error or "Embedding non disponibile.")
            return self.embedding

    def _openai_body(self, payload: dict, stream: bool) -> dict:
        messages = []
        for message in payload.get("messages") or []:
            role = message.get("role") or "user"
            content = message.get("content") or ""
            messages.append({"role": role, "content": content})
        options = payload.get("options") or {}
        body = {
            "model": self.chat.model_id if self.chat else "luna",
            "messages": messages,
            "stream": stream,
        }
        temperature = options.get("temperature")
        if temperature is not None:
            body["temperature"] = temperature
        top_p = options.get("top_p")
        if top_p is not None:
            body["top_p"] = top_p
        num_predict = options.get("num_predict")
        if isinstance(num_predict, int) and num_predict > 0:
            body["max_tokens"] = num_predict
        if payload.get("format") == "json":
            body["response_format"] = {"type": "json_object"}
        if payload.get("tools"):
            body["tools"] = payload["tools"]
            body["tool_choice"] = "auto"
        model_id = str(payload.get("model") or "")
        if "qwen3" in model_id.lower() or "qwen3" in str(getattr(self.chat, "model_id", "")):
            body["chat_template_kwargs"] = {"enable_thinking": bool(payload.get("think", False))}
        return body

    @staticmethod
    def _ollama_tool_calls(calls: list[dict]) -> list[dict]:
        result = []
        for call in calls:
            function = call.get("function") or {}
            name = function.get("name")
            if not name:
                continue
            result.append(
                {
                    "function": {
                        "name": name,
                        "arguments": function.get("arguments") or "{}",
                    }
                }
            )
        return result

    async def chat_stream(self, payload: dict) -> AsyncIterator[bytes]:
        server = self.chat
        if not self._running(server):
            yield (json.dumps({"error": "Motore locale non avviato."}) + "\n").encode()
            return
        body = self._openai_body(payload, True)
        url = f"http://127.0.0.1:{server.port}/v1/chat/completions"
        usage: dict = {}
        timings: dict = {}
        tools: dict[int, dict] = {}
        try:
            async with httpx.AsyncClient(timeout=httpx.Timeout(connect=10.0, read=None, write=60.0, pool=10.0)) as client:
                async with client.stream("POST", url, json=body) as response:
                    if response.status_code >= 400:
                        detail = (await response.aread()).decode("utf-8", errors="replace")
                        yield (
                            json.dumps(
                                {"error": f"llama.cpp ha risposto {response.status_code}: {detail[:400]}"}
                            )
                            + "\n"
                        ).encode()
                        return
                    async for line in response.aiter_lines():
                        if not line or not line.startswith("data:"):
                            continue
                        data = line[5:].strip()
                        if data == "[DONE]":
                            break
                        try:
                            chunk = json.loads(data)
                        except ValueError:
                            continue
                        if chunk.get("usage"):
                            usage = chunk["usage"]
                        if chunk.get("timings"):
                            timings = chunk["timings"]
                        choices = chunk.get("choices") or []
                        if not choices:
                            continue
                        delta = choices[0].get("delta") or {}
                        reasoning = delta.get("reasoning_content") or delta.get("reasoning")
                        if reasoning:
                            yield (
                                json.dumps(
                                    {
                                        "model": server.model_id,
                                        "message": {"role": "assistant", "content": "", "thinking": reasoning},
                                        "done": False,
                                    }
                                )
                                + "\n"
                            ).encode()
                        content = delta.get("content")
                        if content:
                            yield (
                                json.dumps(
                                    {
                                        "model": server.model_id,
                                        "message": {"role": "assistant", "content": content},
                                        "done": False,
                                    }
                                )
                                + "\n"
                            ).encode()
                        for index, call in enumerate(delta.get("tool_calls") or []):
                            slot = tools.setdefault(index, {"id": "", "function": {"name": "", "arguments": ""}})
                            if call.get("id"):
                                slot["id"] = call["id"]
                            function = call.get("function") or {}
                            if function.get("name"):
                                slot["function"]["name"] += function["name"]
                            if function.get("arguments"):
                                slot["function"]["arguments"] += function["arguments"]
        except httpx.HTTPError as exc:
            yield (json.dumps({"error": f"Errore di comunicazione con llama.cpp: {exc}"}) + "\n").encode()
            return
        except asyncio.CancelledError:
            raise

        prompt_tokens = usage.get("prompt_tokens") or timings.get("prompt_n") or 0
        completion_tokens = usage.get("completion_tokens") or timings.get("predicted_n") or 0
        prompt_ms = timings.get("prompt_ms") or 0
        predicted_ms = timings.get("predicted_ms") or 0
        final = {
            "model": server.model_id,
            "created_at": int(time.time()),
            "message": {"role": "assistant", "content": ""},
            "done": True,
            "done_reason": "stop",
            "eval_count": completion_tokens,
            "eval_duration": int(predicted_ms * 1_000_000),
            "prompt_eval_count": prompt_tokens,
            "prompt_eval_duration": int(prompt_ms * 1_000_000),
            "total_duration": int((prompt_ms + predicted_ms) * 1_000_000),
        }
        calls = self._ollama_tool_calls(list(tools.values()))
        if calls:
            final["message"]["tool_calls"] = calls
        yield (json.dumps(final) + "\n").encode()

    async def complete(self, payload: dict) -> dict:
        server = self.chat
        if not self._running(server):
            raise EngineError("Motore locale non avviato.")
        body = self._openai_body(payload, False)
        url = f"http://127.0.0.1:{server.port}/v1/chat/completions"
        try:
            async with httpx.AsyncClient(timeout=httpx.Timeout(connect=10.0, read=None, write=60.0, pool=10.0)) as client:
                response = await client.post(url, json=body)
        except httpx.HTTPError as exc:
            raise EngineError(f"Errore di comunicazione con llama.cpp: {exc}") from exc
        if response.status_code >= 400:
            raise EngineError(f"llama.cpp ha risposto {response.status_code}: {response.text[:400]}")
        data = response.json()
        usage = data.get("usage") or {}
        timings = data.get("timings") or {}
        choices = data.get("choices") or []
        message = (choices[0].get("message") if choices else {}) or {}
        prompt_ms = timings.get("prompt_ms") or 0
        predicted_ms = timings.get("predicted_ms") or 0
        return {
            "model": server.model_id,
            "created_at": int(time.time()),
            "message": {
                "role": "assistant",
                "content": message.get("content") or "",
                "tool_calls": self._ollama_tool_calls(message.get("tool_calls") or []),
            },
            "done": True,
            "done_reason": "stop",
            "eval_count": usage.get("completion_tokens") or timings.get("predicted_n") or 0,
            "eval_duration": int(predicted_ms * 1_000_000),
            "prompt_eval_count": usage.get("prompt_tokens") or timings.get("prompt_n") or 0,
            "prompt_eval_duration": int(prompt_ms * 1_000_000),
            "total_duration": int((prompt_ms + predicted_ms) * 1_000_000),
        }

    async def embed(self, payload: dict) -> dict:
        server = await self.ensure_embedding()
        texts = payload.get("input") or []
        if isinstance(texts, str):
            texts = [texts]
        texts = [str(item) for item in texts]
        if not texts:
            return {"embeddings": []}
        url = f"http://127.0.0.1:{server.port}/v1/embeddings"
        try:
            async with httpx.AsyncClient(timeout=httpx.Timeout(connect=10.0, read=60.0, write=30.0, pool=10.0)) as client:
                response = await client.post(url, json={"model": server.model_id, "input": texts})
        except httpx.HTTPError as exc:
            raise EngineError(f"Errore di comunicazione con llama.cpp: {exc}") from exc
        if response.status_code >= 400:
            raise EngineError(f"Embedding non disponibile ({response.status_code}).")
        data = response.json()
        vectors = [item.get("embedding") or [] for item in data.get("data") or []]
        return {"embeddings": vectors}

    async def shutdown(self) -> None:
        for task in list(self._tasks.values()):
            task.cancel()
        if self._tasks:
            await asyncio.gather(*self._tasks.values(), return_exceptions=True)
        self._tasks.clear()
        await self.stop()
