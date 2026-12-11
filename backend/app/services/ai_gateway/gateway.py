"""
FastAC — Production AI Gateway & Observability Engine
Orchestrates model cascades, executes resilient fallbacks, standardizes OpenTelemetry
GenAI telemetry, calculates exact dynamic token costs, and emits correlation headers.
"""

import json
import time
from typing import Any, Dict, List, Optional, Type, TypeVar
from fastapi import HTTPException, Request, Response, status
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.provider import AIProvider
from app.core.config import settings
from app.core.logging import logger
from app.services.analytics.event_collector import EventCollector
from app.services.analytics.failure_classifier import classify_ai_error, classify_otel_error
from app.services.pricing_registry import ModelPricingRegistry

T = TypeVar("T", bound=BaseModel)


class AIGateway:
    """
    Enterprise AI Gateway adhering to OpenTelemetry GenAI Semantic Conventions.
    Manages multi-provider cascading, error classification, latency metrics, and cost tracing.
    """

    @classmethod
    def resolve_cascade_waterfall(
        cls,
        primary_provider: Optional[AIProvider],
        is_free_tier: bool = False,
    ) -> List[AIProvider]:
        """
        Builds an ordered waterfall of AIProvider candidates for the request.
        - Free Tier: strictly routes to zero-cost open models.
        - Paid Tiers (Core / AutoPilot / Admin): cascades across configured high-speed models:
          Primary -> DeepSeek -> Gemini -> OpenRouter.
        """
        candidates: List[AIProvider] = []
        if primary_provider is not None:
            candidates.append(primary_provider)

        primary_name = (getattr(primary_provider, "provider_name", "") or "").lower().strip()
        primary_model = (getattr(primary_provider, "model_name", "") or "").lower().strip()

        # Never cascade test mock / timeout providers onto live external LLM APIs
        if primary_name in ("mock", "timeout_mock") or primary_name.endswith("_mock"):
            return candidates

        # Free tier constraint
        if is_free_tier or ":free" in primary_model:
            if settings.OPENROUTER_API_KEY and not settings.OPENROUTER_API_KEY.startswith("your_"):
                try:
                    from app.ai.openrouter_provider import OpenRouterProvider
                    alt_model = "openrouter/free" if "cohere" in primary_model else "cohere/north-mini-code:free"
                    if alt_model != primary_model:
                        candidates.append(OpenRouterProvider(model_name=alt_model))
                except Exception as e:
                    logger.debug("Failed initializing OpenRouter free candidate: %s", e)
            return candidates

        # Paid Tiers: Cascade across available platform models configured in settings (.env)
        # 1. Fall back to DeepSeek if not already primary
        if primary_name != "deepseek" and settings.DEEPSEEK_API_KEY and not settings.DEEPSEEK_API_KEY.startswith("your_"):
            try:
                from app.ai.deepseek_provider import DeepSeekProvider
                candidates.append(DeepSeekProvider(model_name=settings.DEEPSEEK_MODEL))
            except Exception as e:
                logger.debug("Failed initializing DeepSeek fallback candidate: %s", e)

        # 2. Fall back to Gemini if not already primary
        if primary_name != "gemini" and settings.GEMINI_API_KEY and not settings.GEMINI_API_KEY.startswith("your_"):
            try:
                from app.ai.gemini_provider import GeminiProvider
                candidates.append(GeminiProvider(model_name=settings.GEMINI_MODEL))
            except Exception as e:
                logger.debug("Failed initializing Gemini fallback candidate: %s", e)

        # 3. Fall back to OpenRouter if not already primary
        if primary_name != "openrouter" and settings.OPENROUTER_API_KEY and not settings.OPENROUTER_API_KEY.startswith("your_"):
            try:
                from app.ai.openrouter_provider import OpenRouterProvider
                candidates.append(OpenRouterProvider(model_name=settings.OPENROUTER_MODEL))
            except Exception as e:
                logger.debug("Failed initializing OpenRouter fallback candidate: %s", e)

        return candidates

    @classmethod
    async def execute_structured(
        cls,
        prompt: str,
        response_schema: Type[T],
        system_prompt: Optional[str] = None,
        primary_provider: Optional[AIProvider] = None,
        is_free_tier: bool = False,
        user_id: Optional[str] = None,
        request: Optional[Request] = None,
        response: Optional[Response] = None,
        db: Optional[AsyncSession] = None,
        feature_name: str = "generate",
        event_name: str = "code_generated",
    ) -> T:
        """Executes a structured generation task through the cascade waterfall."""
        return await cls._execute_cascade(
            prompt=prompt,
            response_schema=response_schema,
            system_prompt=system_prompt,
            primary_provider=primary_provider,
            is_free_tier=is_free_tier,
            user_id=user_id,
            request=request,
            response=response,
            db=db,
            feature_name=feature_name,
            event_name=event_name,
        )

    @classmethod
    async def execute_text(
        cls,
        prompt: str,
        system_prompt: Optional[str] = None,
        primary_provider: Optional[AIProvider] = None,
        is_free_tier: bool = False,
        user_id: Optional[str] = None,
        request: Optional[Request] = None,
        response: Optional[Response] = None,
        db: Optional[AsyncSession] = None,
        feature_name: str = "generate",
        event_name: str = "code_generated",
    ) -> str:
        """Executes a freeform text generation task through the cascade waterfall."""
        return await cls._execute_cascade(
            prompt=prompt,
            response_schema=None,
            system_prompt=system_prompt,
            primary_provider=primary_provider,
            is_free_tier=is_free_tier,
            user_id=user_id,
            request=request,
            response=response,
            db=db,
            feature_name=feature_name,
            event_name=event_name,
        )

    @classmethod
    async def _execute_cascade(
        cls,
        prompt: str,
        response_schema: Optional[Type[T]] = None,
        system_prompt: Optional[str] = None,
        primary_provider: Optional[AIProvider] = None,
        is_free_tier: bool = False,
        user_id: Optional[str] = None,
        request: Optional[Request] = None,
        response: Optional[Response] = None,
        db: Optional[AsyncSession] = None,
        feature_name: str = "generate",
        event_name: str = "code_generated",
    ) -> Any:
        """
        Core cascade execution runner shared across structured and text generation workflows.
        Captures attempt trail, provider-reported token usage, cost, and correlation headers.
        """
        candidates = cls.resolve_cascade_waterfall(primary_provider, is_free_tier=is_free_tier)
        if not candidates:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="No healthy AI provider is configured or available.",
            )

        cascade_trail: List[Dict[str, Any]] = []
        overall_t0 = time.perf_counter()
        request_id = None
        if request is not None:
            state = getattr(request, "state", None)
            if state is not None:
                request_id = getattr(state, "request_id", None)
            if not request_id and hasattr(request, "headers") and request.headers:
                request_id = request.headers.get("x-request-id")

        last_err: Optional[Exception] = None
        last_legacy_cat: str = "PROVIDER_ERROR"
        last_otel_type: str = "provider_error"

        for hop_idx, provider_candidate in enumerate(candidates, start=1):
            hop_t0 = time.perf_counter()
            p_name = getattr(provider_candidate, "provider_name", "unknown")
            m_name = getattr(provider_candidate, "model_name", "unknown")

            try:
                if response_schema is not None:
                    result = await provider_candidate.generate_structured(
                        prompt=prompt,
                        response_schema=response_schema,
                        system_prompt=system_prompt,
                    )
                else:
                    result = await provider_candidate.generate_text(
                        prompt=prompt,
                        system_prompt=system_prompt,
                    )
                hop_duration_ms = int((time.perf_counter() - hop_t0) * 1000)
                overall_duration_ms = int((time.perf_counter() - overall_t0) * 1000)

                cascade_trail.append({
                    "attempt": hop_idx,
                    "provider": p_name,
                    "model": m_name,
                    "duration_ms": hop_duration_ms,
                    "status": "success",
                    "finish_reason": "stop",
                })

                # Prefer actual provider-reported token usage; fall back to length estimate only when absent
                usage_meta = getattr(provider_candidate, "last_usage", None)
                if isinstance(usage_meta, dict) and (usage_meta.get("prompt_tokens") or usage_meta.get("completion_tokens")):
                    prompt_tokens = int(usage_meta.get("prompt_tokens") or 1)
                    completion_tokens = int(usage_meta.get("completion_tokens") or 1)
                    total_tokens = int(usage_meta.get("total_tokens") or (prompt_tokens + completion_tokens))
                else:
                    prompt_text = (system_prompt or "") + prompt
                    result_text = result.model_dump_json() if hasattr(result, "model_dump_json") else str(result)
                    prompt_tokens = max(1, len(prompt_text) // 4)
                    completion_tokens = max(1, len(result_text) // 4)
                    total_tokens = prompt_tokens + completion_tokens

                cost_info = ModelPricingRegistry.calculate_cost(
                    provider=p_name,
                    model_id=m_name,
                    prompt_tokens=prompt_tokens,
                    completion_tokens=completion_tokens,
                )
                cost_usd = cost_info["total_cost_usd"]

                if request is not None:
                    request.state.ai_meta = {
                        "provider": p_name,
                        "model": m_name,
                        "fallback_used": (hop_idx > 1),
                        "cascade_hops": hop_idx,
                        "latency_ms": overall_duration_ms,
                        "prompt_tokens": prompt_tokens,
                        "completion_tokens": completion_tokens,
                        "cost_usd": cost_usd,
                    }

                if response is not None:
                    response.headers["X-FastAC-Provider"] = str(p_name)
                    response.headers["X-FastAC-Model"] = str(m_name)
                    response.headers["X-FastAC-Cascade-Hop"] = str(hop_idx)
                    response.headers["X-FastAC-Fallback-Used"] = "true" if hop_idx > 1 else "false"
                    response.headers["X-FastAC-Latency"] = str(overall_duration_ms)
                    response.headers["X-FastAC-Cost"] = f"{cost_usd:.6f}"

                if db is not None:
                    try:
                        trail_json = json.dumps(cascade_trail)
                        await EventCollector.record_server_event(
                            db=db,
                            event_name=event_name,
                            user_id=user_id,
                            feature_name=feature_name,
                            duration_ms=overall_duration_ms,
                            success=True,
                            model_identifier=m_name,
                            provider=p_name,
                            prompt_tokens=prompt_tokens,
                            completion_tokens=completion_tokens,
                            token_usage=total_tokens,
                            cost_usd=cost_usd,
                            cascade_trail_json=trail_json,
                            request_id=request_id,
                        )

                        if hop_idx > 1:
                            await EventCollector.record_server_event(
                                db=db,
                                event_name="ai_fallback_triggered",
                                user_id=user_id,
                                feature_name=feature_name,
                                duration_ms=hop_duration_ms,
                                success=True,
                                model_identifier=m_name,
                                provider=p_name,
                                request_id=request_id,
                                cascade_trail_json=trail_json,
                            )
                    except Exception as db_err:
                        logger.warning("Failed recording AI success telemetry: %s", db_err)

                return result

            except Exception as err:
                hop_duration_ms = int((time.perf_counter() - hop_t0) * 1000)
                last_err = err
                legacy_cat = classify_ai_error(err)
                otel_type, sanitized_msg = classify_otel_error(err)
                last_legacy_cat = legacy_cat
                last_otel_type = otel_type

                logger.warning(
                    "AI Gateway: Hop %d (%s/%s) failed in %dms: [%s] %s",
                    hop_idx,
                    p_name,
                    m_name,
                    hop_duration_ms,
                    otel_type,
                    sanitized_msg,
                )

                cascade_trail.append({
                    "attempt": hop_idx,
                    "provider": p_name,
                    "model": m_name,
                    "duration_ms": hop_duration_ms,
                    "status": "failed",
                    "error_type": otel_type,
                    "error_message": sanitized_msg,
                })

                if db is not None:
                    try:
                        await EventCollector.record_server_event(
                            db=db,
                            event_name="ai_model_failure",
                            user_id=user_id,
                            feature_name=feature_name,
                            duration_ms=hop_duration_ms,
                            success=False,
                            failure_category=legacy_cat,
                            error_type=otel_type,
                            error_message=sanitized_msg,
                            model_identifier=m_name,
                            provider=p_name,
                            request_id=request_id,
                        )
                    except Exception as log_err:
                        logger.warning("Failed recording hop failure event: %s", log_err)

                continue

        overall_duration_ms = int((time.perf_counter() - overall_t0) * 1000)
        trail_json = json.dumps(cascade_trail)

        if response is not None:
            response.headers["X-FastAC-Error-Category"] = str(last_legacy_cat)
            response.headers["X-FastAC-Cascade-Hop"] = str(len(cascade_trail))
            response.headers["X-FastAC-Fallback-Used"] = "true" if len(cascade_trail) > 1 else "false"
            response.headers["X-FastAC-Latency"] = str(overall_duration_ms)

        if db is not None:
            try:
                await EventCollector.record_server_event(
                    db=db,
                    event_name="ai_request_failed",
                    user_id=user_id,
                    feature_name=feature_name,
                    duration_ms=overall_duration_ms,
                    success=False,
                    failure_category=last_legacy_cat,
                    error_type=last_otel_type,
                    error_message=str(last_err)[:500] if last_err else None,
                    cascade_trail_json=trail_json,
                    request_id=request_id,
                )
                if len(cascade_trail) > 1:
                    await EventCollector.record_server_event(
                        db=db,
                        event_name="ai_fallback_triggered",
                        user_id=user_id,
                        feature_name=feature_name,
                        duration_ms=overall_duration_ms,
                        success=False,
                        failure_category=last_legacy_cat,
                        error_type=last_otel_type,
                        error_message=str(last_err)[:500] if last_err else None,
                        request_id=request_id,
                        cascade_trail_json=trail_json,
                    )
            except Exception as db_err:
                logger.warning("Failed recording AI terminal failure telemetry: %s", db_err)

        if isinstance(last_err, TimeoutError) or last_legacy_cat == "TIMEOUT":
            raise HTTPException(
                status_code=status.HTTP_504_GATEWAY_TIMEOUT,
                detail=f"All AI providers timed out after {len(cascade_trail)} attempts.",
            )

        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"AI model generation failed ({last_legacy_cat}): {str(last_err)}",
        )
