"""
FastAC — AI Provider Abstraction Interface
Defines the contract for all LLM providers (Mock, Google Gemini, OpenAI, etc.).
"""

from abc import ABC, abstractmethod
from typing import Any, Dict, Optional, Type, TypeVar
from pydantic import BaseModel

T = TypeVar("T", bound=BaseModel)


class AIProvider(ABC):
    """
    Abstract Base Class defining the standard interface for LLM backends.
    """

    last_usage: Optional[Dict[str, int]] = None

    def _record_usage(
        self,
        prompt_tokens: Optional[int],
        completion_tokens: Optional[int],
        total_tokens: Optional[int] = None,
    ) -> None:
        """Captures provider-reported token counts for downstream telemetry."""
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

