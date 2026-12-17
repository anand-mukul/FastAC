"""
FastAC — OpenRouter AI Provider Implementation
Integrates with OpenRouter API for multi-model routing, open-weight models, and free-tier access.
Reference: https://openrouter.ai/docs/quickstart
"""

from typing import Any, AsyncIterator, Dict, List, Optional, Tuple, Type, TypeVar
import time
import httpx
from pydantic import BaseModel
from app.ai.provider import AIProvider, acquire_ai_http_client, iter_openai_sse_chunks
from app.ai.parsers.response_parser import parse_structured_response
from app.core.config import settings
from app.core.logging import logger

T = TypeVar("T", bound=BaseModel)

DEFAULT_FREE_MODEL = "openrouter/free"

# Verified active zero-cost OpenRouter models ordered for coding & reliability
FREE_MODEL_CASCADE: tuple[str, ...] = (
    "recursive/flint-v1.1:free",
    "z-ai/glm-5.3:free",
    "google/gemma-4-31b-it:free",
    "openrouter/free",
)

ACTIVE_FREE_MODELS: tuple[str, ...] = (
    "openrouter/free",
    "recursive/flint-v1.1:free",
    "z-ai/glm-5.3:free",
    "nvidia/nemotron-3.5-super-vl:free",
    "nvidia/nemotron-3-ultra-550b-a55b:free",
    "google/gemma-4-31b-it:free",
    "google/gemma-4-26b-a4b-it:free",
    "nvidia/nemotron-3.5-lightning:free",
)

DEPRECATED_FREE_MODEL_REMAPS: Dict[str, str] = {
    "cohere/north-mini-code:free": DEFAULT_FREE_MODEL,
    "recursive/flint-v1.0:free": "recursive/flint-v1.1:free",
    "dots-studio/dots-3-note-preview:free": DEFAULT_FREE_MODEL,
    "meta/muse-ember-1.1:free": DEFAULT_FREE_MODEL,
    "meta-llama/llama-3.2-3b-instruct:free": DEFAULT_FREE_MODEL,
    "meta-llama/llama-3.2-1b-instruct:free": DEFAULT_FREE_MODEL,
}

DEPRECATED_PAID_MODEL_REMAPS: Dict[str, str] = {
    "anthropic/claude-3.5-sonnet": "anthropic/claude-sonnet-5.5",
    "anthropic/claude-3.5-sonnet:beta": "anthropic/claude-sonnet-5.5",
    "anthropic/claude-3-5-sonnet": "anthropic/claude-sonnet-5.5",
    "anthropic/claude-3.7-sonnet": "anthropic/claude-sonnet-5.5",
    "anthropic/claude-3.7-sonnet:thinking": "anthropic/claude-sonnet-5.5",
    "deepseek/deepseek-r1": "deepseek/deepseek-r1-0528",
    "google/gemini-2.0-flash-001": "google/gemini-3.8-flash",
    "google/gemini-2.0-flash-exp": "google/gemini-3.8-flash",
}

_OPENROUTER_LIVE_MODELS_TTL = 900.0
_openrouter_live_models_cache: Tuple[float, List[str]] = (0.0, [])


def is_free_openrouter_model(model_name: Optional[str]) -> bool:
    """Returns True if the model identifier represents a zero-cost OpenRouter tier."""
    clean = (model_name or "").strip().lower()
    return clean == "openrouter/free" or ":free" in clean


def remap_free_model(model_name: Optional[str]) -> str:
    """Remaps retired or discontinued OpenRouter free slugs to active equivalents."""
    raw = (model_name or "").strip()
    if not raw:
        return DEFAULT_FREE_MODEL
    lower = raw.lower()
    if lower in DEPRECATED_FREE_MODEL_REMAPS:
        return DEPRECATED_FREE_MODEL_REMAPS[lower]
    if "llama-3.2-3b-instruct:free" in lower or "llama-3.2-1b-instruct:free" in lower:
        return DEFAULT_FREE_MODEL
    return raw


def remap_openrouter_model(model_name: Optional[str]) -> str:
    """Remaps retired free or paid OpenRouter model IDs to live equivalents."""
    remapped = remap_free_model(model_name)
    lower = remapped.lower()
    if lower in DEPRECATED_PAID_MODEL_REMAPS:
        return DEPRECATED_PAID_MODEL_REMAPS[lower]
    return remapped


class OpenRouterProvider(AIProvider):
    """
    OpenRouter API provider supporting open-weight models (Llama 3, Qwen, Mistral)
    and cross-provider model routing.
    """

    def __init__(
        self,
        api_key: Optional[str] = None,
        model_name: Optional[str] = None,
        base_url: Optional[str] = None,
    ):
        raw_key = api_key.strip() if (api_key and isinstance(api_key, str)) else None
        self._api_key = raw_key or settings.OPENROUTER_API_KEY
        raw_model = model_name or settings.OPENROUTER_MODEL or DEFAULT_FREE_MODEL
        self._model_name = remap_openrouter_model(raw_model)
        self._base_url = (
            base_url
            or settings.OPENROUTER_BASE_URL
            or "https://openrouter.ai/api/v1"
        ).rstrip("/")

    @property
    def provider_name(self) -> str:
        return "openrouter"

    @property
    def model_name(self) -> str:
        return self._model_name

    def _has_valid_key(self) -> bool:
        if not self._api_key:
            return False
        clean = self._api_key.strip().lower()
        return not (clean.startswith("your_") or "placeholder" in clean or "here" in clean)

    def _get_headers(self) -> Dict[str, str]:
        if not self._has_valid_key():
            raise ValueError(
                "OpenRouter API key is not configured. Please add your personal key in Settings > Bring Your Own Key."
            )
        return {
            "Authorization": f"Bearer {self._api_key}",
            "HTTP-Referer": settings.FRONTEND_URL,
            "X-Title": "FastAC",
            "Content-Type": "application/json",
        }

    async def _resolve_live_replacement(self, headers: Dict[str, str], broken_model: str) -> Optional[str]:
        """Fetches live OpenRouter /models (cached 15m) to find a same-vendor active replacement."""
        global _openrouter_live_models_cache
        now = time.time()
        cached_at, cached_ids = _openrouter_live_models_cache
        live_ids: List[str] = list(cached_ids) if (cached_ids and (now - cached_at) < _OPENROUTER_LIVE_MODELS_TTL) else []

        if not live_ids:
            try:
                async with acquire_ai_http_client() as client:
                    if not hasattr(client, "get"):
                        return None
                    resp = await client.get(f"{self._base_url}/models", headers=headers, timeout=6.0)
                    if resp.status_code == 200:
                        rows = resp.json().get("data") or []
                        live_ids = [r.get("id") for r in rows if isinstance(r, dict) and isinstance(r.get("id"), str)]
                        if live_ids:
                            _openrouter_live_models_cache = (now, live_ids)
            except Exception:
                return None

        if not live_ids or broken_model in live_ids:
            return None

        vendor = broken_model.split("/", 1)[0].lower() if "/" in broken_model else ""
        if vendor == "anthropic":
            for pref in (
                "anthropic/claude-sonnet-5.5",
                "anthropic/claude-sonnet-5",
                "anthropic/claude-sonnet-4.6",
                "anthropic/claude-sonnet-4.5",
            ):
                if pref in live_ids:
                    return pref
        elif vendor == "deepseek":
            for pref in (
                "deepseek/deepseek-v4.1-flash",
                "deepseek/deepseek-v4-pro",
                "deepseek/deepseek-r1-0528",
                "deepseek/deepseek-chat",
            ):
                if pref in live_ids:
                    return pref
        elif vendor == "google":
            for pref in (
                "google/gemini-3.8-flash",
                "google/gemini-4-hydrogen",
                "google/gemini-4-neon",
            ):
                if pref in live_ids:
                    return pref
        elif vendor == "openai":
            for pref in ("openai/gpt-5.4-mini", "openai/gpt-4o-mini", "openai/gpt-4o"):
                if pref in live_ids:
                    return pref
        elif vendor == "x-ai":
            for pref in ("x-ai/grok-4.7", "x-ai/grok-4.6", "x-ai/grok-4.20"):
                if pref in live_ids:
                    return pref

        vendor_matches = [m for m in live_ids if m.lower().startswith(f"{vendor}/") and ":free" not in m.lower()] if vendor else []
        return vendor_matches[0] if vendor_matches else None

    async def _post_chat_completion(
        self,
        payload: Dict[str, Any],
        headers: Dict[str, str],
        allow_json_mode_fallback: bool = False,
    ) -> Dict[str, Any]:
        """Executes OpenRouter chat completion with 404 recovery (free & paid) and response_format fallback."""
        url = f"{self._base_url}/chat/completions"

        async def _send(req_payload: Dict[str, Any]) -> httpx.Response:
            async with acquire_ai_http_client() as client:
                try:
                    return await client.post(url, json=req_payload, headers=headers)
                except httpx.TimeoutException as exc:
                    raise TimeoutError(f"OpenRouter request timed out after {settings.AI_TIMEOUT_SECONDS}s") from exc
                except httpx.RequestError as exc:
                    raise ConnectionError(f"OpenRouter connection failure: {str(exc)}") from exc

        response = await _send(payload)

        if response.status_code == 404:
            cur_model = str(payload.get("model") or self._model_name or "")
            if is_free_openrouter_model(cur_model) and cur_model != DEFAULT_FREE_MODEL:
                logger.warning(
                    "OpenRouter free model '%s' unavailable (404). Auto-recovering using '%s'...",
                    cur_model,
                    DEFAULT_FREE_MODEL,
                )
                fallback_payload = {**payload, "model": DEFAULT_FREE_MODEL}
                response = await _send(fallback_payload)
                payload = fallback_payload
                if response.status_code == 200:
                    self._model_name = DEFAULT_FREE_MODEL
            else:
                alt_model = remap_openrouter_model(cur_model)
                if alt_model == cur_model:
                    alt_model = await self._resolve_live_replacement(headers, cur_model) or cur_model
                if alt_model and alt_model != cur_model:
                    logger.warning(
                        "OpenRouter model '%s' unavailable (404). Retrying with live replacement '%s'...",
                        cur_model,
                        alt_model,
                    )
                    fallback_payload = {**payload, "model": alt_model}
                    response = await _send(fallback_payload)
                    payload = fallback_payload
                    if response.status_code == 200:
                        self._model_name = alt_model

        if allow_json_mode_fallback and response.status_code == 400 and "response_format" in payload:
            logger.warning(
                "OpenRouter model '%s' rejected response_format (400). Retrying without response_format...",
                payload.get("model"),
            )
            no_rf_payload = {k: v for k, v in payload.items() if k != "response_format"}
            response = await _send(no_rf_payload)

        if response.status_code == 429:
            raise RuntimeError("OpenRouter rate limit exceeded (HTTP 429).")

        if response.status_code != 200:
            err_msg = response.text
            try:
                err_json = response.json()
                if "error" in err_json and isinstance(err_json["error"], dict):
                    err_msg = err_json["error"].get("message", err_msg)
                elif "error" in err_json:
                    err_msg = str(err_json["error"])
            except Exception:
                pass
            logger.error(f"OpenRouter error {response.status_code}: {err_msg}")
            raise RuntimeError(f"OpenRouter API error (HTTP {response.status_code}): {err_msg}")

        return response.json()

    async def stream_text(
        self,
        prompt: str,
        system_prompt: Optional[str] = None,
    ) -> AsyncIterator[str]:
        if not self._has_valid_key():
            raise ValueError("OpenRouter API key is not configured.")
        messages = []
        if system_prompt:
            messages.append({"role": "system", "content": system_prompt})
        messages.append({"role": "user", "content": prompt})
        payload = {
            "model": self._model_name,
            "messages": messages,
            "temperature": settings.AI_TEMPERATURE,
            "max_tokens": settings.AI_MAX_OUTPUT_TOKENS,
        }
        async for chunk in iter_openai_sse_chunks(
            f"{self._base_url}/chat/completions",
            payload,
            self._get_headers(),
            "OpenRouter",
        ):
            yield chunk

    async def generate_text(
        self,
        prompt: str,
        system_prompt: Optional[str] = None,
    ) -> str:
        self.last_usage = None
        headers = self._get_headers()
        messages = []
        if system_prompt:
            messages.append({"role": "system", "content": system_prompt})
        messages.append({"role": "user", "content": prompt})

        payload = {
            "model": self._model_name,
            "messages": messages,
            "temperature": settings.AI_TEMPERATURE,
            "max_tokens": settings.AI_MAX_OUTPUT_TOKENS,
        }

        data = await self._post_chat_completion(payload, headers, allow_json_mode_fallback=False)
        usage = data.get("usage") or {}
        if usage:
            self._record_usage(usage.get("prompt_tokens"), usage.get("completion_tokens"), usage.get("total_tokens"))
        try:
            content = data["choices"][0]["message"].get("content")
            if content is None or not str(content).strip():
                raise ValueError("Empty content returned by OpenRouter model.")
            return str(content)
        except (KeyError, IndexError, TypeError) as exc:
            raise ValueError(f"Malformed OpenRouter response structure: {data}") from exc

    async def generate_structured(
        self,
        prompt: str,
        response_schema: Type[T],
        system_prompt: Optional[str] = None,
    ) -> T:
        self.last_usage = None
        headers = self._get_headers()
        field_keys = list(response_schema.model_fields.keys())
        schema_instruction = (
            f"CRITICAL: You MUST respond ONLY with a concrete, valid JSON data object containing real solution content.\n"
            f"DO NOT return a schema definition, $defs, or meta-types. Return actual data filling these fields:\n"
            f"Required JSON keys: {', '.join(field_keys)}\n"
            f"Do not include any markdown fences or conversational text outside the raw JSON object."
        )
        full_system = f"{system_prompt}\n\n{schema_instruction}" if system_prompt else schema_instruction

        messages = [
            {"role": "system", "content": full_system},
            {"role": "user", "content": prompt},
        ]

        payload = {
            "model": self._model_name,
            "messages": messages,
            "temperature": settings.AI_TEMPERATURE,
            "max_tokens": settings.AI_MAX_OUTPUT_TOKENS,
            "response_format": {"type": "json_object"},
        }

        data = await self._post_chat_completion(payload, headers, allow_json_mode_fallback=True)
        try:
            choice = data["choices"][0]
            raw_text = choice["message"].get("content")
            finish_reason = choice.get("finish_reason")
            if finish_reason == "length":
                logger.warning(f"OpenRouter response truncated due to output token limit ({settings.AI_MAX_OUTPUT_TOKENS} tokens).")
            usage = data.get("usage", {})
            if usage:
                self._record_usage(usage.get("prompt_tokens"), usage.get("completion_tokens"), usage.get("total_tokens"))
                logger.info(f"OpenRouter usage: prompt_tokens={usage.get('prompt_tokens')}, completion_tokens={usage.get('completion_tokens')}")
        except (KeyError, IndexError) as exc:
            raise ValueError(f"Failed to extract structured response from OpenRouter: {exc}") from exc

        return parse_structured_response(raw_text, response_schema, finish_reason=finish_reason)

    async def check_connection(self) -> Dict[str, Any]:
        if not self._has_valid_key():
            return {
                "available": False,
                "provider": self.provider_name,
                "model": self.model_name,
                "is_mock": False,
                "error": "OpenRouter API key is not configured. Please enter your API key in Settings.",
            }

        try:
            test_resp = await self.generate_text("Reply with 'OK'", system_prompt="Reply with exactly 'OK'")
            return {
                "available": True,
                "provider": self.provider_name,
                "model": self.model_name,
                "is_mock": False,
                "sample_response": test_resp[:20].strip(),
            }
        except ValueError as exc:
            return {
                "available": False,
                "provider": self.provider_name,
                "model": self.model_name,
                "is_mock": False,
                "error": str(exc),
            }
        except RuntimeError as exc:
            msg = str(exc)
            if "401" in msg or "403" in msg:
                friendly = "Invalid OpenRouter API key. Please check your BYOK key in Settings."
            elif "402" in msg or "credit" in msg.lower():
                friendly = "Insufficient OpenRouter credits for the selected paid model."
            elif "404" in msg:
                friendly = f"Selected OpenRouter model '{self.model_name}' is unavailable. Choose an updated model in Settings."
            elif "429" in msg:
                friendly = "OpenRouter rate limit reached. Try again shortly or switch models."
            else:
                friendly = msg[:180]
            return {
                "available": False,
                "provider": self.provider_name,
                "model": self.model_name,
                "is_mock": False,
                "error": friendly,
            }
        except Exception:
            return {
                "available": False,
                "provider": self.provider_name,
                "model": self.model_name,
                "is_mock": False,
                "error": "Unable to reach OpenRouter servers. Please verify your API key and connection.",
            }

