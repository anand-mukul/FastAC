/**
 * FastAC — Hardened Secure Storage Service (services/storage.ts)
 * 
 * Manages extension settings, session-isolated in-memory secrets,
 * and authenticated AES-GCM-256 encrypted persistence for BYOK API keys.
 * 
 * Security specs:
 * - Active BYOK keys stored in chrome.storage.session (RAM only, destroyed on browser exit)
 * - Persistent keys stored in chrome.storage.local ONLY after AES-GCM-256 encryption
 * - Zero plaintext secrets on disk
 */

import { CryptoVault, EncryptedPayload } from './crypto-vault';
import { resetAiModeFields, resolveAiModeForAccount } from './ai-mode';
import type { SubscriptionSummary, UserProfile } from '../types/auth';

export type AIMode = 'managed' | 'byok' | 'free';

export interface UserSettings {
  version: number;
  backendUrl: string;
  activeProvider: string;
  aiMode: AIMode;
  aiModeOwnerUserId?: string;
  aiModeExplicit?: boolean;
  selectedModel: string;
  byokVault: Record<string, string>;
  safeWorkflowEnabled: boolean;
  floatingLauncherEnabled: boolean;
  actionCooldownSeconds: number;
  lastUpdated: number;
}

export interface ActivityEntry {
  id: string;
  timestamp: number;
  action: 'GENERATE' | 'OPTIMIZE' | 'EXPLAIN' | 'ANALYZE' | 'REPLACE_EDITOR' | 'FIX_CODE';
  problemTitle: string;
  language: string;
  status: 'SUCCESS' | 'CANCELLED' | 'ERROR';
  details?: string;
  modelUsed?: string;
  providerUsed?: string;
  latencyMs?: number;
  fallbackTriggered?: boolean;
  errorMessage?: string;
  errorCategory?: string;
}

export interface EngineStatus {
  provider: string;
  model: string;
  latencyMs?: number;
  fallbackUsed?: boolean;
  timestamp: number;
}

const SETTINGS_KEY = 'fastac_settings_v1';
const ACTIVITY_KEY = 'fastac_activity_v1';
const ENGINE_STATUS_KEY = 'fastac_engine_status_v1';
const ENCRYPTED_VAULT_KEY = 'fastac_encrypted_vault_v1';
const SESSION_VAULT_KEY = 'fastac_session_byok_v1';

export const DEFAULT_FREE_MODEL = 'openrouter/free';

const DEPRECATED_FREE_MODEL_REMAPS: Record<string, string> = {
  'cohere/north-mini-code:free': DEFAULT_FREE_MODEL,
  'recursive/flint-v1.0:free': 'recursive/flint-v1.1:free',
  'dots-studio/dots-3-note-preview:free': DEFAULT_FREE_MODEL,
  'meta/muse-ember-1.1:free': DEFAULT_FREE_MODEL,
  'meta-llama/llama-3.2-3b-instruct:free': DEFAULT_FREE_MODEL,
  'meta-llama/llama-3.2-1b-instruct:free': DEFAULT_FREE_MODEL,
  'anthropic/claude-3.5-sonnet': 'anthropic/claude-sonnet-5.5',
  'anthropic/claude-3.5-sonnet:beta': 'anthropic/claude-sonnet-5.5',
  'anthropic/claude-3.7-sonnet': 'anthropic/claude-sonnet-5.5',
  'deepseek/deepseek-r1': 'deepseek/deepseek-r1-0528',
  'google/gemini-2.0-flash-001': 'google/gemini-3.8-flash',
  'claude-3-5-sonnet-20241022': 'claude-sonnet-5-5',
  'claude-3-7-sonnet-20250219': 'claude-sonnet-5-5',
  'claude-3-5-haiku-20241022': 'claude-haiku-5-5',
  'grok-2': 'grok-4-1-fast',
  'grok-beta': 'grok-4-1-fast',
};

const runtimeModelRemaps: Record<string, string> = {};

export function registerRemoteModelRemaps(remaps: Record<string, string>): void {
  for (const [k, v] of Object.entries(remaps)) {
    if (typeof k === 'string' && typeof v === 'string' && k.trim() && v.trim()) {
      runtimeModelRemaps[k.trim().toLowerCase()] = v.trim();
    }
  }
}

export function normalizeSelectedModel(model: unknown): string {
  if (typeof model !== 'string' || !model.trim()) return DEFAULT_FREE_MODEL;
  const trimmed = model.trim();
  const lower = trimmed.toLowerCase();
  return runtimeModelRemaps[lower] || DEPRECATED_FREE_MODEL_REMAPS[lower] || trimmed;
}

export function getDefaultApiBaseUrl(): string {
  const isProd = typeof import.meta !== 'undefined' && Boolean((import.meta as any).env?.PROD);
  const raw =
    (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_API_BASE_URL) ||
    (isProd ? 'https://fastac.onrender.com' : 'http://localhost:8000');
  return String(raw).replace(/\/$/, '');
}

export function getDefaultWebPortalUrl(): string {
  const isProd = typeof import.meta !== 'undefined' && Boolean((import.meta as any).env?.PROD);
  const raw =
    (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_WEB_PORTAL_URL) ||
    (isProd ? 'https://fastac.vercel.app' : 'http://localhost:3000');
  return String(raw).replace(/\/$/, '');
}

const DEFAULT_SETTINGS: UserSettings = {
  version: 1,
  backendUrl: getDefaultApiBaseUrl(),
  activeProvider: 'openrouter',
  aiMode: 'free',
  aiModeOwnerUserId: undefined,
  aiModeExplicit: false,
  selectedModel: DEFAULT_FREE_MODEL,
  byokVault: {},
  safeWorkflowEnabled: true,
  floatingLauncherEnabled: true,
  actionCooldownSeconds: 3,
  lastUpdated: Date.now(),
};

export class StorageService {
  private static memorySettings: UserSettings = { ...DEFAULT_SETTINGS };
  private static memoryActivity: ActivityEntry[] = [];
  private static memorySessionVault: Record<string, string> = {};

  /**
   * Validates and normalizes target backend URLs
   */
  public static sanitizeBackendUrl(url: string): string {
    const trimmed = (url || '').trim();
    const fallback = getDefaultApiBaseUrl();
    if (!trimmed) return fallback;

    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return fallback;
      }
      const isProd = typeof import.meta !== 'undefined' && Boolean((import.meta as any).env?.PROD);
      const loopbackHosts = ['localhost', '127.0.0.1', '0.0.0.0'];
      const isLoopback = loopbackHosts.includes(parsed.hostname.toLowerCase());
      const fallbackIsLoopback = (() => {
        try {
          return loopbackHosts.includes(new URL(fallback).hostname.toLowerCase());
        } catch {
          return false;
        }
      })();
      if ((isProd && isLoopback) || (!isProd && fallbackIsLoopback && !isLoopback)) {
        return fallback;
      }
      return `${parsed.protocol}//${parsed.host}`;
    } catch {
      return fallback;
    }
  }

  private static isPrivilegedExtensionOrigin(): boolean {
    if (typeof chrome === 'undefined' || !chrome.runtime?.id) return false;
    if (typeof location !== 'undefined' && location.protocol && location.protocol !== 'chrome-extension:') {
      return false;
    }
    return true;
  }

  /**
   * Decrypts persistent BYOK vault from chrome.storage.local (privileged extension origin only)
   */
  private static async loadDecryptedVault(): Promise<Record<string, string>> {
    if (!this.isPrivilegedExtensionOrigin()) {
      return {};
    }

    // 1. First check in-memory session storage (fastest, zero disk decryption)
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.session) {
      try {
        const sessionRes = await chrome.storage.session.get([SESSION_VAULT_KEY]);
        if (sessionRes && sessionRes[SESSION_VAULT_KEY] && typeof sessionRes[SESSION_VAULT_KEY] === 'object') {
          return sessionRes[SESSION_VAULT_KEY];
        }
      } catch {}
    } else if (Object.keys(this.memorySessionVault).length > 0) {
      return { ...this.memorySessionVault };
    }

    // 2. Fallback to encrypted payload on disk
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      try {
        const localRes = await chrome.storage.local.get([ENCRYPTED_VAULT_KEY]);
        const encrypted = localRes[ENCRYPTED_VAULT_KEY] as EncryptedPayload | undefined;
        if (encrypted && encrypted.ciphertext) {
          const decryptedJson = await CryptoVault.decrypt(encrypted);
          const vault = JSON.parse(decryptedJson);
          if (vault && typeof vault === 'object') {
            if (encrypted.v !== 3) {
              const upgraded = await CryptoVault.migrateIfLegacy(encrypted);
              if (upgraded) {
                await chrome.storage.local.set({ [ENCRYPTED_VAULT_KEY]: upgraded }).catch(() => {});
              }
            }
            if (chrome.storage.session) {
              await chrome.storage.session.set({ [SESSION_VAULT_KEY]: vault }).catch(() => {});
            }
            return vault;
          }
        }
      } catch (err) {
        console.warn('[FastAC Security] Could not decrypt persistent vault:', err);
      }
    }

    return {};
  }

  /**
   * Encrypts and persists BYOK vault to chrome.storage.local & session
   */
  private static async persistEncryptedVault(vault: Record<string, string>): Promise<void> {
    // 1. Update session storage immediately (RAM)
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.session) {
      try {
        await chrome.storage.session.set({ [SESSION_VAULT_KEY]: vault });
      } catch {}
    }
    this.memorySessionVault = { ...vault };

    // 2. Encrypt and persist to local storage (Disk)
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      try {
        const jsonStr = JSON.stringify(vault);
        const encryptedPayload = await CryptoVault.encrypt(jsonStr);
        await chrome.storage.local.set({ [ENCRYPTED_VAULT_KEY]: encryptedPayload });
      } catch (err) {
        console.error('[FastAC Security] Failed to encrypt BYOK vault:', err);
      }
    }
  }

  /**
   * Loads user settings with decrypted BYOK vault
   */
  public static async getSettings(): Promise<UserSettings> {
    const vault = await this.loadDecryptedVault();

    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      return new Promise((resolve) => {
        chrome.storage.local.get([SETTINGS_KEY], (res) => {
          if (chrome.runtime.lastError) {
            console.error('[FastAC Storage] chrome.storage.local.get failed:', chrome.runtime.lastError.message);
            resolve({ ...DEFAULT_SETTINGS, byokVault: vault });
            return;
          }
          const raw = res[SETTINGS_KEY];
          if (!raw || typeof raw !== 'object') {
            const defaults = { ...DEFAULT_SETTINGS, byokVault: vault };
            resolve(defaults);
            return;
          }

          const validated: UserSettings = {
            version: 1,
            backendUrl: this.sanitizeBackendUrl(raw.backendUrl),
            activeProvider: typeof raw.activeProvider === 'string' ? raw.activeProvider : 'openrouter',
            aiMode: (['managed', 'byok', 'free'].includes(raw.aiMode) ? raw.aiMode : 'free') as AIMode,
            aiModeOwnerUserId: typeof raw.aiModeOwnerUserId === 'string' && raw.aiModeOwnerUserId ? raw.aiModeOwnerUserId : undefined,
            aiModeExplicit: raw.aiModeExplicit === true,
            selectedModel: normalizeSelectedModel(raw.selectedModel),
            byokVault: vault, // Loaded strictly from decrypted vault
            safeWorkflowEnabled: typeof raw.safeWorkflowEnabled === 'boolean' ? raw.safeWorkflowEnabled : true,
            floatingLauncherEnabled: typeof raw.floatingLauncherEnabled === 'boolean' ? raw.floatingLauncherEnabled : true,
            actionCooldownSeconds: typeof raw.actionCooldownSeconds === 'number' ? Math.max(1, raw.actionCooldownSeconds) : 3,
            lastUpdated: typeof raw.lastUpdated === 'number' ? raw.lastUpdated : Date.now(),
          };
          resolve(validated);
        });
      });
    }

    return { ...this.memorySettings, byokVault: vault };
  }

  /**
   * Persists updated settings (non-secret settings in plaintext, secret keys in AES-GCM vault)
   */
  public static async saveSettings(updates: Partial<UserSettings>): Promise<UserSettings> {
    const current = await this.getSettings();

    // If byokVault is being updated, encrypt it separately
    if (updates.byokVault) {
      await this.persistEncryptedVault(updates.byokVault);
    }

    const { byokVault: _ignored, ...publicSettings } = updates;

    const updated: UserSettings = {
      ...current,
      ...publicSettings,
      version: 1,
      backendUrl: updates.backendUrl ? this.sanitizeBackendUrl(updates.backendUrl) : current.backendUrl,
      lastUpdated: Date.now(),
    };

    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      // Omit plaintext byokVault from the settings object stored in chrome.storage.local
      const toSave = { ...updated, byokVault: {} };
      await new Promise<void>((resolve) => {
        chrome.storage.local.set({ [SETTINGS_KEY]: toSave }, () => resolve());
      });
    } else {
      this.memorySettings = updated;
    }

    return updated;
  }

  /**
   * Stores an API key for a specific provider in the AES-GCM BYOK vault
   */
  public static async saveByokKey(provider: string, apiKey: string): Promise<void> {
    const current = await this.getSettings();
    const vault = { ...current.byokVault, [provider.toLowerCase()]: apiKey.trim() };
    await this.saveSettings({ byokVault: vault });
  }

  /**
   * Retrieves an API key from the BYOK vault
   */
  public static async getByokKey(provider: string): Promise<string | undefined> {
    const vault = await this.loadDecryptedVault();
    return vault[provider.toLowerCase()];
  }

  /**
   * Clears a key from the BYOK vault
   */
  public static async removeByokKey(provider: string): Promise<void> {
    const current = await this.getSettings();
    const vault = { ...current.byokVault };
    delete vault[provider.toLowerCase()];
    await this.saveSettings({ byokVault: vault });
  }

  /**
   * Retrieves user activity log (last 25 entries)
   */
  public static async getActivityLog(): Promise<ActivityEntry[]> {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      return new Promise((resolve) => {
        chrome.storage.local.get([ACTIVITY_KEY], (res) => {
          if (chrome.runtime.lastError) {
            console.error('[FastAC Storage] getActivityLog failed:', chrome.runtime.lastError.message);
            resolve([]);
            return;
          }
          const list = Array.isArray(res[ACTIVITY_KEY]) ? res[ACTIVITY_KEY] : [];
          resolve(list);
        });
      });
    }

    return [...this.memoryActivity];
  }

  /**
   * Appends an entry to user activity history
   */
  public static async logActivity(
    entry: Omit<ActivityEntry, 'id' | 'timestamp'>
  ): Promise<void> {
    const fullEntry: ActivityEntry = {
      ...entry,
      id: typeof crypto !== 'undefined' && crypto.randomUUID
        ? `act_${crypto.randomUUID()}`
        : `act_${Date.now()}_${Math.random().toString(36).substring(2, 11)}`,
      timestamp: Date.now(),
    };

    const current = await this.getActivityLog();
    const updated = [fullEntry, ...current].slice(0, 25);

    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      await new Promise<void>((resolve) => {
        chrome.storage.local.set({ [ACTIVITY_KEY]: updated }, () => resolve());
      });
    } else {
      this.memoryActivity = updated;
    }
  }

  /**
   * Clears the user's local activity history
   */
  public static async clearActivityLog(): Promise<void> {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      await new Promise<void>((resolve) => {
        chrome.storage.local.remove([ACTIVITY_KEY], () => resolve());
      });
    }
    this.memoryActivity = [];
  }

  /**
   * Retrieves last observed engine health and latency status
   */
  public static async getEngineStatus(): Promise<EngineStatus | null> {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      return new Promise((resolve) => {
        chrome.storage.local.get([ENGINE_STATUS_KEY], (res) => {
          resolve((res[ENGINE_STATUS_KEY] as EngineStatus) || null);
        });
      });
    }
    return null;
  }

  /**
   * Records last observed engine status from telemetry response headers
   */
  public static async setEngineStatus(status: EngineStatus): Promise<void> {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      await new Promise<void>((resolve) => {
        chrome.storage.local.set({ [ENGINE_STATUS_KEY]: status }, () => resolve());
      });
    }
  }

  public static async clearByokVault(): Promise<void> {
    this.memorySessionVault = {};
    if (typeof chrome !== 'undefined' && chrome.storage?.session) {
      await chrome.storage.session.remove([SESSION_VAULT_KEY]).catch(() => {});
    }
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      await chrome.storage.local.remove([ENCRYPTED_VAULT_KEY]).catch(() => {});
    }
  }

  public static async resetAiModePreference(options: { clearVault?: boolean } = {}): Promise<void> {
    if (options.clearVault) {
      await this.clearByokVault();
    }
    const resetFields = resetAiModeFields();
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      const res = await chrome.storage.local.get([SETTINGS_KEY]);
      const raw = res?.[SETTINGS_KEY] && typeof res[SETTINGS_KEY] === 'object' ? res[SETTINGS_KEY] : {};
      const updated = {
        ...DEFAULT_SETTINGS,
        ...raw,
        ...resetFields,
        byokVault: {},
        lastUpdated: Date.now(),
      };
      await chrome.storage.local.set({ [SETTINGS_KEY]: updated });
    } else {
      this.memorySettings = {
        ...this.memorySettings,
        ...resetFields,
        byokVault: {},
        lastUpdated: Date.now(),
      };
    }
  }

  public static async reconcileAiMode(
    user: UserProfile | null | undefined,
    subscription: SubscriptionSummary | null | undefined
  ): Promise<UserSettings> {
    const current = await this.getSettings();
    const { patch } = resolveAiModeForAccount(current, user, subscription);
    if (!patch) return current;
    return this.saveSettings(patch);
  }

  /**
   * Fully purges all local FastAC data (settings, encrypted vault, activity logs)
   */
  public static async clearAllLocalData(): Promise<void> {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      await new Promise<void>((resolve) => {
        chrome.storage.local.remove([SETTINGS_KEY, ACTIVITY_KEY, ENCRYPTED_VAULT_KEY], () => resolve());
      });
    }
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.session) {
      try {
        await chrome.storage.session.remove([SESSION_VAULT_KEY]);
      } catch {}
    }
    this.memorySettings = { ...DEFAULT_SETTINGS };
    this.memoryActivity = [];
    this.memorySessionVault = {};
  }
}
