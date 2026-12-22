import json
from decimal import Decimal, ROUND_HALF_UP
from functools import lru_cache
from typing import Annotated, Any, Optional

from pydantic import field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

TWO_PLACES = Decimal("0.01")


def to_decimal(value: Decimal | int | float | str | None) -> Decimal:
    if value is None:
        return Decimal("0.00")
    if isinstance(value, Decimal):
        return value
    return Decimal(str(value))


def round_money(value: Decimal | int | float | str | None) -> Decimal:
    return to_decimal(value).quantize(TWO_PLACES, rounding=ROUND_HALF_UP)


def calc_margin_pct(net_profit: Decimal, revenue: Decimal) -> Decimal:
    if revenue <= Decimal("0"):
        return Decimal("0.00")
    return ((net_profit / revenue) * Decimal("100")).quantize(
        TWO_PLACES, rounding=ROUND_HALF_UP
    )


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "EXPIM Management Analytics API"
    app_version: str = "1.0.0"
    database_url: str = "sqlite:///./expim_local.db"
    auto_create_tables: bool = True
    auto_seed: bool = True
    cors_origins: Annotated[list[str], NoDecode] = [
        "http://localhost:8080",
        "http://localhost:5173",
    ]
    llm_api_key: Optional[str] = None
    openai_api_key: Optional[str] = None

    @field_validator("cors_origins", mode="before")
    @classmethod
    def _parse_cors_origins(cls, value: Any) -> list[str]:
        if isinstance(value, list):
            return [str(item).strip() for item in value if str(item).strip()]
        if isinstance(value, str):
            raw = value.strip()
            if not raw:
                return []
            if raw.startswith("["):
                parsed = json.loads(raw)
                if isinstance(parsed, list):
                    return [str(item).strip() for item in parsed if str(item).strip()]
            return [part.strip() for part in raw.split(",") if part.strip()]
        return ["http://localhost:8080", "http://localhost:5173"]

    @field_validator("database_url", mode="before")
    @classmethod
    def _normalize_postgres_driver(cls, value: str) -> str:
        if isinstance(value, str):
            if value.startswith("postgres://"):
                return "postgresql+psycopg://" + value[len("postgres://") :]
            if value.startswith("postgresql://"):
                return "postgresql+psycopg://" + value[len("postgresql://") :]
        return value

    @property
    def has_llm_key(self) -> bool:
        return bool(self.llm_api_key or self.openai_api_key)


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
