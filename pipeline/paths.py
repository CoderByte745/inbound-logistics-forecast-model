from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
WORKBOOK = ROOT / "Copy of Sea Forecast Accuracy_2025_HKUST_Processed_2.0.xlsx"
DATA = ROOT / "data"
PROCESSED = DATA / "processed"
RUNS = ROOT / "runs"
MODELS = ROOT / "models"
DB_PATH = DATA / "indent.db"


def run_dir(run_id: str) -> Path:
    return RUNS / run_id


def ensure_dirs() -> None:
    for path in (DATA, PROCESSED, RUNS, MODELS):
        path.mkdir(parents=True, exist_ok=True)
