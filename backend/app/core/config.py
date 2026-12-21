"""Application settings loaded from environment variables with fail-fast validation."""

from decimal import Decimal
from functools import lru_cache

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    app_env: str = Field(default="development")
    log_level: str = Field(default="INFO")

    # Required secrets and database URLs — missing values raise ValidationError at startup.
    database_url: str
    migration_database_url: str | None = Field(default=None)
    app_db_role: str = Field(default="ledger_app")

    db_pool_size: int = Field(default=15, ge=1, le=100)
    db_max_overflow: int = Field(default=5, ge=0, le=100)
    db_pool_timeout: int = Field(default=30, ge=1, le=120)

    jwt_secret_key: str
    jwt_algorithm: str = Field(default="HS256")
    jwt_expire_minutes: int = Field(default=30, ge=5, le=1440)

    frontend_origin: str = Field(default="http://localhost:5173")

    # Per-currency limits stored strictly as Decimal (never float).
    currency_limit_inr: Decimal = Field(default=Decimal("100000.00"))
    currency_limit_usd: Decimal = Field(default=Decimal("10000.00"))
    currency_limit_eur: Decimal = Field(default=Decimal("10000.00"))
    currency_limit_gbp: Decimal = Field(default=Decimal("10000.00"))

    # Anomaly detection thresholds
    anomaly_duplicate_burst_threshold: int = Field(default=5, ge=1)
    anomaly_duplicate_burst_window_seconds: int = Field(default=300, ge=1)
    anomaly_excessive_failures_threshold: int = Field(default=5, ge=1)
    anomaly_excessive_failures_window_seconds: int = Field(default=600, ge=1)
    anomaly_large_amount_ratio: Decimal = Field(default=Decimal("0.80"))
    anomaly_high_frequency_threshold: int = Field(default=20, ge=1)
    anomaly_high_frequency_window_seconds: int = Field(default=60, ge=1)

    # Login rate limiting
    login_rate_limit_max_attempts: int = Field(default=10, ge=1)
    login_rate_limit_window_seconds: int = Field(default=300, ge=1)

    @field_validator("database_url")
    @classmethod
    def validate_postgres_url(cls, value: str) -> str:
        if not value or not value.startswith(("postgresql://", "postgresql+psycopg://")):
            raise ValueError("DATABASE_URL must be a PostgreSQL connection URL (SQLite is forbidden).")
        return value

    @field_validator("jwt_secret_key")
    @classmethod
    def validate_jwt_secret(cls, value: str) -> str:
        stripped = value.strip() if value else ""
        if len(stripped) < 32:
            raise ValueError("JWT_SECRET_KEY must be set and at least 32 characters long.")
        return stripped

    @field_validator("jwt_algorithm")
    @classmethod
    def validate_jwt_algorithm(cls, value: str) -> str:
        allowed = {"HS256", "HS384", "HS512"}
        if value not in allowed:
            raise ValueError(f"JWT_ALGORITHM must be one of {sorted(allowed)}.")
        return value

    @field_validator("anomaly_large_amount_ratio")
    @classmethod
    def validate_ratio(cls, value: Decimal) -> Decimal:
        if value <= Decimal("0") or value > Decimal("1"):
            raise ValueError("ANOMALY_LARGE_AMOUNT_RATIO must be in (0, 1].")
        return value

    @property
    def currency_limits(self) -> dict[str, Decimal]:
        return {
            "INR": self.currency_limit_inr,
            "USD": self.currency_limit_usd,
            "EUR": self.currency_limit_eur,
            "GBP": self.currency_limit_gbp,
        }


@lru_cache
def get_settings() -> Settings:
    return Settings()
