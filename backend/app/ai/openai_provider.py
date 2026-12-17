"""
FastAC — OpenAI / Compatible Provider Implementation
Supports OpenAI models (gpt-4o, gpt-4o-mini) and OpenAI-compatible endpoints (Groq, DeepSeek, LocalAI).
"""

from typing import Any, Dict, Optional, Type, TypeVar
import asyncio
import httpx
from pydantic import BaseModel
from app.ai.provider import AIProvider, acquire_ai_http_client
from app.ai.parsers.response_parser import parse_structured_response
from app.core.config import settings
from app.core.logging import logger

T = TypeVar("T", bound=BaseModel)


class OpenAIProvider(AIProvider):
    """
    OpenAI Chat Completions API implementation with JSON Mode support.
    """

    def __init__(
        self,
        api_key: Optional[str] = None,
        model_name: Optional[str] = None,
        base_url: Optional[str] = None,
    ):
        raw_key = api_key.strip() if (api_key and isinstance(api_key, str)) else None
        self._api_key = raw_key or settings.OPENAI_API_KEY
        self._model_name = model_name or settings.OPENAI_MODEL or "gpt-4o-mini"
        self._base_url = (
            base_url
            or "https://api.openai.com/v1"
        ).rstrip("/")

    @property
    def provider_name(self) -> str:
        return "openai"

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
                "OpenAI API key is not configured. Please add your key in Settings > Bring Your Own Key."
            )
        return {
            "Authorization": f"Bearer {self._api_key}",
            "Content-Type": "application/json",
        }

    def _is_reasoning_model(self) -> bool:
        m = (self._model_name or "").lower()
        return m.startswith(("o1", "o3", "o4", "gpt-5", "gpt-6"))

    async def _post_openai_chat(
        self,
        url: str,
        payload: Dict[str, Any],
        headers: Dict[str, str],
    ) -> httpx.Response:
        async with acquire_ai_http_client() as client:
            try:
                response = await client.post(url, json=payload, headers=headers)
                if response.status_code == 400 and ("temperature" in payload or "reasoning_effort" in payload):
                    err_low = response.text.lower()
                    if "temperature" in err_low or "reasoning_effort" in err_low or "unsupported_parameter" in err_low:
                        fallback_payload = {
                            k: v for k, v in payload.items() if k not in ("temperature", "reasoning_effort")
                        }
                        response = await client.post(url, json=fallback_payload, headers=headers)
                return response
            except httpx.TimeoutException as exc:
                raise TimeoutError(f"OpenAI request timed out after {settings.AI_TIMEOUT_SECONDS}s") from exc
            except httpx.RequestError as exc:
                raise ConnectionError(f"OpenAI connection failure: {str(exc)}") from exc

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

        payload: Dict[str, Any] = {
            "model": self._model_name,
            "messages": messages,
            "max_tokens": settings.AI_MAX_OUTPUT_TOKENS,
        }
        if self._is_reasoning_model():
            payload["reasoning_effort"] = "low"
        else:
            payload["temperature"] = settings.AI_TEMPERATURE

        url = f"{self._base_url}/chat/completions"

        response = await self._post_openai_chat(url, payload, headers)

        if response.status_code == 429:
            raise RuntimeError("OpenAI rate limit exceeded (HTTP 429).")

        if response.status_code != 200:
            logger.error(f"OpenAI error {response.status_code}: {response.text}")
            raise RuntimeError(f"OpenAI API responded with HTTP {response.status_code}")

        data = response.json()
        usage = data.get("usage") or {}
        if usage:
            self._record_usage(usage.get("prompt_tokens"), usage.get("completion_tokens"), usage.get("total_tokens"))
        try:
            return data["choices"][0]["message"]["content"]
        except (KeyError, IndexError) as exc:
            raise ValueError(f"Malformed OpenAI response structure: {data}") from exc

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

        payload: Dict[str, Any] = {
            "model": self._model_name,
            "messages": messages,
            "max_tokens": settings.AI_MAX_OUTPUT_TOKENS,
            "response_format": {"type": "json_object"},
        }
        if self._is_reasoning_model():
            payload["reasoning_effort"] = "low"
        else:
            payload["temperature"] = settings.AI_TEMPERATURE

        url = f"{self._base_url}/chat/completions"

        response = await self._post_openai_chat(url, payload, headers)

        if response.status_code == 429:
            raise RuntimeError("OpenAI rate limit exceeded. Please wait a moment.")

        if response.status_code != 200:
            raise RuntimeError(f"OpenAI API error (HTTP {response.status_code})")

        data = response.json()
        usage = data.get("usage") or {}
        if usage:
            self._record_usage(usage.get("prompt_tokens"), usage.get("completion_tokens"), usage.get("total_tokens"))
        try:
            choice = data["choices"][0]
            message_obj = choice.get("message", {})
            raw_text = message_obj.get("content")
            refusal = message_obj.get("refusal")
            finish_reason = choice.get("finish_reason")
        except (KeyError, IndexError) as exc:
            raise ValueError(f"Malformed OpenAI JSON response: {data}") from exc

        if refusal:
            raise RuntimeError(f"OpenAI refused to generate response: {refusal}")

        if raw_text is None or not str(raw_text).strip():
            if finish_reason == "length":
                raise TimeoutError(
                    f"OpenAI response truncated: output token limit ({settings.AI_MAX_OUTPUT_TOKENS}) exhausted before completion."
                )
            raise ValueError(f"OpenAI returned empty content (finish_reason={finish_reason}).")

        return parse_structured_response(raw_text, response_schema, finish_reason=finish_reason)

    async def check_connection(self) -> Dict[str, Any]:
        if not self._has_valid_key():
            return {
                "available": False,
                "provider": self.provider_name,
                "model": self.model_name,
                "is_mock": False,
                "error": "OpenAI API key is not configured. Please enter your API key in Settings.",
            }
        try:
            resp = await asyncio.wait_for(
                self.generate_text("Say 'OK'", system_prompt="Reply with 'OK'"),
                timeout=5.0,
            )
            return {
                "available": True,
                "provider": self.provider_name,
                "model": self.model_name,
                "is_mock": False,
                "sample_response": resp[:20].strip(),
            }
        except asyncio.TimeoutError:
            return {
                "available": False,
                "provider": self.provider_name,
                "model": self.model_name,
                "is_mock": False,
                "error": "Connection to OpenAI timed out. Please try again.",
            }
        except RuntimeError as exc:
            msg = str(exc)
            if "401" in msg or "403" in msg:
                friendly = f"Invalid {self.provider_name.upper()} API key. Please verify your key in Settings."
            elif "404" in msg:
                friendly = f"Model '{self.model_name}' not found on {self.provider_name.upper()}."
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
                "error": "Unable to reach OpenAI servers. Please verify your API key and connection.",
            }

