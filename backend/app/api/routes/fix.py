"""
FastAC — Solution Error Diagnostic & Patching Endpoint
POST /api/solution/fix
"""

from fastapi import APIRouter, Depends, Request, Response, HTTPException, status
from app.schemas.solution import SolutionFixRequest, SolutionFixResponse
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

router = APIRouter(prefix="/solution", tags=["Error Diagnostics & Patching"])


@router.post(
    "/fix",
    response_model=SolutionFixResponse,
    dependencies=[
        Depends(verify_request_size),
        Depends(require_verified_email),
        Depends(require_feature_entitlement("fix")),
        Depends(enforce_daily_quota("fix")),
        Depends(verify_byok_entitlement),
    ],
)
async def fix_solution(
    request: Request,
    response: Response,
    body: SolutionFixRequest,
    provider: AIProvider = Depends(get_authorized_provider),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Diagnoses compiler errors, runtime exceptions, or wrong answer bugs in student code
    and proposes a minimally invasive, correct patch without executing untrusted code.
    """
    client_ip = resolve_rate_limit_client_id(request)
    await check_rate_limit_async(client_ip, user_id=user.id)

    try:
        diagnosed_fix = await SolutionGeneratorService.diagnose_and_fix_solution(
            body, provider=provider, http_request=request, response=response, db=db, user_id=user.id
        )
        return diagnosed_fix
    except HTTPException:
        raise
    except Exception as err:
        logger.error(f"Failed to diagnose and fix solution: {err}", exc_info=True)
        cat = classify_ai_error(err)
        response.headers["X-FastAC-Error-Category"] = cat
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Diagnostic error: {format_exception_detail(err)}",
        )

