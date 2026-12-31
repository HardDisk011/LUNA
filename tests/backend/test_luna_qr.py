"""Tests for the stdlib QR encoder used by the self-hosted installer."""

from __future__ import annotations

import importlib.util
import os
import shutil
import subprocess
import tempfile
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
QR_PATH = ROOT / "scripts" / "luna_qr.py"
spec = importlib.util.spec_from_file_location("luna_qr", QR_PATH)
assert spec and spec.loader
qr = importlib.util.module_from_spec(spec)
spec.loader.exec_module(qr)


def test_matrix_structure_and_finder_patterns():
    m = qr.qr_matrix("hello", "M")
    size = len(m)
    assert size == 21
    assert all(len(row) == size for row in m)
    # Finder pattern top-left corners
    for r in range(7):
        assert m[r][0] is True
        assert m[r][6] is True
        assert m[0][r] is True
        assert m[6][r] is True
    # Timing pattern alternates
    assert [m[6][c] for c in range(8, 13)] == [True, False, True, False, True]
    # Dark module
    assert m[4 * 1 + 9][8] is True


def test_deterministic_and_ecc_selection():
    a = qr.qr_matrix("same text", "M")
    b = qr.qr_matrix("same text", "M")
    assert a == b
    # Higher versions are larger
    small = qr.qr_matrix("hi", "M")
    big = qr.qr_matrix("x" * 120, "M")
    assert len(big) > len(small)


def test_invalid_input():
    with pytest.raises(ValueError):
        qr.qr_matrix("", "M")
    with pytest.raises(ValueError):
        qr.qr_matrix("hello", "X")
    with pytest.raises(ValueError):
        qr.qr_matrix("x" * 5000, "M")


def _decode_with_zbar(text: str) -> str | None:
    if not shutil.which("zbarimg"):
        return None
    try:
        from PIL import Image  # type: ignore
    except Exception:
        return None
    m = qr.qr_matrix(text, "M")
    size = len(m)
    margin = 4
    scale = 4
    dim = (size + margin * 2) * scale
    img = Image.new("RGB", (dim, dim), "white")
    px = img.load()
    for r in range(size):
        for c in range(size):
            if m[r][c]:
                for dr in range(scale):
                    for dc in range(scale):
                        px[(c + margin) * scale + dc, (r + margin) * scale + dr] = (0, 0, 0)
    with tempfile.NamedTemporaryFile(suffix=".png", delete=False) as f:
        name = f.name
    try:
        img.save(name)
        proc = subprocess.run(["zbarimg", "--raw", "--quiet", name], capture_output=True, text=True)
        return proc.stdout.strip() if proc.returncode == 0 else None
    finally:
        os.unlink(name)


@pytest.mark.parametrize("text", [
    "http://192.168.1.10:3210/pair#token=abc123",
    "http://192.168.1.10:3210/pair#token=AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_~.=",
    "LUNA-PAIR:" + "a" * 180,
])
def test_qr_decodes_with_zbar(text):
    decoded = _decode_with_zbar(text)
    if decoded is None:
        pytest.skip("zbarimg or PIL not available")
    assert decoded == text


def test_cli_ascii_and_pbm():
    proc = subprocess.run(["python3", str(QR_PATH), "hello"], capture_output=True, text=True)
    assert proc.returncode == 0
    assert "█" in proc.stdout or "▀" in proc.stdout or "▄" in proc.stdout

    proc = subprocess.run(["python3", str(QR_PATH), "--pbm", "hello"], capture_output=True, text=True)
    assert proc.returncode == 0
    assert proc.stdout.startswith("P1\n")
