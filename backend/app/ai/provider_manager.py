"""
FastAC — Provider Manager Factory
Initializes and serves the configured AIProvider based on registry, environment, database settings, and dynamic admin overrides.
"""

from typing import Any, Dict, List, Optional
from app.ai.provider import AIProvider
from app.ai.gemini_provider import GeminiProvider
from app.ai.openai_provider import OpenAIProvider
from app.ai.openrouter_provider import OpenRouterProvider
from app.ai.anthropic_provider import AnthropicProvider
from app.ai.deepseek_provider import DeepSeekProvider
from app.ai.xai_provider import XAIProvider
from app.core.config import settings
from app.core.logging import logger

_active_provider: Optional[AIProvider] = None
_configured_default_provider: Optional[str] = None
_configured_default_model: Optional[str] = None


class ProviderManager:
    """
    Factory for resolving and instantiating AIProvider implementations.
    Provides multi-provider routing (DeepSeek, Gemini, OpenAI, OpenRouter, Claude, Grok).
    Supports dynamic administrative switching without restarting the application.
    """

    @classmethod
    def get_default_provider_name(cls) -> str:
        """Returns the active default provider name."""
        return (
            _configured_default_provider
            or settings.AI_PROVIDER
            or "deepseek"
        ).lower().strip()

    @classmethod
    def get_default_model_name(cls) -> Optional[str]:
        """Returns the active default model override if set."""
        return _configured_default_model

    @classmethod
    def set_default_provider_name(
        cls,
        provider_name: str,
        model_name: Optional[str] = None,
        clear_override: bool = True,
    ) -> None:
        """
        Dynamically updates the default AI provider and model.
        Instantly takes effect for subsequent unpinned requests.
        """
        global _configured_default_provider, _configured_default_model, _active_provider
        _configured_default_provider = provider_name.lower().strip()
        _configured_default_model = model_name
        if clear_override:
            _active_provider = None  # Clear any cached instance
        logger.info(
            f"ProviderManager: Default AI provider switched to '{_configured_default_provider}' "
            f"(model: {_configured_default_model or 'default'})"
        )

    @classmethod
    def get_provider(
        cls,
        override: Optional[str] = None,
        model_override: Optional[str] = None,
        api_key_override: Optional[str] = None,
    ) -> AIProvider:
        clean_api_key = (api_key_override or "").strip() or None
        provider = cls._instantiate_provider(
            override=override,
            model_override=model_override,
            api_key_override=clean_api_key,
        )
        if clean_api_key is not None and provider is not _active_provider:
            try:
                setattr(provider, "_is_byok", True)
            except Exception:
                pass
        return provider

    @classmethod
    def _instantiate_provider(
        cls,
        override: Optional[str] = None,
        model_override: Optional[str] = None,
        api_key_override: Optional[str] = None,
    ) -> AIProvider:
        global _active_provider
        
        # Test fixture injection override (when mock is active and no production provider override is requested)
        if _active_provider is not None:
            if not override or override.lower().strip() == "mock":
                return _active_provider

        default_provider = cls.get_default_provider_name()
        default_model = cls.get_default_model_name()

        target = (override or default_provider).lower().strip()
        if target == "managed":
            target = default_provider

        resolved_model = model_override or (default_model if not override else None)

        if target == "mock":
            if _active_provider is not None:
                return _active_provider
            if settings.ENVIRONMENT == "test":
                from app.ai.mock_provider import MockAIProvider
                return MockAIProvider(model_name=resolved_model or "mock-deterministic-v1")
            raise ValueError("Mock AI Provider has been permanently decommissioned for production.")

        if target == "deepseek":
            return DeepSeekProvider(api_key=api_key_override, model_name=resolved_model)

        if target == "openrouter":
            clean_model = resolved_model
            if clean_model and not ("/" in clean_model or ":" in clean_model or clean_model.startswith("openrouter/")):
                clean_model = None
            return OpenRouterProvider(api_key=api_key_override, model_name=clean_model)

        if target == "openai":
            if not api_key_override and not settings.OPENAI_API_KEY:
                raise ValueError("OpenAI provider requested but OPENAI_API_KEY is not configured.")
            return OpenAIProvider(api_key=api_key_override, model_name=resolved_model)

        if target in ["anthropic", "claude"]:
            return AnthropicProvider(api_key=api_key_override, model_name=resolved_model)

        if target in ["xai", "grok"]:
            return XAIProvider(api_key=api_key_override, model_name=resolved_model)

        if target == "gemini":
            clean_gemini_model = resolved_model
            if clean_gemini_model and ("/" in clean_gemini_model or "llama" in clean_gemini_model or "qwen" in clean_gemini_model):
                clean_gemini_model = None
            return GeminiProvider(api_key=api_key_override, model_name=clean_gemini_model)

        # Fallback to DeepSeek if unknown target
        return DeepSeekProvider(api_key=api_key_override, model_name=resolved_model)

    @classmethod
    def set_provider(cls, provider: Optional[AIProvider]) -> None:
        """Allows test suites to inject custom providers if needed."""
        global _active_provider
        _active_provider = provider

    @classmethod
    def get_providers_catalog(cls) -> List[Dict[str, Any]]:
        """Returns catalog of all registered AI providers with their current configuration status."""
        from app.ai.openrouter_provider import ACTIVE_FREE_MODELS

        catalog = [
            {
                "id": "deepseek",
                "name": "DeepSeek AI (Active Credits)",
                "models": ["deepseek-flash", "deepseek-v4-pro", "deepseek-chat", "deepseek-reasoner"],
                "default_model": "deepseek-flash",
                "configured": bool(settings.DEEPSEEK_API_KEY and not settings.DEEPSEEK_API_KEY.startswith("your_")),
                "status": "ready" if (settings.DEEPSEEK_API_KEY and not settings.DEEPSEEK_API_KEY.startswith("your_")) else "unconfigured",
            },
            {
                "id": "gemini",
                "name": "Google Gemini",
                "models": [
                    "gemini-3.8-flash",
                    "gemini-4-hydrogen",
                    "gemini-4-neon",
                    "gemini-4-carbon",
                    "gemini-3.5-flash-lite",
                ],
                "default_model": "gemini-3.8-flash",
                "configured": bool(settings.GEMINI_API_KEY and not settings.GEMINI_API_KEY.startswith("your_")),
                "status": "ready" if (settings.GEMINI_API_KEY and not settings.GEMINI_API_KEY.startswith("your_")) else "unconfigured",
            },
            {
                "id": "openrouter",
                "name": "OpenRouter (Multi-Model Hub)",
                "models": [
                    "anthropic/claude-sonnet-5.5",
                    "anthropic/claude-sonnet-4.6",
                    "openai/gpt-5.4-mini",
                    "openai/gpt-6.3-astra",
                    "openai/gpt-4o",
                    "openai/gpt-4o-mini",
                    "deepseek/deepseek-v4.1-flash",
                    "deepseek/deepseek-v4-pro",
                    "deepseek/deepseek-r1-0528",
                    "deepseek/deepseek-chat",
                    "google/gemini-4-hydrogen",
                    "google/gemini-3.8-flash",
                    "x-ai/grok-4.7",
                    "meta-llama/llama-3.3-70b-instruct",
                    "qwen/qwen-2.5-coder-32b-instruct",
                    *ACTIVE_FREE_MODELS,
                ],
                "default_model": "anthropic/claude-sonnet-5.5",
                "configured": bool(settings.OPENROUTER_API_KEY and not settings.OPENROUTER_API_KEY.startswith("your_")),
                "status": "ready" if (settings.OPENROUTER_API_KEY and not settings.OPENROUTER_API_KEY.startswith("your_")) else "unconfigured",
            },
            {
                "id": "openai",
                "name": "OpenAI",
                "models": ["gpt-5.4-mini", "gpt-6.2-sol", "gpt-4o-mini", "gpt-4o", "o3-mini"],
                "default_model": "gpt-5.4-mini",
                "configured": bool(settings.OPENAI_API_KEY and not settings.OPENAI_API_KEY.startswith("your_")),
                "status": "ready" if (settings.OPENAI_API_KEY and not settings.OPENAI_API_KEY.startswith("your_")) else "unconfigured",
            },
            {
                "id": "anthropic",
                "name": "Anthropic Claude",
                "models": ["claude-sonnet-5-5", "claude-opus-5-5", "claude-haiku-5-5", "claude-fable-5-2"],
                "default_model": "claude-sonnet-5-5",
                "configured": bool(settings.ANTHROPIC_API_KEY and not settings.ANTHROPIC_API_KEY.startswith("your_")),
                "status": "ready" if (settings.ANTHROPIC_API_KEY and not settings.ANTHROPIC_API_KEY.startswith("your_")) else "unconfigured",
            },
            {
                "id": "xai",
                "name": "xAI Grok",
                "models": ["grok-4-1-fast", "grok-4.7", "grok-4", "grok-4.20-reasoning-gv2"],
                "default_model": "grok-4-1-fast",
                "configured": bool(settings.XAI_API_KEY and not settings.XAI_API_KEY.startswith("your_")),
                "status": "ready" if (settings.XAI_API_KEY and not settings.XAI_API_KEY.startswith("your_")) else "unconfigured",
            },
        ]
        return catalog
