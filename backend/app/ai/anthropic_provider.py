"""
FastAC — Anthropic (Claude) AI Provider Implementation
Integrates with Anthropic Messages API.
Reference: https://platform.claude.com/docs/en/home
"""

from typing import Any, Dict, Optional, Type, TypeVar
import httpx
from pydantic import BaseModel
from app.ai.provider import AIProvider, acquire_ai_http_client
from app.ai.parsers.response_parser import parse_structured_response
from app.core.config import settings
from app.core.logging import logger

T = TypeVar("T", bound=BaseModel)


DEFAULT_ANTHROPIC_MODEL = "claude-sonnet-5-5"
DEPRECATED_ANTHROPIC_REMAPS: Dict[str, str] = {
    "claude-3-5-sonnet-20241022": "claude-sonnet-5-5",
    "claude-3-5-sonnet-latest": "claude-sonnet-5-5",
    "claude-3-7-sonnet-20250219": "claude-sonnet-5-5",
    "claude-3-5-haiku-20241022": "claude-haiku-5-5",
}


class AnthropicProvider(AIProvider):
    """
    Anthropic Claude API implementation using Messages API.
    """

    def __init__(
        self,
        api_key: Optional[str] = None,
        model_name: Optional[str] = None,
        base_url: Optional[str] = None,
    ):
        raw_key = api_key.strip() if (api_key and isinstance(api_key, str)) else None
        self._api_key = raw_key or settings.ANTHROPIC_API_KEY
        raw_model = (model_name or settings.ANTHROPIC_MODEL or DEFAULT_ANTHROPIC_MODEL).strip()
        self._model_name = DEPRECATED_ANTHROPIC_REMAPS.get(raw_model.lower(), raw_model)
        self._base_url = (
            base_url
            or settings.ANTHROPIC_BASE_URL
            or "https://api.anthropic.com/v1"
        ).rstrip("/")

    @property
    def provider_name(self) -> str:
        return "anthropic"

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
                "Anthropic API key is not configured. Please add your key in Settings > Bring Your Own Key."
            )
        return {
            "x-api-key": self._api_key,
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
        }

    async def generate_text(
        self,
        prompt: str,
        system_prompt: Optional[str] = None,
        output_config: Optional[Dict[str, Any]] = None,
    ) -> str:
        self.last_usage = None
        headers = self._get_headers()
        payload: Dict[str, Any] = {
            "model": self._model_name,
            "max_tokens": settings.AI_MAX_OUTPUT_TOKENS,
            "messages": [{"role": "user", "content": prompt}],
        }
        if system_prompt:
            payload["system"] = system_prompt
        if output_config is not None:
            payload["output_config"] = output_config

        url = f"{self._base_url}/messages"

        async with acquire_ai_http_client() as client:
            try:
                response = await client.post(url, json=payload, headers=headers)
                # Fall back cleanly if model/endpoint rejects native output_config structured format
                if response.status_code == 400 and "output_config" in payload:
                    fallback_payload = {k: v for k, v in payload.items() if k != "output_config"}
                    response = await client.post(url, json=fallback_payload, headers=headers)
            except httpx.TimeoutException as exc:
                raise TimeoutError(f"Claude request timed out after {settings.AI_TIMEOUT_SECONDS}s") from exc
            except httpx.RequestError as exc:
                raise ConnectionError(f"Claude connection failure: {str(exc)}") from exc

        if response.status_code == 429:
            raise RuntimeError("Claude rate limit exceeded (HTTP 429).")

        if response.status_code != 200:
            logger.error(f"Claude error {response.status_code}: {response.text}")
            raise RuntimeError(f"Claude API responded with HTTP {response.status_code}")

        data = response.json()
        usage = data.get("usage") or {}
        if usage:
            self._record_usage(usage.get("input_tokens"), usage.get("output_tokens"))
        try:
            return data["content"][0]["text"]
        except (KeyError, IndexError) as exc:
            raise ValueError(f"Malformed Claude response structure: {data}") from exc

    async def generate_structured(
        self,
        prompt: str,
        response_schema: Type[T],
        system_prompt: Optional[str] = None,
    ) -> T:
        json_schema = response_schema.model_json_schema()
        schema_instruction = (
            f"You MUST respond ONLY with a valid, pure JSON object strictly conforming to this schema:\n"
            f"{json_schema}\n"
            f"Do not include markdown codeblocks or any commentary outside the JSON object."
        )
        full_system = f"{system_prompt}\n\n{schema_instruction}" if system_prompt else schema_instruction
        output_cfg = {
            "format": {
                "type": "json_schema",
                "schema": json_schema,
            }
        }

        raw_text = await self.generate_text(prompt, system_prompt=full_system, output_config=output_cfg)
        return parse_structured_response(raw_text, response_schema)

    async def check_connection(self) -> Dict[str, Any]:
        if not self._has_valid_key():
            return {
                "available": False,
                "provider": self.provider_name,
                "model": self.model_name,
                "is_mock": False,
                "error": "Claude API key is not configured. Please enter your API key in Settings.",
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
                friendly = "Invalid Anthropic API key. Please check your BYOK key in Settings."
            elif "404" in msg:
                friendly = f"Anthropic model '{self.model_name}' not found. Update model selection in Settings."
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
                "error": "Unable to reach Claude servers. Please verify your API key and connection.",
            }

