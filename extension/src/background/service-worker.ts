import { installationFetch } from "../services/installation";
/**
 * FastAC — Hardened Service Worker (background/service-worker.ts)
 * 
 * Message broker handling side panel triggers, BYOK key injection,
 * single-flight token rotation with CryptoVault encryption, and API forwarding.
 */

import { AuthRequestError, AuthService } from '../services/auth-service';
import { StorageService, getDefaultApiBaseUrl, getDefaultWebPortalUrl } from '../services/storage';
import { CryptoVault, EncryptedPayload } from '../services/crypto-vault';

const activeRequests = new Map<string, AbortController>();
const ENCRYPTED_AUTH_KEY = 'fastac_encrypted_auth_v1';
const SESSION_REFRESH_KEY = 'fastac_session_refresh_v1';
const DEVICE_ID_KEY = 'fastac_device_id_v1';

let activeSwRefreshPromise: Promise<{ access_token: string; refresh_token: string; user?: any } | null> | null = null;

function getExtensionVersion(): string {
  try {
    if (typeof chrome !== 'undefined' && chrome.runtime?.getManifest) {
      return chrome.runtime.getManifest().version || '1.0.0';
    }
  } catch {}
  return (import.meta as any).env?.VITE_EXT_VERSION || '1.0.0';
}

// Dynamically resolve trusted API origins from environment variables (.env)
function getTrustedApiOrigins(): Set<string> {
  const origins = new Set<string>();
  const isProdBuild = Boolean((import.meta as any).env?.PROD);

  const configuredApiUrl = (import.meta as any).env?.VITE_API_BASE_URL;
  if (configuredApiUrl) {
    try {
      origins.add(new URL(configuredApiUrl).origin);
    } catch {}
  }

  const allowedOriginsStr = (import.meta as any).env?.VITE_ALLOWED_ORIGINS || '';
  allowedOriginsStr.split(',').map((s: string) => s.trim()).filter(Boolean).forEach((entry: string) => {
    try {
      origins.add(new URL(entry).origin);
    } catch {}
  });

  if (isProdBuild) {
    origins.add('https://fastac.onrender.com');
    origins.add('https://fastac.vercel.app');
  } else if (origins.size === 0) {
    origins.add('http://localhost:8000');
    origins.add('http://127.0.0.1:8000');
    origins.add('https://fastac.onrender.com');
    origins.add('https://fastac.vercel.app');
  }

  return origins;
}

const TRUSTED_API_ORIGINS = getTrustedApiOrigins();

function isOriginAllowed(urlStr: string): boolean {
  try {
    const parsed = new URL(urlStr);
    const origin = parsed.origin;
    const isProdBuild = Boolean((import.meta as any).env?.PROD);

    if (TRUSTED_API_ORIGINS.has(origin)) {
      return true;
    }

    if (!isProdBuild) {
      const isLocalConfigured = Array.from(TRUSTED_API_ORIGINS).some(
        (o) => o.includes('localhost') || o.includes('127.0.0.1')
      );
      if (isLocalConfigured && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')) {
        return true;
      }
    }

    return false;
  } catch {
    return false;
  }
}

async function getOrCreateSwDeviceId(): Promise<string> {
  const st = await chrome.storage.local.get([DEVICE_ID_KEY]);
  if (st[DEVICE_ID_KEY]) return st[DEVICE_ID_KEY];
  const newId =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `inst_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  await chrome.storage.local.set({ [DEVICE_ID_KEY]: newId });
  return newId;
}

async function persistRefreshTokenSecurely(refreshToken: string): Promise<void> {
  if (!refreshToken) return;
  if (chrome.storage?.session) {
    await chrome.storage.session.set({ [SESSION_REFRESH_KEY]: refreshToken }).catch(() => {});
  }
  try {
    const encrypted = await CryptoVault.encrypt(refreshToken);
    await chrome.storage.local.set({ [ENCRYPTED_AUTH_KEY]: encrypted });
  } catch (err) {
    console.warn('[FastAC Security] Failed encrypting refresh token in SW:', err);
  }
}

async function loadRefreshTokenSecurely(): Promise<string | null> {
  if (chrome.storage?.session) {
    try {
      const sess = await chrome.storage.session.get([SESSION_REFRESH_KEY]);
      if (sess[SESSION_REFRESH_KEY]) return sess[SESSION_REFRESH_KEY];
    } catch {}
  }

  const localRes = await chrome.storage.local.get([
    ENCRYPTED_AUTH_KEY,
    'fastac_auth_tokens_v1',
    'fastac_auth_tokens',
  ]);
  const enc = localRes[ENCRYPTED_AUTH_KEY] as EncryptedPayload | undefined;
  if (enc?.ciphertext) {
    try {
      const plain = await CryptoVault.decrypt(enc);
      if (plain) {
        if (chrome.storage?.session) {
          await chrome.storage.session.set({ [SESSION_REFRESH_KEY]: plain }).catch(() => {});
        }
        return plain;
      }
    } catch (err) {
      console.warn('[FastAC Security] Failed decrypting refresh token:', err);
    }
  }

  // Seamless one-time migration from legacy plaintext storage
  const legacyTok = localRes.fastac_auth_tokens_v1?.refresh_token || localRes.fastac_auth_tokens?.refresh_token;
  if (legacyTok) {
    await persistRefreshTokenSecurely(legacyTok);
    if (localRes.fastac_auth_tokens_v1?.access_token) {
      await chrome.storage.local.set({
        fastac_auth_tokens_v1: {
          access_token: localRes.fastac_auth_tokens_v1.access_token,
          saved_at: localRes.fastac_auth_tokens_v1.saved_at || Date.now(),
        },
      });
    }
    return legacyTok;
  }
  return null;
}

async function clearStoredAuthState(): Promise<void> {
  if (chrome.storage?.session) {
    await chrome.storage.session.remove([SESSION_REFRESH_KEY]).catch(() => {});
  }
  await chrome.storage.local.remove([
    ENCRYPTED_AUTH_KEY,
    'fastac_auth_tokens_v1',
    'fastac_auth_tokens',
    'fastac_user_v1',
    'fastac_subscription_v1',
    'fastac_multifile_session_v1',
  ]);
  await StorageService.resetAiModePreference({ clearVault: true });
}

async function refreshAuthTokensSingleFlight(baseUrl: string): Promise<{
  access_token: string;
  refresh_token: string;
  user?: any;
} | null> {
  if (!isOriginAllowed(baseUrl)) return null;
  if (activeSwRefreshPromise) {
    return activeSwRefreshPromise;
  }

  activeSwRefreshPromise = (async () => {
    try {
      const refreshToken = await loadRefreshTokenSecurely();
      if (!refreshToken) return null;

      const deviceId = await getOrCreateSwDeviceId();
      const refreshUrl = `${baseUrl.replace(/\/$/, '')}/api/auth/refresh`;
      const refreshRes = await fetch(refreshUrl, {
        signal: AbortSignal.timeout(10000),
        credentials: 'omit', method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Device-ID': deviceId,
          'X-Extension-Version': getExtensionVersion(),
        },
        body: JSON.stringify({
          refresh_token: refreshToken,
          device_id: deviceId,
        }),
      });

      if (!refreshRes.ok) {
        if (refreshRes.status === 401 || refreshRes.status === 403) {
          await clearStoredAuthState();
        }
        return null;
      }

      const newTokens = await refreshRes.json();
      if (!newTokens?.access_token || newTokens.user?.email_verified !== true) {
        await clearStoredAuthState();
        return null;
      }

      const nextRefresh = newTokens.refresh_token || refreshToken;
      await persistRefreshTokenSecurely(nextRefresh);
      const storageUpdate: Record<string, any> = {
        fastac_auth_tokens_v1: {
          access_token: newTokens.access_token,
          saved_at: Date.now(),
        },
      };
      if (newTokens.user) {
        storageUpdate.fastac_user_v1 = newTokens.user;
      }
      await chrome.storage.local.set(storageUpdate);
      return {
        access_token: newTokens.access_token,
        refresh_token: nextRefresh,
        user: newTokens.user,
      };
    } catch (err) {
      console.warn('[FastAC ServiceWorker] Error during token refresh:', err);
      return null;
    } finally {
      activeSwRefreshPromise = null;
    }
  })();

  return activeSwRefreshPromise;
}

// Serialize web sign-in and logout so a slow exchange cannot restore a signed-out account.
let portalSync = Promise.resolve();
// A refresh writes local storage. Queue it with portal changes so a late
// response cannot restore a logged-out account or replace a newer sign-in.
let queuedRefresh: { base: string; result: ReturnType<typeof refreshAuthTokensSingleFlight> } | null = null;
function queueRefresh(base: string) {
  if (queuedRefresh?.base === base) return queuedRefresh.result;
  const result = portalSync.then(() => refreshAuthTokensSingleFlight(base));
  const release = () => {
    if (queuedRefresh?.result === result) queuedRefresh = null;
  };
  queuedRefresh = { base, result };
  portalSync = result.then(release, release);
  return result;
}

function synchronizePortal(type: string, code?: string) {
  queuedRefresh = null;
  const task = portalSync.then(async () => {
    const base = getDefaultApiBaseUrl();
    AuthService.forgetCachedTokens();
    if (type === 'EXCHANGE_PORTAL_HANDOFF') {
      if (typeof code !== 'string' || !/^fa_ho_[a-zA-Z0-9_-]{20,128}$/.test(code)) return { success: false };
      try {
        await AuthService.loginWithToken(code);
        return { success: true };
      } catch (error) {
        // Forward only safe connection states to the portal, never service responses or tokens.
        if (error instanceof AuthRequestError && error.code &&
            ['PAUSED', 'APPROVE', 'DEVICES', 'COOLDOWN'].includes(error.code)) {
          return { success: false, reason: error.code };
        }
        return { success: false };
      }
    }
    const store = await chrome.storage.local.get('fastac_auth_tokens_v1');
    let token = store.fastac_auth_tokens_v1?.access_token;
    if (type === 'CLEAR_AUTH_TOKENS') {
      await clearStoredAuthState();
      if (token) {
        await fetch(base + '/api/auth/logout', {
          credentials: 'omit', method: 'POST',
          headers: { Authorization: 'Bearer ' + token, 'X-Device-ID': await getOrCreateSwDeviceId() },
          signal: AbortSignal.timeout(5000),
        }).catch(() => {});
      }
      return { success: true };
    }
    if (!token) return { success: false };
    const device = await getOrCreateSwDeviceId();
    const create = () => fetch(base + '/api/auth/handoff/create', {
      credentials: 'omit', method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'X-Device-ID': device },
      signal: AbortSignal.timeout(10000),
    });
    let result = await create();
    if (result.status === 401) {
      const refreshed = await refreshAuthTokensSingleFlight(base);
      if (!refreshed) return { success: false };
      token = refreshed.access_token;
      result = await create();
    }
    const body = await result.json();
    if (!result.ok) {
      if (body?.error_code === 'EMAIL_NOT_VERIFIED') await clearStoredAuthState();
      return { success: false };
    }
    return { success: true, handoff_code: body.handoff_code };
  });
  portalSync = task.then(() => {}, () => {});
  return task;
}

let pendingCwsReload = false;

function maybeApplyPendingExtensionUpdate(): void {
  if (pendingCwsReload && activeRequests.size === 0 && chrome.runtime?.reload) {
    pendingCwsReload = false;
    console.info('[FastAC] Applying queued Chrome extension update cleanly...');
    chrome.runtime.reload();
  }
}

chrome.runtime.onInstalled.addListener((details) => {
  console.log('[FastAC] Installed/updated:', details.reason);

  if (details.reason === 'update') {
    chrome.storage?.local
      ?.remove(['fastac_ota_config_v1', 'fastac_dismissed_update_ver_v1'])
      .catch(() => {});
  }

  if (chrome.sidePanel && chrome.sidePanel.setPanelBehavior) {
    chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch((err) => {
      console.warn('[FastAC] SidePanel behavior config:', err);
    });
  }

  if (chrome.storage && chrome.storage.session && (chrome.storage.session as any).setAccessLevel) {
    (chrome.storage.session as any).setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }).catch((err: any) => {
      console.warn('[FastAC Security] Could not set session storage access level:', err);
    });
  }
});

if (chrome.runtime?.onUpdateAvailable) {
  chrome.runtime.onUpdateAvailable.addListener((details) => {
    console.info('[FastAC] Update downloaded by Chrome:', details.version);
    pendingCwsReload = true;
    maybeApplyPendingExtensionUpdate();
  });
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) {
    console.warn('[FastAC Security] Rejected message from unauthorized sender:', sender.id);
    sendResponse({ success: false, error: 'Unauthorized sender' });
    return false;
  }

  if (!message || typeof message !== 'object' || typeof message.type !== 'string') {
    sendResponse({ success: false, error: 'Malformed message' });
    return false;
  }

  if (['EXCHANGE_PORTAL_HANDOFF', 'CREATE_PORTAL_HANDOFF', 'CLEAR_AUTH_TOKENS'].includes(message.type)) {
    if (sender.frameId !== 0 || sender.origin !== new URL(getDefaultWebPortalUrl()).origin) {
      sendResponse({ success: false });
      return false;
    }
    synchronizePortal(message.type, message.handoff_code)
      .then(sendResponse)
      .catch(() => sendResponse({ success: false }));
    return true;
  }

  if (message.type === 'REFRESH_AUTH_TOKENS') {
    const fallbackApi = (import.meta as any).env?.PROD ? 'https://fastac.onrender.com' : 'http://localhost:8000';
    const defaultApiUrl = (import.meta as any).env?.VITE_API_BASE_URL || fallbackApi;
    const rawBaseUrl = message.baseUrl || defaultApiUrl;
    queueRefresh(rawBaseUrl)
      .then((res) => sendResponse({ success: !!res, data: res }))
      .catch((e) => sendResponse({ success: false, error: e?.message || 'Refresh failed' }));
    return true;
  }

  if (message.type === 'ABORT_ACTIVE_REQUEST') {
    const tabPrefix = `${sender.tab?.id ?? 'panel'}:`;
    for (const [reqKey, ctrl] of activeRequests.entries()) {
      if (reqKey.startsWith(tabPrefix)) {
        ctrl.abort();
        activeRequests.delete(reqKey);
      }
    }
    sendResponse({ success: true });
    return false;
  }

  if (message.type === 'OPEN_SIDEPANEL') {
    const tabId = sender.tab?.id;
    if (tabId && chrome.sidePanel && chrome.sidePanel.open) {
      chrome.sidePanel
        .open({ tabId })
        .then(() => sendResponse({ success: true }))
        .catch((err) => sendResponse({ success: false, error: err.message }));
      return true;
    } else {
      sendResponse({ success: false, error: 'SidePanel API unavailable for tab' });
      return false;
    }
  }

  // Handle: Secure API Forwarding with strict 65-second timeout
  if (message.type === 'SOLVE_PROBLEM_AUTO' || message.type === 'SECURE_FORWARD_API') {
    const fallbackApi = (import.meta as any).env?.PROD ? 'https://fastac.onrender.com' : 'http://localhost:8000';
    const defaultApiUrl = (import.meta as any).env?.VITE_API_BASE_URL || fallbackApi;
    const rawBaseUrl = message.baseUrl || defaultApiUrl;
    if (!isOriginAllowed(rawBaseUrl)) {
      console.error('[FastAC Security] Blocked API forwarding to unapproved origin:', rawBaseUrl);
      sendResponse({
        success: false,
        error: 'The requested service endpoint is not permitted by FastAC security policy.',
      });
      return false;
    }

    const endpoint = message.endpoint || '/api/solution/generate';
    const targetUrl = `${rawBaseUrl.replace(/\/$/, '')}${endpoint.startsWith('/') ? '' : '/'}${endpoint}`;

    // Aligned with backend AI_CASCADE_TOTAL_TIMEOUT_SECONDS (60s + pre-return repair headroom)
    const controller = new AbortController();
    const requestKey = `${sender.tab?.id ?? 'panel'}:${endpoint}:${Date.now()}`;
    activeRequests.set(requestKey, controller);
    const timeoutTimer = setTimeout(() => controller.abort(), 65000);

    const method = (message.method || 'POST').toUpperCase();

    const isPublicEndpoint =
      endpoint.startsWith('/api/auth/login') ||
      endpoint.startsWith('/api/auth/register') ||
      endpoint.startsWith('/api/auth/google') ||
      endpoint.startsWith('/api/plans') ||
      endpoint.startsWith('/api/subscription/plans') ||
      endpoint.startsWith('/api/extension/config') ||
      endpoint.startsWith('/api/health') ||
      endpoint.startsWith('/api/ready');

    (async () => {
      const deviceId = await getOrCreateSwDeviceId();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-FastAC-Client': 'Chrome-MV3-SW',
        'X-Extension-Version': getExtensionVersion(),
        'X-Device-ID': deviceId,
      };

      const store = await chrome.storage.local.get(['fastac_auth_tokens_v1', 'fastac_auth_tokens']);
      let tokens = store.fastac_auth_tokens_v1 || store.fastac_auth_tokens;

      // Enforce Managed / BYOK / Free mode header discipline with activeProvider/selectedModel fallbacks
      try {
        const settings = await StorageService.getSettings();
        if (settings.aiMode !== 'managed') {
          const effProvider = message.provider || settings.activeProvider;
          const effModel = message.model || settings.selectedModel;
          if (effProvider) headers['X-FastAC-Provider'] = effProvider;
          if (effModel) headers['X-FastAC-Model'] = effModel;
          if (settings.aiMode === 'byok') {
            if (message.apiKey) {
              headers['X-FastAC-API-Key'] = message.apiKey;
            } else if (effProvider) {
              const key = settings.byokVault?.[effProvider.toLowerCase()];
              if (key) {
                headers['X-FastAC-API-Key'] = key;
              }
            }
          }
        }
      } catch {
        if (message.provider) headers['X-FastAC-Provider'] = message.provider;
        if (message.model) headers['X-FastAC-Model'] = message.model;
        if (message.apiKey) headers['X-FastAC-API-Key'] = message.apiKey;
      }

      if (!isPublicEndpoint && (!tokens || !tokens.access_token)) {
        clearTimeout(timeoutTimer);
        sendResponse({
          success: false,
          error: 'Authentication required. Please sign in to FastAC.',
          status: 401,
        });
        activeRequests.delete(requestKey);
        return;
      }

      if (tokens && tokens.access_token) {
        headers['Authorization'] = `Bearer ${tokens.access_token}`;
      }

      try {
        let res = await installationFetch(targetUrl, {
          method,
          headers,
          body: method === 'GET' || method === 'HEAD' ? undefined : JSON.stringify(message.payload || {}),
          signal: controller.signal,
        });

        // 401 Catch & Single-Flight Token Refresh Interceptor (including device_id binding)
        if (res.status === 401) {
          console.info('[FastAC ServiceWorker] Access token expired (401). Refreshing token...');
          const refreshed = await queueRefresh(rawBaseUrl);
          if (refreshed?.access_token) {
            headers['Authorization'] = `Bearer ${refreshed.access_token}`;
            res = await installationFetch(targetUrl, {
              method,
              headers,
              body: method === 'GET' || method === 'HEAD' ? undefined : JSON.stringify(message.payload || {}),
              signal: controller.signal,
            });
          }
        }

        clearTimeout(timeoutTimer);
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          if (errData.error_code === 'EMAIL_NOT_VERIFIED' || errData.detail?.code === 'EMAIL_NOT_VERIFIED') {
            await clearStoredAuthState();
          }
          const detail =
            typeof errData.detail === 'string'
              ? errData.detail
              : errData.detail?.detail || errData.detail?.message || `HTTP ${res.status}: ${res.statusText}`;
          throw new Error(detail);
        }
        const data = await res.json();
        sendResponse({ success: true, data });
      } catch (err: any) {
        clearTimeout(timeoutTimer);
        const errMsg =
          err.name === 'AbortError'
            ? 'FastAC analysis timed out after 65 seconds. Please try again.'
            : err.message || 'Network communication error';
        sendResponse({ success: false, error: errMsg });
      } finally {
        activeRequests.delete(requestKey);
        maybeApplyPendingExtensionUpdate();
      }
    })();

    return true; // Keep message channel open for async response
  }

  // Reject unrecognized message types
  sendResponse({ success: false, error: `Unrecognized message type: ${message.type}` });
  return false;
});
