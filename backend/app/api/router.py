"""
FastAC — Main API Router
Mounts all versioned API endpoints under the /api prefix.
"""

from fastapi import APIRouter
from app.api.routes import (
    health,
    analyze,
    explain,
    generate,
    optimize,
    fix,
    auth,
    devices,
    sessions,
    subscriptions,
    payments,
    projects,
    analytics,
    admin,
    feedback,
    switch,
    feature_requests,
    support,
    feature_flags,
    tasks,
    extension_config,
)

api_router = APIRouter(prefix="/api")

# System & status endpoints
api_router.include_router(health.router)
api_router.include_router(switch.router)
api_router.include_router(extension_config.router)

# Authentication, Devices & Sessions
api_router.include_router(auth.router)
api_router.include_router(devices.router)
api_router.include_router(sessions.router)

# Subscriptions, Entitlements & Payments
api_router.include_router(subscriptions.router)
api_router.include_router(payments.router)

# Multi-File Project Intelligence & Spring Boot Agent
api_router.include_router(projects.router)
api_router.include_router(tasks.router)

# Analytics, Admin Governance, Feedback, Feature Requests & Support
api_router.include_router(analytics.router)
api_router.include_router(admin.router)
api_router.include_router(feedback.router)
api_router.include_router(feature_requests.router)
api_router.include_router(support.router)
api_router.include_router(feature_flags.router)

# Problem understanding endpoints
api_router.include_router(analyze.router)
api_router.include_router(explain.router)

# Solution generation, optimization & error diagnosis endpoints
api_router.include_router(generate.router)
api_router.include_router(optimize.router)
api_router.include_router(fix.router)

