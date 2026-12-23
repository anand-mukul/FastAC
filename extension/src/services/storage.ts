/**
 * FastAC — Extension Storage Service
 * Managed AI routing runs server-side; no user API keys are stored.
 */

import { resetAiModeFields, resolveAiModeForAccount } from './ai-mode';
import type { SubscriptionSummary, UserProfile } from '../types/auth';

export type AIMode = 'managed';

export interface UserSettings {
  version: number;
  backendUrl: string;
  activeProvider: string;
  aiMode: AIMode;
  aiModeOwnerUserId?: string;
  aiModeExplicit?: boolean;
  selectedModel: string;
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
const LEGACY_ENCRYPTED_VAULT_KEY = 'fastac_encrypted_vault_v1';
const LEGACY_SESSION_VAULT_KEY = 'fastac_session_byok_v1';

export const DEFAULT_MODEL = 'deepseek-flash';

const MODEL_REMAPS: Record<string, string> = {
  'deepseek-chat': 'deepseek-flash',
  'deepseek-reasoner': 'deepseek-v4-pro',
  'gpt-4o-mini': 'gpt-6-luna',
  'gpt-4o': 'gpt-6.1-terra',
  'gemini-4-argon': 'gemini-4-carbon',
  'gemini-3.5-flash': 'gemini-3.5-flash-lite',
  'claude-3-5-sonnet-20241022': 'claude-sonnet-5-5',
  'claude-3-5-haiku-20241022': 'claude-haiku-5-5',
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
  if (typeof model !== 'string' || !model.trim()) return DEFAULT_MODEL;
  const trimmed = model.trim();
  const lower = trimmed.toLowerCase();
  return runtimeModelRemaps[lower] || MODEL_REMAPS[lower] || trimmed;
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
  version: 2,
  backendUrl: getDefaultApiBaseUrl(),
  activeProvider: 'deepseek',
  aiMode: 'managed',
  aiModeOwnerUserId: undefined,
  aiModeExplicit: false,
  selectedModel: DEFAULT_MODEL,
  safeWorkflowEnabled: true,
  floatingLauncherEnabled: true,
  actionCooldownSeconds: 3,
  lastUpdated: Date.now(),
};

export class StorageService {
  private static memorySettings: UserSettings = { ...DEFAULT_SETTINGS };
  private static memoryActivity: ActivityEntry[] = [];
  private static legacyCleared = false;

  public static sanitizeBackendUrl(url: string): string {
    const trimmed = (url || '').trim();
    const fallback = getDefaultApiBaseUrl();
    if (!trimmed) return fallback;

    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return fallback;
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
      if ((isProd && isLoopback) || (!isProd && fallbackIsLoopback && !isLoopback)) return fallback;
      return `${parsed.protocol}//${parsed.host}`;
    } catch {
      return fallback;
    }
  }

  private static purgeLegacyKeyVaultOnce(): void {
    if (this.legacyCleared) return;
    this.legacyCleared = true;
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      chrome.storage.local.remove([LEGACY_ENCRYPTED_VAULT_KEY]).catch?.(() => {});
    }
    if (typeof chrome !== 'undefined' && chrome.storage?.session) {
      chrome.storage.session.remove([LEGACY_SESSION_VAULT_KEY]).catch?.(() => {});
    }
  }

  public static async getSettings(): Promise<UserSettings> {
    this.purgeLegacyKeyVaultOnce();
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      return new Promise((resolve) => {
        chrome.storage.local.get([SETTINGS_KEY], (res) => {
          if (chrome.runtime.lastError) {
            resolve({ ...DEFAULT_SETTINGS });
            return;
          }
          const raw = res[SETTINGS_KEY];
          if (!raw || typeof raw !== 'object') {
            resolve({ ...DEFAULT_SETTINGS });
            return;
          }
          resolve({
            version: 2,
            backendUrl: this.sanitizeBackendUrl(raw.backendUrl),
            activeProvider: 'deepseek',
            aiMode: 'managed',
            aiModeOwnerUserId: typeof raw.aiModeOwnerUserId === 'string' ? raw.aiModeOwnerUserId : undefined,
            aiModeExplicit: false,
            selectedModel: DEFAULT_MODEL,
            safeWorkflowEnabled: typeof raw.safeWorkflowEnabled === 'boolean' ? raw.safeWorkflowEnabled : true,
            floatingLauncherEnabled: typeof raw.floatingLauncherEnabled === 'boolean' ? raw.floatingLauncherEnabled : true,
            actionCooldownSeconds: typeof raw.actionCooldownSeconds === 'number' ? Math.max(1, raw.actionCooldownSeconds) : 3,
            lastUpdated: typeof raw.lastUpdated === 'number' ? raw.lastUpdated : Date.now(),
          });
        });
      });
    }
    return { ...this.memorySettings };
  }

  public static async saveSettings(updates: Partial<UserSettings>): Promise<UserSettings> {
    const current = await this.getSettings();
    const updated: UserSettings = {
      ...current,
      ...updates,
      version: 2,
      aiMode: 'managed',
      activeProvider: 'deepseek',
      selectedModel: DEFAULT_MODEL,
      backendUrl: updates.backendUrl ? this.sanitizeBackendUrl(updates.backendUrl) : current.backendUrl,
      lastUpdated: Date.now(),
    };
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      await new Promise<void>((resolve) => {
        chrome.storage.local.set({ [SETTINGS_KEY]: updated }, () => resolve());
      });
    } else {
      this.memorySettings = updated;
    }
    return updated;
  }

  public static async getActivityLog(): Promise<ActivityEntry[]> {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      return new Promise((resolve) => {
        chrome.storage.local.get([ACTIVITY_KEY], (res) => {
          resolve(Array.isArray(res?.[ACTIVITY_KEY]) ? res[ACTIVITY_KEY] : []);
        });
      });
    }
    return [...this.memoryActivity];
  }

  public static async logActivity(entry: Omit<ActivityEntry, 'id' | 'timestamp'>): Promise<void> {
    const fullEntry: ActivityEntry = {
      ...entry,
      id: typeof crypto !== 'undefined' && crypto.randomUUID
        ? `act_${crypto.randomUUID()}`
        : `act_${Date.now()}_${Math.random().toString(36).substring(2, 11)}`,
      timestamp: Date.now(),
    };
    const updated = [fullEntry, ...(await this.getActivityLog())].slice(0, 25);
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      await new Promise<void>((resolve) => {
        chrome.storage.local.set({ [ACTIVITY_KEY]: updated }, () => resolve());
      });
    } else {
      this.memoryActivity = updated;
    }
  }

  public static async clearActivityLog(): Promise<void> {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      await new Promise<void>((resolve) => {
        chrome.storage.local.remove([ACTIVITY_KEY], () => resolve());
      });
    }
    this.memoryActivity = [];
  }

  public static async getEngineStatus(): Promise<EngineStatus | null> {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      return new Promise((resolve) => {
        chrome.storage.local.get([ENGINE_STATUS_KEY], (res) => {
          resolve((res[ENGINE_STATUS_KEY] as EngineStatus) || null);
        });
      });
    }
    return null;
  }

  public static async setEngineStatus(status: EngineStatus): Promise<void> {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      await new Promise<void>((resolve) => {
        chrome.storage.local.set({ [ENGINE_STATUS_KEY]: status }, () => resolve());
      });
    }
  }

  public static async clearByokVault(): Promise<void> {
    this.legacyCleared = false;
    this.purgeLegacyKeyVaultOnce();
  }

  public static async resetAiModePreference(): Promise<void> {
    const resetFields = resetAiModeFields();
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      const res = await chrome.storage.local.get([SETTINGS_KEY]);
      const raw = res?.[SETTINGS_KEY] && typeof res[SETTINGS_KEY] === 'object' ? res[SETTINGS_KEY] : {};
      await chrome.storage.local.set({
        [SETTINGS_KEY]: { ...DEFAULT_SETTINGS, ...raw, ...resetFields, lastUpdated: Date.now() },
      });
    } else {
      this.memorySettings = { ...this.memorySettings, ...resetFields, lastUpdated: Date.now() };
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

  public static async clearAllLocalData(): Promise<void> {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      await new Promise<void>((resolve) => {
        chrome.storage.local.remove([SETTINGS_KEY, ACTIVITY_KEY, LEGACY_ENCRYPTED_VAULT_KEY], () => resolve());
      });
    }
    if (typeof chrome !== 'undefined' && chrome.storage?.session) {
      await chrome.storage.session.remove([LEGACY_SESSION_VAULT_KEY]).catch(() => {});
    }
    this.memorySettings = { ...DEFAULT_SETTINGS };
    this.memoryActivity = [];
  }
}
