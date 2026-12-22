"""
FastAC — Database Session & Engine Configuration
Production-hardened async SQLAlchemy configuration with Write-Ahead Logging (WAL),
connection pooling, foreign-key enforcement, plan synchronization, and promo code seeding.
"""

import json
from typing import AsyncGenerator, Dict, Any
from sqlalchemy import event, select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import settings
from app.core.logging import get_logger, get_sanitized_db_info
from app.core.metrics import metrics
from app.db.base import Base, utc_now
import app.models  # Ensure all models are registered on Base.metadata
from app.models.subscription import Plan
from app.models.enums import BillingInterval

logger = get_logger("fastac.db")

# Detect available PostgreSQL drivers and build active async database URL
def _resolve_database_url() -> tuple[str, bool]:
    raw_url = (settings.async_database_url or "").strip()
    is_pg = "postgresql" in raw_url.lower() or "postgres" in raw_url.lower()

    if not is_pg:
        return raw_url, True

    # Check asyncpg
    import importlib.util
    has_asyncpg = importlib.util.find_spec("asyncpg") is not None
    has_psycopg = importlib.util.find_spec("psycopg") is not None

    if has_asyncpg:
        return raw_url, False

    if has_psycopg:
        adapted = raw_url.replace("postgresql+asyncpg://", "postgresql+psycopg://")
        if not adapted.startswith("postgresql+psycopg://"):
            adapted = adapted.replace("postgresql://", "postgresql+psycopg://", 1)
        logger.info("Using 'psycopg' async driver for PostgreSQL connection")
        return adapted, False

    # Neither driver is installed
    sqlite_db_name = "fastac.db"
    logger.warning(
        "\n"
        "===============================================================================\n"
        "[DATABASE DRIVER NOTICE] PostgreSQL connection configured in .env,\n"
        "but neither 'asyncpg' nor 'psycopg' is currently installed in the environment.\n"
        "To connect to Neon PostgreSQL, install either driver:\n"
        "    pip install asyncpg\n"
        "  OR (prebuilt binary):\n"
        "    pip install psycopg[binary]\n"
        f"Falling back gracefully to local SQLite (WAL) database ({sqlite_db_name}) for now.\n"
        "===============================================================================\n"
    )
    return f"sqlite+aiosqlite:///./{sqlite_db_name}", True

resolved_database_url, is_sqlite = _resolve_database_url()

# Build production engine arguments
engine_kwargs: Dict[str, Any] = {
    "echo": False,
    "future": True,
}

if is_sqlite:
    engine_kwargs["connect_args"] = {
        "check_same_thread": False,
        "timeout": 60,  # 60s timeout for lock contention
    }
else:
    # Production PostgreSQL connection pooling & Neon TLS
    import ssl
    pg_connect_args: Dict[str, Any] = {}
    if "+asyncpg" in resolved_database_url and (
        "neon.tech" in resolved_database_url
        or "sslmode=require" in (settings.DATABASE_URL or "").lower()
        or "ssl=true" in (settings.DATABASE_URL or "").lower()
    ):
        pg_connect_args["ssl"] = ssl.create_default_context()

    engine_kwargs.update({
        "pool_size": settings.DB_POOL_SIZE,
        "max_overflow": settings.DB_MAX_OVERFLOW,
        "pool_recycle": settings.DB_POOL_RECYCLE,
        "pool_timeout": settings.DB_POOL_TIMEOUT,
        "pool_pre_ping": True,
        **({"connect_args": pg_connect_args} if pg_connect_args else {}),
    })

engine = create_async_engine(resolved_database_url, **engine_kwargs)


def _db_checkedout_gauge() -> float:
    try:
        pool = engine.sync_engine.pool
        return float(pool.checkedout()) if hasattr(pool, "checkedout") else 0.0
    except Exception:
        return 0.0


def _db_overflow_gauge() -> float:
    try:
        pool = engine.sync_engine.pool
        return float(pool.overflow()) if hasattr(pool, "overflow") else 0.0
    except Exception:
        return 0.0


metrics.register_gauge_callback("fastac_db_pool_checkedout", "Active checked-out DB pool connections", _db_checkedout_gauge)
metrics.register_gauge_callback("fastac_db_pool_overflow", "Current DB pool overflow connections", _db_overflow_gauge)

# For SQLite, enforce Write-Ahead Logging (WAL) and foreign keys on every connection
if is_sqlite:
    @event.listens_for(engine.sync_engine, "connect")
    def set_sqlite_pragma(dbapi_connection, connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.execute("PRAGMA synchronous=NORMAL")
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.execute("PRAGMA busy_timeout=60000")
        cursor.execute("PRAGMA cache_size=-64000")  # 64MB memory cache
        cursor.execute("PRAGMA temp_store=MEMORY")
        cursor.close()

async_session_factory = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    expire_on_commit=False,
    autocommit=False,
    autoflush=False,
)


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    """
    FastAPI dependency yielding a transactional async database session.
    Automatically handles rollback on unhandled exceptions and closes session cleanly.
    """
    async with async_session_factory() as session:
        try:
            yield session
        except Exception:
            await session.rollback()
            raise
        finally:
            await session.close()


async def close_db() -> None:
    """
    Gracefully drains and disposes the database connection pool on application shutdown.
    Prevents connection leaks and orphan processes.
    """
    logger.info("Draining database connection pool...")
    await engine.dispose()
    logger.info("Database connection pool disposed successfully")


async def check_db_health() -> dict:
    """
    Performs an active database ping to verify latency and connection integrity.
    """
    try:
        t0 = utc_now()
        async with async_session_factory() as session:
            await session.execute(select(1))
        t1 = utc_now()
        latency_ms = round((t1 - t0).total_seconds() * 1000, 2)
        return {
            "status": "healthy",
            "latency_ms": latency_ms,
            "engine": "sqlite (WAL)" if is_sqlite else "postgresql",
        }
    except Exception as e:
        return {
            "status": "unhealthy",
            "error": str(e),
            "engine": "sqlite" if is_sqlite else "postgresql",
        }


async def init_db() -> None:
    """
    Synchronizes baseline canonical billing plans on application startup.
    In local SQLite / test environments, ensures tables exist cleanly via metadata;
    in PostgreSQL production deployments, schema changes are managed exclusively by Alembic.
    """
    dialect, host_str, db_name = get_sanitized_db_info(settings.DATABASE_URL)
    logger.info(
        "Initializing database connection pool (engine=%s, host=%s, database=%s, pool_size=%d)",
        dialect,
        host_str,
        db_name,
        settings.DB_POOL_SIZE,
    )
    if is_sqlite or settings.ENVIRONMENT in ("test", "development"):
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)

    # Coordinate baseline plan sync across multi-worker startups via short distributed lock
    from app.services.upstash_service import UpstashRedisService
    if not is_sqlite and settings.ENVIRONMENT == "production":
        acquired = await UpstashRedisService.try_acquire_lock("fa:lock:init_db_plans", "init", ttl_seconds=30)
        if not acquired:
            return

    # Seed or synchronize default plans: ONLY Free Tier and the TWO official paid plans (PLAN_CORE_PASS, PLAN_AUTOPILOT_PASS)
    async with async_session_factory() as session:
        default_plans = [
            Plan(
                id="FREE",
                name="Free Tier",
                description="Free models only • Manual copy-paste, 5 requests/day on 1 device",
                price=0,
                currency="INR",
                billing_interval=BillingInterval.LIFETIME.value,
                device_limit=1,
                concurrent_session_limit=1,
                ai_usage_limit=5,
                feature_entitlements=json.dumps(["analyze", "explain", "generate"]),
                active=True,
            ),
            Plan(
                id="PLAN_CORE_PASS",
                name="Core Pass",
                description="Daily Pass • Standard AI models, 25 requests per 24-hour pass on 1 device",
                price=2100,  # ₹21 in paise
                currency="INR",
                billing_interval=BillingInterval.DAY.value,
                device_limit=1,
                concurrent_session_limit=1,
                ai_usage_limit=25,
                feature_entitlements=json.dumps(["analyze", "explain", "generate", "optimize", "fix", "one_click_insert"]),
                active=True,
            ),
            Plan(
                id="PLAN_AUTOPILOT_PASS",
                name="AutoPilot Pass",
                description="Weekly Pass • Direct insertion, practice assistant & BYOK integration",
                price=6100,  # ₹61 in paise
                currency="INR",
                billing_interval=BillingInterval.WEEK.value,
                device_limit=3,
                concurrent_session_limit=2,
                ai_usage_limit=100,
                feature_entitlements=json.dumps([
                    "analyze",
                    "explain",
                    "generate",
                    "optimize",
                    "fix",
                    "autopilot",
                    "one_click_insert",
                    "byok",
                    "project_intelligence",
                ]),
                active=True,
            ),
        ]

        seeded_count = 0
        for plan in default_plans:
            existing = await session.get(Plan, plan.id)
            if not existing:
                session.add(plan)
                seeded_count += 1
            elif not existing.feature_entitlements:
                existing.feature_entitlements = plan.feature_entitlements

        # Ensure the 3 canonical tiers are active without destructive deletes
        canonical_plan_ids = ["FREE", "PLAN_CORE_PASS", "PLAN_AUTOPILOT_PASS"]
        await session.execute(
            update(Plan)
            .where(Plan.id.in_(canonical_plan_ids))
            .values(active=True)
        )
        await session.commit()
        if seeded_count > 0:
            logger.info("Synchronized %d billing plan(s) successfully", seeded_count)
        from app.services.auth_cache import AuthCache
        await AuthCache.invalidate_plans()
