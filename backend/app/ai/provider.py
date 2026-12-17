"""
FastAC — AI Provider Abstraction Interface
Defines the contract for all LLM providers (Mock, Google Gemini, OpenAI, etc.).
"""

from abc import ABC, abstractmethod
import asyncio
from contextlib import asynccontextmanager
import importlib.util
import json
from typing import Any, AsyncIterator, Dict, Optional, Type, TypeVar
import weakref
import httpx
from pydantic import BaseModel

from app.core.config import settings

T = TypeVar("T", bound=BaseModel)

_ORIGINAL_HTTPX_ASYNC_CLIENT = httpx.AsyncClient
_HTTP2_AVAILABLE = importlib.util.find_spec("h2") is not None
_POOLED_AI_CLIENTS: "weakref.WeakKeyDictionary[asyncio.AbstractEventLoop, httpx.AsyncClient]" = weakref.WeakKeyDictionary()


def _build_ai_timeout() -> httpx.Timeout:
    return httpx.Timeout(
        connect=5.0,
        read=settings.AI_TIMEOUT_SECONDS,
        write=15.0,
        pool=5.0,
    )


@asynccontextmanager
async def acquire_ai_http_client() -> AsyncIterator[httpx.AsyncClient]:
    """
    Yields a persistent loop-bound keep-alive httpx.AsyncClient for production/dev,
    while seamlessly creating a scoped client if httpx.AsyncClient is mocked in tests.
    """
    if httpx.AsyncClient is not _ORIGINAL_HTTPX_ASYNC_CLIENT:
        async with httpx.AsyncClient(timeout=settings.AI_TIMEOUT_SECONDS) as mocked_client:
            yield mocked_client
        return

    try:
        loop = asyncio.get_running_loop()
    except RuntimeError:
        async with httpx.AsyncClient(timeout=_build_ai_timeout()) as transient_client:
            yield transient_client
        return

    client = _POOLED_AI_CLIENTS.get(loop)
    if client is None or getattr(client, "is_closed", False):
        client = httpx.AsyncClient(
            http2=_HTTP2_AVAILABLE,
            limits=httpx.Limits(max_connections=100, max_keepalive_connections=30, keepalive_expiry=60.0),
            timeout=_build_ai_timeout(),
        )
        _POOLED_AI_CLIENTS[loop] = client
    yield client


async def close_ai_http_clients() -> None:
    """Closes all pooled AI HTTP clients cleanly on application shutdown."""
    for client in list(_POOLED_AI_CLIENTS.values()):
        try:
            if not getattr(client, "is_closed", False):
                await client.aclose()
        except Exception:
            pass
    _POOLED_AI_CLIENTS.clear()


async def iter_openai_sse_chunks(
    url: str,
    payload: Dict[str, Any],
    headers: Dict[str, str],
    provider_label: str,
) -> AsyncIterator[str]:
    """Shared SSE streaming parser for OpenAI-compatible chat completion endpoints."""
    stream_payload = {**payload, "stream": True}
    seen_content = False
    async with acquire_ai_http_client() as client:
        try:
            async with client.stream("POST", url, json=stream_payload, headers=headers) as resp:
                if resp.status_code == 429:
                    raise RuntimeError(f"{provider_label} rate limit exceeded (HTTP 429).")
                if resp.status_code != 200:
                    body = await resp.aread()
                    raise RuntimeError(
                        f"{provider_label} streaming error (HTTP {resp.status_code}): {body.decode('utf-8', errors='replace')[:200]}"
                    )
                async for line in resp.aiter_lines():
                    if not line:
                        continue
                    stripped = line.strip()
                    if not stripped.startswith("data:"):
                        continue
                    data_str = stripped[5:].strip()
                    if data_str == "[DONE]":
                        break
                    try:
                        chunk_json = json.loads(data_str)
                        choices = chunk_json.get("choices") or []
                        if not choices:
                            continue
                        delta = choices[0].get("delta") or {}
                        content_tok = delta.get("content")
                        if content_tok:
                            seen_content = True
                            yield str(content_tok)
                        elif not seen_content and delta.get("reasoning_content"):
                            # Skip raw thinking trace pollution while waiting for final content
                            continue
                    except Exception:
                        continue
        except httpx.TimeoutException as exc:
            raise TimeoutError(f"{provider_label} stream timed out after {settings.AI_TIMEOUT_SECONDS}s") from exc
        except httpx.RequestError as exc:
            raise ConnectionError(f"{provider_label} streaming connection failure: {exc}") from exc


class AIProvider(ABC):
    """
    Abstract Base Class defining the standard interface for LLM backends.
    """

    last_usage: Optional[Dict[str, int]] = None
    _is_byok: bool = False

    def is_configured(self) -> bool:
        """Checks locally whether this provider has credentials configured without firing an LLM call."""
        checker = getattr(self, "_has_valid_key", None)
        if callable(checker):
            return bool(checker())
        api_key = getattr(self, "_api_key", None)
        if api_key is not None:
            clean_key = str(api_key).strip()
            return bool(clean_key and not clean_key.startswith("your_"))
        return True

    def _record_usage(
        self,
        prompt_tokens: Optional[int],
        completion_tokens: Optional[int],
        total_tokens: Optional[int] = None,
        *,
        cached_tokens: int = 0,
        thinking_tokens: int = 0,
    ) -> None:
        """Captures provider-reported token counts (including cache hits and reasoning tokens) for downstream telemetry."""
        if prompt_tokens is None and completion_tokens is None and total_tokens is None:
            self.last_usage = None
            return
        p = int(prompt_tokens or 0)
        c = int(completion_tokens or 0)
        t = int(total_tokens) if total_tokens is not None else (p + c)
        self.last_usage = {
            "prompt_tokens": p,
            "completion_tokens": c,
            "total_tokens": t,
            "cached_tokens": int(cached_tokens or 0),
            "thinking_tokens": int(thinking_tokens or 0),
        }

    @property
    @abstractmethod
    def provider_name(self) -> str:
        """Name of the provider (e.g. 'mock', 'gemini', 'openai')."""
        pass

    @property
    @abstractmethod
    def model_name(self) -> str:
        """Name of the underlying LLM model."""
        pass

    @abstractmethod
    async def generate_text(
        self,
        prompt: str,
        system_prompt: Optional[str] = None,
    ) -> str:
        """
        Generates freeform text from the prompt.
        """
        pass

    async def stream_text(
        self,
        prompt: str,
        system_prompt: Optional[str] = None,
    ) -> AsyncIterator[str]:
        """Streams response chunks when supported, defaulting to single-chunk completion."""
        text = await self.generate_text(prompt=prompt, system_prompt=system_prompt)
        if text:
            yield text

    @abstractmethod
    async def generate_structured(
        self,
        prompt: str,
        response_schema: Type[T],
        system_prompt: Optional[str] = None,
    ) -> T:
        """
        Generates structured data conforming to the given Pydantic schema.
        """
        pass

    @abstractmethod
    async def check_connection(self) -> Dict[str, Any]:
        """
        Validates connectivity to the provider endpoint without exposing secrets.
        Returns a dict with 'available': bool and metadata.
        """
        pass

