import { installationFetch } from "../services/installation";
/**
 * FastAC — Client Authentication & SaaS Service (auth-service.ts)
 * 
 * Manages client installation identifiers, JWT tokens, automatic refresh cycles,
 * remote session revocation, plan entitlement queries, and Razorpay checkout triggers.
 */

import {
  UserProfile,
  AuthTokens,
  UserDevice,
  UserSession,
  SubscriptionPlan,
  SubscriptionSummary,
  RazorpayOrderResponse,
  PaymentRecord,
} from '../types/auth';

const DEVICE_ID_KEY = 'fastac_device_id_v1';
const AUTH_TOKENS_KEY = 'fastac_auth_tokens_v1';
const ENCRYPTED_AUTH_KEY = 'fastac_encrypted_auth_v1';
const SESSION_REFRESH_KEY = 'fastac_session_refresh_v1';

import { CryptoVault, EncryptedPayload } from './crypto-vault';
import { StorageService, getDefaultApiBaseUrl, getDefaultWebPortalUrl } from './storage';

export class AuthRequestError extends Error {
  constructor(message: string, public status: number, public code?: string, public retryAfter?: number) {
    super(message);
  }
}

const publicEndpoints = new Set([
  '/api/auth/login', '/api/auth/register', '/api/auth/verify-email',
  '/api/auth/resend-verification', '/api/auth/forgot-password',
  '/api/auth/reset-password', '/api/auth/handoff/exchange', '/api/subscription/plans',
]);

export class AuthService {
  private static cachedDeviceId: string | null = null;
  private static cachedAccessToken: string | null = null;
  private static cachedRefreshToken: string | null = null;
  private static refreshPromise: Promise<{ access_token: string; refresh_token: string } | null> | null = null;
  private static inFlightGetMap: Map<string, Promise<unknown>> = new Map();
  private static baseUrl: string = getDefaultApiBaseUrl();

  private static webPortalUrl: string = getDefaultWebPortalUrl();

  public static setBaseUrl(url: string) {
    this.baseUrl = url.replace(/\/$/, '');
  }

  public static getBaseUrl(): string {
    return this.baseUrl;
  }

  public static setWebPortalUrl(url: string) {
    this.webPortalUrl = url.replace(/\/$/, '');
  }

  public static getWebPortalUrl(): string {
    if (this.webPortalUrl) return this.webPortalUrl;
    return getDefaultWebPortalUrl();
  }

  public static getCachedAccessToken(): string | null {
    return this.cachedAccessToken;
  }

  /**
   * Retrieves or initializes a random installation UUID.
   */
  public static async getDeviceId(): Promise<string> {
    if (this.cachedDeviceId) return this.cachedDeviceId;

    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      const res = await chrome.storage.local.get([DEVICE_ID_KEY]);
      if (res[DEVICE_ID_KEY]) {
        this.cachedDeviceId = res[DEVICE_ID_KEY];
        return this.cachedDeviceId!;
      }
    }

    const newId = typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `inst_${Date.now()}_${Math.random().toString(36).substring(2, 10)}`;

    this.cachedDeviceId = newId;

    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      await chrome.storage.local.set({ [DEVICE_ID_KEY]: newId });
    }

    return newId;
  }

  /**
   * Retrieves stored access token.
   */
  public static async getAccessToken(): Promise<string | null> {
    if (this.cachedAccessToken) return this.cachedAccessToken;

    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      const res = await chrome.storage.local.get([AUTH_TOKENS_KEY]);
      const tokenObj = res[AUTH_TOKENS_KEY];
      if (tokenObj?.access_token) {
        this.cachedAccessToken = tokenObj.access_token;
        this.cachedRefreshToken = tokenObj.refresh_token;
        return this.cachedAccessToken;
      }
    }

    return null;
  }

  public static async getRefreshToken(): Promise<string | null> {
    if (this.cachedRefreshToken) return this.cachedRefreshToken;

    if (typeof chrome !== 'undefined' && chrome.storage?.session) {
      try {
        const sess = await chrome.storage.session.get([SESSION_REFRESH_KEY]);
        if (sess[SESSION_REFRESH_KEY]) {
          this.cachedRefreshToken = sess[SESSION_REFRESH_KEY];
          return this.cachedRefreshToken;
        }
      } catch {}
    }

    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      const res = await chrome.storage.local.get([ENCRYPTED_AUTH_KEY, AUTH_TOKENS_KEY]);
      const enc = res[ENCRYPTED_AUTH_KEY] as EncryptedPayload | undefined;
      if (enc?.ciphertext) {
        try {
          const decrypted = await CryptoVault.decrypt(enc);
          if (decrypted) {
            this.cachedRefreshToken = decrypted;
            return decrypted;
          }
        } catch {}
      }
      if (res[AUTH_TOKENS_KEY]?.refresh_token) {
        this.cachedRefreshToken = res[AUTH_TOKENS_KEY].refresh_token;
        return this.cachedRefreshToken;
      }
    }

    return null;
  }

  public static async saveTokens(tokens: { access_token: string; refresh_token: string; user?: any }): Promise<void> {
    if (!tokens.access_token || !tokens.refresh_token || tokens.user?.email_verified !== true) {
      throw new AuthRequestError("Verify your email before signing in.", 403, "EMAIL_NOT_VERIFIED");
    }
    this.cachedAccessToken = tokens.access_token;
    this.cachedRefreshToken = tokens.refresh_token;

    if (typeof chrome !== 'undefined' && chrome.storage?.session && tokens.refresh_token) {
      await chrome.storage.session.set({ [SESSION_REFRESH_KEY]: tokens.refresh_token }).catch(() => {});
    }

    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      const data: Record<string, any> = {
        [AUTH_TOKENS_KEY]: {
          access_token: tokens.access_token,
          saved_at: Date.now(),
        },
      };
      if (tokens.refresh_token) {
        try {
          data[ENCRYPTED_AUTH_KEY] = await CryptoVault.encrypt(tokens.refresh_token);
        } catch {
          // Keep the refresh token in session storage only when the vault is unavailable.
          await chrome.storage.local.remove(ENCRYPTED_AUTH_KEY);
        }
      }
      if (tokens.user) {
        data['fastac_user_v1'] = tokens.user;
      }
      await chrome.storage.local.set(data);
    }
  }

  public static forgetCachedTokens() {
    this.cachedAccessToken = null;
    this.cachedRefreshToken = null;
    this.inFlightGetMap.clear();
  }

  public static async clearTokensIfCurrent(expectedToken: string): Promise<void> {
    if (this.cachedAccessToken && this.cachedAccessToken !== expectedToken) return;
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      const res = await chrome.storage.local.get([AUTH_TOKENS_KEY]);
      const stored = res?.[AUTH_TOKENS_KEY]?.access_token;
      if (stored && stored !== expectedToken) return;
    }
    await this.clearTokens();
  }

  private static async isTokenStillCurrent(expectedToken: string): Promise<boolean> {
    if (this.cachedAccessToken && this.cachedAccessToken !== expectedToken) return false;
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      const res = await chrome.storage.local.get([AUTH_TOKENS_KEY]);
      const stored = res?.[AUTH_TOKENS_KEY]?.access_token;
      if (stored && stored !== expectedToken) return false;
    }
    return true;
  }

  public static async clearTokens(): Promise<void> {
    this.forgetCachedTokens();
    if (typeof chrome !== 'undefined' && chrome.storage?.session) {
      await chrome.storage.session.remove([SESSION_REFRESH_KEY]).catch(() => {});
    }

    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      await chrome.storage.local.remove([
        ENCRYPTED_AUTH_KEY,
        AUTH_TOKENS_KEY,
        'fastac_auth_tokens',
        'fastac_user_v1',
        'fastac_subscription_v1',
        'fastac_multifile_session_v1',
      ]);
    }
    await StorageService.resetAiModePreference();
  }

  /**
   * Core authenticated request wrapper. Automatically attaches Bearer token, Request ID & Device ID.
   * Deduplicates concurrent identical GET requests to prevent StrictMode or multi-caller storms.
   */
  public static async fetchAuth<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
    const method = (options.method || 'GET').toUpperCase();
    const canDedupe = method === 'GET' && !options.signal;
    const dedupeKey = canDedupe ? `GET:${endpoint}` : '';

    if (canDedupe && this.inFlightGetMap.has(dedupeKey)) {
      return this.inFlightGetMap.get(dedupeKey) as Promise<T>;
    }

    const exec = async (): Promise<T> => {
      const deviceId = await this.getDeviceId();
      const token = publicEndpoints.has(endpoint) ? null : await this.getAccessToken();

      const url = `${this.baseUrl}${endpoint.startsWith('/') ? '' : '/'}${endpoint}`;
      const reqId = `req_${Math.random().toString(36).substring(2, 10)}_${Date.now().toString(36)}`;
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-Request-ID': reqId,
        'X-Device-ID': deviceId,
        ...(options.headers as Record<string, string> || {}),
      };

      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }

      let response = await installationFetch(url, { ...options, headers });

      // Handle token expiration & automatic rotation (HTTP 401)
      if (response.status === 401 && token && (await this.isTokenStillCurrent(token))) {
        const refreshed = await this.refreshTokens();
        if (refreshed) {
          headers['Authorization'] = `Bearer ${refreshed.access_token}`;
          response = await installationFetch(url, { ...options, headers });
        } else {
          await this.clearTokensIfCurrent(token);
        }
      }

      if (!response.ok) {
        const errorBody = await response.json().catch(() => ({ detail: response.statusText }));
        const errorMsg = typeof errorBody.detail === 'string'
          ? errorBody.detail
          : errorBody.detail?.detail || errorBody.detail?.message || 'Authentication error';
        const code = errorBody.detail?.code || errorBody.error_code;
        if (token && (code === 'EMAIL_NOT_VERIFIED' || response.status === 401 ||
            (response.status === 403 && errorMsg === 'Account is suspended, disabled, or not found.'))) {
          await this.clearTokensIfCurrent(token);
        }
        const retryAfter = Number(errorBody.retry_after || response.headers.get('Retry-After'));
        throw new AuthRequestError(errorMsg, response.status, code, retryAfter > 0 ? retryAfter : undefined);
      }

      return response.json();
    };

    if (!canDedupe) {
      return exec();
    }

    const promise = exec().finally(() => {
      if (this.inFlightGetMap.get(dedupeKey) === promise) this.inFlightGetMap.delete(dedupeKey);
    });
    this.inFlightGetMap.set(dedupeKey, promise);
    return promise;
  }

  public static async createHandoffCode(): Promise<string> {
    const res = await this.fetchAuth<{ handoff_code: string; expires_in: number }>('/api/auth/handoff/create', {
      method: 'POST',
    });
    return res.handoff_code;
  }

  /**
   * Refreshes access token using rotating refresh token.
   * Single-flight promise mutex prevents race conditions from concurrent 401s.
   */
  public static async refreshTokens(): Promise<{ access_token: string; refresh_token: string } | null> {
    if (this.refreshPromise) {
      return this.refreshPromise;
    }

    this.refreshPromise = (async () => {
      const expectedAccessToken = this.cachedAccessToken;
      // Delegate through the MV3 Service Worker single-flight mutex so SidePanel, Popup, and SW never race
      if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
        try {
          const swResp: any = await new Promise((resolve) => {
            chrome.runtime.sendMessage(
              { type: 'REFRESH_AUTH_TOKENS', baseUrl: this.baseUrl },
              (res) => resolve(chrome.runtime.lastError ? null : res)
            );
          });
          if (swResp?.success && swResp.data?.access_token) {
            this.cachedAccessToken = swResp.data.access_token;
            this.cachedRefreshToken = swResp.data.refresh_token;
            return swResp.data;
          }
          if (swResp && !swResp.success) {
            if (expectedAccessToken) await this.clearTokensIfCurrent(expectedAccessToken);
            else await this.clearTokens();
            return null;
          }
        } catch {
          // Fall through to local refresh only if SW messaging unavailable
        }
      }

      const refreshToken = await this.getRefreshToken();
      if (!refreshToken) return null;

      const deviceId = await this.getDeviceId();
      try {
        const resp = await fetch(`${this.baseUrl}/api/auth/refresh`, {
          credentials: 'omit', method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Device-ID': deviceId },
          body: JSON.stringify({ refresh_token: refreshToken, device_id: deviceId }),
        });

        if (!resp.ok) {
          if (expectedAccessToken) await this.clearTokensIfCurrent(expectedAccessToken);
          else await this.clearTokens();
          return null;
        }

        const data: AuthTokens = await resp.json();
        await this.saveTokens(data);
        return data;
      } catch {
        return null;
      }
    })().finally(() => {
      this.refreshPromise = null;
    });

    return this.refreshPromise;
  }

  public static async register(email: string, password: string, displayName = 'Developer'): Promise<UserProfile> {
    return this.fetchAuth<UserProfile>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email, password, display_name: displayName }),
    });
  }

  public static async login(email: string, password: string, replaceOldest = false): Promise<AuthTokens> {
    const deviceId = await this.getDeviceId();
    const data = await this.fetchAuth<AuthTokens>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email,
        password,
        device_id: deviceId,
        device_name: 'Chrome Extension',
        browser_name: 'Chrome',
        extension_version: (typeof chrome !== 'undefined' && chrome.runtime?.getManifest ? chrome.runtime.getManifest().version : undefined) || '1.0.0',
        replace_oldest: replaceOldest,
      }),
    });
    await this.saveTokens(data);
    return data;
  }

  public static async loginWithToken(handoffCode: string, replaceOldest = false): Promise<UserProfile> {
    const cleanCode = handoffCode.trim();
    if (!cleanCode) throw new Error('Session token cannot be empty.');

    const deviceId = await this.getDeviceId();

    const tokens = await this.fetchAuth<AuthTokens>('/api/auth/handoff/exchange', {
      method: 'POST',
      body: JSON.stringify({ handoff_code: cleanCode, device_id: deviceId, replace_oldest: replaceOldest }),
    });
    await this.saveTokens(tokens);
    return tokens.user;
  }

  public static async logout(): Promise<void> {
    try {
      await this.fetchAuth('/api/auth/logout', { method: 'POST' });
    } finally {
      await this.clearTokens();
    }
  }

  public static async logoutAll(): Promise<void> {
    try {
      await this.fetchAuth('/api/auth/logout-all', { method: 'POST' });
    } finally {
      await this.clearTokens();
    }
  }

  public static async getProfile(): Promise<UserProfile> {
    return this.fetchAuth<UserProfile>('/api/auth/me');
  }

  public static async verifyEmail(token: string): Promise<{ success: boolean; message: string }> {
    return this.fetchAuth('/api/auth/verify-email', {
      method: 'POST',
      body: JSON.stringify({ token }),
    });
  }

  public static async resendVerification(email: string): Promise<{ success: boolean; message: string }> {
    return this.fetchAuth('/api/auth/resend-verification', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
  }

  public static async forgotPassword(email: string): Promise<{ success: boolean; message: string }> {
    return this.fetchAuth('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
  }

  public static async resetPassword(token: string, newPassword: string): Promise<{ success: boolean; message: string }> {
    return this.fetchAuth('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ token, new_password: newPassword }),
    });
  }

  public static async getDevices(): Promise<UserDevice[]> {
    return this.fetchAuth<UserDevice[]>('/api/devices');
  }

  public static async updateDevice(deviceId: string, deviceName: string): Promise<UserDevice> {
    return this.fetchAuth<UserDevice>(`/api/devices/${deviceId}`, {
      method: 'PATCH',
      body: JSON.stringify({ device_name: deviceName }),
    });
  }

  public static async revokeDevice(deviceId: string): Promise<{ success: boolean; message: string }> {
    return this.fetchAuth(`/api/devices/${deviceId}`, { method: 'DELETE' });
  }

  public static async getSessions(): Promise<UserSession[]> {
    return this.fetchAuth<UserSession[]>('/api/sessions');
  }

  public static async terminateSession(sessionId: string): Promise<{ success: boolean; message: string }> {
    return this.fetchAuth(`/api/sessions/${sessionId}`, { method: 'DELETE' });
  }

  public static async terminateOtherSessions(): Promise<{ success: boolean; message: string }> {
    return this.fetchAuth('/api/sessions', { method: 'DELETE' });
  }

  public static async getSubscription(): Promise<SubscriptionSummary> {
    return this.fetchAuth<SubscriptionSummary>('/api/subscription/me');
  }

  public static async getPlans(): Promise<SubscriptionPlan[]> {
    return this.fetchAuth<SubscriptionPlan[]>('/api/subscription/plans');
  }

  public static async cancelSubscription(): Promise<SubscriptionSummary> {
    return this.fetchAuth<SubscriptionSummary>('/api/subscription/cancel', { method: 'POST' });
  }

  // Razorpay Integration
  public static async createOrder(planId: string, couponCode?: string): Promise<RazorpayOrderResponse> {
    return this.fetchAuth<RazorpayOrderResponse>('/api/payments/create-order', {
      method: 'POST',
      body: JSON.stringify({ plan_id: planId, coupon_code: couponCode }),
    });
  }

  public static async verifyPayment(
    orderId: string,
    paymentId: string,
    signature: string,
    planId: string
  ): Promise<{ success: boolean; subscription: SubscriptionSummary }> {
    return this.fetchAuth('/api/payments/verify', {
      method: 'POST',
      body: JSON.stringify({
        razorpay_order_id: orderId,
        razorpay_payment_id: paymentId,
        razorpay_signature: signature,
        plan_id: planId,
      }),
    });
  }

  public static async getPaymentHistory(): Promise<PaymentRecord[]> {
    return this.fetchAuth<PaymentRecord[]>('/api/payments/history');
  }
}

