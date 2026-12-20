"""
FastAC — Upstash Redis Ephemeral Context Service
Manages session-isolated, ephemeral working memory for stateful multi-step AI tasks.
Supports Upstash Redis REST API with seamless in-memory fallback when credentials are not configured.
Guarantees strict 15-minute TTL auto-expiration and immediate explicit eviction.
"""

import json
import secrets
import time
import asyncio
import weakref
from typing import Any, Dict, Optional, List
import httpx

from app.core.config import settings
from app.core.logging import get_logger, format_exception_detail
from app.core.metrics import metrics

logger = get_logger("fastac.redis")

_in_memory_task_store: Dict[str, Dict[str, Any]] = {}
_in_memory_locks: Dict[str, float] = {}
_store_lock = asyncio.Lock()


class UpstashRedisService:
    """
    Serverless key-value client for Ephemeral Task Contexts.
    """

    _http_client: Optional[httpx.AsyncClient] = None
    _async_redis_clients: "weakref.WeakKeyDictionary[asyncio.AbstractEventLoop, Any]" = weakref.WeakKeyDictionary()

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
    def _has_tcp_url(cls) -> bool:
        return bool(getattr(settings, "redis_url_normalized", None) or getattr(settings, "REDIS_URL", None))

    @classmethod
    def _should_prefer_tcp(cls) -> bool:
        prio = (getattr(settings, "REDIS_TRANSPORT_PRIORITY", "auto") or "auto").lower().strip()
        if not cls._has_tcp_url():
            return False
        if prio == "tcp":
            return True
        if prio == "rest":
            return False
        return (settings.ENVIRONMENT or "").lower().strip() == "production" or not cls._has_upstash_credentials()

    @classmethod
    def _transport_order(cls) -> List[str]:
        has_rest = cls._has_upstash_credentials()
        has_tcp = cls._has_tcp_url() or cls._is_redis_client_monkeypatched()
        if cls._should_prefer_tcp():
            order = []
            if has_tcp:
                order.append("tcp")
            if has_rest:
                order.append("rest")
            return order
        order = []
        if has_rest:
            order.append("rest")
        if has_tcp:
            order.append("tcp")
        return order

    @classmethod
    def _is_redis_client_monkeypatched(cls) -> bool:
        return cls.get_redis_client.__func__ is not _DEFAULT_GET_REDIS_FUNC  # type: ignore[name-defined]

    @classmethod
    def get_async_redis_client(cls) -> Optional[Any]:
        """Returns a native loop-bound redis.asyncio client without thread-pool wrapping."""
        if cls._is_redis_client_monkeypatched():
            return None
        redis_url = getattr(settings, "redis_url_normalized", None) or settings.REDIS_URL
        if not redis_url:
            return None
        try:
            loop = asyncio.get_running_loop()
        except RuntimeError:
            return None
        client = cls._async_redis_clients.get(loop)
        if client is None:
            try:
                from redis import asyncio as aioredis
                client = aioredis.from_url(
                    redis_url,
                    decode_responses=True,
                    max_connections=32,
                    socket_timeout=2.0,
                    socket_connect_timeout=2.0,
                    health_check_interval=30,
                )
                cls._async_redis_clients[loop] = client
                logger.info("Initialized async Redis connection pool (protocol=redis_asyncio, ssl=%s)", redis_url.startswith("rediss://"))
            except Exception as exc:
                logger.warning("Could not initialize async Redis pool: %s", format_exception_detail(exc))
                return None
        return client

    @classmethod
    async def close(cls) -> None:
        """Cleanly closes cached async Redis pools, sync Redis pool, and REST HTTP client on shutdown."""
        if cls._http_client is not None and not cls._http_client.is_closed:
            try:
                await cls._http_client.aclose()
            except Exception:
                pass
            cls._http_client = None

        for aclient in list(cls._async_redis_clients.values()):
            try:
                await aclient.aclose()
            except Exception:
                pass
        cls._async_redis_clients.clear()

        if cls._redis_client is not None:
            try:
                cls._redis_client.close()
            except Exception:
                pass
            cls._redis_client = None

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
    async def _rest_pipeline(cls, commands: List[List[str]]) -> Optional[List[Dict[str, Any]]]:
        """Executes an atomic Upstash REST pipeline batch."""
        if not cls._has_upstash_credentials():
            return None
        base_url = settings.UPSTASH_REDIS_REST_URL.rstrip("/")
        client = cls._get_http_client()
        resp = await client.post(
            f"{base_url}/pipeline",
            json=commands,
            headers=cls._get_rest_headers(),
        )
        if resp.status_code == 200:
            data = resp.json()
            if isinstance(data, list):
                return data
        return None

    @classmethod
    async def set_json(cls, key: str, value: Any, ttl_seconds: int) -> bool:
        """Stores a JSON-serializable payload in Redis using configured transport order."""
        payload = json.dumps(value)
        for transport in cls._transport_order():
            if transport == "rest":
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
                        metrics.inc_counter("fastac_redis_ops_total", transport="rest", status="ok")
                        return True
                except Exception as e:
                    metrics.inc_counter("fastac_redis_ops_total", transport="rest", status="error")
                    logger.debug("Upstash REST set_json failed (%s): %s", key, format_exception_detail(e))
            else:
                aclient = cls.get_async_redis_client()
                if aclient is not None:
                    try:
                        await aclient.setex(key, ttl_seconds, payload)
                        metrics.inc_counter("fastac_redis_ops_total", transport="tcp", status="ok")
                        return True
                    except Exception as e:
                        metrics.inc_counter("fastac_redis_ops_total", transport="tcp", status="error")
                        logger.debug("Async Redis set_json failed (%s): %s", key, format_exception_detail(e))
                else:
                    rclient = cls.get_redis_client()
                    if rclient:
                        try:
                            await asyncio.to_thread(rclient.setex, key, ttl_seconds, payload)
                            metrics.inc_counter("fastac_redis_ops_total", transport="tcp", status="ok")
                            return True
                        except Exception as e:
                            metrics.inc_counter("fastac_redis_ops_total", transport="tcp", status="error")
                            logger.debug("Redis TCP set_json failed (%s): %s", key, format_exception_detail(e))
        return False

    @classmethod
    async def get_json(cls, key: str) -> Optional[Any]:
        """Fetches a JSON payload from Redis without falling through on an authoritative miss."""
        for transport in cls._transport_order():
            if transport == "rest":
                try:
                    base_url = settings.UPSTASH_REDIS_REST_URL.rstrip("/")
                    client = cls._get_http_client()
                    resp = await client.get(
                        f"{base_url}/get/{key}",
                        headers=cls._get_rest_headers(),
                    )
                    if resp.status_code == 200:
                        metrics.inc_counter("fastac_redis_ops_total", transport="rest", status="ok")
                        result = resp.json().get("result")
                        if result is not None:
                            return json.loads(result) if isinstance(result, str) else result
                        return None
                except Exception as e:
                    metrics.inc_counter("fastac_redis_ops_total", transport="rest", status="error")
                    logger.debug("Upstash REST get_json failed (%s): %s", key, format_exception_detail(e))
            else:
                aclient = cls.get_async_redis_client()
                if aclient is not None:
                    try:
                        raw = await aclient.get(key)
                        metrics.inc_counter("fastac_redis_ops_total", transport="tcp", status="ok")
                        if raw is not None:
                            return json.loads(raw) if isinstance(raw, str) else raw
                        return None
                    except Exception as e:
                        metrics.inc_counter("fastac_redis_ops_total", transport="tcp", status="error")
                        logger.debug("Async Redis get_json failed (%s): %s", key, format_exception_detail(e))
                else:
                    rclient = cls.get_redis_client()
                    if rclient:
                        try:
                            raw = await asyncio.to_thread(rclient.get, key)
                            metrics.inc_counter("fastac_redis_ops_total", transport="tcp", status="ok")
                            if raw is not None:
                                return json.loads(raw) if isinstance(raw, str) else raw
                            return None
                        except Exception as e:
                            metrics.inc_counter("fastac_redis_ops_total", transport="tcp", status="error")
                            logger.debug("Redis TCP get_json failed (%s): %s", key, format_exception_detail(e))
        return None

    @classmethod
    async def mget_json(cls, keys: List[str]) -> Dict[str, Any]:
        """Fetches multiple JSON keys in a single Redis round-trip."""
        if not keys:
            return {}
        for transport in cls._transport_order():
            if transport == "rest":
                try:
                    results = await cls._rest_pipeline([["GET", k] for k in keys])
                    if results is not None and len(results) == len(keys):
                        metrics.inc_counter("fastac_redis_ops_total", transport="rest", status="ok")
                        out: Dict[str, Any] = {}
                        for k, item in zip(keys, results):
                            val = item.get("result") if isinstance(item, dict) else None
                            if val is not None:
                                try:
                                    out[k] = json.loads(val) if isinstance(val, str) else val
                                except Exception:
                                    out[k] = val
                            else:
                                out[k] = None
                        return out
                except Exception as e:
                    metrics.inc_counter("fastac_redis_ops_total", transport="rest", status="error")
                    logger.debug("Upstash REST mget_json failed: %s", format_exception_detail(e))
            else:
                aclient = cls.get_async_redis_client()
                if aclient is not None:
                    try:
                        raw_vals = await aclient.mget(keys)
                        metrics.inc_counter("fastac_redis_ops_total", transport="tcp", status="ok")
                        out = {}
                        for k, raw in zip(keys, raw_vals):
                            if raw is not None:
                                try:
                                    out[k] = json.loads(raw) if isinstance(raw, str) else raw
                                except Exception:
                                    out[k] = raw
                            else:
                                out[k] = None
                        return out
                    except Exception as e:
                        metrics.inc_counter("fastac_redis_ops_total", transport="tcp", status="error")
                        logger.debug("Async Redis mget_json failed: %s", format_exception_detail(e))
                else:
                    rclient = cls.get_redis_client()
                    if rclient:
                        try:
                            raw_vals = await asyncio.to_thread(rclient.mget, keys)
                            metrics.inc_counter("fastac_redis_ops_total", transport="tcp", status="ok")
                            out = {}
                            for k, raw in zip(keys, raw_vals):
                                if raw is not None:
                                    try:
                                        out[k] = json.loads(raw) if isinstance(raw, str) else raw
                                    except Exception:
                                        out[k] = raw
                                else:
                                    out[k] = None
                            return out
                        except Exception as e:
                            metrics.inc_counter("fastac_redis_ops_total", transport="tcp", status="error")
                            logger.debug("Redis TCP mget_json failed: %s", format_exception_detail(e))
        return {k: None for k in keys}

    @classmethod
    async def getdel_json(cls, key: str) -> Optional[Any]:
        """Atomically retrieves and deletes a JSON payload from Redis."""
        for transport in cls._transport_order():
            if transport == "rest":
                try:
                    base_url = settings.UPSTASH_REDIS_REST_URL.rstrip("/")
                    client = cls._get_http_client()
                    resp = await client.post(
                        f"{base_url}/getdel/{key}",
                        headers=cls._get_rest_headers(),
                    )
                    if resp.status_code == 200:
                        metrics.inc_counter("fastac_redis_ops_total", transport="rest", status="ok")
                        result = resp.json().get("result")
                        if result is not None:
                            return json.loads(result) if isinstance(result, str) else result
                        return None
                except Exception as e:
                    metrics.inc_counter("fastac_redis_ops_total", transport="rest", status="error")
                    logger.debug("Upstash REST getdel_json failed (%s): %s", key, format_exception_detail(e))
            else:
                aclient = cls.get_async_redis_client()
                if aclient is not None:
                    try:
                        raw = await aclient.getdel(key)
                        metrics.inc_counter("fastac_redis_ops_total", transport="tcp", status="ok")
                        if raw is not None:
                            return json.loads(raw) if isinstance(raw, str) else raw
                        return None
                    except Exception as e:
                        metrics.inc_counter("fastac_redis_ops_total", transport="tcp", status="error")
                        logger.debug("Async Redis getdel_json failed (%s): %s", key, format_exception_detail(e))
                else:
                    rclient = cls.get_redis_client()
                    if rclient:
                        try:
                            def _tcp_getdel():
                                if hasattr(rclient, "getdel"):
                                    return rclient.getdel(key)
                                pipe = rclient.pipeline()
                                pipe.get(key)
                                pipe.delete(key)
                                return pipe.execute()[0]

                            raw = await asyncio.to_thread(_tcp_getdel)
                            metrics.inc_counter("fastac_redis_ops_total", transport="tcp", status="ok")
                            if raw is not None:
                                return json.loads(raw) if isinstance(raw, str) else raw
                            return None
                        except Exception as e:
                            metrics.inc_counter("fastac_redis_ops_total", transport="tcp", status="error")
                            logger.debug("Redis TCP getdel_json failed (%s): %s", key, format_exception_detail(e))
        return None

    @classmethod
    async def delete_key(cls, key: str) -> bool:
        """Deletes a single key from Redis."""
        for transport in cls._transport_order():
            if transport == "rest":
                try:
                    base_url = settings.UPSTASH_REDIS_REST_URL.rstrip("/")
                    client = cls._get_http_client()
                    resp = await client.post(
                        f"{base_url}/del/{key}",
                        headers=cls._get_rest_headers(),
                    )
                    if resp.status_code == 200:
                        metrics.inc_counter("fastac_redis_ops_total", transport="rest", status="ok")
                        return True
                except Exception as e:
                    metrics.inc_counter("fastac_redis_ops_total", transport="rest", status="error")
                    logger.debug("Upstash REST delete_key failed (%s): %s", key, format_exception_detail(e))
            else:
                aclient = cls.get_async_redis_client()
                if aclient is not None:
                    try:
                        await aclient.delete(key)
                        metrics.inc_counter("fastac_redis_ops_total", transport="tcp", status="ok")
                        return True
                    except Exception as e:
                        metrics.inc_counter("fastac_redis_ops_total", transport="tcp", status="error")
                        logger.debug("Async Redis delete_key failed (%s): %s", key, format_exception_detail(e))
                else:
                    rclient = cls.get_redis_client()
                    if rclient:
                        try:
                            await asyncio.to_thread(rclient.delete, key)
                            metrics.inc_counter("fastac_redis_ops_total", transport="tcp", status="ok")
                            return True
                        except Exception as e:
                            metrics.inc_counter("fastac_redis_ops_total", transport="tcp", status="error")
                            logger.debug("Redis TCP delete_key failed (%s): %s", key, format_exception_detail(e))
        return False

    @classmethod
    async def incr_with_ttl(cls, key: str, ttl_seconds: int) -> Optional[int]:
        """Atomically increments a counter key in Redis and ensures TTL via pipeline."""
        for transport in cls._transport_order():
            if transport == "rest":
                try:
                    results = await cls._rest_pipeline([
                        ["INCR", key],
                        ["EXPIRE", key, str(ttl_seconds), "NX"],
                    ])
                    if results and isinstance(results[0], dict) and "result" in results[0]:
                        metrics.inc_counter("fastac_redis_ops_total", transport="rest", status="ok")
                        return int(results[0]["result"])
                except Exception as e:
                    metrics.inc_counter("fastac_redis_ops_total", transport="rest", status="error")
                    logger.debug("Upstash REST incr_with_ttl failed (%s): %s", key, format_exception_detail(e))
            else:
                aclient = cls.get_async_redis_client()
                if aclient is not None:
                    try:
                        async with aclient.pipeline(transaction=False) as pipe:
                            pipe.incr(key)
                            pipe.expire(key, ttl_seconds, nx=True)
                            res = await pipe.execute()
                        metrics.inc_counter("fastac_redis_ops_total", transport="tcp", status="ok")
                        return int(res[0])
                    except Exception as e:
                        metrics.inc_counter("fastac_redis_ops_total", transport="tcp", status="error")
                        logger.debug("Async Redis incr_with_ttl failed (%s): %s", key, format_exception_detail(e))
                else:
                    rclient = cls.get_redis_client()
                    if rclient:
                        try:
                            def _tcp_incr():
                                pipe = rclient.pipeline()
                                pipe.incr(key)
                                pipe.expire(key, ttl_seconds, nx=True)
                                res = pipe.execute()
                                return int(res[0])

                            val = await asyncio.to_thread(_tcp_incr)
                            metrics.inc_counter("fastac_redis_ops_total", transport="tcp", status="ok")
                            return val
                        except Exception as e:
                            metrics.inc_counter("fastac_redis_ops_total", transport="tcp", status="error")
                            logger.debug("Redis TCP incr_with_ttl failed (%s): %s", key, format_exception_detail(e))
        return None

    @classmethod
    async def sliding_window_incr(cls, key: str, window_seconds: int, limit: int) -> Optional[tuple[int, int]]:
        """
        Return the event count and retry delay from the same Redis batch.
        Denied events also count, so use the oldest of the latest limit events.
        """
        win = max(1, int(window_seconds))
        now_ms = int(time.time() * 1000)
        cutoff_ms = now_ms - (win * 1000)
        member = f"{now_ms}:{secrets.token_hex(4)}"
        ttl = max(5, win + 5)

        def result(count, scores) -> tuple[int, int]:
            count = int(count)
            if count <= limit:
                return count, 0
            if not scores:
                return count, win
            # REST returns a flat list, redis-py returns (member, score) pairs.
            score = scores[0][1] if isinstance(scores[0], (list, tuple)) else scores[1]
            delay_ms = int(float(score)) + win * 1000 - now_ms
            return count, max(1, (delay_ms + 999) // 1000)

        for transport in cls._transport_order():
            if transport == "rest":
                try:
                    results = await cls._rest_pipeline([
                        ["ZREMRANGEBYSCORE", key, "-inf", str(cutoff_ms)],
                        ["ZADD", key, str(now_ms), member],
                        ["ZCARD", key],
                        ["EXPIRE", key, str(ttl)],
                        ["ZRANGE", key, str(-limit), str(-limit), "WITHSCORES"],
                    ])
                    if (
                        results
                        and len(results) >= 5
                        and all(isinstance(r, dict) and "error" not in r for r in results[:5])
                        and "result" in results[2]
                    ):
                        metrics.inc_counter("fastac_redis_ops_total", transport="rest", status="ok")
                        return result(results[2]["result"], results[4]["result"])
                except Exception as e:
                    metrics.inc_counter("fastac_redis_ops_total", transport="rest", status="error")
                    logger.debug("Upstash REST sliding_window_incr failed (%s): %s", key, format_exception_detail(e))
            else:
                aclient = cls.get_async_redis_client()
                if aclient is not None:
                    try:
                        async with aclient.pipeline(transaction=True) as pipe:
                            pipe.zremrangebyscore(key, "-inf", cutoff_ms)
                            pipe.zadd(key, {member: now_ms})
                            pipe.zcard(key)
                            pipe.expire(key, ttl)
                            pipe.zrange(key, -limit, -limit, withscores=True)
                            res = await pipe.execute()
                        metrics.inc_counter("fastac_redis_ops_total", transport="tcp", status="ok")
                        return result(res[2], res[4])
                    except Exception as e:
                        metrics.inc_counter("fastac_redis_ops_total", transport="tcp", status="error")
                        logger.debug("Async Redis sliding_window_incr failed (%s): %s", key, format_exception_detail(e))
                else:
                    rclient = cls.get_redis_client()
                    if rclient:
                        try:
                            def _tcp_sw():
                                pipe = rclient.pipeline()
                                pipe.zremrangebyscore(key, "-inf", cutoff_ms)
                                pipe.zadd(key, {member: now_ms})
                                pipe.zcard(key)
                                pipe.expire(key, ttl)
                                pipe.zrange(key, -limit, -limit, withscores=True)
                                res = pipe.execute()
                                return result(res[2], res[4])

                            val = await asyncio.to_thread(_tcp_sw)
                            metrics.inc_counter("fastac_redis_ops_total", transport="tcp", status="ok")
                            return val
                        except Exception as e:
                            metrics.inc_counter("fastac_redis_ops_total", transport="tcp", status="error")
                            logger.debug("Redis TCP sliding_window_incr failed (%s): %s", key, format_exception_detail(e))
        return None

    @classmethod
    async def try_acquire_lock(cls, key: str, owner_id: str, ttl_seconds: int) -> bool:
        """
        Acquires an atomic distributed lock (Redis SET NX EX) across workers/instances.
        Falls back to a process-local lock store when Redis is not configured.
        """
        for transport in cls._transport_order():
            if transport == "rest":
                try:
                    results = await cls._rest_pipeline([
                        ["SET", key, owner_id, "NX", "EX", str(ttl_seconds)],
                    ])
                    if results and isinstance(results[0], dict):
                        metrics.inc_counter("fastac_redis_ops_total", transport="rest", status="ok")
                        return results[0].get("result") == "OK"
                except Exception as e:
                    metrics.inc_counter("fastac_redis_ops_total", transport="rest", status="error")
                    logger.debug("Upstash REST try_acquire_lock failed (%s): %s", key, format_exception_detail(e))
            else:
                aclient = cls.get_async_redis_client()
                if aclient is not None:
                    try:
                        acquired = await aclient.set(key, owner_id, nx=True, ex=ttl_seconds)
                        metrics.inc_counter("fastac_redis_ops_total", transport="tcp", status="ok")
                        return bool(acquired)
                    except Exception as e:
                        metrics.inc_counter("fastac_redis_ops_total", transport="tcp", status="error")
                        logger.debug("Async Redis try_acquire_lock failed (%s): %s", key, format_exception_detail(e))
                else:
                    rclient = cls.get_redis_client()
                    if rclient:
                        try:
                            acquired = await asyncio.to_thread(rclient.set, key, owner_id, nx=True, ex=ttl_seconds)
                            metrics.inc_counter("fastac_redis_ops_total", transport="tcp", status="ok")
                            return bool(acquired)
                        except Exception as e:
                            metrics.inc_counter("fastac_redis_ops_total", transport="tcp", status="error")
                            logger.debug("Redis TCP try_acquire_lock failed (%s): %s", key, format_exception_detail(e))

        now = time.time()
        metrics.inc_counter("fastac_redis_ops_total", transport="memory", status="ok")
        async with _store_lock:
            exp = _in_memory_locks.get(key, 0.0)
            if exp > now:
                return False
            _in_memory_locks[key] = now + ttl_seconds
            return True

    @classmethod
    async def scan_keys(cls, pattern: str, count: int = 100, max_keys: int = 1000) -> List[str]:
        """Non-blocking cursor-based SCAN across Redis keys matching pattern."""
        found: List[str] = []
        for transport in cls._transport_order():
            if transport == "rest":
                try:
                    cursor = "0"
                    while True:
                        results = await cls._rest_pipeline([
                            ["SCAN", cursor, "MATCH", pattern, "COUNT", str(count)],
                        ])
                        if not results or not isinstance(results[0], dict):
                            break
                        res_val = results[0].get("result")
                        if not isinstance(res_val, list) or len(res_val) < 2:
                            break
                        cursor = str(res_val[0])
                        batch = res_val[1] or []
                        found.extend(batch)
                        if cursor == "0" or len(found) >= max_keys:
                            break
                    metrics.inc_counter("fastac_redis_ops_total", transport="rest", status="ok")
                    return found[:max_keys]
                except Exception as e:
                    metrics.inc_counter("fastac_redis_ops_total", transport="rest", status="error")
                    logger.debug("Upstash REST scan_keys failed (%s): %s", pattern, format_exception_detail(e))
            else:
                aclient = cls.get_async_redis_client()
                if aclient is not None:
                    try:
                        items: List[str] = []
                        async for k in aclient.scan_iter(match=pattern, count=count):
                            items.append(k)
                            if len(items) >= max_keys:
                                break
                        metrics.inc_counter("fastac_redis_ops_total", transport="tcp", status="ok")
                        return items
                    except Exception as e:
                        metrics.inc_counter("fastac_redis_ops_total", transport="tcp", status="error")
                        logger.debug("Async Redis scan_keys failed (%s): %s", pattern, format_exception_detail(e))
                else:
                    rclient = cls.get_redis_client()
                    if rclient:
                        try:
                            def _tcp_scan():
                                items: List[str] = []
                                for k in rclient.scan_iter(match=pattern, count=count):
                                    items.append(k)
                                    if len(items) >= max_keys:
                                        break
                                return items

                            res = await asyncio.to_thread(_tcp_scan)
                            metrics.inc_counter("fastac_redis_ops_total", transport="tcp", status="ok")
                            return res
                        except Exception as e:
                            metrics.inc_counter("fastac_redis_ops_total", transport="tcp", status="error")
                            logger.debug("Redis TCP scan_keys failed (%s): %s", pattern, format_exception_detail(e))
        return found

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
                results = await cls._rest_pipeline([
                    ["SADD", user_tasks_key, task_id],
                    ["EXPIRE", user_tasks_key, str(ttl_seconds)],
                ])
                if results is not None:
                    return initial_state
            except Exception as e:
                logger.debug("Background Upstash Redis user task index skipped: %s", format_exception_detail(e))

        rclient = cls.get_redis_client()
        if rclient:
            try:
                def _tcp_index():
                    pipe = rclient.pipeline()
                    pipe.sadd(user_tasks_key, task_id)
                    pipe.expire(user_tasks_key, ttl_seconds)
                    pipe.execute()

                await asyncio.to_thread(_tcp_index)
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

        keys = await cls.scan_keys("fa:task:*", count=100)
        if keys:
            if cls._has_upstash_credentials():
                try:
                    await cls._rest_pipeline([["DEL", *keys]])
                    logger.info("Flushed %d task context keys from Upstash Redis", len(keys))
                    return True
                except Exception as e:
                    logger.warning("Error flushing Upstash Redis task keys: %s", format_exception_detail(e))

            client = cls.get_redis_client()
            if client:
                try:
                    await asyncio.to_thread(client.delete, *keys)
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

        user_tasks_key = f"fa:user:{user_id}:tasks"
        if cls._has_upstash_credentials():
            try:
                base_url = settings.UPSTASH_REDIS_REST_URL.rstrip("/")
                client = cls._get_http_client()
                res = await client.get(
                    f"{base_url}/smembers/{user_tasks_key}",
                    headers=cls._get_rest_headers(),
                )
                if res.status_code == 200:
                    redis_tids = res.json().get("result", []) or []
                    for tid in redis_tids:
                        if tid not in task_ids_to_purge:
                            task_ids_to_purge.append(tid)
                del_keys = [f"fa:task:{tid}:state" for tid in task_ids_to_purge] + [user_tasks_key]
                if del_keys:
                    await cls._rest_pipeline([["DEL", *del_keys]])
                return True
            except Exception as e:
                logger.warning("Error flushing user task keys from Upstash Redis: %s", format_exception_detail(e))

        rclient = cls.get_redis_client()
        if rclient:
            try:
                def _tcp_flush_user():
                    redis_tids = list(rclient.smembers(user_tasks_key) or [])
                    keys = [f"fa:task:{tid}:state" for tid in set(task_ids_to_purge + redis_tids)]
                    keys.append(user_tasks_key)
                    if keys:
                        rclient.delete(*keys)

                await asyncio.to_thread(_tcp_flush_user)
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


_DEFAULT_GET_REDIS_FUNC = UpstashRedisService.get_redis_client.__func__

