"""
FastAC — Single-Use Authentication Handoff Service
Enables short-lived, single-use, server-validated handoff codes between
the Chrome Extension and the Web Portal without exposing long-lived access or refresh tokens in URLs.
"""

import time
import asyncio
from typing import Any, Dict, Tuple
from fastapi import HTTPException, status

from app.core.security import generate_secure_token, hash_token
from app.core.logging import get_logger
from app.services.upstash_service import UpstashRedisService

logger = get_logger("fastac.auth.handoff")

_handoff_store: Dict[str, Dict[str, Any]] = {}
_store_lock = asyncio.Lock()


class HandoffService:
    """
    Manages short-lived (60-second), single-use cryptographic handoff codes
    for secure cross-context authentication handoff.
    Stores codes in shared Redis when configured for multi-worker consistency.
    """

    @classmethod
    async def create_handoff_code(cls, user_id: str, session_id: str, ttl_seconds: int = 60) -> Tuple[str, int]:
        """
        Generates a single-use cryptographically random handoff code.
        Only the SHA-256 hash is persisted to prevent credential leakage.
        """
        raw_code = f"fa_ho_{generate_secure_token(32)}"
        code_hash = hash_token(raw_code)
        now = time.time()
        entry = {
            "user_id": user_id,
            "session_id": session_id,
            "created_at": now,
            "expires_at": now + ttl_seconds,
            "consumed": False,
        }

        wrote_remote = await UpstashRedisService.set_json(
            f"fa:handoff:{code_hash}",
            entry,
            ttl_seconds=ttl_seconds,
        )
        if not wrote_remote:
            async with _store_lock:
                expired_keys = [k for k, v in _handoff_store.items() if v["expires_at"] < now]
                for k in expired_keys:
                    _handoff_store.pop(k, None)
                _handoff_store[code_hash] = entry

        logger.info("Issued single-use handoff code for user %s (ttl=%ss)", user_id, ttl_seconds)
        return raw_code, ttl_seconds

    @classmethod
    async def consume_handoff_code(cls, raw_code: str) -> Tuple[str, str]:
        """
        Atomically consumes a handoff code, validating expiration and single-use status.
        Uses Redis GETDEL when configured so parallel workers never redeem the same code twice.
        """
        if not raw_code or not isinstance(raw_code, str):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid handoff code format.",
            )

        code_hash = hash_token(raw_code.strip())
        now = time.time()

        # Shared Redis atomic path
        if UpstashRedisService._is_redis_configured():
            used_key = f"fa:handoff:used:{code_hash}"
            entry = await UpstashRedisService.getdel_json(f"fa:handoff:{code_hash}")
            if entry is not None:
                if now > float(entry.get("expires_at", 0)):
                    raise HTTPException(
                        status_code=status.HTTP_401_UNAUTHORIZED,
                        detail="Handoff code has expired.",
                    )
                await UpstashRedisService.set_json(used_key, {"consumed": True}, ttl_seconds=60)
                logger.info("Successfully consumed handoff code for user %s", entry["user_id"])
                return entry["user_id"], entry.get("session_id", "")

            already_used = await UpstashRedisService.get_json(used_key)
            if already_used:
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Handoff code has already been consumed.",
                )

            # Check local fallback if Redis transiently missed during creation
            async with _store_lock:
                if code_hash not in _handoff_store:
                    raise HTTPException(
                        status_code=status.HTTP_401_UNAUTHORIZED,
                        detail="Invalid or expired handoff code.",
                    )

        # Standalone / local memory fallback path
        async with _store_lock:
            entry = _handoff_store.get(code_hash)
            if not entry:
                logger.warning("Rejected authentication: unknown handoff code")
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Invalid or expired handoff code.",
                )

            if entry["consumed"]:
                logger.warning("Authentication replay detected: code already consumed (user_id=%s)", entry["user_id"])
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Handoff code has already been consumed.",
                )

            if now > entry["expires_at"]:
                _handoff_store.pop(code_hash, None)
                logger.warning("Rejected authentication: expired handoff code (user_id=%s)", entry["user_id"])
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Handoff code has expired.",
                )

            entry["consumed"] = True

        logger.info("Successfully consumed handoff code for user %s", entry["user_id"])
        return entry["user_id"], entry.get("session_id", "")

