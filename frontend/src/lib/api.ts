/**
 * FastAC Web Client — API Service Layer
 */

export const PLAN_FREE = "FREE";
export const PLAN_CORE_PASS = "PLAN_CORE_PASS";
export const PLAN_AUTOPILOT_PASS = "PLAN_AUTOPILOT_PASS";

export interface UserProfile {
  id: string;
  email: string;
  display_name: string;
  role: "USER" | "ADMIN" | "SUPPORT_AGENT" | "AUDITOR" | "FINANCE_OPS";
  auth_provider: string;
  email_verified: boolean;
  account_status: string;
  created_at: string;
  last_login_at?: string;
}

export interface PlanItem {
  id: string;
  name: string;
  description: string;
  price: number;
  currency: string;
  billing_interval: string;
  device_limit: number;
  concurrent_session_limit: number;
  ai_usage_limit: number;
  feature_entitlements: string[];
  active: boolean;
}

export interface SubscriptionSummary {
  id?: string | null;
  user_id?: string;
  plan_id: string;
  plan_name: string;
  billing_provider?: string;
  status: string;
  current_period_start?: string | null;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  usage_today: number;
  remaining_quota_today: number;
  daily_ai_solves_used?: number;
  ai_usage_limit: number;
  device_limit: number;
  concurrent_session_limit: number;
  entitlements: string[];
  feature_entitlements?: string[];
  credit_balance?: number;
}

export interface DeviceItem {
  id: string;
  device_id: string;
  device_name?: string;
  browser_name?: string;
  browser_version?: string;
  extension_version?: string;
  device_status: string;
  created_at: string;
  last_seen_at?: string;
  revoked_at?: string;
}

export interface AdminUserItem {
  id: string;
  email: string;
  display_name: string;
  role: string;
  account_status: string;
  email_verified: boolean;
  plan_name?: string;
  created_at: string;
  last_login_at?: string;
  active_session_count: number;
  active_sessions_count?: number;
}

export interface CouponItem {
  id: string;
  code: string;
  description?: string;
  discount_percent: number;
  target_plan_id?: string | null;
  max_redemptions: number | null;
  times_redeemed: number;
  max_uses?: number;
  current_uses?: number;
  is_free?: boolean;
  active: boolean;
  expires_at?: string | null;
  created_at: string;
}

export interface AIProviderInfo {
  id: string;
  name: string;
  models: string[];
  standard_models: string[];
  heavy_models: string[];
  default_model: string;
  default_heavy_model: string;
  configured: boolean;
  status: string;
}

export interface ProviderRouteConfig {
  enabled: boolean;
  standard_model: string;
  heavy_model: string;
}

export interface AIProviderStatusResponse {
  active_provider: string;
  active_model: string;
  priority: string[];
  providers: Record<string, ProviderRouteConfig>;
  heavy_routing_enabled: boolean;
  available_providers: AIProviderInfo[];
}

export interface TopupPack {
  id: string;
  name: string;
  requests: number;
  price_paise: number;
  active: boolean;
}

export interface TopupConfig {
  enabled: boolean;
  packs: TopupPack[];
}

export interface SupportTicketItem {
  id: string;
  user_id: string;
  user_email?: string;
  title: string;
  description: string;
  category: string;
  priority: "low" | "medium" | "high" | "urgent";
  status: "open" | "in_progress" | "resolved" | "closed";
  created_at: string;
  updated_at?: string;
}

export interface CustomerPaymentItem {
  refunded_amount?: number;
  id: string;
  provider: string;
  provider_order_id: string;
  provider_payment_id: string | null;
  amount: number; // in paise
  currency: string;
  payment_status: string;
  created_at: string;
  verified_at: string | null;
}

export interface CustomerSessionItem {
  id: string;
  device_id: string;
  session_status: string;
  created_at: string;
  last_seen_at: string;
  expires_at: string;
  is_current: boolean;
  device_name?: string;
  browser_name?: string;
}

export interface SupportMessageItem {
  id: string;
  ticket_id: string;
  sender_id: string;
  sender_role: string;
  message_text: string;
  attachment_path?: string | null;
  is_internal_note: boolean;
  created_at: string;
}

export interface SupportTicketDetailItem {
  id: string;
  user_id: string;
  subject: string;
  category: string;
  priority: string;
  status: string;
  last_reply_at: string;
  created_at: string;
  updated_at: string;
  messages: SupportMessageItem[];
}

export interface AdminUserNote {
  id: string;
  admin_id?: string;
  admin_email?: string;
  note: string;
  created_at: string;
}

export interface AdminUserDetails {
  user: AdminUserItem;
  subscription?: SubscriptionSummary | null;
  active_subscription?: SubscriptionSummary | null;
  subscriptions?: Array<Record<string, unknown>>;
  payments: AdminPaymentItem[] | null;
  devices: DeviceItem[];
  sessions?: Array<{
    id: string;
    device_id: string;
    session_status: string;
    created_at: string;
    expires_at: string;
  }>;
  active_sessions?: Array<{
    id: string;
    device_id: string;
    device_name?: string;
    session_status?: string;
    ip_address?: string;
    created_at: string;
    last_active_at?: string;
    expires_at?: string;
  }>;
  notes: AdminUserNote[];
  ai_requests_count?: number;
  credit_balance?: number;
  credit_ledger?: Array<{
    id: string;
    delta: number;
    reason: string;
    payment_id: string | null;
    created_at: string;
  }>;
}

export interface AdminPaymentItem {
  refunded_amount?: number;
  pending_refund?: string | null;
  credit_amount?: number;
  id: string;
  user_id?: string;
  user_email?: string;
  order_id?: string;
  payment_id?: string | null;
  amount_rupees: number;
  currency: string;
  status?: string;
  payment_status?: string;
  provider?: string;
  provider_order_id?: string;
  provider_payment_id?: string | null;
  coupon_code?: string | null;
  discount_amount_paise?: number;
  created_at: string;
  verified_at?: string | null;
}

export interface AdminSubscriptionItem {
  id: string;
  user_id: string;
  user_email: string;
  plan_id: string;
  plan_name: string;
  status: string;
  billing_provider: string;
  current_period_start: string;
  current_period_end: string;
  cancel_at_period_end: boolean;
  created_at: string;
}

export interface AdminRevenueAnalytics {
  gross_collected_rupees: number;
  total_refunds_rupees: number;
  net_revenue_rupees: number;
  captured_orders: number;
  failed_orders: number;
  total_paying_customers: number;
  active_paid_subscriptions: number;
  payment_success_rate: number | null;
  revenue_by_plan: Array<{ plan: string; revenue_rupees: number; count: number }>;
  daily_revenue_timeline: Array<{ date: string; amount_rupees: number; payment_count: number }>;
}

export interface AdminSystemHealthResponse {
  status: string;
  timestamp: string;
  database: { connected: boolean; ping_ms: number };
  ai_providers: {
    available?: boolean;
    provider?: string;
    model?: string;
    latency_ms?: number;
    error?: string;
    [key: string]: unknown;
  };
  redis: {
    available?: boolean;
    connected?: boolean;
    status?: string;
    mode?: string;
    backend?: string;
    latency_ms?: number;
    error?: string;
    [key: string]: unknown;
  };
  active_sessions_count: number;
  unresolved_tickets_count: number;
  pending_feedback_count: number;
}

export interface AdminFeatureAdoptionItem {
  feature_name: string;
  usage_count: number;
  unique_users: number;
  avg_latency_ms: number;
}

export interface AdminProductAnalytics {
  total_measured_requests: number;
  average_latency_ms: number;
  p50_latency_ms: number;
  p95_latency_ms: number;
  failure_categories: Record<string, number>;
  model_distribution: Array<{ model: string; requests: number; tokens: number }>;
  feature_adoption: AdminFeatureAdoptionItem[];
  total_ai_calls?: number;
  failed_calls?: number;
  error_rate_percent?: number;
  fallback_recovery_rate_percent?: number | null;
}

export interface PublicReadyStatus {
  status: string;
  environment?: string;
  provider?: string;
  model?: string;
  database?: { status?: string; [key: string]: unknown };
  redis?: { available?: boolean; [key: string]: unknown };
  timestamp?: number;
}

export interface AdminAIDetailedCost {
  measured_requests: number;
  total_tokens_consumed: number;
  estimated_total_cost_usd: number;
  estimated_total_cost_inr: number;
  active_primary_provider: string;
  active_primary_model: string;
  cost_by_model: Array<{ model: string; cost_usd: number; cost_inr: number }>;
  cost_by_feature: Array<{ feature: string; cost_usd: number; cost_inr: number }>;
  daily_cost_timeline: Array<{ date: string; cost_usd: number; cost_inr: number }>;
}

export interface CascadeHopTrace {
  attempt: number;
  provider: string;
  model: string;
  duration_ms: number;
  status: 'success' | 'failed';
  finish_reason?: string;
  error_type?: string;
  error_message?: string;
}

export interface AdminAIFailureItem {
  id: string;
  timestamp: string;
  event_name: string;
  feature_name: string;
  model_identifier: string;
  provider?: string;
  failure_category: string;
  error_type?: string;
  error_message?: string;
  duration_ms?: number;
  cost_usd?: number;
  success: boolean;
  request_id?: string;
  user_id?: string;
  cascade_trail?: CascadeHopTrace[];
}

export interface SLOMetrics {
  target_slo_percent: number;
  availability_sli_percent: number;
  error_budget_consumed_percent: number;
  status: 'healthy' | 'warning' | 'breached';
}

export interface LatencyPercentiles {
  p50_latency_ms: number;
  p90_latency_ms: number;
  p95_latency_ms: number;
  p99_latency_ms: number;
}

export interface CascadeFunnel {
  total_requests: number;
  primary_successes: number;
  primary_failures: number;
  fallback_attempts: number;
  fallback_recovered: number;
  terminal_failures: number;
  recovery_rate_percent: number;
}

export interface AdminAIFailureAnalytics {
  total_ai_calls: number;
  failed_calls: number;
  error_rate_percent: number;
  slo?: SLOMetrics;
  latencies?: LatencyPercentiles;
  cascade_funnel?: CascadeFunnel;
  p50_latency_ms: number;
  p95_latency_ms: number;
  failures_by_model: Record<string, number>;
  failures_by_category: Record<string, number>;
  total_fallbacks: number;
  recovered_fallbacks: number;
  fallback_recovery_rate_percent: number | null;
  recent_incidents: AdminAIFailureItem[];
}

export interface AdminBackgroundJob {
  id: string;
  name: string;
  schedule: string;
  status: string;
  last_run_at: string | null;
  next_run_at: string | null;
  duration_ms: number | null;
  details?: Record<string, unknown>;
}

export interface AdminPlatformSettings {
  maintenance_mode: boolean;
  announcement_banner: string | null;
  daily_ai_request_global_cap: number;
  allow_new_registrations: boolean;
  updated_at: string | null;
}

export interface AdminExtensionOTAConfig {
  is_enabled: boolean;
  latest_version: string;
  minimum_supported_version: string;
  download_url: string | null;
  release_notes: string;
  announcement: string | null;
  model_remaps: Record<string, string>;
  dom_selectors: Record<string, Record<string, string[]>>;
  default_selectors: Record<string, Record<string, string[]>>;
  default_model_remaps: Record<string, string>;
  updated_at: string;
}

export interface AdminExtensionOTAUpdateRequest {
  is_enabled: boolean;
  latest_version: string;
  minimum_supported_version: string;
  download_url: string | null;
  release_notes: string | null;
  announcement: string | null;
  model_remaps: Record<string, string>;
  dom_selectors: Record<string, Record<string, string[]>>;
}

export interface AdminAuditLogItem {
  id: string;
  admin_id?: string;
  admin_user_id?: string | null;
  admin_email?: string;
  action: string;
  resource_type?: string;
  resource_id?: string | null;
  details?: Record<string, unknown>;
  details_json?: string | null;
  ip_address?: string | null;
  created_at: string;
}

export interface FeatureFlagItem {
  id: string;
  key: string;
  name: string;
  description?: string;
  is_enabled: boolean;
  target_audience: string;
  minimum_plan?: string;
  rollout_percentage: number;
  created_at: string;
  updated_at: string;
}

export function getApiBaseUrl(): string {
  // Route browser requests via first-party /api/[...path] proxy so HttpOnly SameSite cookies work across Vercel <-> Render
  if (typeof window !== 'undefined') {
    if (process.env.NEXT_PUBLIC_USE_DIRECT_API === 'true' && process.env.NEXT_PUBLIC_API_URL) {
      return process.env.NEXT_PUBLIC_API_URL.replace(/\/$/, '');
    }
    return '';
  }
  if (process.env.BACKEND_URL) {
    return process.env.BACKEND_URL.replace(/\/$/, '');
  }
  if (process.env.NEXT_PUBLIC_API_URL) {
    return process.env.NEXT_PUBLIC_API_URL.replace(/\/$/, '');
  }
  return 'http://127.0.0.1:8000';
}

export function parseErrorMessage(data: unknown, fallback = 'Request failed. Please check credentials.'): string {
  if (!data) return fallback;
  if (typeof data === 'string') return data;
  if (typeof data === 'object') {
    const err = data as Record<string, unknown>;
    if (typeof err.detail === 'string') return err.detail;
    if (err.detail && typeof err.detail === 'object') {
      const d = err.detail as Record<string, unknown>;
      const message = d.detail || d.message || d.code;
      return typeof message === 'string' ? message : fallback;
    }
    if (typeof err.message === 'string') return err.message;
    if (typeof err.error === 'string') return err.error;
    if (err.msg && typeof err.msg === 'string') return err.msg;
  }
  return fallback;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryAfter: number;

  constructor(response: Response, body: unknown) {
    super(parseErrorMessage(body, "The request failed. Please try again."));
    this.name = "ApiError";
    const payload = body as {error_code?: string; detail?: {code?: string}; retry_after?: number} | null;
    this.status = response.status;
    this.code = payload?.detail?.code || payload?.error_code || "UNKNOWN";
    const seconds = Number(response.headers.get("Retry-After") || payload?.retry_after);
    this.retryAfter = Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds) : 0;
  }
}

const authActions = new Set(["approve-device","google","google/config","login","register","refresh","verify-email","resend-verification","forgot-password","reset-password","handoff/exchange"].map(name => "/api/auth/" + name));
let activeRefreshPromise: Promise<boolean> | null = null;
const inFlightGetRequests = new Map<string, Promise<unknown>>();
let sessionGeneration = 0;

export function clearSessionRequests() {
  sessionGeneration++;
  inFlightGetRequests.clear();
}

export async function fetchWithAuth<T = unknown>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const generation = sessionGeneration;
  const method = (options.method || "GET").toUpperCase();
  const dedupe = typeof window !== "undefined" && method === "GET" && !options.signal;
  const key = generation + ":" + endpoint;
  if (dedupe && inFlightGetRequests.has(key)) return inFlightGetRequests.get(key) as Promise<T>;

  const exec = async (): Promise<T> => {
    const headers = new Headers(options.headers);
    headers.set("Content-Type", "application/json");
    headers.set("X-Requested-With", "FastACWeb");
    const request = () => fetch(getApiBaseUrl() + endpoint, { ...options, headers, credentials: "include", cache:"no-store" });
    let response = await request();
    const protectedRequest = !authActions.has(endpoint) && typeof window !== "undefined";
    if (response.status === 401 && protectedRequest && generation === sessionGeneration) {
      if (await authApi.refreshToken() && generation === sessionGeneration) response = await request();
    }
    const data = response.status === 204 ? null : await response.json().catch(() => null);
    if (!response.ok) {
      const error = new ApiError(response, data);
      if (protectedRequest && generation === sessionGeneration &&
          (error.status === 401 || error.code === "EMAIL_NOT_VERIFIED" || error.code === "ACCOUNT_DISABLED")) {
        window.dispatchEvent(new CustomEvent("fastac-session-ended", {detail:error.code}));
      }
      throw error;
    }
    if (data === null && response.status !== 204) throw new Error("Unexpected response. Please try again.");
    return data as T;
  };

  if (!dedupe) return exec();
  const promise = exec().finally(() => inFlightGetRequests.delete(key));
  inFlightGetRequests.set(key, promise);
  return promise;
}

export const authApi = {
  approveDevice(token: string) {
    return fetchWithAuth("/api/auth/approve-device", { method: "POST", body: JSON.stringify({token}) });
  },
  googleStatus() {
    return fetchWithAuth<{linked: boolean}>("/api/auth/google/status");
  },
  linkGoogle(password: string, id_token: string) {
    return fetchWithAuth<{linked: boolean}>("/api/auth/google/link", {
      method: "POST", body: JSON.stringify({password, id_token}),
    });
  },
  async register(email: string, password: string, displayName: string) {
    return fetchWithAuth<UserProfile>("/api/auth/register", {
      method: "POST", body: JSON.stringify({ email, password, display_name: displayName }),
    });
  },

  googleConfig() {
    return fetchWithAuth<{client_id: string | null; nonce?: string}>("/api/auth/google/config");
  },

  google(credential: string) {
    return fetchWithAuth<{user:UserProfile}>("/api/auth/google", {
      method: "POST",
      body: JSON.stringify({ id_token: credential, device_id: "web_portal", device_name: "FastAC Web Workspace" }),
    });
  },

  async login(email: string, password: string) {
    return fetchWithAuth<{user:UserProfile}>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password, device_id:"web_portal", device_name:"FastAC Web Workspace" }),
    });
  },

  async refreshToken(): Promise<boolean> {
    if (activeRefreshPromise) return activeRefreshPromise;
    const refresh = async () => {
      try {
        const result = await fetchWithAuth<{user:UserProfile}>("/api/auth/refresh", {
          method: "POST", body: JSON.stringify({device_id:"web_portal"}),
        });
        return result.user?.email_verified === true;
      } catch (error) {
        if (error instanceof ApiError && error.code === "EMAIL_NOT_VERIFIED") {
          window.dispatchEvent(new CustomEvent("fastac-session-ended", {detail:error.code}));
        }
        if (error instanceof ApiError && [401,403].includes(error.status)) return false;
        throw error;
      }
    };
    // Cookie rotation must be serialized across tabs as well as within this tab.
    const pending = (async () => navigator.locks ? await navigator.locks.request("fastac-refresh", refresh) : await refresh())();
    activeRefreshPromise = pending.finally(() => {activeRefreshPromise = null;});
    return activeRefreshPromise;
  },

  async getMe() {
    return fetchWithAuth<UserProfile>('/api/auth/me');
  },

  async updateProfile(displayName: string) {
    return fetchWithAuth<UserProfile>('/api/auth/me', {
      method: 'PATCH',
      body: JSON.stringify({ display_name: displayName }),
    });
  },

  async changePassword(currentPassword: string, newPassword: string) {
    return fetchWithAuth<{ success: boolean; message: string }>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
    });
  },

  async forgotPassword(email: string) {
    return fetchWithAuth<{ success: boolean; message: string }>('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
  },

  async resetPassword(token: string, newPassword: string) {
    return fetchWithAuth<{ success: boolean; message: string }>('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ token, new_password: newPassword }),
    });
  },

  async verifyEmail(token: string) {
    return fetchWithAuth<{ success: boolean; message: string }>('/api/auth/verify-email', {
      method: 'POST',
      body: JSON.stringify({ token }),
    });
  },

  async resendVerification(email: string) {
    return fetchWithAuth<{ success: boolean; message: string }>('/api/auth/resend-verification', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
  },

  async createHandoffCode() {
    return fetchWithAuth<{ handoff_code: string; expires_in: number }>('/api/auth/handoff/create', {
      method: 'POST',
    });
  },

  async exchangeHandoffCode(handoffCode: string) {
    return fetchWithAuth<{user:UserProfile}>("/api/auth/handoff/exchange", {
      method:"POST", body: JSON.stringify({ handoff_code:handoffCode, device_id:"web_portal" }),
    });
  },

  async logout() {
    await fetchWithAuth("/api/auth/logout", { method: "POST" });
  },
};

export type PersonalOffer = { code: string; percent: number; plan: string | null; original_price_paise?: number };
export const interactionApi = {
  press(ticket: string) {
    return fetchWithAuth<{ ticket: string; ready: boolean; expires: number }>("/api/interaction/press", {
      method: "POST", body: JSON.stringify({ ticket }),
    });
  },
  offer(ticket?: string) {
    return ticket
      ? fetchWithAuth<{offer: PersonalOffer | null}>("/api/interaction/claim", {method: "POST", body: JSON.stringify({ticket})})
      : fetchWithAuth<{offer: PersonalOffer | null}>("/api/interaction/offer");
  },
};

export const subscriptionApi = {
  async getPlans() {
    return fetchWithAuth<PlanItem[]>('/api/subscription/plans');
  },

  async updatePlan(planId: string, payload: Partial<Omit<PlanItem, 'id' | 'currency' | 'billing_interval'>>) {
    return fetchWithAuth<PlanItem>(`/api/admin/plans/${encodeURIComponent(planId)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  async getMySubscription() {
    return fetchWithAuth<SubscriptionSummary>('/api/subscription/me');
  },

  async cancel() {
    return fetchWithAuth<SubscriptionSummary>('/api/subscription/cancel', {
      method: 'POST',
    });
  },

  async redeemPromo(code: string, planId?: string) {
    return fetchWithAuth<{
      success: boolean;
      message: string;
      plan_name: string;
      duration_days: number;
    }>('/api/subscription/redeem-promo', {
      method: 'POST',
      body: JSON.stringify({ code, plan_id: planId || 'PLAN_AUTOPILOT_PASS' }),
    });
  },
};

export const devicesApi = {
  async list() {
    return fetchWithAuth<DeviceItem[]>('/api/devices');
  },

  async revoke(deviceId: string) {
    return fetchWithAuth<{ success: boolean; message: string }>(`/api/devices/${deviceId}`, {
      method: 'DELETE',
    });
  },

  async updateName(deviceId: string, deviceName: string) {
    return fetchWithAuth<DeviceItem>(`/api/devices/${deviceId}`, {
      method: 'PATCH',
      body: JSON.stringify({ device_name: deviceName }),
    });
  },
};

export const paymentsApi = {
  check(orderId: string) {
    return fetchWithAuth<{status: "ACTIVE" | "PREVIOUS" | "REVIEW" | "PENDING" | "UNPAID" | "REFUNDED"}>(
      "/api/payments/check", {method: "POST", body: JSON.stringify({razorpay_order_id: orderId})});
  },
  async createOrder(planId: string, couponCode?: string) {
    return fetchWithAuth<{
      order_id: string;
      amount: number;
      currency: string;
      key_id: string;
      plan_id: string;
      discount_amount: number;
      resumed?: boolean;
    }>('/api/payments/create-order', {
      method: 'POST',
      body: JSON.stringify({ plan_id: planId, coupon_code: couponCode || null }),
    });
  },

  async verify(data: {
    razorpay_order_id: string;
    razorpay_payment_id: string;
    razorpay_signature: string;
    plan_id: string;
  }) {
    return fetchWithAuth<{ success: boolean; message: string }>('/api/payments/verify', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async getHistory() {
    return fetchWithAuth<CustomerPaymentItem[]>('/api/payments/history');
  },

  async getTopups() {
    return fetchWithAuth<TopupConfig>('/api/payments/topups');
  },
};

export const sessionsApi = {
  async list() {
    return fetchWithAuth<CustomerSessionItem[]>('/api/sessions');
  },

  async revoke(sessionId: string) {
    return fetchWithAuth<{ success: boolean; message: string }>(`/api/sessions/${sessionId}`, {
      method: 'DELETE',
    });
  },

  async revokeAll() {
    return fetchWithAuth<{ success: boolean; message: string }>('/api/sessions', {
      method: 'DELETE',
    });
  },
};

export const adminApi = {
  async getOverview() {
    return fetchWithAuth<Record<string, unknown>>('/api/admin/analytics/overview');
  },

  async getUsers(search = "", offset = 0, limit = 50) {
    return fetchWithAuth<AdminUserItem[]>(`/api/admin/users?search=${encodeURIComponent(search)}&offset=${offset}&limit=${limit}`);
  },

  async suspendUser(userId: string, reason = 'Administrative suspension') {
    return fetchWithAuth(`/api/admin/users/${userId}/suspend`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
  },

  async reactivateUser(userId: string) {
    return fetchWithAuth(`/api/admin/users/${userId}/reactivate`, {
      method: 'POST',
    });
  },

  async updateUserRole(userId: string, role: string, reason = 'Administrative role assignment') {
    return fetchWithAuth(`/api/admin/users/${userId}/role`, {
      method: 'POST',
      body: JSON.stringify({ role, reason }),
    });
  },

  async revokeUserSessions(userId: string) {
    return fetchWithAuth(`/api/admin/users/${userId}/revoke-sessions`, {
      method: 'POST',
    });
  },

  async getCoupons() {
    return fetchWithAuth<CouponItem[]>('/api/admin/coupons');
  },

  async createCoupon(data: {
    code: string;
    description: string;
    discount_percent: number;
    max_redemptions: number;
    target_plan_id?: string;
    is_free?: boolean;
    expires_at?: string;
  }) {
    return fetchWithAuth<CouponItem>('/api/admin/coupons', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async toggleCoupon(couponId: string) {
    return fetchWithAuth<CouponItem>(`/api/admin/coupons/${couponId}/toggle`, {
      method: 'POST',
    });
  },

  async deleteCoupon(couponId: string) {
    return fetchWithAuth(`/api/admin/coupons/${couponId}`, {
      method: 'DELETE',
    });
  },

  async getSystemHealth() {
    return fetchWithAuth<AdminSystemHealthResponse>('/api/admin/system/health');
  },

  async getAIProviderStatus() {
    return fetchWithAuth<AIProviderStatusResponse>('/api/admin/ai-provider');
  },

  async updateAIProvider(payload: {
    priority: string[];
    providers: Record<string, ProviderRouteConfig>;
    heavy_routing_enabled: boolean;
  }) {
    return fetchWithAuth<AIProviderStatusResponse>('/api/admin/ai-provider', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  async getTopups() {
    return fetchWithAuth<TopupConfig>('/api/admin/topups');
  },

  async updateTopups(payload: TopupConfig) {
    return fetchWithAuth<TopupConfig>('/api/admin/topups', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  async testAIProvider(provider: string, model?: string) {
    return fetchWithAuth<{
      provider: string;
      model?: string;
      available: boolean;
      latency_ms?: number;
      sample_response?: string;
      available_models?: string[];
      error?: string;
    }>('/api/admin/ai-provider/test', {
      method: 'POST',
      body: JSON.stringify({ provider, model }),
    });
  },

  async getUserDetails(userId: string) {
    return fetchWithAuth<AdminUserDetails>(`/api/admin/users/${userId}`);
  },

  async banUser(userId: string, reason: string) {
    return fetchWithAuth<{ message: string; user_id: string }>(`/api/admin/users/${userId}/ban`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
  },

  async unbanUser(userId: string) {
    return fetchWithAuth<{ message: string; user_id: string }>(`/api/admin/users/${userId}/unban`, {
      method: 'POST',
    });
  },

  async addUserNote(userId: string, note: string) {
    return fetchWithAuth<AdminUserNote>(`/api/admin/users/${userId}/notes`, {
      method: 'POST',
      body: JSON.stringify({ note }),
    });
  },

  async revokeUserDevice(userId: string, deviceId: string) {
    return fetchWithAuth<{ message: string }>(`/api/admin/users/${userId}/devices/${deviceId}/revoke`, {
      method: 'POST',
    });
  },

  async getSubscriptions(search = "", offset = 0, limit = 50) {
    return fetchWithAuth<AdminSubscriptionItem[]>(`/api/admin/subscriptions?search=${encodeURIComponent(search)}&offset=${offset}&limit=${limit}`);
  },

  async cancelSubscription(subscriptionId: string, immediately = false) {
    return fetchWithAuth<{ message: string; status: string }>(`/api/admin/subscriptions/${subscriptionId}/cancel?immediately=${immediately}`, {
      method: 'POST',
    });
  },

  async getPayments(search = "", offset = 0, limit = 50) {
    return fetchWithAuth<AdminPaymentItem[]>(`/api/admin/payments?search=${encodeURIComponent(search)}&offset=${offset}&limit=${limit}`);
  },

  async processRefund(paymentId: string, reason: string, amountPaise?: number) {
    return fetchWithAuth<{ message: string; refund_id: string; amount_refunded_rupees: number }>(`/api/admin/payments/${paymentId}/refund`, {
      method: 'POST',
      body: JSON.stringify({ reason, amount_paise: amountPaise }),
    });
  },

  async checkRefund(paymentId: string) {
    return fetchWithAuth<{
      payment_id: string;
      payment_status: string;
      refunded_amount: number;
      pending_refund: string | null;
      reconciled_status: string;
      full_refund_applied: boolean;
      restored_subscription_id: string | null;
    }>(`/api/admin/payments/${paymentId}/refund/check`, {
      method: 'POST',
    });
  },

  async getRefunds(search = "", offset = 0, limit = 50) {
    return fetchWithAuth<AdminPaymentItem[]>(`/api/admin/refunds?search=${encodeURIComponent(search)}&offset=${offset}&limit=${limit}`);
  },

  async getRevenueAnalytics(days = 30) {
    return fetchWithAuth<AdminRevenueAnalytics>(`/api/admin/analytics/revenue?days=${days}`);
  },

  async getAIDetailedAnalytics(days = 30) {
    return fetchWithAuth<AdminAIDetailedCost>(`/api/admin/analytics/ai-detailed?days=${days}`);
  },

  async getAIFailureAnalytics(days = 7, limit = 50) {
    return fetchWithAuth<AdminAIFailureAnalytics>(`/api/admin/analytics/ai-failures?days=${days}&limit=${limit}`);
  },

  async getAuditLogs(limit = 100) {
    return fetchWithAuth<AdminAuditLogItem[]>(`/api/admin/audit-logs?limit=${limit}`);
  },

  async getFeatureFlags() {
    return fetchWithAuth<FeatureFlagItem[]>('/api/admin/features');
  },

  async updateFeatureFlag(flagId: string, payload: Partial<FeatureFlagItem>) {
    return fetchWithAuth<FeatureFlagItem>(`/api/admin/features/${flagId}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  async getJobs() {
    return fetchWithAuth<AdminBackgroundJob[]>('/api/admin/jobs');
  },

  async getSettings() {
    return fetchWithAuth<AdminPlatformSettings>('/api/admin/settings');
  },

  async updateSettings(payload: Partial<AdminPlatformSettings>) {
    return fetchWithAuth<AdminPlatformSettings>('/api/admin/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  async getExtensionConfig() {
    return fetchWithAuth<AdminExtensionOTAConfig>('/api/admin/extension-config');
  },

  async updateExtensionConfig(payload: AdminExtensionOTAUpdateRequest) {
    return fetchWithAuth<AdminExtensionOTAConfig>('/api/admin/extension-config', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  async getProductAnalytics(): Promise<AdminProductAnalytics> {
    const [aiRes, featuresRes, failuresRes] = await Promise.allSettled([
      fetchWithAuth<{
        total_measured_requests: number;
        average_latency_ms: number;
        p50_latency_ms: number;
        p95_latency_ms: number;
        failure_categories: Record<string, number>;
        model_distribution: Array<{ model: string; requests: number; tokens: number }>;
      }>('/api/admin/analytics/ai?days=30'),
      fetchWithAuth<AdminFeatureAdoptionItem[]>('/api/admin/analytics/features?days=30'),
      fetchWithAuth<AdminAIFailureAnalytics>('/api/admin/analytics/ai-failures?days=30&limit=10'),
    ]);

    if ([aiRes, featuresRes, failuresRes].some(r => r.status === "rejected")) {
      throw new Error("Product analytics unavailable");
    }
    const ai = aiRes.status === 'fulfilled' ? aiRes.value : null;
    const features = featuresRes.status === 'fulfilled' ? featuresRes.value : [];
    const failures = failuresRes.status === 'fulfilled' ? failuresRes.value : null;

    return {
      total_measured_requests: ai?.total_measured_requests ?? 0,
      average_latency_ms: ai?.average_latency_ms ?? 0,
      p50_latency_ms: ai?.p50_latency_ms ?? 0,
      p95_latency_ms: ai?.p95_latency_ms ?? 0,
      failure_categories: ai?.failure_categories ?? {},
      model_distribution: ai?.model_distribution ?? [],
      feature_adoption: Array.isArray(features) ? features : [],
      total_ai_calls: failures?.total_ai_calls,
      failed_calls: failures?.failed_calls,
      error_rate_percent: failures?.error_rate_percent,
      fallback_recovery_rate_percent: failures?.fallback_recovery_rate_percent,
    };
  },
};

export const healthApi = {
  async getReadyStatus(): Promise<PublicReadyStatus | null> {
    try {
      const res = await fetch(`${getApiBaseUrl()}/api/ready`, { cache: 'no-store' });
      if (!res.ok) return null;
      return (await res.json()) as PublicReadyStatus;
    } catch {
      return null;
    }
  },
};

export const supportApi = {
  async getTickets() {
    return fetchWithAuth<SupportTicketDetailItem[]>('/api/support/tickets');
  },

  async getTicket(ticketId: string) {
    return fetchWithAuth<SupportTicketDetailItem>(`/api/support/tickets/${ticketId}`);
  },

  async createTicket(payload: {
    subject: string;
    category: string;
    priority?: string;
    initial_message: string;
  }) {
    return fetchWithAuth<SupportTicketDetailItem>('/api/support/tickets', {
      method: 'POST',
      body: JSON.stringify({
        subject: payload.subject,
        category: payload.category,
        priority: (payload.priority || 'NORMAL').toUpperCase(),
        initial_message: payload.initial_message,
      }),
    });
  },

  async replyTicket(ticketId: string, messageText: string) {
    return fetchWithAuth<SupportMessageItem>(`/api/support/tickets/${ticketId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ message_text: messageText }),
    });
  },

  async postInternalNote(ticketId: string, messageText: string) {
    return fetchWithAuth<SupportMessageItem>(`/api/support/admin/tickets/${ticketId}/internal-notes`, {
      method: 'POST',
      body: JSON.stringify({ message_text: messageText }),
    });
  },

  async getAdminTickets() {
    return fetchWithAuth<SupportTicketDetailItem[]>('/api/support/admin/tickets');
  },

  async updateTicketStatus(ticketId: string, status: string) {
    return fetchWithAuth<SupportTicketDetailItem>(`/api/support/admin/tickets/${ticketId}/status`, {
      method: 'PUT',
      body: JSON.stringify({ status: status.toUpperCase() }),
    });
  },
};
