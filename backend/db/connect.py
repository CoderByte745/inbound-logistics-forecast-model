import sqlite3
from pathlib import Path

from pipeline.paths import DB_PATH, DATA

SCHEMA = Path(__file__).with_name("schema.sql")


def connect() -> sqlite3.Connection:
    DATA.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.executescript(SCHEMA.read_text(encoding="utf-8"))
    return conn
