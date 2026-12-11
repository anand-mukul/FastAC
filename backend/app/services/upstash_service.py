"""
FastAC — Upstash Redis Ephemeral Context Service
Manages session-isolated, ephemeral working memory for stateful multi-step AI tasks.
Supports Upstash Redis REST API with seamless in-memory fallback when credentials are not configured.
Guarantees strict 15-minute TTL auto-expiration and immediate explicit eviction.
"""

import json
import time
import asyncio
from typing import Any, Dict, Optional, List
import httpx

from app.core.config import settings
from app.core.logging import get_logger, format_exception_detail

logger = get_logger("fastac.redis")

_in_memory_task_store: Dict[str, Dict[str, Any]] = {}
_store_lock = asyncio.Lock()


class UpstashRedisService:
    """
    Serverless key-value client for Ephemeral Task Contexts.
    """

    _http_client: Optional[httpx.AsyncClient] = None

    @classmethod
    def _get_http_client(cls) -> httpx.AsyncClient:
        if cls._http_client is None or cls._http_client.is_closed:
            cls._http_client = httpx.AsyncClient(
                timeout=httpx.Timeout(5.0, connect=2.0),
                limits=httpx.Limits(max_keepalive_connections=10, max_connections=20),
            )
        return cls._http_client

    @classmethod
    def _has_upstash_credentials(cls) -> bool:
        return bool(
            settings.UPSTASH_REDIS_REST_URL
            and settings.UPSTASH_REDIS_REST_TOKEN
            and "upstash.io" in settings.UPSTASH_REDIS_REST_URL.lower()
        )

    @classmethod
    def _get_rest_headers(cls) -> Dict[str, str]:
        return {
            "Authorization": f"Bearer {settings.UPSTASH_REDIS_REST_TOKEN}",
            "Content-Type": "application/json",
        }

    @classmethod
    def _is_redis_configured(cls) -> bool:
        return cls._has_upstash_credentials() or bool(getattr(settings, "REDIS_URL", None))

    @classmethod
    async def set_json(cls, key: str, value: Any, ttl_seconds: int) -> bool:
        """Stores a JSON-serializable payload in Redis (REST or TCP) with TTL."""
        payload = json.dumps(value)
        wrote = False
        if cls._has_upstash_credentials():
            try:
                base_url = settings.UPSTASH_REDIS_REST_URL.rstrip("/")
                client = cls._get_http_client()
                resp = await client.post(
                    f"{base_url}/set/{key}",
                    content=payload,
                    params={"ex": ttl_seconds},
                    headers=cls._get_rest_headers(),
                )
                if resp.status_code == 200:
                    wrote = True
            except Exception as e:
                logger.debug("Upstash REST set_json failed (%s): %s", key, format_exception_detail(e))

        rclient = cls.get_redis_client()
        if rclient:
            try:
                rclient.setex(key, ttl_seconds, payload)
                wrote = True
            except Exception as e:
                logger.debug("Redis TCP set_json failed (%s): %s", key, format_exception_detail(e))
        return wrote

    @classmethod
    async def get_json(cls, key: str) -> Optional[Any]:
        """Fetches a JSON payload from Redis (REST or TCP)."""
        if cls._has_upstash_credentials():
            try:
                base_url = settings.UPSTASH_REDIS_REST_URL.rstrip("/")
                client = cls._get_http_client()
                resp = await client.get(
                    f"{base_url}/get/{key}",
                    headers=cls._get_rest_headers(),
                )
                if resp.status_code == 200:
                    result = resp.json().get("result")
                    if result is not None:
                        return json.loads(result) if isinstance(result, str) else result
            except Exception as e:
                logger.debug("Upstash REST get_json failed (%s): %s", key, format_exception_detail(e))

        rclient = cls.get_redis_client()
        if rclient:
            try:
                raw = rclient.get(key)
                if raw is not None:
                    return json.loads(raw) if isinstance(raw, str) else raw
            except Exception as e:
                logger.debug("Redis TCP get_json failed (%s): %s", key, format_exception_detail(e))
        return None

    @classmethod
    async def getdel_json(cls, key: str) -> Optional[Any]:
        """Atomically retrieves and deletes a JSON payload from Redis."""
        if cls._has_upstash_credentials():
            try:
                base_url = settings.UPSTASH_REDIS_REST_URL.rstrip("/")
                client = cls._get_http_client()
                resp = await client.post(
                    f"{base_url}/getdel/{key}",
                    headers=cls._get_rest_headers(),
                )
                if resp.status_code == 200:
                    result = resp.json().get("result")
                    if result is not None:
                        return json.loads(result) if isinstance(result, str) else result
                    return None
            except Exception as e:
                logger.debug("Upstash REST getdel_json failed (%s): %s", key, format_exception_detail(e))

        rclient = cls.get_redis_client()
        if rclient:
            try:
                if hasattr(rclient, "getdel"):
                    raw = rclient.getdel(key)
                else:
                    pipe = rclient.pipeline()
                    pipe.get(key)
                    pipe.delete(key)
                    raw = pipe.execute()[0]
                if raw is not None:
                    return json.loads(raw) if isinstance(raw, str) else raw
            except Exception as e:
                logger.debug("Redis TCP getdel_json failed (%s): %s", key, format_exception_detail(e))
        return None

    @classmethod
    async def delete_key(cls, key: str) -> bool:
        """Deletes a single key from Redis (REST or TCP)."""
        deleted = False
        if cls._has_upstash_credentials():
            try:
                base_url = settings.UPSTASH_REDIS_REST_URL.rstrip("/")
                client = cls._get_http_client()
                resp = await client.post(
                    f"{base_url}/del/{key}",
                    headers=cls._get_rest_headers(),
                )
                if resp.status_code == 200:
                    deleted = True
            except Exception as e:
                logger.debug("Upstash REST delete_key failed (%s): %s", key, format_exception_detail(e))

        rclient = cls.get_redis_client()
        if rclient:
            try:
                rclient.delete(key)
                deleted = True
            except Exception as e:
                logger.debug("Redis TCP delete_key failed (%s): %s", key, format_exception_detail(e))
        return deleted

    @classmethod
    async def incr_with_ttl(cls, key: str, ttl_seconds: int) -> Optional[int]:
        """Atomically increments a counter key in Redis, setting expiry on creation."""
        if cls._has_upstash_credentials():
            try:
                base_url = settings.UPSTASH_REDIS_REST_URL.rstrip("/")
                client = cls._get_http_client()
                resp = await client.post(
                    f"{base_url}/incr/{key}",
                    headers=cls._get_rest_headers(),
                )
                if resp.status_code == 200:
                    count = int(resp.json().get("result", 1))
                    if count == 1:
                        await client.post(
                            f"{base_url}/expire/{key}/{ttl_seconds}",
                            headers=cls._get_rest_headers(),
                        )
                    return count
            except Exception as e:
                logger.debug("Upstash REST incr_with_ttl failed (%s): %s", key, format_exception_detail(e))

        rclient = cls.get_redis_client()
        if rclient:
            try:
                count = int(rclient.incr(key))
                if count == 1:
                    rclient.expire(key, ttl_seconds)
                return count
            except Exception as e:
                logger.debug("Redis TCP incr_with_ttl failed (%s): %s", key, format_exception_detail(e))
        return None

    @classmethod
    async def init_task_context(
        cls,
        task_id: str,
        user_id: str,
        problem_title: str,
        problem_statement: str,
        target_framework: str,
        dependency_order: List[str],
        raw_files: Dict[str, str],
        ttl_seconds: int = 900,
    ) -> Dict[str, Any]:
        """Initializes an isolated task execution state."""
        now = time.time()
        initial_state: Dict[str, Any] = {
            "task_id": task_id,
            "user_id": user_id,
            "created_at": now,
            "expires_at": now + ttl_seconds,
            "status": "IN_PROGRESS",
            "problem_title": problem_title,
            "problem_statement": problem_statement,
            "target_framework": target_framework,
            "dependency_order": dependency_order,
            "raw_files": raw_files,
            "current_step_index": 0,
            "completed_files": {},
            "shared_contracts": {
                "entities": {},
                "endpoints": [],
                "service_methods": {},
                "dependencies": [],
            },
            "step_summaries": [],
        }

        async with _store_lock:
            cls._clean_expired_memory_tasks()
            _in_memory_task_store[task_id] = initial_state
            logger.info("Initialized ephemeral task memory: %s (ttl=%ss)", task_id, ttl_seconds)

        task_key = f"fa:task:{task_id}:state"
        user_tasks_key = f"fa:user:{user_id}:tasks"
        await cls.set_json(task_key, initial_state, ttl_seconds)

        if cls._has_upstash_credentials():
            try:
                base_url = settings.UPSTASH_REDIS_REST_URL.rstrip("/")
                client = cls._get_http_client()
                await client.post(
                    f"{base_url}/sadd/{user_tasks_key}/{task_id}",
                    headers=cls._get_rest_headers(),
                )
                await client.post(
                    f"{base_url}/expire/{user_tasks_key}/{ttl_seconds}",
                    headers=cls._get_rest_headers(),
                )
            except Exception as e:
                logger.debug("Background Upstash Redis user task index skipped: %s", format_exception_detail(e))

        rclient = cls.get_redis_client()
        if rclient:
            try:
                rclient.sadd(user_tasks_key, task_id)
                rclient.expire(user_tasks_key, ttl_seconds)
            except Exception as e:
                logger.debug("Redis TCP user task index skipped: %s", format_exception_detail(e))

        return initial_state

    @classmethod
    async def get_task_state(cls, task_id: str) -> Optional[Dict[str, Any]]:
        """Retrieves active task state, preferring Redis as shared multi-worker truth when configured."""
        task_key = f"fa:task:{task_id}:state"

        # When shared Redis is active, read from Redis first so worker memory never serves stale state
        if cls._is_redis_configured():
            parsed = await cls.get_json(task_key)
            if parsed is not None:
                if time.time() > parsed.get("expires_at", float("inf")):
                    await cls.delete_key(task_key)
                    async with _store_lock:
                        _in_memory_task_store.pop(task_id, None)
                    return None
                async with _store_lock:
                    _in_memory_task_store[task_id] = parsed
                return parsed

        # Local in-memory fallback / standalone dev mode
        async with _store_lock:
            state = _in_memory_task_store.get(task_id)
            if state:
                if time.time() > state.get("expires_at", 0):
                    _in_memory_task_store.pop(task_id, None)
                    return None
                return state

        return None

    @classmethod
    async def commit_step(
        cls,
        task_id: str,
        step_index: int,
        target_file: str,
        code: str,
        extracted_contracts: Optional[Dict[str, Any]] = None,
        ttl_seconds: int = 900,
    ) -> Optional[Dict[str, Any]]:
        """
        Commits a completed file step:
        - Updates completed_files[target_file] = code
        - Merges newly discovered interfaces into shared_contracts
        - Increments current_step_index
        - Resets the 15-minute TTL timer for contextual freshness
        """
        state = await cls.get_task_state(task_id)
        if not state:
            return None

        state["completed_files"][target_file] = code
        state["current_step_index"] = step_index + 1
        state["expires_at"] = time.time() + ttl_seconds
        state["step_summaries"].append(f"Step {step_index + 1}: Implemented {target_file}")

        # Merge domain contracts
        if extracted_contracts:
            current_contracts = state.setdefault("shared_contracts", {
                "entities": {},
                "endpoints": [],
                "service_methods": {},
                "dependencies": [],
            })
            if "entities" in extracted_contracts:
                current_contracts["entities"].update(extracted_contracts["entities"])
            if "endpoints" in extracted_contracts:
                current_contracts["endpoints"].extend(extracted_contracts["endpoints"])
            if "service_methods" in extracted_contracts:
                for k, v in extracted_contracts["service_methods"].items():
                    if k in current_contracts["service_methods"]:
                        current_contracts["service_methods"][k] = list(
                            set(current_contracts["service_methods"][k] + v)
                        )
                    else:
                        current_contracts["service_methods"][k] = v

        await cls.set_json(f"fa:task:{task_id}:state", state, ttl_seconds)

        async with _store_lock:
            _in_memory_task_store[task_id] = state

        return state

    @classmethod
    async def purge_task(cls, task_id: str) -> bool:
        """
        Explicit immediate deletion of task working memory once execution terminates.
        Ensures strict ephemeral lifecycle with zero residual cross-task contamination.
        """
        success = True
        if cls._is_redis_configured():
            await cls.delete_key(f"fa:task:{task_id}:state")

        async with _store_lock:
            popped = _in_memory_task_store.pop(task_id, None)
            if popped:
                logger.info("Purged ephemeral working memory for task: %s", task_id)

        return success

    @classmethod
    async def clear_all_task_contexts(cls) -> bool:
        """
        Purges all active ephemeral working memory across memory stores and Redis.
        Called when problem statement changes or page reloads.
        """
        async with _store_lock:
            _in_memory_task_store.clear()
            logger.info("Cleared all local ephemeral task stores")

        if cls._has_upstash_credentials():
            try:
                base_url = settings.UPSTASH_REDIS_REST_URL.rstrip("/")
                client = cls._get_http_client()
                # Scan and delete task keys
                scan_res = await client.get(
                    f"{base_url}/keys/fa:task:*",
                    headers=cls._get_rest_headers(),
                )
                if scan_res.status_code == 200:
                    keys = scan_res.json().get("result", [])
                    if keys:
                        for k in keys:
                            await client.post(f"{base_url}/del/{k}", headers=cls._get_rest_headers())
                        logger.info("Flushed %d task context keys from Upstash Redis", len(keys))
            except Exception as e:
                logger.warning("Error flushing Upstash Redis task keys: %s", format_exception_detail(e))

        # Also flush Redis client if configured
        client = cls.get_redis_client()
        if client:
            try:
                keys = client.keys("fa:task:*")
                if keys:
                    client.delete(*keys)
                    logger.info("Flushed %d task context keys from Redis client", len(keys))
            except Exception as e:
                logger.debug("Redis client flush task keys error: %s", format_exception_detail(e))

        return True

    @classmethod
    async def clear_user_task_contexts(cls, user_id: str) -> bool:
        """
        Purges ephemeral working memory strictly for the given user_id without touching other tenants.
        """
        task_ids_to_purge: List[str] = []
        async with _store_lock:
            for tid, state in list(_in_memory_task_store.items()):
                if state.get("user_id") == user_id:
                    _in_memory_task_store.pop(tid, None)
                    task_ids_to_purge.append(tid)

        if cls._has_upstash_credentials():
            try:
                base_url = settings.UPSTASH_REDIS_REST_URL.rstrip("/")
                client = cls._get_http_client()
                user_tasks_key = f"fa:user:{user_id}:tasks"
                res = await client.get(
                    f"{base_url}/smembers/{user_tasks_key}",
                    headers=cls._get_rest_headers(),
                )
                if res.status_code == 200:
                    redis_tids = res.json().get("result", []) or []
                    for tid in redis_tids:
                        if tid not in task_ids_to_purge:
                            task_ids_to_purge.append(tid)
                for tid in task_ids_to_purge:
                    await client.post(f"{base_url}/del/fa:task:{tid}:state", headers=cls._get_rest_headers())
                await client.post(f"{base_url}/del/{user_tasks_key}", headers=cls._get_rest_headers())
            except Exception as e:
                logger.warning("Error flushing user task keys from Upstash Redis: %s", format_exception_detail(e))

        rclient = cls.get_redis_client()
        if rclient:
            try:
                user_tasks_key = f"fa:user:{user_id}:tasks"
                redis_tids = list(rclient.smembers(user_tasks_key) or [])
                keys = [f"fa:task:{tid}:state" for tid in set(task_ids_to_purge + redis_tids)]
                keys.append(user_tasks_key)
                if keys:
                    rclient.delete(*keys)
            except Exception as e:
                logger.debug("Redis client flush user task keys error: %s", format_exception_detail(e))

        return True

    @classmethod
    def _clean_expired_memory_tasks(cls) -> None:
        """Removes stale tasks exceeding TTL from memory store."""
        now = time.time()
        stale_ids = [tid for tid, s in _in_memory_task_store.items() if s.get("expires_at", 0) < now]
        for tid in stale_ids:
            _in_memory_task_store.pop(tid, None)

    _redis_client: Optional[Any] = None

    @classmethod
    def get_redis_client(cls) -> Optional[Any]:
        """
        Returns a thread-safe redis-py Redis client when REDIS_URL is configured.
        Lazily initialized with automatic TLS handling for Upstash endpoints.
        """
        if cls._redis_client is None:
            redis_url = getattr(settings, "redis_url_normalized", None) or settings.REDIS_URL
            if redis_url:
                try:
                    import redis
                    cls._redis_client = redis.from_url(
                        redis_url,
                        decode_responses=True,
                        socket_timeout=5.0,
                        socket_connect_timeout=5.0,
                        health_check_interval=30,
                    )
                    logger.info("Initialized Redis client connection pool (protocol=tcp_tls, ssl=True)")
                except Exception as exc:
                    logger.warning("Could not initialize Redis client connection pool: %s", format_exception_detail(exc))
        return cls._redis_client

    @classmethod
    async def check_connection(cls) -> Dict[str, Any]:
        """
        Verifies connectivity and latency against Upstash Redis.
        Tries REST ping first (native to serverless), falls back to TCP ping if available.
        """
        if not cls._has_upstash_credentials() and not settings.REDIS_URL:
            return {
                "available": False,
                "provider": "in_memory_fallback",
                "message": "Upstash Redis credentials not configured. Using in-memory fallback.",
            }

        start_time = time.time()
        # 1. Probe via Upstash REST API
        if cls._has_upstash_credentials():
            try:
                base_url = settings.UPSTASH_REDIS_REST_URL.rstrip("/")
                async with httpx.AsyncClient(timeout=5.0) as client:
                    resp = await client.get(
                        f"{base_url}/ping",
                        headers=cls._get_rest_headers(),
                    )
                    latency_ms = round((time.time() - start_time) * 1000, 2)
                    if resp.status_code == 200:
                        data = resp.json()
                        if data.get("result") == "PONG":
                            return {
                                "available": True,
                                "provider": "upstash",
                                "protocol": "rest",
                                "latency_ms": latency_ms,
                                "endpoint": base_url,
                                "error": None,
                            }
                        return {
                            "available": False,
                            "provider": "upstash",
                            "protocol": "rest",
                            "latency_ms": latency_ms,
                            "error": f"Unexpected ping response: {resp.text}",
                        }
                    return {
                        "available": False,
                        "provider": "upstash",
                        "protocol": "rest",
                        "latency_ms": latency_ms,
                        "error": f"HTTP {resp.status_code}: {resp.text}",
                    }
            except Exception as exc:
                logger.warning(
                    "Upstash REST health probe failed: %s — falling back to TCP client pool",
                    format_exception_detail(exc),
                )

        # 2. Probe via standard TCP client if REST fails or not configured
        client = cls.get_redis_client()
        if client:
            try:
                t0 = time.time()
                is_pong = client.ping()
                latency_ms = round((time.time() - t0) * 1000, 2)
                return {
                    "available": bool(is_pong),
                    "provider": "upstash" if "upstash.io" in (settings.REDIS_URL or "") else "redis",
                    "protocol": "tcp_tls",
                    "latency_ms": latency_ms,
                    "error": None if is_pong else "Ping did not return True",
                }
            except Exception as exc:
                return {
                    "available": False,
                    "provider": "redis",
                    "protocol": "tcp_tls",
                    "error": str(exc),
                }

        return {
            "available": False,
            "provider": "upstash",
            "error": "Failed to connect to Upstash Redis endpoint",
        }

