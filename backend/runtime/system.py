from __future__ import annotations

import ctypes
import os
import platform
import sys

from .catalog import CATALOG_BY_ID, ModelSpec
from .paths import data_dir


def total_ram_bytes() -> int:
    if sys.platform == "darwin" or os.name == "posix":
        try:
            return os.sysconf("SC_PHYS_PAGES") * os.sysconf("SC_PAGE_SIZE")
        except (ValueError, OSError):
            return 0
    if os.name == "nt":
        class MemoryStatus(ctypes.Structure):
            _fields_ = [
                ("dwLength", ctypes.c_ulong),
                ("dwMemoryLoad", ctypes.c_ulong),
                ("ullTotalPhys", ctypes.c_ulonglong),
                ("ullAvailPhys", ctypes.c_ulonglong),
                ("ullTotalPageFile", ctypes.c_ulonglong),
                ("ullAvailPageFile", ctypes.c_ulonglong),
                ("ullTotalVirtual", ctypes.c_ulonglong),
                ("ullAvailVirtual", ctypes.c_ulonglong),
                ("ullAvailExtendedVirtual", ctypes.c_ulonglong),
            ]

        status = MemoryStatus()
        status.dwLength = ctypes.sizeof(MemoryStatus)
        try:
            ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(status))
            return int(status.ullTotalPhys)
        except (AttributeError, OSError):
            return 0
    return 0


def total_ram_gb() -> float:
    return round(total_ram_bytes() / (1024 ** 3), 1)


def architecture() -> str:
    machine = platform.machine().lower()
    if machine in {"arm64", "aarch64"}:
        return "arm64"
    if machine in {"x86_64", "amd64"}:
        return "x64"
    return machine or "unknown"


def recommended_model() -> ModelSpec:
    ram = total_ram_gb()
    return CATALOG_BY_ID["qwen3-8b" if ram >= 15.5 else "qwen3-4b"]


def recommended_context(spec: ModelSpec) -> int:
    ram = total_ram_gb()
    if ram >= 24:
        return min(spec.context, 32768)
    if ram >= 15.5:
        return min(spec.context, 16384)
    return min(spec.context, 8192)


def system_info() -> dict:
    recommended = recommended_model()
    return {
        "platform": sys.platform,
        "architecture": architecture(),
        "ram_gb": total_ram_gb(),
        "recommended_model": recommended.id,
        "recommended_context": recommended_context(recommended),
        "data_dir": str(data_dir()),
    }
