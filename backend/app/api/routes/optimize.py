"""
FastAC — Code Optimization Endpoint
"""

from fastapi import APIRouter, Depends, Request, Response, HTTPException, status
from app.schemas.solution import OptimizationRequest, OptimizationResponse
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

router = APIRouter(prefix="/solution", tags=["Code Optimization"])


@router.post(
    "/optimize",
    response_model=OptimizationResponse,
    dependencies=[
        Depends(verify_request_size),
        Depends(require_verified_email),
        Depends(require_feature_entitlement("optimize")),
        Depends(enforce_daily_quota("optimize")),
        Depends(verify_byok_entitlement),
    ],
)
async def optimize_solution(
    request: Request,
    response: Response,
    body: OptimizationRequest,
    provider: AIProvider = Depends(get_authorized_provider),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Refactors and optimizes a student's existing code to reduce time/space complexity
    and eliminate I/O or allocation bottlenecks.
    """
    client_ip = resolve_rate_limit_client_id(request)
    await check_rate_limit_async(client_ip, user_id=user.id)

    try:
        optimized = await SolutionGeneratorService.optimize_solution(
            body, provider=provider, http_request=request, response=response, db=db, user_id=user.id
        )
        return optimized
    except HTTPException:
        raise
    except Exception as err:
        logger.error(f"Failed to optimize code: {err}", exc_info=True)
        cat = classify_ai_error(err)
        response.headers["X-FastAC-Error-Category"] = cat
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Code optimization error: {format_exception_detail(err)}",
        )

