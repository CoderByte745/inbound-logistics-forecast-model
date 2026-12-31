from pathlib import Path

ROOT = Path(__file__).resolve().parent


def load_text(kind: str, name: str) -> str:
    path = ROOT / kind / f"{name}.md"
    return path.read_text(encoding="utf-8").strip()
