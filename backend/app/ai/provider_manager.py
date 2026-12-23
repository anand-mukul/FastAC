"""Managed AI Provider Factory (deepseek, openai, gemini, anthropic only)."""

from typing import Any, Dict, List, Optional
from app.ai.provider import AIProvider
from app.ai.gemini_provider import GeminiProvider
from app.ai.openai_provider import OpenAIProvider
from app.ai.anthropic_provider import AnthropicProvider
from app.ai.deepseek_provider import DeepSeekProvider
from app.core.config import settings
from app.core.logging import logger

ALLOWED_PROVIDERS: tuple[str, ...] = ("deepseek", "openai", "gemini", "anthropic")

PROVIDER_MODELS: Dict[str, Dict[str, Any]] = {
    "deepseek": {
        "name": "DeepSeek",
        "standard_models": ["deepseek-flash"],
        "heavy_models": ["deepseek-v4-pro"],
        "default_model": "deepseek-flash",
        "default_heavy_model": "deepseek-v4-pro",
    },
    "openai": {
        "name": "OpenAI",
        "standard_models": ["gpt-6-luna"],
        "heavy_models": ["gpt-6.1-terra", "gpt-6.2-sol"],
        "default_model": "gpt-6-luna",
        "default_heavy_model": "gpt-6.1-terra",
    },
    "gemini": {
        "name": "Google Gemini",
        "standard_models": ["gemini-3.5-flash-lite"],
        "heavy_models": ["gemini-4-hydrogen", "gemini-4-neon", "gemini-4-carbon"],
        "default_model": "gemini-3.5-flash-lite",
        "default_heavy_model": "gemini-4-hydrogen",
    },
    "anthropic": {
        "name": "Anthropic Claude",
        "standard_models": ["claude-haiku-5-5"],
        "heavy_models": ["claude-sonnet-5-5"],
        "default_model": "claude-haiku-5-5",
        "default_heavy_model": "claude-sonnet-5-5",
    },
}

_active_provider: Optional[AIProvider] = None
_configured_default_provider: Optional[str] = None
_configured_default_model: Optional[str] = None


def _is_key_set(value: Optional[str]) -> bool:
    if not value:
        return False
    low = value.strip().lower()
    return bool(low) and not (low.startswith("your_") or "placeholder" in low or "changeme" in low)


def normalize_provider_id(raw: Optional[str]) -> str:
    clean = (raw or "").strip().lower()
    if clean == "claude":
        return "anthropic"
    return clean


class ProviderManager:
    @classmethod
    def get_default_provider_name(cls) -> str:
        name = normalize_provider_id(_configured_default_provider or settings.AI_PROVIDER or "deepseek")
        return name if name in ALLOWED_PROVIDERS else "deepseek"

    @classmethod
    def get_default_model_name(cls) -> Optional[str]:
        return _configured_default_model

    @classmethod
    def set_default_provider_name(
        cls,
        provider_name: str,
        model_name: Optional[str] = None,
        clear_override: bool = True,
    ) -> None:
        global _configured_default_provider, _configured_default_model, _active_provider
        norm = normalize_provider_id(provider_name)
        if norm not in ALLOWED_PROVIDERS:
            raise ValueError(f"Unsupported provider '{provider_name}'.")
        _configured_default_provider = norm
        _configured_default_model = model_name
        if clear_override:
            _active_provider = None
        logger.info("Default AI provider set to '%s' (model=%s)", norm, model_name or "default")

    @classmethod
    def is_provider_configured(cls, provider_id: str) -> bool:
        pid = normalize_provider_id(provider_id)
        key_map = {
            "deepseek": settings.DEEPSEEK_API_KEY,
            "openai": settings.OPENAI_API_KEY,
            "gemini": settings.GEMINI_API_KEY,
            "anthropic": settings.ANTHROPIC_API_KEY,
        }
        return _is_key_set(key_map.get(pid))

    @classmethod
    def get_provider(
        cls,
        override: Optional[str] = None,
        model_override: Optional[str] = None,
    ) -> AIProvider:
        global _active_provider
        if _active_provider is not None and (not override or normalize_provider_id(override) == "mock"):
            return _active_provider

        target = normalize_provider_id(override or cls.get_default_provider_name())
        if target == "managed":
            target = cls.get_default_provider_name()
        if target == "mock":
            if settings.ENVIRONMENT == "test":
                from app.ai.mock_provider import MockAIProvider
                return MockAIProvider(model_name=model_override or "mock-deterministic-v1")
            raise ValueError("Mock AI provider is disabled in production.")

        if target not in ALLOWED_PROVIDERS:
            raise ValueError(f"Unsupported provider '{target}'.")

        meta = PROVIDER_MODELS[target]
        resolved_model = model_override or (_configured_default_model if not override else None) or meta["default_model"]

        if target == "deepseek":
            return DeepSeekProvider(model_name=resolved_model)
        if target == "openai":
            return OpenAIProvider(model_name=resolved_model)
        if target == "gemini":
            return GeminiProvider(model_name=resolved_model)
        return AnthropicProvider(model_name=resolved_model)

    @classmethod
    def set_provider(cls, provider: Optional[AIProvider]) -> None:
        global _active_provider
        _active_provider = provider

    @classmethod
    def get_providers_catalog(cls) -> List[Dict[str, Any]]:
        catalog: List[Dict[str, Any]] = []
        for pid in ALLOWED_PROVIDERS:
            meta = PROVIDER_MODELS[pid]
            configured = cls.is_provider_configured(pid)
            catalog.append({
                "id": pid,
                "name": meta["name"],
                "models": [*meta["standard_models"], *meta["heavy_models"]],
                "standard_models": meta["standard_models"],
                "heavy_models": meta["heavy_models"],
                "default_model": meta["default_model"],
                "default_heavy_model": meta["default_heavy_model"],
                "configured": configured,
                "status": "ready" if configured else "unconfigured",
            })
        return catalog
