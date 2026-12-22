"""
FastAC — Solution Generation Endpoint
"""

import json
from fastapi import APIRouter, Depends, Request, Response, HTTPException, status
from fastapi.responses import StreamingResponse
from app.schemas.problem import ProblemRequest
from app.schemas.solution import SolutionResponse
from app.services.solution_generator import SolutionGeneratorService
from sqlalchemy.ext.asyncio import AsyncSession
from app.db.session import get_db
from app.models.user import User
from app.services.analytics.failure_classifier import classify_ai_error
from app.services.entitlement_service import (
    get_current_user,
    require_feature_entitlement,
    enforce_daily_quota,
    verify_byok_entitlement,
    get_authorized_provider,
    require_verified_email,
)
from app.ai.provider import AIProvider
from app.core.security import check_rate_limit_async, resolve_rate_limit_client_id, verify_request_size
from app.core.logging import logger, format_exception_detail

router = APIRouter(prefix="/solution", tags=["Solution Generation"])


@router.post(
    "/generate",
    response_model=SolutionResponse,
    dependencies=[
        Depends(verify_request_size),
        Depends(require_verified_email),
        Depends(require_feature_entitlement("generate")),
        Depends(enforce_daily_quota("generate")),
        Depends(verify_byok_entitlement),
    ],
)
async def generate_solution(
    request: Request,
    response: Response,
    problem: ProblemRequest,
    provider: AIProvider = Depends(get_authorized_provider),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Generates a complete, ready-to-run competitive programming solution in the requested language
    with algorithm explanation and time/space complexity analysis.
    """
    client_ip = resolve_rate_limit_client_id(request)
    await check_rate_limit_async(client_ip, user_id=user.id)

    try:
        solution = await SolutionGeneratorService.generate_solution(
            problem, provider=provider, request=request, response=response, db=db, user_id=user.id
        )
        return solution
    except HTTPException:
        raise
    except Exception as err:
        logger.error(f"Failed to generate solution for '{problem.title}': {err}", exc_info=True)
        cat = classify_ai_error(err)
        response.headers["X-FastAC-Error-Category"] = cat
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Solution generation error: {format_exception_detail(err)}",
        )


@router.post(
    "/generate/stream",
    dependencies=[
        Depends(verify_request_size),
        Depends(require_verified_email),
        Depends(require_feature_entitlement("generate")),
        Depends(enforce_daily_quota("generate")),
        Depends(verify_byok_entitlement),
    ],
)
async def stream_solution(
    request: Request,
    problem: ProblemRequest,
    provider: AIProvider = Depends(get_authorized_provider),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Streams incremental SSE events ('stage', 'token', 'complete', 'error') for interactive
    code synthesis, cancelling upstream inference immediately on client disconnect.
    """
    client_ip = resolve_rate_limit_client_id(request)
    await check_rate_limit_async(client_ip, user_id=user.id)

    async def _event_stream():
        completed = False
        try:
            async for event_name, payload in SolutionGeneratorService.stream_solution(
                problem,
                provider=provider,
                request=request,
                db=db,
                user_id=user.id,
            ):
                if event_name == "error":
                    request.state.ai_failed = True
                elif event_name == "complete":
                    completed = True
                yield f"event: {event_name}\ndata: {json.dumps(payload)}\n\n"
        except Exception as err:
            cat = classify_ai_error(err)
            safe_err = format_exception_detail(err)
            request.state.ai_failed = True
            logger.warning("Streaming solution error for '%s' (%s): %s", problem.title, cat, safe_err)
            yield f"event: error\ndata: {json.dumps({'detail': safe_err, 'category': cat})}\n\n"
        finally:
            if not completed:
                request.state.ai_failed = True

    return StreamingResponse(
        _event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )

