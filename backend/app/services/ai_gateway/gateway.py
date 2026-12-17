"""
FastAC — Production AI Gateway & Observability Engine
Orchestrates model cascades, executes resilient fallbacks, standardizes OpenTelemetry
GenAI telemetry, calculates exact dynamic token costs, and emits correlation headers.
"""

import asyncio
import json
import time
from typing import Any, AsyncIterator, Dict, List, Optional, Type, TypeVar
from fastapi import HTTPException, Request, Response, status
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.provider import AIProvider
from app.ai.openrouter_provider import FREE_MODEL_CASCADE, is_free_openrouter_model
from app.core.config import settings
from app.core.logging import logger
from app.core.metrics import metrics
from app.services.analytics.event_collector import EventCollector
from app.services.analytics.failure_classifier import classify_ai_error, classify_otel_error
from app.services.pricing_registry import ModelPricingRegistry

T = TypeVar("T", bound=BaseModel)


class ClientDisconnectedError(Exception):
    """Raised when the HTTP caller disconnects before upstream AI generation finishes."""
    pass


async def _await_with_disconnect_and_timeout(
    coro: Any,
    request: Optional[Request],
    timeout_seconds: float,
) -> Any:
    """
    Executes an upstream AI call within the remaining cascade budget while
    polling request.is_disconnected() so cancelled clients abort upstream work.
    """
    task = asyncio.create_task(coro)
    disconnect_checker = getattr(request, "is_disconnected", None) if request is not None else None
    watcher: Optional[asyncio.Task] = None

    async def _watch_disconnect() -> None:
        while not task.done():
            try:
                if await disconnect_checker():
                    return
            except Exception:
                return
            await asyncio.sleep(0.2)

    try:
        if callable(disconnect_checker):
            watcher = asyncio.create_task(_watch_disconnect())
            done, _ = await asyncio.wait(
                {task, watcher},
                timeout=max(0.1, timeout_seconds),
                return_when=asyncio.FIRST_COMPLETED,
            )
            if watcher in done and not task.done():
                task.cancel()
                try:
                    await task
                except (asyncio.CancelledError, Exception):
                    pass
                raise ClientDisconnectedError("Client disconnected during AI generation.")
            if task not in done:
                task.cancel()
                try:
                    await task
                except (asyncio.CancelledError, Exception):
                    pass
                raise TimeoutError(f"AI cascade timeout budget exceeded ({timeout_seconds:.1f}s).")
            return task.result()
        return await asyncio.wait_for(task, timeout=max(0.1, timeout_seconds))
    except asyncio.TimeoutError as exc:
        if not task.done():
            task.cancel()
            try:
                await task
            except (asyncio.CancelledError, Exception):
                pass
        raise TimeoutError(f"AI cascade timeout budget exceeded ({timeout_seconds:.1f}s).") from exc
    finally:
        if watcher is not None and not watcher.done():
            watcher.cancel()
            try:
                await watcher
            except (asyncio.CancelledError, Exception):
                pass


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
        is_byok: bool = False,
    ) -> List[AIProvider]:
        """
        Builds an ordered waterfall of AIProvider candidates for the request.
        - BYOK: strictly isolates execution to the user's supplied provider instance.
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

        # BYOK requests must never fall back onto server-paid provider keys
        if is_byok or bool(getattr(primary_provider, "_is_byok", False)):
            return candidates

        # Free tier constraint: never cascade onto paid models (DeepSeek, Gemini, paid OpenRouter)
        if is_free_tier or is_free_openrouter_model(primary_model):
            if settings.OPENROUTER_API_KEY and not settings.OPENROUTER_API_KEY.startswith("your_"):
                try:
                    from app.ai.openrouter_provider import OpenRouterProvider
                    for alt_model in FREE_MODEL_CASCADE:
                        if alt_model.lower() != primary_model:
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
        request_has_byok = bool(
            request is not None
            and getattr(request, "headers", None)
            and (request.headers.get("x-fastac-api-key") or "").strip()
        )
        is_byok_request = request_has_byok or bool(getattr(primary_provider, "_is_byok", False))
        if is_byok_request:
            candidates = [primary_provider] if primary_provider is not None else []
        else:
            candidates = cls.resolve_cascade_waterfall(
                primary_provider,
                is_free_tier=is_free_tier,
            )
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
        total_budget = float(getattr(settings, "AI_CASCADE_TOTAL_TIMEOUT_SECONDS", 45.0))

        for hop_idx, provider_candidate in enumerate(candidates, start=1):
            remaining_budget = total_budget - (time.perf_counter() - overall_t0)
            if remaining_budget <= 0.25:
                last_err = TimeoutError(f"Total AI cascade budget of {total_budget:.0f}s exhausted.")
                last_legacy_cat = "TIMEOUT"
                last_otel_type = "timeout"
                break

            hop_t0 = time.perf_counter()
            p_name = getattr(provider_candidate, "provider_name", "unknown")
            m_name = getattr(provider_candidate, "model_name", "unknown")

            try:
                if response_schema is not None:
                    coro = provider_candidate.generate_structured(
                        prompt=prompt,
                        response_schema=response_schema,
                        system_prompt=system_prompt,
                    )
                else:
                    coro = provider_candidate.generate_text(
                        prompt=prompt,
                        system_prompt=system_prompt,
                    )
                result = await _await_with_disconnect_and_timeout(
                    coro,
                    request=request,
                    timeout_seconds=remaining_budget,
                )
                hop_elapsed_sec = time.perf_counter() - hop_t0
                hop_duration_ms = int(hop_elapsed_sec * 1000)
                overall_duration_ms = int((time.perf_counter() - overall_t0) * 1000)

                metrics.inc_counter(
                    "fastac_ai_requests_total",
                    provider=p_name,
                    model=m_name,
                    hop=str(hop_idx),
                    outcome="success",
                )
                metrics.observe_histogram(
                    "fastac_ai_request_duration_seconds",
                    hop_elapsed_sec,
                    provider=p_name,
                    outcome="success",
                )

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
                cached_tokens = 0
                thinking_tokens = 0
                if isinstance(usage_meta, dict) and (usage_meta.get("prompt_tokens") or usage_meta.get("completion_tokens")):
                    prompt_tokens = int(usage_meta.get("prompt_tokens") or 1)
                    completion_tokens = int(usage_meta.get("completion_tokens") or 1)
                    total_tokens = int(usage_meta.get("total_tokens") or (prompt_tokens + completion_tokens))
                    cached_tokens = int(usage_meta.get("cached_tokens") or 0)
                    thinking_tokens = int(usage_meta.get("thinking_tokens") or 0)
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
                    cached_tokens=cached_tokens,
                    thinking_tokens=thinking_tokens,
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

                try:
                    trail_json = json.dumps(cascade_trail)
                    await EventCollector.enqueue_or_record_server_event(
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
                        await EventCollector.enqueue_or_record_server_event(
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

            except ClientDisconnectedError:
                hop_elapsed_sec = time.perf_counter() - hop_t0
                metrics.inc_counter(
                    "fastac_ai_requests_total",
                    provider=p_name,
                    model=m_name,
                    hop=str(hop_idx),
                    outcome="client_cancelled",
                )
                metrics.observe_histogram(
                    "fastac_ai_request_duration_seconds",
                    hop_elapsed_sec,
                    provider=p_name,
                    outcome="client_cancelled",
                )
                await EventCollector.enqueue_or_record_server_event(
                    db=db,
                    event_name="ai_request_cancelled",
                    user_id=user_id,
                    feature_name=feature_name,
                    duration_ms=int(hop_elapsed_sec * 1000),
                    success=False,
                    failure_category="CLIENT_DISCONNECTED",
                    error_type="client_cancelled",
                    model_identifier=m_name,
                    provider=p_name,
                    request_id=request_id,
                )
                raise HTTPException(status_code=499, detail="Client disconnected before generation completed.")

            except Exception as err:
                hop_elapsed_sec = time.perf_counter() - hop_t0
                hop_duration_ms = int(hop_elapsed_sec * 1000)
                last_err = err
                legacy_cat = classify_ai_error(err)
                otel_type, sanitized_msg = classify_otel_error(err)
                last_legacy_cat = legacy_cat
                last_otel_type = otel_type

                metrics.inc_counter(
                    "fastac_ai_requests_total",
                    provider=p_name,
                    model=m_name,
                    hop=str(hop_idx),
                    outcome="error",
                )
                metrics.observe_histogram(
                    "fastac_ai_request_duration_seconds",
                    hop_elapsed_sec,
                    provider=p_name,
                    outcome="error",
                )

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

                try:
                    await EventCollector.enqueue_or_record_server_event(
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

        try:
            await EventCollector.enqueue_or_record_server_event(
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
                await EventCollector.enqueue_or_record_server_event(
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

    @classmethod
    async def stream_text(
        cls,
        prompt: str,
        system_prompt: Optional[str] = None,
        primary_provider: Optional[AIProvider] = None,
        is_free_tier: bool = False,
        user_id: Optional[str] = None,
        request: Optional[Request] = None,
        db: Optional[AsyncSession] = None,
        feature_name: str = "generate",
        event_name: str = "code_generated",
    ) -> AsyncIterator[str]:
        """Streams token chunks through the first healthy provider candidate, aborting on client disconnect."""
        request_has_byok = bool(
            request is not None
            and getattr(request, "headers", None)
            and (request.headers.get("x-fastac-api-key") or "").strip()
        )
        is_byok_request = request_has_byok or bool(getattr(primary_provider, "_is_byok", False))
        candidates = (
            [primary_provider] if (is_byok_request and primary_provider is not None)
            else ([] if is_byok_request else cls.resolve_cascade_waterfall(primary_provider, is_free_tier=is_free_tier))
        )
        if not candidates:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="No healthy AI provider is configured or available.",
            )

        overall_t0 = time.perf_counter()
        request_id = getattr(getattr(request, "state", None), "request_id", None) if request is not None else None
        disconnect_checker = getattr(request, "is_disconnected", None) if request is not None else None
        last_err: Optional[Exception] = None

        for hop_idx, candidate in enumerate(candidates, start=1):
            p_name = getattr(candidate, "provider_name", "unknown")
            m_name = getattr(candidate, "model_name", "unknown")
            hop_t0 = time.perf_counter()
            emitted_any = False
            try:
                async for chunk in candidate.stream_text(prompt=prompt, system_prompt=system_prompt):
                    if callable(disconnect_checker) and await disconnect_checker():
                        metrics.inc_counter(
                            "fastac_ai_requests_total",
                            provider=p_name,
                            model=m_name,
                            hop=str(hop_idx),
                            outcome="client_cancelled",
                        )
                        raise ClientDisconnectedError("Client disconnected mid-stream.")
                    emitted_any = True
                    yield chunk

                hop_elapsed = time.perf_counter() - hop_t0
                metrics.inc_counter(
                    "fastac_ai_requests_total",
                    provider=p_name,
                    model=m_name,
                    hop=str(hop_idx),
                    outcome="success",
                )
                metrics.observe_histogram("fastac_ai_request_duration_seconds", hop_elapsed, provider=p_name, outcome="success")
                await EventCollector.enqueue_or_record_server_event(
                    db=db,
                    event_name=event_name,
                    user_id=user_id,
                    feature_name=feature_name,
                    duration_ms=int((time.perf_counter() - overall_t0) * 1000),
                    success=True,
                    model_identifier=m_name,
                    provider=p_name,
                    request_id=request_id,
                )
                return
            except ClientDisconnectedError:
                return
            except Exception as exc:
                last_err = exc
                metrics.inc_counter(
                    "fastac_ai_requests_total",
                    provider=p_name,
                    model=m_name,
                    hop=str(hop_idx),
                    outcome="error",
                )
                if emitted_any:
                    # Cannot switch providers cleanly once partial tokens have reached client
                    raise
                continue

        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Streaming AI generation failed: {last_err}",
        )
