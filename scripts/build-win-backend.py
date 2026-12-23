from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import tarfile
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PY_VERSION = os.environ.get("LUNA_WIN_PYTHON_VERSION", "3.12")
PY_TAG = os.environ.get("LUNA_WIN_PYTHON_TAG", "20261215")
PY_ABI = f"cp{PY_VERSION.replace('.', '')}"
CACHE = ROOT / "build" / "win-runtime"
TARGET = ROOT / "dist" / "backend-win"


def resolve_python_asset() -> tuple[str, str]:
    api = f"https://api.github.com/repos/astral-sh/python-build-standalone/releases/tags/{PY_TAG}"
    request = urllib.request.Request(
        api,
        headers={
            "Accept": "application/vnd.github+json",
            "User-Agent": "LUNA-build",
        },
    )
    with urllib.request.urlopen(request) as response:
        release = json.load(response)
    prefix = f"cpython-{PY_VERSION}."
    suffix = f"+{PY_TAG}-x86_64-pc-windows-msvc-install_only_stripped.tar.gz"
    for asset in release.get("assets", []):
        name = str(asset.get("name") or "")
        if name.startswith(prefix) and name.endswith(suffix):
            return name, str(asset["browser_download_url"])
    raise RuntimeError(f"Runtime Python Windows non trovato per {PY_VERSION} ({PY_TAG})")


def download_python(name: str, url: str) -> Path:
    CACHE.mkdir(parents=True, exist_ok=True)
    archive = CACHE / name
    if not archive.is_file():
        print(f"Download Python Windows: {name}")
        urllib.request.urlretrieve(url, archive)
    return archive


def extract_python(archive: Path) -> None:
    if TARGET.exists():
        shutil.rmtree(TARGET)
    TARGET.mkdir(parents=True)
    with tarfile.open(archive, "r:gz") as bundle:
        for member in bundle.getmembers():
            target = (TARGET / member.name).resolve()
            if target != TARGET and TARGET not in target.parents:
                raise RuntimeError("Archivio Python non sicuro.")
        bundle.extractall(TARGET)


def install_dependencies() -> None:
    wheels = CACHE / "wheels"
    if wheels.exists():
        shutil.rmtree(wheels)
    wheels.mkdir(parents=True)
    subprocess.run(
        [
            sys.executable,
            "-m",
            "pip",
            "download",
            "--only-binary=:all:",
            "--platform",
            "win_amd64",
            "--python-version",
            PY_VERSION,
            "--implementation",
            "cp",
            "--abi",
            PY_ABI,
            "-r",
            str(ROOT / "backend" / "requirements.txt"),
            "-d",
            str(wheels),
        ],
        cwd=ROOT,
        check=True,
    )
    site = TARGET / "site-packages"
    site.mkdir(parents=True, exist_ok=True)
    for wheel in sorted(wheels.glob("*.whl")):
        with zipfile.ZipFile(wheel) as bundle:
            for member in bundle.infolist():
                target = (site / member.filename).resolve()
                if target != site and site not in target.parents:
                    raise RuntimeError(f"Wheel non sicura: {wheel.name}")
            bundle.extractall(site)


def copy_backend() -> None:
    destination = TARGET / "backend"
    if destination.exists():
        shutil.rmtree(destination)
    shutil.copytree(
        ROOT / "backend",
        destination,
        ignore=shutil.ignore_patterns("__pycache__", "*.py[cod]", "requirements-dev.txt"),
    )
    (TARGET / "runtime.json").write_text(
        json.dumps(
            {
                "platform": "win-x64",
                "python": PY_VERSION,
                "python_build": PY_TAG,
            },
            indent=2,
        ) + "\n",
        encoding="utf-8",
    )


def main() -> None:
    name, url = resolve_python_asset()
    archive = download_python(name, url)
    extract_python(archive)
    install_dependencies()
    copy_backend()
    print(f"Backend Windows pronto in {TARGET.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
