"""Settings from the environment or .env. The API key is never shown in a repr."""
import os
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[2]
PLAYBOOK_PATH = ROOT / "backend" / "data" / "playbook.json"


@dataclass(frozen=True)
class Settings:
    primary_model: str
    second_model: str
    timeout_seconds: float
    api_key: str = field(repr=False)


def load_settings() -> Settings:
    load_dotenv(ROOT / ".env")

    def need(name: str) -> str:
        value = os.environ.get(name, "").strip()
        if not value:
            raise RuntimeError(f"{name} is not set. Add it to .env.")
        return value

    return Settings(
        primary_model=need("PRIMARY_MODEL"),
        second_model=need("SECOND_MODEL"),
        timeout_seconds=float(os.environ.get("LLM_TIMEOUT_SECONDS") or 30),
        api_key=need("GROQ_API_KEY"),
    )
