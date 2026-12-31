from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
WORKBOOK = ROOT / "data.xlsx"
DATA = ROOT / "data"
PROCESSED = DATA / "processed"
RUNS = ROOT / "runs"
MODELS = ROOT / "models"
DB_PATH = DATA / "indent.db"
FRONTEND = ROOT / "frontend"


def run_dir(run_id: str) -> Path:
    return RUNS / run_id


def ensure_dirs() -> None:
    for path in (DATA, PROCESSED, RUNS, MODELS):
        path.mkdir(parents=True, exist_ok=True)
