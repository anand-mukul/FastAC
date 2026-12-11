"""
FastAC — Solution Generation Endpoint
"""

from fastapi import APIRouter, Depends, Request, Response, HTTPException, status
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
from app.core.security import check_rate_limit_async, verify_request_size
from app.core.logging import logger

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
    client_ip = request.client.host if request.client else "unknown"
    await check_rate_limit_async(client_ip)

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
            detail=f"Solution generation error: {str(err)}",
        )

