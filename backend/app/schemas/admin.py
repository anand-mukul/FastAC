"""
FastAC — Phase 8 Admin Schemas
Contracts for user administration, role assignment, subscription inspection, payments, refunds, revenue, and audit logs.
"""

import re
import urllib.parse
from datetime import datetime
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field, field_validator, model_validator


class AdminUserSummaryDTO(BaseModel):
    id: str
    email: str
    display_name: str
    role: str
    account_status: str
    email_verified: bool
    created_at: datetime
    last_login_at: Optional[datetime] = None
    plan_id: Optional[str] = "free"
    plan_name: Optional[str] = "Free"
    device_count: int = 0
    active_session_count: int = 0


class AdminUserSuspendRequest(BaseModel):
    reason: str = Field(..., min_length=3, max_length=500)


class AdminUserRoleUpdateRequest(BaseModel):
    role: str = Field(..., pattern=r"^(user|admin|support_agent|finance_ops|auditor|USER|ADMIN|SUPPORT_AGENT|FINANCE_OPS|AUDITOR)$")
    reason: str = Field(..., min_length=3, max_length=500)


class AdminAddUserNoteRequest(BaseModel):
    note: str = Field(..., min_length=1, max_length=1000)


class AdminGrantEntitlementRequest(BaseModel):
    feature: str = Field(..., min_length=2, max_length=100)
    duration_days: int = Field(default=30, ge=1, le=365)
    reason: str = Field(..., min_length=3, max_length=500)


class AdminAuditLogDTO(BaseModel):
    id: str
    admin_user_id: Optional[str]
    target_user_id: Optional[str]
    action: str
    resource_type: str
    resource_id: Optional[str]
    details_json: Optional[str]
    ip_address: Optional[str]
    created_at: datetime


class AdminSystemHealthResponse(BaseModel):
    status: str
    timestamp: datetime
    database: Dict[str, Any]
    ai_providers: Dict[str, Any]
    redis: Optional[Dict[str, Any]] = None
    active_sessions_count: int
    unresolved_tickets_count: int
    pending_feedback_count: int


class AdminAIProviderInfo(BaseModel):
    id: str
    name: str
    models: List[str]
    standard_models: List[str]
    heavy_models: List[str]
    default_model: str
    default_heavy_model: str
    configured: bool
    status: str


class AdminProviderRouteConfig(BaseModel):
    enabled: bool = True
    standard_model: str = Field(..., min_length=1, max_length=100)
    heavy_model: str = Field(..., min_length=1, max_length=100)


class AdminAIProviderStatusResponse(BaseModel):
    active_provider: str
    active_model: str
    priority: List[str]
    providers: Dict[str, AdminProviderRouteConfig]
    heavy_routing_enabled: bool
    available_providers: List[AdminAIProviderInfo]


class AdminUpdateAIProviderRequest(BaseModel):
    priority: List[str] = Field(..., min_length=1, max_length=4)
    providers: Dict[str, AdminProviderRouteConfig]
    heavy_routing_enabled: bool = True


class AdminTestAIProviderRequest(BaseModel):
    provider: str = Field(..., pattern=r"^(deepseek|openai|gemini|anthropic|claude)$")
    model: Optional[str] = Field(None, max_length=100)


class AdminTopupPackDTO(BaseModel):
    id: str = Field(..., min_length=2, max_length=24, pattern=r"^[A-Z0-9_]+$")
    name: str = Field(..., min_length=2, max_length=40)
    requests: int = Field(..., ge=1, le=1000)
    price_paise: int = Field(..., ge=100, le=500000)
    active: bool = True


class AdminTopupConfigDTO(BaseModel):
    enabled: bool = False
    packs: List[AdminTopupPackDTO] = Field(default_factory=list, max_length=6)


class AdminPaymentSummaryDTO(BaseModel):
    id: str
    user_id: str
    user_email: str
    plan_id: Optional[str]
    plan_name: Optional[str]
    amount_paise: int
    refunded_amount: int = 0
    pending_refund: Optional[str] = None
    credit_amount: int = 0
    amount_rupees: float
    currency: str
    payment_status: str
    provider: str
    provider_order_id: str
    provider_payment_id: Optional[str]
    coupon_code: Optional[str]
    discount_amount_paise: int
    created_at: datetime
    verified_at: Optional[datetime]


class AdminRefundRequest(BaseModel):
    reason: str = Field(..., min_length=3, max_length=500)
    amount_paise: Optional[int] = Field(None, gt=0, strict=True, description="Optional partial refund amount in paise")


class AdminSubscriptionSummaryDTO(BaseModel):
    id: str
    user_id: str
    user_email: str
    plan_id: str
    plan_name: str
    status: str
    billing_provider: str
    current_period_start: datetime
    current_period_end: datetime
    cancel_at_period_end: bool
    created_at: datetime


class AdminRevenueAnalyticsResponse(BaseModel):
    gross_collected_rupees: float
    total_refunds_rupees: float
    net_revenue_rupees: float
    captured_orders: int
    failed_orders: int
    total_paying_customers: int
    active_paid_subscriptions: int
    payment_success_rate: Optional[float]
    revenue_by_plan: List[Dict[str, Any]]
    daily_revenue_timeline: List[Dict[str, Any]]


class AdminAIDetailedCostResponse(BaseModel):
    measured_requests: int
    total_tokens_consumed: int
    estimated_total_cost_usd: float
    estimated_total_cost_inr: float
    active_primary_provider: str
    active_primary_model: str
    cost_by_model: List[Dict[str, Any]]
    cost_by_feature: List[Dict[str, Any]]
    daily_cost_timeline: List[Dict[str, Any]]


class AdminAIFailureItem(BaseModel):
    id: str
    timestamp: str
    event_name: str
    feature_name: Optional[str] = None
    model_identifier: Optional[str] = None
    provider: Optional[str] = None
    failure_category: Optional[str] = None
    error_type: Optional[str] = None
    error_message: Optional[str] = None
    duration_ms: Optional[int] = None
    cost_usd: Optional[float] = None
    success: bool
    request_id: Optional[str] = None
    user_id: Optional[str] = None
    cascade_trail: Optional[List[Dict[str, Any]]] = None


class AdminAIFailureAnalyticsResponse(BaseModel):
    total_ai_calls: int
    failed_calls: int
    error_rate_percent: float
    slo: Optional[Dict[str, Any]] = None
    latencies: Optional[Dict[str, int]] = None
    cascade_funnel: Optional[Dict[str, Any]] = None
    p50_latency_ms: int
    p95_latency_ms: int
    failures_by_model: Dict[str, int]
    failures_by_category: Dict[str, int]
    total_fallbacks: int
    recovered_fallbacks: int
    fallback_recovery_rate_percent: Optional[float]
    recent_incidents: List[AdminAIFailureItem]


class AdminBackgroundJobDTO(BaseModel):
    id: str
    name: str
    schedule: str
    status: str
    last_run_at: Optional[datetime]
    next_run_at: Optional[datetime]
    duration_ms: Optional[float]
    details: Optional[Dict[str, Any]] = None


class AdminSettingsUpdate(BaseModel):
    maintenance_mode: bool
    announcement_banner: Optional[str] = Field(None, max_length=255)
    daily_ai_request_global_cap: int = Field(ge=1)
    allow_new_registrations: bool


class AdminSettingsDTO(BaseModel):
    maintenance_mode: bool = False
    announcement_banner: Optional[str] = None
    daily_ai_request_global_cap: int = 100000
    allow_new_registrations: bool = True
    updated_at: Optional[datetime] = None


class AdminFeatureFlagDTO(BaseModel):
    id: str
    key: str
    name: str
    description: Optional[str] = None
    is_enabled: bool
    target_audience: str
    minimum_plan: Optional[str] = None
    rollout_percentage: int
    created_at: datetime
    updated_at: datetime


class AdminFeatureFlagUpdateRequest(BaseModel):
    is_enabled: Optional[bool] = None
    rollout_percentage: Optional[int] = Field(None, ge=0, le=100)
    target_audience: Optional[str] = Field(None, pattern=r"^(all|beta_users|subscribers_only|internal_staff)$")
    description: Optional[str] = None


class AdminPlanUpdateRequest(BaseModel):
    name: Optional[str] = Field(None, min_length=2, max_length=50)
    description: Optional[str] = Field(None, min_length=2, max_length=255)
    price: Optional[int] = Field(None, ge=0, le=10_000_000)
    device_limit: Optional[int] = Field(None, ge=1, le=50)
    concurrent_session_limit: Optional[int] = Field(None, ge=1, le=50)
    ai_usage_limit: Optional[int] = Field(None, ge=1, le=100_000)
    feature_entitlements: Optional[List[str]] = None
    active: Optional[bool] = None


_SEMVER_RE = re.compile(r"^v?(\d+)\.(\d+)\.(\d+)$")


class AdminExtensionConfigDTO(BaseModel):
    is_enabled: bool = True
    latest_version: str
    minimum_supported_version: str
    download_url: Optional[str] = None
    release_notes: str
    announcement: Optional[str] = None
    model_remaps: Dict[str, str] = Field(default_factory=dict)
    dom_selectors: Dict[str, Dict[str, List[str]]] = Field(default_factory=dict)
    default_selectors: Dict[str, Dict[str, List[str]]] = Field(default_factory=dict)
    default_model_remaps: Dict[str, str] = Field(default_factory=dict)
    updated_at: datetime


class AdminExtensionConfigUpdateRequest(BaseModel):
    is_enabled: bool = True
    latest_version: str = Field(..., min_length=5, max_length=32)
    minimum_supported_version: str = Field(..., min_length=5, max_length=32)
    download_url: Optional[str] = Field(None, max_length=500)
    release_notes: Optional[str] = Field(None, max_length=2000)
    announcement: Optional[str] = Field(None, max_length=500)
    model_remaps: Dict[str, str] = Field(default_factory=dict)
    dom_selectors: Dict[str, Dict[str, List[str]]] = Field(default_factory=dict)

    @field_validator("latest_version", "minimum_supported_version")
    @classmethod
    def _validate_semver(cls, v: str) -> str:
        cleaned = (v or "").strip()
        m = _SEMVER_RE.match(cleaned)
        if not m:
            raise ValueError("Version must strictly follow semantic versioning (MAJOR.MINOR.PATCH).")
        return f"{int(m.group(1))}.{int(m.group(2))}.{int(m.group(3))}"

    @field_validator("download_url")
    @classmethod
    def _validate_download_url(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        cleaned = v.strip()
        if not cleaned:
            return None
        parsed = urllib.parse.urlsplit(cleaned)
        if parsed.scheme not in ("https", "http") or not parsed.netloc:
            raise ValueError("download_url must be a valid HTTP/HTTPS URL.")
        from app.core.config import settings
        if (settings.ENVIRONMENT or "").lower().strip() == "production" and parsed.scheme != "https":
            raise ValueError("download_url must use https:// in production.")
        return cleaned

    @field_validator("model_remaps")
    @classmethod
    def _validate_model_remaps(cls, v: Dict[str, str]) -> Dict[str, str]:
        if len(v) > 100:
            raise ValueError("At most 100 model_remaps entries are allowed.")
        clean: Dict[str, str] = {}
        for k, val in v.items():
            ck = (k or "").strip()
            cv = (val or "").strip()
            if not ck or not cv or len(ck) > 120 or len(cv) > 120:
                raise ValueError("Each model_remaps key and target must be 1..120 non-whitespace characters.")
            clean[ck] = cv
        return clean

    @field_validator("dom_selectors")
    @classmethod
    def _validate_dom_selectors(cls, v: Dict[str, Dict[str, List[str]]]) -> Dict[str, Dict[str, List[str]]]:
        if len(v) > 10:
            raise ValueError("At most 10 platform entries are allowed in dom_selectors.")
        clean: Dict[str, Dict[str, List[str]]] = {}
        for platform, targets in v.items():
            plat = (platform or "").strip().lower()
            if not plat or len(plat) > 32 or not re.match(r"^[a-z0-9_-]+$", plat):
                raise ValueError(f"Invalid platform key '{platform}' in dom_selectors.")
            if len(targets) > 20:
                raise ValueError(f"Too many selector targets for platform '{plat}'.")
            clean_targets: Dict[str, List[str]] = {}
            for tkey, sels in targets.items():
                ct = (tkey or "").strip()
                if not ct or len(ct) > 48 or not re.match(r"^[a-zA-Z0-9_-]+$", ct):
                    raise ValueError(f"Invalid selector target '{tkey}'.")
                if len(sels) > 25:
                    raise ValueError(f"Too many CSS selectors for '{plat}.{ct}' (max 25).")
                valid_list: List[str] = []
                for sel in sels:
                    cs = (sel or "").strip()
                    if not cs or len(cs) > 200 or cs == "*" or "\n" in cs or "\r" in cs or "\x00" in cs:
                        raise ValueError(f"Invalid CSS selector '{sel}' under '{plat}.{ct}'.")
                    valid_list.append(cs)
                if valid_list:
                    clean_targets[ct] = valid_list
            clean[plat] = clean_targets
        return clean

    @model_validator(mode="after")
    def _validate_version_order(self) -> "AdminExtensionConfigUpdateRequest":
        min_t = tuple(int(x) for x in self.minimum_supported_version.split("."))
        lat_t = tuple(int(x) for x in self.latest_version.split("."))
        if min_t > lat_t:
            raise ValueError("minimum_supported_version cannot be higher than latest_version.")
        return self

