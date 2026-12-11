"""
FastAC — Common Pydantic Response Schemas
"""

from typing import Optional, Any, Dict
from pydantic import BaseModel, Field


class HealthResponse(BaseModel):
    status: str = Field(default="healthy", description="Service health state")
    service: str = Field(default="FastAC Backend", description="Service identity")
    version: str = Field(default="1.0.0", description="Service version")
    timestamp: float = Field(..., description="Unix epoch timestamp")


class AIStatusResponse(BaseModel):
    provider: str = Field(..., description="Currently active AI provider")
    model: str = Field(..., description="Target model name")
    available: bool = Field(..., description="Whether the provider is reachable and active")
    is_mock: bool = Field(..., description="True if operating in simulated mock mode without API keys")
    details: Optional[Dict[str, Any]] = Field(default=None, description="Safe runtime metrics")

