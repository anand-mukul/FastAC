/**
 * FastAC — Hardened Isolated World Content Script (content.ts)
 * 
 * Bridges Chrome Extension messaging to content-main.ts via cryptographically
 * randomized nonces, strict message payload validation, and teardown timeouts.
 */

import { PageDetector, CodeChefDOMResolver } from './page-detector';
import { PageObserver } from './page-observer';
import { FloatingLauncher } from './floating-launcher';
import { ExtensionMessage, MessageResponse } from '../types/messaging';
import { EditorStatus, InsertionResult, EditorOperation } from '../types/editor';
import { ClipboardManager } from '../clipboard/clipboard-manager';
import { OTA_CACHE_KEY, RemoteConfigService } from '../services/remote-config';
import { StorageService, getDefaultApiBaseUrl } from '../services/storage';
import {
  getProblemKey,
  LAST_SOLUTION_STORAGE_KEY,
  MULTIFILE_SESSION_STORAGE_KEY,
} from '../services/solution-session';

function isValidJWT(token: string): boolean {
  if (typeof token !== 'string' || !token) return false;
  const parts = token.split('.');
  return parts.length === 3 && parts.every(p => p.length > 0);
}

(function () {
  'use strict';

  const CHANNEL_REQUEST = 'FASTAC_REQUEST';
  const CHANNEL_RESPONSE = 'FASTAC_RESPONSE';

  // Helper to apply OTA DOM selectors to both isolated PageDetector and MAIN world bridge
  let lastAppliedOtaSelectors: Record<string, string[]> | null = null;
  const applyOtaDomSelectors = (domSelectors?: Record<string, Record<string, string[]>> | null) => {
    CodeChefDOMResolver.setOtaDomSelectors(domSelectors);
    const codechefSelectors = domSelectors?.codechef || null;
    lastAppliedOtaSelectors = codechefSelectors;
    if (bridgeSecret && codechefSelectors) {
      sendToMainWorld('UPDATE_OTA_SELECTORS', { selectors: codechefSelectors }).catch(() => {});
    }
  };

  // Secure session authentication handshake with content-main.ts (race-free in any load order)
  let bridgeSecret = document.documentElement.getAttribute('data-fastac-sec') || '';
  if (bridgeSecret) {
    document.documentElement.removeAttribute('data-fastac-sec');
    window.dispatchEvent(new CustomEvent('FASTAC_HANDSHAKE'));
    if (lastAppliedOtaSelectors) {
      sendToMainWorld('UPDATE_OTA_SELECTORS', { selectors: lastAppliedOtaSelectors }).catch(() => {});
    }
  } else if (typeof MutationObserver !== 'undefined') {
    const observer = new MutationObserver(() => {
      const incoming = document.documentElement.getAttribute('data-fastac-sec');
      if (incoming) {
        bridgeSecret = incoming;
        document.documentElement.removeAttribute('data-fastac-sec');
        window.dispatchEvent(new CustomEvent('FASTAC_HANDSHAKE'));
        if (PageDetector.isCodeChef()) {
          FloatingLauncher.setBridgeSecret(bridgeSecret);
        }
        if (lastAppliedOtaSelectors) {
          sendToMainWorld('UPDATE_OTA_SELECTORS', { selectors: lastAppliedOtaSelectors }).catch(() => {});
        }
        observer.disconnect();
      }
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-fastac-sec'] });
    setTimeout(() => observer.disconnect(), 5000);
  }

  function generateSecureNonce(): string {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) {
      return crypto.randomUUID();
    }
    const arr = new Uint8Array(16);
    crypto.getRandomValues(arr);
    return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
  }

  const pendingRequests = new Map<
    string,
    {
      resolve: (value: unknown) => void;
      reject: (reason: unknown) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();

  // Listen for responses dispatched by content-main.ts
  const handleBridgeResponse = (event: Event) => {
    const customEvent = event as CustomEvent<{
      nonce?: string;
      requestId?: string;
      success: boolean;
      data?: unknown;
      error?: { code: string; message: string };
    }>;
    const detail = customEvent.detail;
    if (!detail || typeof detail !== 'object') return;

    const nonce = detail.nonce || detail.requestId;
    if (!nonce || typeof nonce !== 'string') return;

    const entry = pendingRequests.get(nonce);
    if (entry) {
      clearTimeout(entry.timer);
      pendingRequests.delete(nonce);
      if (detail.success) {
        entry.resolve(detail.data);
      } else {
        const errMsg = detail.error?.message || 'Operation failed in page realm';
        entry.reject(new Error(errMsg));
      }
    }
  };

  window.addEventListener(CHANNEL_RESPONSE, handleBridgeResponse);

  /**
   * Dispatches a typed request to content-main.ts and awaits response with timeout
   */
  function sendToMainWorld<T>(operation: EditorOperation | string, payload?: unknown): Promise<T> {
    return new Promise((resolve, reject) => {
      const nonce = `fa_${generateSecureNonce()}`;
      const longOps = new Set([
        'INSERT_CODE',
        'REPLACE_ALL',
        'GET_VALUE',
        'GET_EDITOR_CODE',
        'APPLY_MULTIFILE_PATCH',
        'TRIGGER_RUN',
        'OPEN_FILE',
        'SWITCH_TAB',
      ]);
      const opUpper = String(operation).toUpperCase();
      const timeoutMs =
        opUpper === 'HARVEST_WORKSPACE' ? 45000 : longOps.has(opUpper) ? 10000 : 4000;

      const timer = setTimeout(() => {
        if (pendingRequests.has(nonce)) {
          pendingRequests.delete(nonce);
          reject(new Error(`Timeout waiting for editor operation: ${operation}`));
        }
      }, timeoutMs);

      pendingRequests.set(nonce, { resolve: resolve as (val: unknown) => void, reject, timer });

      window.dispatchEvent(
        new CustomEvent(CHANNEL_REQUEST, {
          detail: {
            secret: bridgeSecret,
            nonce,
            requestId: nonce,
            operation,
            action: operation, // backwards compatibility
            payload,
          },
        })
      );
    });
  }

  // Initialize Page Observer & Launcher if on CodeChef
  if (PageDetector.isCodeChef()) {
    FloatingLauncher.setBridgeSecret(bridgeSecret);
    let lastProblemIdentifier: string | null = null;
    let lastSyncedFingerprint: string | null = null;
    let floatingLauncherEnabled = true;
    let navTimers: number[] = [];

    const applyLauncherVisibility = () => {
      if (floatingLauncherEnabled && PageDetector.isSupportedPracticePage()) {
        FloatingLauncher.inject();
      } else {
        FloatingLauncher.remove();
      }
    };

    const syncCurrentProblem = () => {
      if (PageDetector.isSupportedPracticePage()) {
        try {
          const problem = PageDetector.getProblemContext();
          const currentId = getProblemKey(problem) || problem.problemCode || problem.problemTitle;
          // Evict stale single-file & multi-file working memory whenever the user switches problem statements
          if (lastProblemIdentifier && currentId && lastProblemIdentifier !== currentId) {
            if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
              chrome.storage.local.remove([MULTIFILE_SESSION_STORAGE_KEY, LAST_SOLUTION_STORAGE_KEY]);
              if (chrome.runtime && chrome.runtime.sendMessage) {
                chrome.runtime.sendMessage({
                  type: 'SECURE_FORWARD_API',
                  endpoint: '/api/projects/ephemeral/clear-context',
                  method: 'POST',
                }).catch(() => {});
              }
            }
          }
          if (currentId) {
            lastProblemIdentifier = currentId;
          }

          // Deduplicate storage/IPC broadcasts when extracted problem context has not changed
          const fingerprint = [
            problem.url,
            problem.problemCode || '',
            problem.problemTitle || '',
            problem.language || '',
            problem.activeFileName || '',
            problem.extractionSuccess ? '1' : '0',
            problem.problemStatement?.length || 0,
          ].join('|');

          if (fingerprint === lastSyncedFingerprint) {
            return;
          }
          lastSyncedFingerprint = fingerprint;

          if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
            chrome.storage.local.set({ fastac_active_problem_v1: problem });
          }
          if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
            chrome.runtime.sendMessage({ type: 'PAGE_PROBLEM_UPDATED', problem }).catch(() => {});
          }
        } catch (err) {
          console.warn('[FastAC] Error syncing problem context:', err);
        }
      }
    };

    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.get(['fastac_settings_v1'], (st) => {
        const s = st?.fastac_settings_v1;
        floatingLauncherEnabled = s?.floatingLauncherEnabled !== false;
        applyLauncherVisibility();
      });

      chrome.storage.onChanged?.addListener((changes, areaName) => {
        if (areaName === 'local' && changes.fastac_settings_v1) {
          const nextSettings = changes.fastac_settings_v1.newValue;
          const nextEnabled = nextSettings?.floatingLauncherEnabled !== false;
          const wasEnabled = floatingLauncherEnabled;
          floatingLauncherEnabled = nextEnabled;
          if (nextEnabled && !wasEnabled) {
            try {
              localStorage.removeItem('fastac_floating_minimized');
            } catch {}
          }
          applyLauncherVisibility();
        }
        if (areaName === 'local' && changes[OTA_CACHE_KEY]) {
          const nextOta = changes[OTA_CACHE_KEY].newValue;
          applyOtaDomSelectors(nextOta?.dom_selectors);
          syncCurrentProblem();
        }
      });

      // Hydrate OTA remote selectors immediately and sync in background even if SidePanel isn't open
      RemoteConfigService.getCachedConfig()
        .then((cached) => {
          if (cached?.dom_selectors) {
            applyOtaDomSelectors(cached.dom_selectors);
            syncCurrentProblem();
          }
        })
        .catch(() => {});

      StorageService.getSettings()
        .then((s) => RemoteConfigService.syncIfStale(s.backendUrl || getDefaultApiBaseUrl()))
        .then((fresh) => {
          if (fresh?.dom_selectors) {
            applyOtaDomSelectors(fresh.dom_selectors);
            syncCurrentProblem();
          }
        })
        .catch(() => {});
    } else if (PageDetector.isSupportedPracticePage()) {
      FloatingLauncher.inject();
    }

    if (PageDetector.isSupportedPracticePage()) {
      syncCurrentProblem();
    }

    const observer = new PageObserver((changeType) => {
      if (PageDetector.isSupportedPracticePage()) {
        applyLauncherVisibility();
        syncCurrentProblem();
        if (changeType === 'NAVIGATION') {
          navTimers.forEach((id) => clearTimeout(id));
          navTimers = [
            window.setTimeout(syncCurrentProblem, 500),
            window.setTimeout(syncCurrentProblem, 1500),
            window.setTimeout(syncCurrentProblem, 3000),
          ];
        }
      } else {
        FloatingLauncher.remove();
      }
    });

    observer.start();
  }

  // --- BI-DIRECTIONAL AUTH SYNCHRONIZATION BRIDGE (Web <-> Extension) ---
  const defaultPortalFallback = (import.meta as any).env?.PROD ? 'https://fastac.vercel.app' : 'http://localhost:3000';
  const configuredPortalUrl = (import.meta as any).env?.VITE_WEB_PORTAL_URL || defaultPortalFallback;
  const TRUSTED_PORTAL_ORIGINS = new Set<string>();

  if ((import.meta as any).env?.PROD) {
    TRUSTED_PORTAL_ORIGINS.add('https://fastac.vercel.app');
  }

  try {
    TRUSTED_PORTAL_ORIGINS.add(new URL(configuredPortalUrl).origin);
  } catch {
    TRUSTED_PORTAL_ORIGINS.add(defaultPortalFallback);
  }

  // Also include any extra origins specified in VITE_ALLOWED_ORIGINS (.env)
  const envAllowedOrigins = (import.meta as any).env?.VITE_ALLOWED_ORIGINS || '';
  envAllowedOrigins.split(',').map((s: string) => s.trim()).filter(Boolean).forEach((entry: string) => {
    try {
      TRUSTED_PORTAL_ORIGINS.add(new URL(entry).origin);
    } catch {}
  });

  const isFastACWeb = TRUSTED_PORTAL_ORIGINS.has(window.location.origin);

  if (isFastACWeb) {
    // 1. Proactively push existing extension session to web dashboard on load with exact targetOrigin (access_token + user only)
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.get(['fastac_auth_tokens_v1', 'fastac_user_v1'], (st) => {
        if (st?.fastac_auth_tokens_v1?.access_token) {
          window.postMessage(
            {
              type: 'FASTAC_EXT_AUTH_SYNC',
              tokens: {
                access_token: st.fastac_auth_tokens_v1.access_token,
                user: st.fastac_user_v1,
              },
            },
            window.location.origin
          );
        }
      });
    }

    // 2. Listen for messages from web application with strict origin and schema checks
    window.addEventListener('message', (event) => {
      if (
        event.source !== window ||
        event.origin !== window.location.origin ||
        !event.data ||
        typeof event.data !== 'object'
      ) {
        return;
      }

      if (
        event.data.type === 'FASTAC_WEB_AUTH_SYNC' &&
        typeof event.data.tokens?.access_token === 'string'
      ) {
        const tokens = event.data.tokens;
        // Validate both tokens before persisting
        if (tokens?.access_token && !isValidJWT(tokens.access_token)) {
          console.warn('[FastAC] Rejected malformed access token from web sync');
          return;
        }
        if (tokens?.refresh_token && !isValidJWT(tokens.refresh_token)) {
          console.warn('[FastAC] Rejected malformed refresh token from web sync');
          return;
        }
        // Delegate encrypted refresh_token persistence to privileged Service Worker
        chrome.runtime.sendMessage(
          {
            type: 'STORE_AUTH_TOKENS',
            tokens: {
              access_token: tokens.access_token,
              refresh_token: tokens.refresh_token,
              user: tokens.user,
            },
          },
          () => {
            if (chrome.runtime.lastError) {
              chrome.storage.local.set({
                fastac_auth_tokens_v1: { access_token: tokens.access_token, saved_at: Date.now() },
                fastac_user_v1: tokens.user,
              });
            }
          }
        );
      } else if (event.data.type === 'FASTAC_WEB_LOGOUT_SYNC') {
        chrome.runtime.sendMessage({ type: 'CLEAR_AUTH_TOKENS' }, () => {
          if (chrome.runtime.lastError) {
            chrome.storage.local.remove(['fastac_auth_tokens_v1', 'fastac_user_v1', 'fastac_subscription_v1']);
          }
        });
      } else if (event.data.type === 'FASTAC_REQUEST_AUTH_SYNC') {
        if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
          chrome.storage.local.get(['fastac_auth_tokens_v1', 'fastac_user_v1'], (st) => {
            if (st?.fastac_auth_tokens_v1?.access_token) {
              window.postMessage(
                {
                  type: 'FASTAC_EXT_AUTH_SYNC',
                  tokens: {
                    access_token: st.fastac_auth_tokens_v1.access_token,
                    user: st.fastac_user_v1,
                  },
                },
                window.location.origin
              );
            }
          });
        }
      }
    });
  }

  // Handle Chrome Extension Messages
  chrome.runtime.onMessage.addListener(
    (message: ExtensionMessage, _sender, sendResponse: (res: MessageResponse) => void) => {
      if (!message || typeof message !== 'object' || !message.type) {
        sendResponse({ success: false, error: 'Malformed message received' });
        return false;
      }

      if (message.type === 'PING') {
        sendResponse({ success: true, data: { status: 'PONG', url: window.location.href } });
        return false;
      }

      if (message.type === 'GET_PAGE_STATUS') {
        const problem = PageDetector.getProblemContext();
        sendToMainWorld<EditorStatus>('GET_STATUS')
          .then((editor) => {
            sendResponse({
              success: true,
              data: {
                supported: PageDetector.isSupportedPracticePage(),
                platform: problem.platform,
                url: problem.url,
                problem,
                editor,
              },
            });
          })
          .catch((err) => {
            sendResponse({
              success: true,
              data: {
                supported: PageDetector.isSupportedPracticePage(),
                platform: 'CodeChef',
                url: window.location.href,
                problem,
                editor: {
                  detected: false,
                  framework: 'UNKNOWN',
                  version: null,
                  mode: null,
                  readOnly: false,
                  lineCount: 0,
                  characterCount: 0,
                  adapterReady: false,
                  insertionSupported: false,
                  containerId: null,
                  domPresent: false,
                  error: err instanceof Error ? err.message : String(err),
                },
              },
            });
          });
        return true;
      }

      if (message.type === 'GET_EDITOR_STATUS') {
        sendToMainWorld<EditorStatus>('GET_STATUS')
          .then((status) => sendResponse({ success: true, data: status }))
          .catch((err) => sendResponse({ success: false, error: err instanceof Error ? err.message : String(err) }));
        return true;
      }

      if (message.type === 'GET_EDITOR_CODE') {
        sendToMainWorld<{ code: string; lineCount: number; charCount: number }>('GET_VALUE')
          .then((data) => sendResponse({ success: true, data }))
          .catch((err) => sendResponse({ success: false, error: err instanceof Error ? err.message : String(err) }));
        return true;
      }

      if (message.type === 'GET_PROBLEM_INFO') {
        const problem = PageDetector.getProblemContext();
        sendResponse({ success: true, data: problem });
        return false;
      }

      if (message.type === 'INSERT_CODE') {
        sendToMainWorld<InsertionResult>('INSERT_CODE', message.payload)
          .then((result) => sendResponse({ success: true, data: result }))
          .catch((err) => sendResponse({ success: false, error: err instanceof Error ? err.message : String(err) }));
        return true;
      }

      if (message.type === 'UNDO_EDITOR') {
        sendToMainWorld<{ success: boolean }>('UNDO')
          .then((data) => sendResponse({ success: true, data }))
          .catch((err) => sendResponse({ success: false, error: err instanceof Error ? err.message : String(err) }));
        return true;
      }

      if (message.type === 'REDO_EDITOR') {
        sendToMainWorld<{ success: boolean }>('REDO')
          .then((data) => sendResponse({ success: true, data }))
          .catch((err) => sendResponse({ success: false, error: err instanceof Error ? err.message : String(err) }));
        return true;
      }

      if (message.type === 'TRIGGER_RUN') {
        sendToMainWorld<{ triggered: boolean }>('TRIGGER_RUN')
          .then((data) => sendResponse({ success: true, data }))
          .catch((err) => sendResponse({ success: false, error: err instanceof Error ? err.message : String(err) }));
        return true;
      }

      if (message.type === 'TRIGGER_SUBMIT') {
        sendToMainWorld<{ triggered: boolean }>('TRIGGER_SUBMIT')
          .then((data) => sendResponse({ success: true, data }))
          .catch((err) => sendResponse({ success: false, error: err instanceof Error ? err.message : String(err) }));
        return true;
      }

      if (message.type === 'TRIGGER_NEXT') {
        sendToMainWorld<{ triggered: boolean }>('TRIGGER_NEXT')
          .then((data) => sendResponse({ success: true, data }))
          .catch((err) => sendResponse({ success: false, error: err instanceof Error ? err.message : String(err) }));
        return true;
      }

      if (message.type === 'GET_RUN_STATUS') {
        sendToMainWorld<{ status: string; details?: string }>('GET_RUN_STATUS')
          .then((data) => sendResponse({ success: true, data }))
          .catch((err) => sendResponse({ success: false, error: err instanceof Error ? err.message : String(err) }));
        return true;
      }

      if (message.type === 'HARVEST_WORKSPACE') {
        sendToMainWorld<Record<string, string>>('HARVEST_WORKSPACE')
          .then((data) => sendResponse({ success: true, data }))
          .catch((err) => sendResponse({ success: false, error: err instanceof Error ? err.message : String(err) }));
        return true;
      }

      if (message.type === 'APPLY_MULTIFILE_PATCH') {
        sendToMainWorld<{ success: boolean; updatedFiles: string[] }>('APPLY_MULTIFILE_PATCH', message.payload)
          .then((data) => sendResponse({ success: true, data }))
          .catch((err) => sendResponse({ success: false, error: err instanceof Error ? err.message : String(err) }));
        return true;
      }

      if (message.type === 'SWITCH_TAB') {
        sendToMainWorld<{ switched: boolean }>('SWITCH_TAB', message.payload)
          .then((data) => sendResponse({ success: true, data }))
          .catch((err) => sendResponse({ success: false, error: err instanceof Error ? err.message : String(err) }));
        return true;
      }

      if (message.type === 'OPEN_FILE') {
        sendToMainWorld<{ opened: boolean }>('OPEN_FILE', message.payload)
          .then((data) => sendResponse({ success: true, data }))
          .catch((err) => sendResponse({ success: false, error: err instanceof Error ? err.message : String(err) }));
        return true;
      }

      if (message.type === 'TEST_CLIPBOARD_READ') {
        ClipboardManager.testRead()
          .then((status) => sendResponse({ success: true, data: status }))
          .catch((err) => sendResponse({ success: false, error: err instanceof Error ? err.message : String(err) }));
        return true;
      }

      // Reject unrecognized message types
      sendResponse({ success: false, error: `Unrecognized message type: ${message.type}` });
      return false;
    }
  );

  console.log('[FastAC] Hardened Isolated content script initialized.');
})();
