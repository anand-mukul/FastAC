"""
FastAC — Production-Grade Structured Logging Framework
Industry-grade logging system supporting:
- Dual-mode output: Human-readable colorized console for local development & RFC 8259 structured JSON lines for production.
- Contextual request tracing: Propagates correlation IDs (X-Request-ID) across async tasks via contextvars.
- Subsystem hierarchy: Modular loggers rooted at `fastac.*` (fastac.db, fastac.redis, fastac.server, fastac.ai, fastac.payments).
- Zero credential leakage: Defense-in-depth automated regex redaction of database passwords, Bearer tokens, API keys, and secrets.
- Diagnostic richness: Reliable exception and connection error formatting avoiding empty error strings.
"""

import contextvars
import datetime
import json
import logging
import os
import re
import sys
from typing import Any, Dict, Optional, Tuple

# Context variable for request correlation tracking
request_id_ctx: contextvars.ContextVar[Optional[str]] = contextvars.ContextVar("request_id", default=None)


def set_request_id(req_id: Optional[str]) -> None:
    """Sets the active correlation request ID in context."""
    request_id_ctx.set(req_id)


def get_request_id() -> Optional[str]:
    """Retrieves the active correlation request ID from context."""
    return request_id_ctx.get()


# ------------------------------------------------------------------------------
# Sensitive Credential & Password Scrubbing Patterns
# ------------------------------------------------------------------------------
_URI_PASSWORD_PATTERN = re.compile(r"(://[^:\s@]+:)([^@\s]+)(@)", re.IGNORECASE)

_PREFIX_SECRET_PATTERNS = [
    re.compile(r"(Bearer\s+)[A-Za-z0-9_\-\.\$\!\@\#\%\^\&\*]{8,}", re.IGNORECASE),
    re.compile(r"(api[_-]?key\s*[:=]\s*['\"]?)[A-Za-z0-9_\-\.]{8,}['\"]?", re.IGNORECASE),
    re.compile(r"(password\s*[:=]\s*['\"]?)[^\s'\",]{4,}['\"]?", re.IGNORECASE),
    re.compile(r"(secret\s*[:=]\s*['\"]?)[^\s'\",]{4,}['\"]?", re.IGNORECASE),
    re.compile(r"(token\s*[:=]\s*['\"]?)[^\s'\",]{8,}['\"]?", re.IGNORECASE),
]

_STANDALONE_SECRET_PATTERNS = [
    re.compile(r"\bsk-[a-zA-Z0-9_\-]{20,}\b"),
    re.compile(r"\bAQ\.[A-Za-z0-9_\-]{30,}\b"),
    re.compile(r"\bAIza[A-Za-z0-9_\-]{30,}\b"),
    re.compile(r"\bre_[A-Za-z0-9_\-]{20,}\b"),
    re.compile(r"\brzp_(?:test|live)_[a-zA-Z0-9_\-]{14,}\b"),
    re.compile(r"\bgQ[A-Za-z0-9_\-]{30,}\b"),
]


def redact_secrets_from_text(text: str) -> str:
    """Replaces any matched credential substring with a safe redaction token."""
    if not text or not isinstance(text, str):
        return text
    clean = text
    clean = _URI_PASSWORD_PATTERN.sub(r"\1[REDACTED_PASSWORD]\3", clean)
    for pat in _PREFIX_SECRET_PATTERNS:
        clean = pat.sub(r"\1[REDACTED_SECRET]", clean)
    for pat in _STANDALONE_SECRET_PATTERNS:
        clean = pat.sub("[REDACTED_SECRET]", clean)
    return clean


def redact_secrets_from_obj(obj: Any) -> Any:
    """
    Recursively redacts secrets from strings, dictionaries, lists, or tuples,
    while strictly preserving numeric and boolean types (e.g. int, float, bool)
    so standard logging format specifiers (%d, %f, %s) never fail with TypeError.
    """
    if isinstance(obj, str):
        return redact_secrets_from_text(obj)
    if isinstance(obj, dict):
        return {k: redact_secrets_from_obj(v) for k, v in obj.items()}
    if isinstance(obj, tuple):
        return tuple(redact_secrets_from_obj(a) for a in obj)
    if isinstance(obj, list):
        return [redact_secrets_from_obj(a) for a in obj]
    return obj


def format_exception_detail(exc: BaseException) -> str:
    """
    Returns a clean, non-empty diagnostic message from an exception.
    Prevents empty 'error: ' log lines when str(exc) is empty (e.g. socket/connect timeouts).
    """
    if not exc:
        return "Unknown error"
    exc_type = type(exc).__name__
    msg = str(exc).strip()
    if not msg or msg == f"{exc_type}()":
        if hasattr(exc, "reason") and getattr(exc, "reason"):
            msg = str(getattr(exc, "reason")).strip()
        elif hasattr(exc, "status_code"):
            msg = f"HTTP status {getattr(exc, 'status_code')}"
        elif "timeout" in exc_type.lower():
            msg = "operation timed out"
        elif "connect" in exc_type.lower():
            msg = "connection refused or host unreachable"
        else:
            msg = repr(exc)
    return f"{exc_type}: {msg}" if not msg.startswith(exc_type) else msg


def get_sanitized_db_info(url_str: str) -> Tuple[str, str, str]:
    """
    Safely extracts (dialect, host, db_name) from database URL without exposing credentials.
    """
    if not url_str:
        return "unknown", "none", "none"
    try:
        from urllib.parse import urlsplit
        parsed = urlsplit(url_str)
        dialect = parsed.scheme or "sqlite"
        host = parsed.hostname or ("local" if "sqlite" in dialect else "localhost")
        port = f":{parsed.port}" if parsed.port else ""
        host_str = f"{host}{port}"
        path = parsed.path.lstrip("/") or ("in_memory" if "sqlite" in dialect else "defaultdb")
        return dialect, host_str, path
    except Exception:
        return "database", "masked_host", "masked_db"


# ------------------------------------------------------------------------------
# Log Formatters: Console (Human) & JSON Lines (Cloud/Production)
# ------------------------------------------------------------------------------
ANSI_RESET = "\033[0m"
ANSI_COLORS = {
    "DEBUG": "\033[36m",      # Cyan
    "INFO": "\033[32m",       # Green
    "WARNING": "\033[33m",    # Yellow
    "ERROR": "\033[31m",      # Red
    "CRITICAL": "\033[1;31m", # Bold Red
}

LEVEL_LABELS = {
    "DEBUG": "DEBUG",
    "INFO": "INFO ",
    "WARNING": "WARN ",
    "ERROR": "ERROR",
    "CRITICAL": "CRIT ",
}


class SensitiveFilter(logging.Filter):
    """
    Applies credential redaction and attaches contextual correlation ID.
    Preserves numeric and boolean types so logging format specifiers (%d, %f) work.
    """
    def filter(self, record: logging.LogRecord) -> bool:
        if isinstance(record.msg, str):
            record.msg = redact_secrets_from_text(record.msg)
        if record.args:
            if isinstance(record.args, dict):
                record.args = {k: redact_secrets_from_obj(v) for k, v in record.args.items()}
            elif isinstance(record.args, tuple):
                record.args = tuple(redact_secrets_from_obj(a) for a in record.args)
            elif isinstance(record.args, list):
                record.args = [redact_secrets_from_obj(a) for a in record.args]
        if record.exc_text:
            record.exc_text = redact_secrets_from_text(record.exc_text)

        # Inject request_id if available
        if not hasattr(record, "request_id"):
            record.request_id = get_request_id()

        return True


class StandardConsoleFormatter(logging.Formatter):
    """
    Production-grade clean console formatter with millisecond precision,
    fixed-width level indicators, subsystem tags, and optional ANSI colorization.
    """
    def __init__(self, use_colors: Optional[bool] = None):
        super().__init__()
        if use_colors is None:
            self.use_colors = hasattr(sys.stdout, "isatty") and sys.stdout.isatty()
        else:
            self.use_colors = use_colors

    def formatTime(self, record: logging.LogRecord, datefmt: Optional[str] = None) -> str:
        ct = datetime.datetime.fromtimestamp(record.created)
        return ct.strftime("%Y-%m-%d %H:%M:%S") + f".{int(record.msecs):03d}"

    def format(self, record: logging.LogRecord) -> str:
        timestamp = self.formatTime(record)
        raw_level = record.levelname
        level_str = LEVEL_LABELS.get(raw_level, f"{raw_level:<5}")

        if self.use_colors and raw_level in ANSI_COLORS:
            level_tag = f"{ANSI_COLORS[raw_level]}[{level_str}]{ANSI_RESET}"
        else:
            level_tag = f"[{level_str}]"

        display_name = "uvicorn.server" if (record.name == "uvicorn.error" and record.levelno < logging.ERROR) else record.name
        logger_tag = f"[{display_name}]"

        req_id = getattr(record, "request_id", None)
        if req_id:
            compact_id = req_id if len(req_id) <= 20 else f"{req_id[:8]}..{req_id[-6:]}"
            req_tag = f" [req={compact_id}]"
        else:
            req_tag = ""

        try:
            message = record.getMessage()
        except Exception:
            try:
                message = str(record.msg) % record.args
            except Exception:
                message = f"{record.msg} {record.args}"

        base = f"{timestamp} {level_tag} {logger_tag}{req_tag} {message}"

        if record.exc_info and not record.exc_text:
            record.exc_text = self.formatException(record.exc_info)
        if record.exc_text:
            base = f"{base}\n{record.exc_text}"

        return base


class StructuredJsonFormatter(logging.Formatter):
    """
    RFC 8259 Structured JSON Lines formatter for production observability platforms
    (Datadog, AWS CloudWatch, Grafana Loki, Google Cloud Logging, Render logs).
    """
    def format(self, record: logging.LogRecord) -> str:
        utc_dt = datetime.datetime.fromtimestamp(record.created, datetime.timezone.utc)
        iso_ts = utc_dt.strftime("%Y-%m-%dT%H:%M:%S") + f".{int(record.msecs):03d}Z"

        try:
            message = record.getMessage()
        except Exception:
            try:
                message = str(record.msg) % record.args
            except Exception:
                message = f"{record.msg} {record.args}"

        payload: Dict[str, Any] = {
            "timestamp": iso_ts,
            "level": record.levelname,
            "logger": record.name,
            "message": message,
            "service": "fastac-backend",
        }

        req_id = getattr(record, "request_id", None)
        if req_id:
            payload["request_id"] = req_id

        # Standard extra attributes if provided
        for key in ("host", "database", "engine", "protocol", "latency_ms", "status", "user_id", "plan_id"):
            val = getattr(record, key, None)
            if val is not None:
                payload[key] = val

        if record.exc_info:
            payload["exception"] = {
                "type": record.exc_info[0].__name__ if record.exc_info[0] else "Exception",
                "message": str(record.exc_info[1]),
                "stack": self.formatException(record.exc_info),
            }

        return json.dumps(payload, default=str)


# ------------------------------------------------------------------------------
# Subsystem Normalization & Factory
# ------------------------------------------------------------------------------
_NORMALIZED_LOGGERS = {
    "app.db.session": "fastac.db",
    "app.db": "fastac.db",
    "app.services.upstash_service": "fastac.redis",
    "app.main": "fastac.server",
    "app.services.payment_service": "fastac.payments",
    "app.services.notification_service": "fastac.notifications",
    "app.services.handoff_service": "fastac.auth.handoff",
    "app.services.ephemeral_task_service": "fastac.tasks",
    "app.services.solution_generator": "fastac.ai.generator",
    "app.services.problem_analyzer": "fastac.ai.analyzer",
    "app.ai.provider_manager": "fastac.ai.providers",
    "app.ai.gemini_provider": "fastac.ai.gemini",
    "app.ai.openai_provider": "fastac.ai.openai",
    "app.ai.anthropic_provider": "fastac.ai.anthropic",
    "app.ai.deepseek_provider": "fastac.ai.deepseek",
    "app.ai.xai_provider": "fastac.ai.xai",
    "app.ai.openrouter_provider": "fastac.ai.openrouter",
    "app.core.security": "fastac.security",
}


def normalize_logger_name(name: str) -> str:
    """Converts Python module names to standard FastAC subsystem names."""
    if not name:
        return "fastac"
    if name in _NORMALIZED_LOGGERS:
        return _NORMALIZED_LOGGERS[name]
    if name.startswith("fastac.") or name == "fastac":
        return name
    if name.startswith("app."):
        sub = name[4:]
        if sub.startswith("api.routes."):
            return f"fastac.{sub[11:]}"
        if sub.startswith("services."):
            return f"fastac.{sub[9:]}"
        return f"fastac.{sub}"
    return f"fastac.{name}"


def get_logger(name: str = "fastac") -> logging.Logger:
    """Returns a standardized subsystem logger under the fastac.* hierarchy."""
    clean_name = normalize_logger_name(name)
    return logging.getLogger(clean_name)


_logging_initialized = False


def setup_logging(log_level: Optional[str] = None, log_format: Optional[str] = None) -> logging.Logger:
    """
    Configures root and FastAC logging handlers and formatters.
    Environment-aware:
    - In production (or LOG_FORMAT=json), uses StructuredJsonFormatter.
    - In development (or LOG_FORMAT=console), uses StandardConsoleFormatter.
    """
    global _logging_initialized
    root_fastac = logging.getLogger("fastac")

    effective_level = (log_level or os.getenv("LOG_LEVEL") or "INFO").upper()
    level = getattr(logging, effective_level, logging.INFO)
    root_fastac.setLevel(level)

    env = (os.getenv("ENVIRONMENT") or "development").lower()
    format_choice = (log_format or os.getenv("LOG_FORMAT") or "auto").lower()

    if format_choice == "json" or (format_choice == "auto" and env == "production"):
        formatter = StructuredJsonFormatter()
    else:
        formatter = StandardConsoleFormatter()

    # Clear existing handlers to prevent duplicate outputs
    root_fastac.handlers.clear()

    handler = logging.StreamHandler(sys.stdout)
    handler.setLevel(level)
    handler.setFormatter(formatter)
    handler.addFilter(SensitiveFilter())
    root_fastac.addHandler(handler)
    root_fastac.propagate = False

    # Harmonize Uvicorn loggers so they don't print conflicting unformatted lines
    for uvi_logger_name in ("uvicorn", "uvicorn.error", "uvicorn.access"):
        uvi = logging.getLogger(uvi_logger_name)
        uvi.handlers.clear()
        uvi.addHandler(handler)
        uvi.setLevel(level)
        uvi.propagate = False

    _logging_initialized = True
    return root_fastac


# Default root export
logger = get_logger("fastac")
