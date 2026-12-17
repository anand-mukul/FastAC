"""
FastAC — DeepSeek AI Provider Implementation
Integrates with DeepSeek API via OpenAI-compatible endpoints with optimized reasoning control.
Reference: https://api-docs.deepseek.com/
"""

import time
from typing import Any, AsyncIterator, Dict, List, Optional, Type, TypeVar
import httpx
from pydantic import BaseModel
from app.ai.openai_provider import OpenAIProvider
from app.ai.provider import acquire_ai_http_client, iter_openai_sse_chunks
from app.ai.parsers.response_parser import parse_structured_response
from app.core.config import settings
from app.core.logging import logger

T = TypeVar("T", bound=BaseModel)


class DeepSeekProvider(OpenAIProvider):
    """
    Official DeepSeek API Provider.
    Primary models:
      - deepseek-flash (DeepSeek-V4.1-Flash, 1M context, high speed & cost efficiency)
      - deepseek-v4-pro (DeepSeek-V4-Pro, 1M context, high reasoning performance)
      - deepseek-chat (legacy alias mapping forward)
    """

    SUPPORTED_MODELS: List[str] = [
        "deepseek-flash",
        "deepseek-v4-pro",
        "deepseek-chat",
    ]

    def __init__(
        self,
        api_key: Optional[str] = None,
        model_name: Optional[str] = None,
        base_url: Optional[str] = None,
    ):
        raw_key = api_key.strip() if (api_key and isinstance(api_key, str)) else None
        key = raw_key or settings.DEEPSEEK_API_KEY
        model = model_name or settings.DEEPSEEK_MODEL or "deepseek-flash"
        # Standardize base URL without trailing slash or duplicate /v1
        raw_url = base_url or settings.DEEPSEEK_BASE_URL or "https://api.deepseek.com"
        clean_url = raw_url.rstrip("/")
        if clean_url.endswith("/v1"):
            clean_url = clean_url[:-3]

        super().__init__(api_key=key, model_name=model, base_url=clean_url)

    @property
    def provider_name(self) -> str:
        return "deepseek"

    def _get_headers(self) -> Dict[str, str]:
        if not self._has_valid_key():
            raise ValueError(
                "DeepSeek API key is not configured. Please enter your API key in Settings."
            )
        return {
            "Authorization": f"Bearer {self._api_key}",
            "Content-Type": "application/json",
        }

    def _build_payload(
        self,
        messages: List[Dict[str, str]],
        json_mode: bool = False,
        include_thinking_control: bool = True,
        force_disable_thinking: bool = False,
    ) -> Dict[str, Any]:
        """
        Builds optimized request payload for DeepSeek API.
        Enforces V4.1 token budget (min 8192, configurable up to 65536) and OpenAI-format reasoning controls.
        """
        max_tokens = max(
            getattr(settings, "DEEPSEEK_MAX_TOKENS", 16384) or 16384,
            getattr(settings, "AI_MAX_OUTPUT_TOKENS", 8192) or 8192,
        )

        payload: Dict[str, Any] = {
            "model": self._model_name,
            "messages": messages,
            "max_tokens": max_tokens,
        }

        thinking_enabled = False
        is_native_reasoner = "reasoner" in (self._model_name or "").lower()
        disable_cfg = force_disable_thinking or bool(getattr(settings, "DEEPSEEK_DISABLE_THINKING", True))
        effort_cfg = (getattr(settings, "DEEPSEEK_EFFORT", None) or "low").strip().lower()

        if include_thinking_control and not is_native_reasoner:
            if disable_cfg or effort_cfg == "none":
                payload["thinking"] = {"type": "disabled"}
            else:
                thinking_enabled = True
                payload["thinking"] = {"type": "enabled"}
                if effort_cfg in ("low", "high", "max", "minimal", "medium", "xhigh", "ultra"):
                    payload["reasoning_effort"] = effort_cfg
        elif is_native_reasoner:
            thinking_enabled = True

        # DeepSeek API does not apply temperature when thinking mode is active
        if not thinking_enabled:
            payload["temperature"] = settings.AI_TEMPERATURE

        if json_mode and not is_native_reasoner:
            payload["response_format"] = {"type": "json_object"}

        return payload

    def _capture_deepseek_usage(self, data: Dict[str, Any]) -> None:
        usage = data.get("usage") or {}
        if not usage:
            return
        details = usage.get("completion_tokens_details") or {}
        prompt_details = usage.get("prompt_tokens_details") or {}
        cached_tok = usage.get("prompt_cache_hit_tokens") or prompt_details.get("cached_tokens") or 0
        reasoning_tok = details.get("reasoning_tokens") or 0
        self._record_usage(
            usage.get("prompt_tokens"),
            usage.get("completion_tokens"),
            usage.get("total_tokens"),
            cached_tokens=cached_tok,
            thinking_tokens=reasoning_tok,
        )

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

        payload = self._build_payload(messages, json_mode=False)
        url = f"{self._base_url}/chat/completions"

        async with acquire_ai_http_client() as client:
            try:
                response = await client.post(url, json=payload, headers=headers)
                # If upstream rejected the thinking/reasoning_effort parameter, retry once without them
                if response.status_code == 400 and ("thinking" in payload or "reasoning_effort" in payload):
                    fallback_payload = self._build_payload(messages, json_mode=False, include_thinking_control=False)
                    response = await client.post(url, json=fallback_payload, headers=headers)
            except httpx.TimeoutException as exc:
                raise TimeoutError(f"DeepSeek request timed out after {settings.AI_TIMEOUT_SECONDS}s") from exc
            except httpx.RequestError as exc:
                raise ConnectionError(f"DeepSeek connection failure: {str(exc)}") from exc

        if response.status_code == 429:
            raise RuntimeError("DeepSeek rate limit exceeded (HTTP 429).")

        if response.status_code != 200:
            logger.error(f"DeepSeek error {response.status_code}: {response.text}")
            raise RuntimeError(f"DeepSeek API responded with HTTP {response.status_code}")

        data = response.json()
        self._capture_deepseek_usage(data)
        try:
            choice = data["choices"][0]
            msg = choice.get("message", {})
            content = msg.get("content")
            if not content and msg.get("reasoning_content"):
                return msg["reasoning_content"]
            return content or ""
        except (KeyError, IndexError) as exc:
            raise ValueError(f"Malformed DeepSeek response structure: {data}") from exc

    async def generate_structured(
        self,
        prompt: str,
        response_schema: Type[T],
        system_prompt: Optional[str] = None,
    ) -> T:
        self.last_usage = None
        headers = self._get_headers()
        schema_instruction = (
            f"You MUST respond ONLY with a valid JSON object strictly matching this JSON schema:\n"
            f"{response_schema.model_json_schema()}"
        )
        full_system = f"{system_prompt}\n\n{schema_instruction}" if system_prompt else schema_instruction

        messages = [
            {"role": "system", "content": full_system},
            {"role": "user", "content": prompt},
        ]

        payload = self._build_payload(messages, json_mode=True)
        url = f"{self._base_url}/chat/completions"

        async with acquire_ai_http_client() as client:
            try:
                response = await client.post(url, json=payload, headers=headers)
                if response.status_code == 400 and ("thinking" in payload or "reasoning_effort" in payload):
                    fallback_payload = self._build_payload(messages, json_mode=True, include_thinking_control=False)
                    response = await client.post(url, json=fallback_payload, headers=headers)
            except httpx.TimeoutException as exc:
                raise TimeoutError(f"DeepSeek request timed out after {settings.AI_TIMEOUT_SECONDS}s") from exc
            except httpx.RequestError as exc:
                raise ConnectionError(f"DeepSeek connection failure: {str(exc)}") from exc

        if response.status_code == 429:
            raise RuntimeError("DeepSeek rate limit exceeded. Please wait a moment.")

        if response.status_code != 200:
            raise RuntimeError(f"DeepSeek API error (HTTP {response.status_code}): {response.text[:200]}")

        data = response.json()
        self._capture_deepseek_usage(data)
        try:
            choice = data["choices"][0]
            message_obj = choice.get("message", {})
            raw_text = message_obj.get("content")
            reasoning_text = message_obj.get("reasoning_content")
            refusal = message_obj.get("refusal")
            finish_reason = choice.get("finish_reason")
        except (KeyError, IndexError) as exc:
            raise ValueError(f"Malformed DeepSeek JSON response: {data}") from exc

        if refusal:
            raise RuntimeError(f"DeepSeek refused to generate response: {refusal}")

        # Recovery mechanism 1: If content is empty/whitespace (json_object blank-spaces edge case) and reasoning holds JSON
        if (raw_text is None or not str(raw_text).strip()) and reasoning_text:
            if "{" in reasoning_text and "}" in reasoning_text:
                logger.info("DeepSeek returned empty content but found JSON structure in reasoning_content; recovering.")
                raw_text = reasoning_text

        # Recovery mechanism 2: If json_object with thinking returned blank whitespace, retry once with thinking disabled
        if (raw_text is None or not str(raw_text).strip()) and payload.get("thinking", {}).get("type") == "enabled":
            retry_payload = self._build_payload(messages, json_mode=True, force_disable_thinking=True)
            async with acquire_ai_http_client() as retry_client:
                retry_resp = await retry_client.post(url, json=retry_payload, headers=headers)
                if retry_resp.status_code == 200:
                    retry_data = retry_resp.json()
                    self._capture_deepseek_usage(retry_data)
                    retry_choice = (retry_data.get("choices") or [{}])[0]
                    raw_text = (retry_choice.get("message") or {}).get("content")
                    finish_reason = retry_choice.get("finish_reason") or finish_reason

        if raw_text is None or not str(raw_text).strip():
            if finish_reason == "length":
                raise TimeoutError(
                    f"DeepSeek response truncated: output token limit ({payload.get('max_tokens', settings.AI_MAX_OUTPUT_TOKENS)}) exhausted before completion."
                )
            raise ValueError(f"DeepSeek returned empty content (finish_reason={finish_reason}).")

        return parse_structured_response(raw_text, response_schema, finish_reason=finish_reason)

    async def stream_text(
        self,
        prompt: str,
        system_prompt: Optional[str] = None,
    ) -> AsyncIterator[str]:
        if not self._has_valid_key():
            raise ValueError("DeepSeek API key is not configured.")
        messages = []
        if system_prompt:
            messages.append({"role": "system", "content": system_prompt})
        messages.append({"role": "user", "content": prompt})
        payload = self._build_payload(messages, json_mode=False)
        async for chunk in iter_openai_sse_chunks(
            f"{self._base_url}/chat/completions",
            payload,
            self._get_headers(),
            "DeepSeek",
        ):
            yield chunk

    async def check_connection(self) -> Dict[str, Any]:
        """
        Probes DeepSeek endpoint via zero-cost /models endpoint or quick probe.
        Verifies API key validity, lists accessible models, and measures latency.
        """
        if not self._has_valid_key():
            return {
                "available": False,
                "provider": self.provider_name,
                "model": self.model_name,
                "is_mock": False,
                "error": "DeepSeek API key is not configured. Please enter your API key in Settings.",
            }

        t0 = time.perf_counter()
        try:
            async with acquire_ai_http_client() as client:
                res = await client.get(
                    f"{self._base_url}/models",
                    headers=self._get_headers(),
                    timeout=8.0,
                )
                latency_ms = round((time.perf_counter() - t0) * 1000, 2)

                if res.status_code == 200:
                    data = res.json().get("data", [])
                    model_ids = [m.get("id") for m in data if isinstance(m, dict)]
                    return {
                        "available": True,
                        "provider": self.provider_name,
                        "model": self.model_name,
                        "is_mock": False,
                        "latency_ms": latency_ms,
                        "available_models": model_ids or self.SUPPORTED_MODELS,
                    }
                elif res.status_code == 401:
                    return {
                        "available": False,
                        "provider": self.provider_name,
                        "model": self.model_name,
                        "is_mock": False,
                        "error": "Invalid DeepSeek API key. Please check your credentials in Settings.",
                    }
                else:
                    return {
                        "available": False,
                        "provider": self.provider_name,
                        "model": self.model_name,
                        "is_mock": False,
                        "error": f"DeepSeek returned HTTP status {res.status_code}.",
                    }
        except httpx.TimeoutException:
            return {
                "available": False,
                "provider": self.provider_name,
                "model": self.model_name,
                "is_mock": False,
                "error": "Connection to DeepSeek timed out. Please try again.",
            }
        except Exception:
            return {
                "available": False,
                "provider": self.provider_name,
                "model": self.model_name,
                "is_mock": False,
                "error": "Unable to reach DeepSeek servers. Please check your network connection.",
            }
