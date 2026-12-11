"""
FastAC — AI Failure & Error Classifier
Maps runtime exceptions and model responses into standardized taxonomy categories for observability and analytics,
adhering to OpenTelemetry GenAI Semantic Conventions.
"""

from typing import Optional, Tuple
import re
from app.services.response_validator import SolutionValidationError


def classify_ai_error(err: Optional[Exception] = None, error_text: Optional[str] = None) -> str:
    """
    Categorizes errors encountered during AI generation, optimization, or diagnosis
    into standardized, queryable taxonomy categories.
    """
    if err is None and not error_text:
        return "UNKNOWN_ERROR"

    msg = (str(err) if err else error_text or "").lower()

    if isinstance(err, TimeoutError) or "timed out" in msg or "timeout" in msg:
        return "TIMEOUT"
    if isinstance(err, ConnectionError) or "connection" in msg or "unreachable" in msg or "refused" in msg:
        return "CONNECTION_ERROR"
    if "empty response" in msg or "blank response" in msg or "no content" in msg or "empty content" in msg:
        return "EMPTY_RESPONSE"
    if "refusal" in msg or "refused" in msg:
        return "MODEL_REFUSAL"
    if "finish_reason" in msg or "token cap" in msg or "token limit" in msg or "length" in msg or "truncated" in msg or "max_tokens" in msg:
        return "TOKEN_TRUNCATION"
    if "json" in msg or "invalid escape" in msg or "expecting value" in msg or "decode" in msg or "syntaxerror" in msg:
        return "JSON_DECODE_ERROR"
    if "rate limit" in msg or "429" in msg or "quota" in msg or "too many requests" in msg:
        return "RATE_LIMITED"
    if "unauthorized" in msg or "401" in msg or "403" in msg or "api key" in msg or "forbidden" in msg:
        return "AUTH_ERROR"
    if isinstance(err, SolutionValidationError) or "validation" in msg or "schema" in msg:
        return "VALIDATION_ERROR"
    return "PROVIDER_ERROR"


def classify_otel_error(err: Optional[Exception] = None, error_text: Optional[str] = None) -> Tuple[str, str]:
    """
    Returns (error_type, sanitized_message) adhering to OpenTelemetry GenAI Semantic Conventions.
    error_type: standard snake_case identifier (e.g. empty_response, provider_timeout, rate_limit_exceeded).
    """
    raw_msg = str(err) if err else (error_text or "Unknown AI error occurred")
    # Sanitize any potential API keys in the error message
    sanitized_msg = re.sub(r'(sk-[a-zA-Z0-9_-]{8,})', 'sk-***', raw_msg)
    sanitized_msg = re.sub(r'(key=[a-zA-Z0-9_-]{8,})', 'key=***', sanitized_msg)
    if len(sanitized_msg) > 490:
        sanitized_msg = sanitized_msg[:487] + "..."

    legacy_cat = classify_ai_error(err=err, error_text=error_text)
    mapping = {
        "TIMEOUT": "provider_timeout",
        "CONNECTION_ERROR": "connection_error",
        "EMPTY_RESPONSE": "empty_response",
        "MODEL_REFUSAL": "model_refusal",
        "TOKEN_TRUNCATION": "token_truncation",
        "JSON_DECODE_ERROR": "schema_validation_error",
        "RATE_LIMITED": "rate_limit_exceeded",
        "AUTH_ERROR": "auth_error",
        "VALIDATION_ERROR": "schema_validation_error",
        "PROVIDER_ERROR": "provider_error",
        "UNKNOWN_ERROR": "unknown_error",
    }
    return mapping.get(legacy_cat, "unknown_error"), sanitized_msg


