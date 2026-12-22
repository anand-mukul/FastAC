"""Unlisted landing interaction. Only the server issues account-bound offers."""
from secrets import token_hex
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from jose import JWTError, jwt
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.security import enforce_scoped_rate_limit, resolve_rate_limit_client_id
from app.db.base import utc_now
from app.db.session import get_db
from app.models.access import AccessState
from app.models.subscription import Payment
from app.services.access import lock_state
from app.services.entitlement_service import get_current_user

router = APIRouter(prefix="/interaction", include_in_schema=False)
AUD = "fastac-art"


class Progress(BaseModel):
    ticket: str = Field(default="", max_length=1024)


def read(ticket):
    try:
        data = jwt.decode(ticket, settings.JWT_SECRET_KEY, algorithms=["HS256"], audience=AUD)
        if data.get("aud") == AUD and data.get("jti") and "exp" in data:
            return data
    except JWTError:
        pass
    raise HTTPException(400, "This interaction has expired.")


@router.post("/press")
async def press(body: Progress, request: Request):
    await enforce_scoped_rate_limit("art", resolve_rate_limit_client_id(request), limit=180, window_seconds=60)
    data = read(body.ticket) if body.ticket else {
        "jti": token_hex(16), "aud": AUD, "exp": int((utc_now() + timedelta(hours=2)).timestamp()), "n": 0}
    data["n"] = min(data["n"] + 1, 50)
    ticket = jwt.encode(data, settings.JWT_SECRET_KEY, algorithm="HS256")
    return {"ticket": ticket, "ready": data["n"] == 50, "expires": data["exp"]}


async def offer(state, db):
    if not state or not state.reward:
        return None
    result = {"code": state.reward, "percent": 50, "plan": None}
    if state.reward_order:
        payment = await db.scalar(select(Payment).where(Payment.provider_order_id == state.reward_order,
                                                        Payment.user_id == state.user_id))
        if not payment or payment.payment_status in ("CAPTURED", "REFUNDED"):
            return None
        result["plan"] = payment.plan_id
        result["original_price_paise"] = payment.amount + payment.discount_amount
    return result


@router.get("/offer")
async def current_offer(response: Response, user=Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    response.headers["Cache-Control"] = "private, no-store"
    return {"offer": await offer(await db.get(AccessState, user.id), db)}


@router.post("/claim")
async def claim(body: Progress, response: Response, user=Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    response.headers["Cache-Control"] = "private, no-store"
    await enforce_scoped_rate_limit("offer_claim", user.id, limit=10)
    data = read(body.ticket)
    if data["n"] != 50:
        raise HTTPException(403, "Interaction incomplete.")
    state = await lock_state(db, user.id)
    if not state.reward:
        state.claim_id = data["jti"]
        state.reward = "FX-" + token_hex(8).upper()
        try:
            await db.commit()
        except IntegrityError:
            await db.rollback()
            raise HTTPException(409, "Already claimed.") from None
    return {"offer": await offer(state, db)}
