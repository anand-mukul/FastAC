"""
FastAC — Core Configuration Management
Loads configuration from environment variables and .env file using Pydantic Settings.
"""

import os
import urllib.parse
from typing import List, Optional
from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


def _resolve_env_files() -> tuple[str, ...]:
    env = (os.getenv("ENVIRONMENT") or os.getenv("APP_ENV") or "development").strip().lower()
    if env == "production":
        return (".env.production", "backend/.env.production")
    if env == "test":
        return ()
    return (".env.development", "backend/.env.development")


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=_resolve_env_files(),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # Service Info
    SERVICE_NAME: str = "FastAC Backend"
    SERVICE_VERSION: str = "1.0.0"
    ENVIRONMENT: str = Field(default="development", description="Runtime environment (development, test, production)")
    LOG_LEVEL: str = Field(default="INFO", description="Logging level")
    LOG_FORMAT: str = Field(default="auto", description="Logging format: 'auto' (json in production, console in dev), 'console', or 'json'")

    # Server Bindings
    BACKEND_HOST: str = Field(default="127.0.0.1", description="Server bind host")
    BACKEND_PORT: int = Field(default=8000, description="Server bind port")
    BACKEND_URL: str = Field(
        default="http://localhost:8000",
        description="Backend API base URL",
    )

    # Security & CORS
    ALLOWED_ORIGINS: str = Field(
        default="http://localhost:3000,http://127.0.0.1:3000,http://localhost:5173,http://127.0.0.1:5173,https://fastac.vercel.app,https://fastac.onrender.com",
        description="Comma-separated allowed CORS origins",
    )
    ALLOWED_EXTENSION_IDS: Optional[str] = Field(
        default=None,
        description="Optional comma-separated Chrome Extension IDs to pin CORS in production",
    )
    FRONTEND_URL: str = Field(
        default="http://localhost:3000",
        description="Frontend Next.js application URL",
    )
    MAX_REQUEST_SIZE_BYTES: int = Field(
        default=1_048_576, description="Max allowed request payload size in bytes (1MB default)"
    )
    RATE_LIMIT_PER_MINUTE: int = Field(default=60, description="Maximum requests per client per minute")
    TRUSTED_PROXY_IPS: str = Field(
        default="127.0.0.1/32,::1/128",
        description="Comma-separated trusted proxy IPs/CIDRs permitted to supply X-Forwarded-For headers",
    )
    INTERNAL_PROXY_SECRET: Optional[str] = Field(
        default=None,
        description="Shared secret authenticating BFF proxy forwarding (e.g. Vercel Next.js -> Render) for real client IP resolution",
    )

    # Extension OTA Release & Config Metadata
    LATEST_EXTENSION_VERSION: str = Field(default="1.0.4", description="Latest released extension semver")
    MIN_SUPPORTED_EXTENSION_VERSION: str = Field(default="1.0.0", description="Minimum supported extension semver")
    EXTENSION_DOWNLOAD_URL: Optional[str] = Field(
        default=None,
        description="Optional override download URL for latest sideloaded ZIP / CWS listing",
    )

    # AI Provider Configuration (Admin configured: deepseek, openai, gemini, openrouter)
    AI_PROVIDER: str = Field(
        default="deepseek",
        description="Active AI Provider configured by admin: 'deepseek', 'gemini', 'openai', 'openrouter'",
    )
    AI_MODEL: str = Field(default="deepseek-flash", description="Target model name")
    AI_API_KEY: Optional[str] = Field(default=None, description="API Key for the chosen provider")
    AI_BASE_URL: Optional[str] = Field(default=None, description="Custom API Base URL if applicable")
    GEMINI_API_KEY: Optional[str] = Field(default=None, description="Google Gemini API Key")
    GEMINI_MODEL: Optional[str] = Field(default="gemini-3.8-flash", description="Google Gemini model name")
    OPENAI_API_KEY: Optional[str] = Field(default=None, description="OpenAI API Key")
    OPENAI_MODEL: Optional[str] = Field(default=None, description="OpenAI model name")
    OPENROUTER_API_KEY: Optional[str] = Field(default=None, description="OpenRouter API Key")
    OPENROUTER_MODEL: Optional[str] = Field(default="meta-llama/llama-3.3-70b-instruct", description="OpenRouter model")
    OPENROUTER_BASE_URL: Optional[str] = Field(default="https://openrouter.ai/api/v1", description="OpenRouter API Base URL")
    ANTHROPIC_API_KEY: Optional[str] = Field(default=None, description="Anthropic Claude API Key")
    ANTHROPIC_MODEL: Optional[str] = Field(default="claude-sonnet-5-5", description="Claude model")
    ANTHROPIC_BASE_URL: Optional[str] = Field(default="https://api.anthropic.com/v1", description="Claude API Base URL")
    DEEPSEEK_API_KEY: Optional[str] = Field(default=None, description="DeepSeek API Key")
    DEEPSEEK_MODEL: Optional[str] = Field(default="deepseek-flash", description="DeepSeek model (deepseek-flash, deepseek-v4-pro)")
    DEEPSEEK_BASE_URL: Optional[str] = Field(default="https://api.deepseek.com", description="DeepSeek Base URL")
    DEEPSEEK_DISABLE_THINKING: bool = Field(
        default=True,
        description="Whether to disable DeepSeek-V4.1-Flash reasoning thinking scratchpad for rapid CP code generation"
    )
    DEEPSEEK_EFFORT: Optional[str] = Field(
        default="low",
        description="DeepSeek reasoning_effort level: 'none', 'low', 'high', 'max'"
    )
    DEEPSEEK_MAX_TOKENS: int = Field(
        default=16384,
        ge=512,
        le=65536,
        description="Max output tokens for DeepSeek completions (covers reasoning + final JSON output)"
    )
    XAI_API_KEY: Optional[str] = Field(default=None, description="xAI Grok API Key")
    XAI_MODEL: Optional[str] = Field(default="grok-4-1-fast", description="Grok model")
    XAI_BASE_URL: Optional[str] = Field(default="https://api.x.ai/v1", description="xAI Base URL")
    AI_TEMPERATURE: float = Field(default=0.2, ge=0.0, le=1.0, description="Model generation temperature")
    AI_MAX_OUTPUT_TOKENS: int = Field(default=8192, ge=256, le=65536, description="Max output tokens")
    AI_TIMEOUT_SECONDS: float = Field(default=60.0, ge=5.0, le=120.0, description="HTTP request timeout in seconds")
    AI_CASCADE_TOTAL_TIMEOUT_SECONDS: float = Field(
        default=60.0, ge=5.0, le=180.0, description="Total time budget across all AI cascade fallback hops and pre-return repair"
    )
    AI_MAX_RETRIES: int = Field(default=2, ge=0, le=5, description="Max retry attempts on transient network error")

    # Persistence & Database (SQLite dev fallback, PostgreSQL in production)
    DATABASE_URL: str = Field(
        default="sqlite+aiosqlite:///./fastac.db",
        description="Async SQLAlchemy database connection URL"
    )
    SYNC_DATABASE_URL: str = Field(
        default="sqlite:///./fastac.db",
        description="Sync database connection URL for Alembic migrations"
    )
    DIRECT_DATABASE_URL: Optional[str] = Field(
        default=None,
        description="Direct (non-pooled) PostgreSQL URL for Alembic DDL migrations"
    )
    DB_POOL_SIZE: int = Field(default=5, ge=1, le=100, description="PostgreSQL connection pool size per worker")
    DB_MAX_OVERFLOW: int = Field(default=5, ge=0, le=50, description="PostgreSQL max overflow connections per worker")
    DB_POOL_RECYCLE: int = Field(default=1800, description="PostgreSQL pool recycle timeout in seconds")
    DB_POOL_TIMEOUT: int = Field(default=30, description="PostgreSQL pool timeout in seconds")

    # Ephemeral Task Working Memory & Cache (Redis / Upstash)
    REDIS_URL: Optional[str] = Field(
        default=None, description="Redis connection URL (e.g. rediss://default:...@host:6379)"
    )
    UPSTASH_REDIS_REST_URL: Optional[str] = Field(
        default=None, description="Upstash Redis REST URL for ephemeral task context"
    )
    UPSTASH_REDIS_REST_TOKEN: Optional[str] = Field(
        default=None, description="Upstash Redis REST Token"
    )
    REDIS_TRANSPORT_PRIORITY: str = Field(
        default="auto",
        description="Redis transport preference: 'auto' (native TCP when REDIS_URL exists in prod/dev else REST), 'tcp', or 'rest'",
    )
    AUTH_CACHE_ENABLED: Optional[bool] = Field(
        default=None,
        description="Enable short-TTL Redis auth/subscription cache (defaults False in test, True otherwise)",
    )
    TELEMETRY_QUEUE_MAX_SIZE: int = Field(default=5000, ge=100, le=50000, description="Max queued async telemetry events per worker")
    TELEMETRY_FLUSH_INTERVAL_SECONDS: float = Field(default=2.0, ge=0.2, le=30.0, description="Background telemetry flush cadence")
    METRICS_SCRAPE_TOKEN: Optional[str] = Field(
        default=None,
        description="Optional scrape bearer/header token for /metrics observability endpoint",
    )

    @property
    def is_auth_cache_enabled(self) -> bool:
        if self.AUTH_CACHE_ENABLED is not None:
            return bool(self.AUTH_CACHE_ENABLED)
        return (self.ENVIRONMENT or "").lower().strip() != "test"

    @property
    def redis_url_normalized(self) -> Optional[str]:
        """Ensures TLS scheme 'rediss://' is used when connecting to Upstash or TLS endpoints."""
        if not self.REDIS_URL:
            return None
        url = self.REDIS_URL.strip()
        if "upstash.io" in url.lower() and url.startswith("redis://"):
            return url.replace("redis://", "rediss://", 1)
        return url

    @staticmethod
    def _normalize_async_url(raw_url: str, *, prefer_pooler: bool = True, keep_direct_host: bool = False) -> str:
        """Normalizes database URLs into asyncpg/aiosqlite format and strips incompatible libpq TLS params."""
        url = (raw_url or "").strip()
        if url.startswith("sqlite:///") and "+aiosqlite" not in url:
            return url.replace("sqlite:///", "sqlite+aiosqlite:///", 1)
        if url.startswith("postgres://"):
            url = url.replace("postgres://", "postgresql+asyncpg://", 1)
        elif (
            url.startswith("postgresql://")
            and not url.startswith("postgresql+asyncpg://")
            and not url.startswith("postgresql+psycopg://")
        ):
            url = url.replace("postgresql://", "postgresql+asyncpg://", 1)
        elif url.startswith("postgresql+psycopg://"):
            url = url.replace("postgresql+psycopg://", "postgresql+asyncpg://", 1)

        if "neon.tech" in url and not keep_direct_host:
            if prefer_pooler and "-pooler" not in url:
                url = url.replace(".neon.tech", "-pooler.neon.tech", 1)
            elif not prefer_pooler and "-pooler." in url:
                url = url.replace("-pooler.", ".", 1)

        # asyncpg raises TypeError on libpq 'sslmode' / 'channel_binding' query params;
        # SSLContext is supplied cleanly via engine connect_args in db/session.py and alembic/env.py.
        if url.startswith("postgresql+asyncpg://") and "?" in url:
            parsed = urllib.parse.urlsplit(url)
            q_items = [
                (k, v)
                for k, v in urllib.parse.parse_qsl(parsed.query, keep_blank_values=True)
                if k.lower() not in ("sslmode", "ssl", "channel_binding")
            ]
            url = urllib.parse.urlunsplit(
                (parsed.scheme, parsed.netloc, parsed.path, urllib.parse.urlencode(q_items), parsed.fragment)
            )
        return url

    @property
    def async_database_url(self) -> str:
        """Normalizes postgres:// URLs to SQLAlchemy asyncpg format and prepares Neon TLS cleanly."""
        return self._normalize_async_url(self.DATABASE_URL, prefer_pooler=True)

    @property
    def alembic_database_url(self) -> str:
        """Provides async-driver URL for Alembic migrations without requiring sync psycopg binaries."""
        override = (os.getenv("ALEMBIC_DATABASE_URL") or "").strip()
        if override:
            return self._normalize_async_url(override, prefer_pooler=False, keep_direct_host=True)
        if self.ENVIRONMENT == "test" and "sqlite" in (self.DATABASE_URL or "").lower():
            return self._normalize_async_url(self.DATABASE_URL, prefer_pooler=False)
        direct = (self.DIRECT_DATABASE_URL or "").strip()
        if direct:
            return self._normalize_async_url(direct, prefer_pooler=False, keep_direct_host=True)
        if self.SYNC_DATABASE_URL and self.SYNC_DATABASE_URL != "sqlite:///./fastac.db":
            return self._normalize_async_url(self.SYNC_DATABASE_URL, prefer_pooler=False)
        return self._normalize_async_url(self.DATABASE_URL or "sqlite+aiosqlite:///./fastac.db", prefer_pooler=False)

    # Authentication & JWT Security
    JWT_SECRET_KEY: str = Field(
        default="fastac-phase6-super-secret-jwt-key-change-in-production-min32chars",
        description="Secret key used for signing JWT access and refresh tokens"
    )
    JWT_ALGORITHM: str = Field(default="HS256", description="JWT signing algorithm")
    ACCESS_TOKEN_EXPIRE_MINUTES: int = Field(default=15, description="Access token expiration in minutes (15m default)")
    REFRESH_TOKEN_EXPIRE_DAYS: int = Field(default=30, description="Refresh token expiration in days")
    EMAIL_VERIFICATION_TOKEN_EXPIRE_HOURS: int = Field(default=24, description="Email verification expiration")
    PASSWORD_RESET_TOKEN_EXPIRE_HOURS: int = Field(default=1, description="Password reset token expiration")

    # Google OAuth / Sign In with Google
    GOOGLE_CLIENT_ID: Optional[str] = Field(
        default=None,
        description="Google OAuth 2.0 Web Client ID for Sign in with Google"
    )
    GOOGLE_CLIENT_SECRET: Optional[str] = Field(
        default=None,
        description="Google OAuth 2.0 Client Secret (optional for frontend token verification)"
    )

    # Razorpay Integration
    RAZORPAY_KEY_ID: str = Field(default="rzp_test_fastac_sandbox_id", description="Razorpay Public Key ID")
    RAZORPAY_KEY_SECRET: str = Field(default="rzp_test_fastac_dummy_secret", description="Razorpay Secret Key")
    RAZORPAY_WEBHOOK_SECRET: str = Field(default="rzp_webhook_secret_dummy_12345", description="Razorpay Webhook Secret")

    # Email delivery (Resend HTTP API preferred; optional SMTP fallback)
    EMAIL_PROVIDER: str = Field(default="mock", description="Email delivery provider: 'mock', 'resend', 'smtp'")
    RESEND_API_KEY: Optional[str] = Field(default=None, description="Resend API key (starts with 're_')")
    EMAIL_FROM: Optional[str] = Field(default=None, description="Sender identity, e.g. 'FastAC <noreply@mail.example.com>'")
    SMTP_HOST: Optional[str] = Field(default=None, description="SMTP host (only for EMAIL_PROVIDER=smtp)")
    SMTP_PORT: Optional[int] = Field(default=465, description="SMTP port (465 SSL, 587 STARTTLS)")
    SMTP_USER: Optional[str] = Field(default=None, description="SMTP username (only for EMAIL_PROVIDER=smtp)")
    SMTP_PASSWORD: Optional[str] = Field(default=None, description="SMTP password (legacy fallback for Resend if RESEND_API_KEY unset)")
    SMTP_FROM_EMAIL: Optional[str] = Field(default=None, description="Legacy sender fallback when EMAIL_FROM is unset")

    @property
    def effective_resend_api_key(self) -> str:
        key = (self.RESEND_API_KEY or "").strip()
        if key:
            return key
        smtp_user = (self.SMTP_USER or "").strip().lower()
        if smtp_user in {"", "resend"}:
            return (self.SMTP_PASSWORD or "").strip()
        return ""

    @property
    def effective_email_from(self) -> str:
        return (self.EMAIL_FROM or self.SMTP_FROM_EMAIL or "").strip()

    @property
    def cors_origins(self) -> List[str]:
        import urllib.parse
        if not self.ALLOWED_ORIGINS:
            origins = ["http://localhost:5173", "http://127.0.0.1:5173", "http://localhost:3000", "http://127.0.0.1:3000"]
        else:
            origins = [
                orig.strip()
                for orig in self.ALLOWED_ORIGINS.split(",")
                if orig.strip() and orig.strip() != "chrome-extension://*"
            ]
        if self.FRONTEND_URL:
            parsed = urllib.parse.urlsplit(self.FRONTEND_URL.strip())
            if parsed.scheme in ("http", "https") and parsed.netloc:
                fe_origin = f"{parsed.scheme}://{parsed.netloc}"
                if fe_origin not in origins:
                    origins.append(fe_origin)
        return origins

    @property
    def is_razorpay_configured(self) -> bool:
        """True only when non-placeholder Razorpay Key ID and Key Secret are configured."""
        key_id = (self.RAZORPAY_KEY_ID or "").strip()
        key_sec = (self.RAZORPAY_KEY_SECRET or "").strip()
        if not key_id or not key_sec:
            return False
        if not key_id.startswith(("rzp_test_", "rzp_live_")):
            return False
        lower_id = key_id.lower()
        lower_sec = key_sec.lower()
        blocked_markers = ("_your_", "your_razorpay_", "fastac_sandbox", "fastac_dummy", "placeholder", "dummy")
        if any(m in lower_id for m in blocked_markers) or any(m in lower_sec for m in blocked_markers):
            return False
        return True

    @property
    def is_razorpay_webhook_configured(self) -> bool:
        """True when a non-placeholder Razorpay webhook secret is configured."""
        sec = (self.RAZORPAY_WEBHOOK_SECRET or "").strip()
        if not sec:
            return False
        lower_sec = sec.lower()
        blocked_markers = ("your_razorpay_", "dummy", "placeholder")
        return not any(m in lower_sec for m in blocked_markers)

    @property
    def extension_origin_regex(self) -> str:
        """Pins Chrome Extension origins to configured IDs in production when provided."""
        import re as _re
        if self.ENVIRONMENT.lower().strip() == "production" and self.ALLOWED_EXTENSION_IDS:
            ids = [_re.escape(x.strip()) for x in self.ALLOWED_EXTENSION_IDS.split(",") if x.strip()]
            if ids:
                return rf"^chrome-extension://({'|'.join(ids)})$"
        return r"^chrome-extension://[a-z0-9]+$"

    @field_validator("AI_PROVIDER")
    @classmethod
    def validate_provider(cls, v: str) -> str:
        valid = {"gemini", "openai", "openrouter", "anthropic", "claude", "deepseek", "xai", "mock"}
        v_clean = v.strip().lower()
        if v_clean not in valid:
            raise ValueError(f"Unsupported AI_PROVIDER '{v}'. Must be one of: {sorted(valid)}")
        return v_clean

    @model_validator(mode="after")
    def resolve_provider_credentials(self) -> "Settings":
        env = self.ENVIRONMENT.lower().strip()
        if env == "production":
            if self.FRONTEND_URL == "http://localhost:3000":
                self.FRONTEND_URL = "https://fastac.vercel.app"

            origin = urllib.parse.urlsplit(self.FRONTEND_URL)
            if origin.scheme != "https" or not origin.hostname or origin.username or origin.password or origin.query or origin.fragment:
                raise ValueError("FRONTEND_URL must be a trusted HTTPS address for account emails.")
            email_provider = self.EMAIL_PROVIDER.lower().strip()
            placeholders = ("re_your_", "your_resend_", "placeholder", "changeme", "dummy")
            if email_provider == "resend":
                resend_key = self.effective_resend_api_key
                if not resend_key or not self.effective_email_from:
                    raise ValueError("Configure RESEND_API_KEY and EMAIL_FROM (or SMTP fallback) before enabling production login.")
                if any(m in resend_key.lower() for m in placeholders):
                    raise ValueError("RESEND_API_KEY must be set to a real provider credential in production.")
            elif email_provider == "smtp":
                if not all((s or "").strip() for s in (self.SMTP_HOST, self.SMTP_USER, self.SMTP_PASSWORD, self.effective_email_from)):
                    raise ValueError("Configure an authenticated SMTP or Resend provider before enabling production login.")
                if any(m in (self.SMTP_PASSWORD or "").strip().lower() for m in placeholders):
                    raise ValueError("SMTP_PASSWORD must be set to a real provider credential in production.")
            else:
                raise ValueError("Configure an authenticated Resend or SMTP provider before enabling production login.")

            default_secret = "fastac-phase6-super-secret-jwt-key-change-in-production-min32chars"
            if not self.JWT_SECRET_KEY or self.JWT_SECRET_KEY == default_secret or len(self.JWT_SECRET_KEY) < 32:
                raise ValueError("JWT_SECRET_KEY must be set to a strong 32+ character secret in production.")

            if not self.is_razorpay_configured or not self.is_razorpay_webhook_configured:
                raise ValueError("Valid Razorpay credentials and webhook secret must be configured in production.")

        provider = self.AI_PROVIDER.lower().strip()
        # Keep each provider's API key isolated; only map AI_MODEL when explicitly unset
        if provider == "deepseek" and self.DEEPSEEK_MODEL:
            self.AI_MODEL = self.DEEPSEEK_MODEL
        elif provider == "gemini" and self.GEMINI_MODEL:
            self.AI_MODEL = self.GEMINI_MODEL
        elif provider == "openai" and self.OPENAI_MODEL:
            self.AI_MODEL = self.OPENAI_MODEL
        elif provider == "openrouter" and self.OPENROUTER_MODEL:
            self.AI_MODEL = self.OPENROUTER_MODEL
        elif provider in ("anthropic", "claude") and self.ANTHROPIC_MODEL:
            self.AI_MODEL = self.ANTHROPIC_MODEL
        elif provider in ("xai", "grok") and self.XAI_MODEL:
            self.AI_MODEL = self.XAI_MODEL

        # Resolve Upstash REST configuration from REDIS_URL if not explicitly set
        if self.REDIS_URL:
            try:
                parsed = urllib.parse.urlparse(self.REDIS_URL)
                hostname = parsed.hostname or ""
                if "upstash.io" in hostname.lower():
                    if not self.UPSTASH_REDIS_REST_URL:
                        self.UPSTASH_REDIS_REST_URL = f"https://{hostname}"
                    if not self.UPSTASH_REDIS_REST_TOKEN and parsed.password:
                        self.UPSTASH_REDIS_REST_TOKEN = parsed.password
            except Exception:
                pass

        return self


settings = Settings()

