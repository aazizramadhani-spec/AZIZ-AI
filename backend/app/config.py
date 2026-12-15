import re
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from pydantic import AliasChoices, Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_env: str = "development"
    database_url: str
    frontend_origins: str = "http://localhost:3000,http://localhost:5173"
    allowed_origins_extra: str = Field(default="", validation_alias=AliasChoices("ALLOWED_ORIGINS", "ALLOWED_ORIGINS_EXTRA"))
    session_cookie_name: str = "aziz_session"
    session_ttl_hours: int = 168
    bootstrap_owner_email: str | None = None
    bootstrap_owner_password: str | None = None
    google_client_id: str | None = None
    google_client_secret: str | None = None
    google_redirect_uri: str = "http://localhost:8000/api/auth/google/callback"
    frontend_url: str = "http://localhost:3000"
    google_default_quota: int = 10000
    ollama_base_url: str = "http://localhost:11434"
    ollama_model: str = ""
    ollama_timeout_seconds: int = 90
    ollama_vision_model: str | None = None
    attachment_max_bytes: int = 10_485_760
    attachment_max_chars: int = 50_000
    searxng_url: str = "http://127.0.0.1:8080"
    searxng_timeout_seconds: int = 10
    searxng_max_results: int = 5
    page_fetch_timeout_seconds: int = 8
    page_fetch_max_bytes: int = 1_000_000
    page_fetch_max_chars: int = 6_000

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    @field_validator("database_url", mode="before")
    @classmethod
    def normalize_database_url(cls, value: str) -> str:
        if value.startswith("postgres://"):
            value = "postgresql+psycopg://" + value.removeprefix("postgres://")
        elif value.startswith("postgresql://"):
            value = "postgresql+psycopg://" + value.removeprefix("postgresql://")
        parsed = urlsplit(value)
        # Cloud Neon URLs require TLS; localhost/OrbStack URLs are left unchanged.
        if parsed.hostname and parsed.hostname.endswith(".neon.tech"):
            query = parse_qsl(parsed.query, keep_blank_values=True)
            if not any(key.lower() == "sslmode" for key, _ in query):
                query.append(("sslmode", "require"))
                value = urlunsplit(parsed._replace(query=urlencode(query)))
        return value

    @property
    def allowed_origins(self) -> list[str]:
        values = [self.frontend_origins, self.frontend_url, self.allowed_origins_extra]
        return list(dict.fromkeys(
            origin.strip().rstrip("/")
            for value in values for origin in value.split(",") if origin.strip()
        ))

    @property
    def https_context(self) -> bool:
        urls = [self.frontend_url, self.google_redirect_uri, self.frontend_origins, self.allowed_origins_extra]
        return any(url.strip().lower().startswith("https://") for value in urls for url in value.split(","))

    @property
    def cookie_secure(self) -> bool:
        return self.production or self.https_context

    @property
    def cookie_samesite(self) -> str:
        return "none" if self.https_context or self.production else "lax"

    def is_allowed_origin(self, origin: str) -> bool:
        normalized = origin.strip().rstrip("/")
        return normalized in self.allowed_origins or bool(
            re.fullmatch(r"https://(?:[a-z0-9-]+\.)*vercel\.app", normalized, re.IGNORECASE)
        )

    @property
    def production(self) -> bool:
        return self.app_env.lower() == "production"


settings = Settings()
