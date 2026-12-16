from __future__ import annotations

import os
import sys
from pathlib import Path

APP_NAME = "Luna"


def _default_data_dir() -> Path:
    if sys.platform == "darwin":
        return Path.home() / "Library" / "Application Support" / APP_NAME
    if os.name == "nt":
        base = os.environ.get("APPDATA") or str(Path.home() / "AppData" / "Roaming")
        return Path(base) / APP_NAME
    return Path(os.environ.get("XDG_DATA_HOME") or Path.home() / ".local" / "share") / "luna"


def data_dir() -> Path:
    custom = os.environ.get("LUNA_DATA_DIR")
    base = Path(custom).expanduser() if custom else _default_data_dir()
    base.mkdir(parents=True, exist_ok=True)
    return base.resolve()


def _subdir(env_name: str, name: str) -> Path:
    custom = os.environ.get(env_name)
    path = Path(custom).expanduser() if custom else data_dir() / name
    path.mkdir(parents=True, exist_ok=True)
    return path.resolve()


def models_dir() -> Path:
    return _subdir("LUNA_MODELS_DIR", "models")


def runtime_dir() -> Path:
    return _subdir("LUNA_RUNTIME_DIR", "runtime")


def logs_dir() -> Path:
    return _subdir("LUNA_LOGS_DIR", "logs")


def downloads_dir() -> Path:
    return _subdir("LUNA_DOWNLOADS_DIR", "downloads")
