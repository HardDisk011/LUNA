"""Smoke checks for the LUNA self-hosted Linux installer."""

from __future__ import annotations

import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
INSTALLER = ROOT / "scripts" / "install-selfhosted-server.sh"


def run_installer(*args: str, stdin: str | None = None):
    return subprocess.run(
        ["bash", "-s", "--", *args],
        input=stdin,
        text=True,
        capture_output=True,
        check=False,
    )


def test_installer_syntax():
    result = subprocess.run(["bash", "-n", str(INSTALLER)], text=True, capture_output=True)
    assert result.returncode == 0, result.stderr


def test_installer_help_lists_selfhosted_options():
    script = INSTALLER.read_text()
    result = run_installer("--help", stdin=script)
    assert result.returncode == 0, result.stderr
    for option in ("--port", "--token", "--ollama-host", "--gateway-url", "--uninstall"):
        assert option in result.stdout


def test_installer_reports_unknown_option_before_root_check():
    script = INSTALLER.read_text()
    result = run_installer("--unknown-option", stdin=script)
    assert result.returncode != 0
    assert "Opzione sconosciuta" in result.stderr
