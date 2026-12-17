"""
FastAC — Problem Analysis Endpoint
"""

from fastapi import APIRouter, Depends, Request, Response, HTTPException, status
from app.schemas.problem import ProblemRequest
from app.schemas.analysis import ProblemAnalysis
from app.services.problem_analyzer import ProblemAnalyzerService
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

router = APIRouter(prefix="/problem", tags=["Problem Analysis"])


@router.post(
    "/analyze",
    response_model=ProblemAnalysis,
    dependencies=[
        Depends(verify_request_size),
        Depends(require_verified_email),
        Depends(require_feature_entitlement("analyze")),
        Depends(enforce_daily_quota("analyze")),
        Depends(verify_byok_entitlement),
    ],
)
async def analyze_problem(
    request: Request,
    response: Response,
    problem: ProblemRequest,
    provider: AIProvider = Depends(get_authorized_provider),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Analyzes a programming problem, derives constraints feasibility,
    evaluates algorithmic trade-offs, and recommends optimal data structures.
    """
    client_ip = resolve_rate_limit_client_id(request)
    await check_rate_limit_async(client_ip, user_id=user.id)

    try:
        analysis = await ProblemAnalyzerService.analyze_problem(
            problem, provider=provider, request=request, response=response, db=db, user_id=user.id
        )
        return analysis
    except HTTPException:
        raise
    except Exception as err:
        logger.error(f"Failed to analyze problem: {err}", exc_info=True)
        cat = classify_ai_error(err)
        response.headers["X-FastAC-Error-Category"] = cat
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Analysis error: {format_exception_detail(err)}",
        )

