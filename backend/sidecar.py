from __future__ import annotations

import os
import sys
from pathlib import Path

import uvicorn

from backend.main import app


def main() -> None:
    host = os.environ.get("LUNA_HOST", "127.0.0.1")
    port = int(os.environ.get("LUNA_PORT", "8000"))
    log_file = os.environ.get("LUNA_BACKEND_LOG")
    if log_file:
        target = Path(log_file)
        target.parent.mkdir(parents=True, exist_ok=True)
        handle = target.open("a", buffering=1, encoding="utf-8")
        sys.stdout = handle
        sys.stderr = handle
    print(f"[luna] backend su http://{host}:{port}", flush=True)
    uvicorn.run(app, host=host, port=port, log_level="info", access_log=False)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        sys.exit(0)
