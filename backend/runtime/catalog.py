from __future__ import annotations

from dataclasses import dataclass
from typing import Optional

from .paths import models_dir


@dataclass(frozen=True)
class ModelSpec:
    id: str
    name: str
    repo: str
    filename: str
    size: int
    sha256: str
    ram_gb: int
    context: int
    kind: str
    description: str

    @property
    def url(self) -> str:
        return f"https://huggingface.co/{self.repo}/resolve/main/{self.filename}?download=true"

    @property
    def path(self):
        return models_dir() / self.filename

    def installed(self) -> bool:
        target = self.path
        try:
            return target.is_file() and target.stat().st_size >= self.size
        except OSError:
            return False

    def to_dict(self) -> dict:
        target = self.path
        return {
            "id": self.id,
            "name": self.name,
            "repo": self.repo,
            "filename": self.filename,
            "size": self.size,
            "sha256": self.sha256,
            "ram_gb": self.ram_gb,
            "context": self.context,
            "kind": self.kind,
            "description": self.description,
            "installed": self.installed(),
            "path": str(target) if self.installed() else None,
        }


CATALOG = [
    ModelSpec(
        id="qwen3-4b",
        name="Qwen3 4B",
        repo="Qwen/Qwen3-4B-GGUF",
        filename="Qwen3-4B-Q4_K_M.gguf",
        size=2497280256,
        sha256="7485fe6f11af29433bc51cab58009521f205840f5b4ae3a32fa7f92e8534fdf5",
        ram_gb=8,
        context=32768,
        kind="chat",
        description="Veloce e preciso. Consigliato su Mac con 8 GB di RAM.",
    ),
    ModelSpec(
        id="qwen3-8b",
        name="Qwen3 8B",
        repo="Qwen/Qwen3-8B-GGUF",
        filename="Qwen3-8B-Q4_K_M.gguf",
        size=5027783488,
        sha256="d98cdcbd03e17ce47681435b5150e34c1417f50b5c0019dd560e4882c5745785",
        ram_gb=16,
        context=32768,
        kind="chat",
        description="Ragionamento più profondo. Consigliato con 16 GB di RAM o più.",
    ),
    ModelSpec(
        id="nomic-embed",
        name="Nomic Embed v1.5",
        repo="nomic-ai/nomic-embed-text-v1.5-GGUF",
        filename="nomic-embed-text-v1.5.f16.gguf",
        size=274290560,
        sha256="f7af6f66802f4df86eda10fe9bbcfc75c39562bed48ef6ace719a251cf1c2fdb",
        ram_gb=1,
        context=2048,
        kind="embedding",
        description="Indice semantico locale per PDF, appunti e ricerca.",
    ),
]

CATALOG_BY_ID = {item.id: item for item in CATALOG}
CHAT_MODELS = [item for item in CATALOG if item.kind == "chat"]
EMBED_MODELS = [item for item in CATALOG if item.kind == "embedding"]


def find_model(model_id: str) -> Optional[ModelSpec]:
    if model_id in CATALOG_BY_ID:
        return CATALOG_BY_ID[model_id]
    lowered = model_id.lower()
    for item in CATALOG:
        if item.filename.lower() == lowered or item.name.lower() == lowered:
            return item
    return None


def installed_models() -> list[ModelSpec]:
    return [item for item in CATALOG if item.installed()]
