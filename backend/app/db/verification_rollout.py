"""Report pending accounts by role without printing addresses.

Run `python -m app.db.verification_rollout` before deploying. Once staff
have verified their addresses and the new API is serving all workers, use
`--revoke` to invalidate legacy sessions belonging to pending accounts.
This command never verifies an account or sends email.
"""

import argparse
import asyncio

from sqlalchemy import func, select, update

from app.db.base import utc_now
from app.db.session import async_session_factory, close_db
from app.models.enums import SessionStatus
from app.models.session import UserSession
from app.models.user import User
from app.services.auth_cache import AuthCache


async def audit_pending_accounts(*, revoke: bool = False) -> tuple[dict[str, int], int]:
    async with async_session_factory() as db:
        pending = User.email_verified.is_(False)
        roles = await db.execute(
            select(User.role, func.count()).where(pending).group_by(User.role)
        )
        counts = {role.value: count for role, count in roles}
        criteria = (
            UserSession.user_id.in_(select(User.id).where(pending)),
            UserSession.session_status == SessionStatus.ACTIVE.value,
        )
        if not revoke:
            active = await db.scalar(select(func.count()).select_from(UserSession).where(*criteria))
            return counts, active

        users = (await db.scalars(
            update(UserSession).where(*criteria)
            .values(session_status=SessionStatus.REVOKED.value, revoked_at=utc_now())
            .returning(UserSession.user_id)
        )).all()
        await db.commit()
    for uid in set(users):
        await AuthCache.invalidate_user(uid)
    return counts, len(users)


async def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--revoke", action="store_true", help="Revoke active sessions for pending accounts")
    args = parser.parse_args()
    try:
        counts, sessions = await audit_pending_accounts(revoke=args.revoke)
        for role, count in sorted(counts.items()):
            print(f"{role}: {count} unverified")
        print(f"{sessions} sessions {'revoked' if args.revoke else 'would be revoked'}")
    finally:
        await close_db()


if __name__ == "__main__":
    asyncio.run(main())
