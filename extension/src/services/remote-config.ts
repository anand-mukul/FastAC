/**
 * FastAC — Over-The-Air (OTA) Remote Config & Version Gate (services/remote-config.ts)
 *
 * Fetches non-executable JSON configuration (live AI model lists, deprecation remaps,
 * DOM selector overrides, and release version info) with 1h TTL local caching.
 * Works identically on unpacked, sideloaded ZIP, and Chrome Web Store installations.
 */

import { ProviderRegistryService } from './provider-registry';
import { registerRemoteModelRemaps } from './storage';

export const OTA_CACHE_KEY = 'fastac_ota_config_v1';
const OTA_CACHE_TTL_MS = 60 * 60 * 1000;

export interface RemoteExtensionConfig {
  schema_version: number;
  latest_version: string;
  minimum_supported_version: string;
  download_url: string;
  release_notes?: string;
  announcement?: string | null;
  model_remaps?: Record<string, string>;
  providers?: Record<
    string,
    {
      name?: string;
      enabled?: boolean;
      default_model?: string;
      models?: string[];
    }
  >;
  dom_selectors?: Record<string, Record<string, string[]>>;
  fetched_at?: number;
}

export interface ExtensionUpdateStatus {
  currentVersion: string;
  latestVersion: string;
  minimumSupportedVersion: string;
  updateAvailable: boolean;
  isBelowMinimum: boolean;
  downloadUrl: string;
  releaseNotes?: string;
}

export function compareSemver(a: string, b: string): number {
  const parse = (v: string) =>
    (v || '')
      .replace(/^[vV]/, '')
      .split('.')
      .map((s) => parseInt(s.replace(/\D/g, ''), 10) || 0);
  const pa = parse(a);
  const pb = parse(b);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const da = pa[i] || 0;
    const db = pb[i] || 0;
    if (da < db) return -1;
    if (da > db) return 1;
  }
  return 0;
}

export function getInstalledExtensionVersion(): string {
  try {
    if (typeof chrome !== 'undefined' && chrome.runtime?.getManifest) {
      return chrome.runtime.getManifest().version || '1.0.0';
    }
  } catch {}
  return (import.meta as any).env?.VITE_EXT_VERSION || '1.0.0';
}

export class RemoteConfigService {
  private static cachedConfig: RemoteExtensionConfig | null = null;
  private static pendingFetch: Promise<RemoteExtensionConfig | null> | null = null;

  private static applyConfig(cfg: RemoteExtensionConfig): void {
    if (cfg.model_remaps && typeof cfg.model_remaps === 'object') {
      registerRemoteModelRemaps(cfg.model_remaps);
    }
    if (cfg.providers && typeof cfg.providers === 'object') {
      ProviderRegistryService.applyRemoteCatalog(cfg.providers);
    }
  }

  public static async getCachedConfig(): Promise<RemoteExtensionConfig | null> {
    if (this.cachedConfig) return this.cachedConfig;
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      const res = await chrome.storage.local.get([OTA_CACHE_KEY]);
      const stored = res[OTA_CACHE_KEY] as RemoteExtensionConfig | undefined;
      if (stored && typeof stored === 'object') {
        this.cachedConfig = stored;
        this.applyConfig(stored);
        return stored;
      }
    }
    return null;
  }

  private static async fetchConfigJson(baseUrl: string): Promise<RemoteExtensionConfig | null> {
    const cleanBase = baseUrl.replace(/\/$/, '');
    const isExtensionPage =
      typeof window !== 'undefined' &&
      (window.location.protocol === 'chrome-extension:' || window.location.protocol === 'moz-extension:');

    if (
      !isExtensionPage &&
      typeof chrome !== 'undefined' &&
      chrome.runtime?.sendMessage
    ) {
      try {
        const bgResp = await new Promise<{ success?: boolean; data?: RemoteExtensionConfig } | null>((resolve) => {
          chrome.runtime.sendMessage(
            {
              type: 'SECURE_FORWARD_API',
              endpoint: '/api/extension/config',
              method: 'GET',
              baseUrl: cleanBase,
            },
            (response) => {
              if (chrome.runtime.lastError) {
                resolve(null);
                return;
              }
              resolve((response as { success?: boolean; data?: RemoteExtensionConfig }) || null);
            }
          );
        });
        if (bgResp?.success && bgResp.data && typeof bgResp.data === 'object') {
          return bgResp.data;
        }
      } catch {}
    }

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    try {
      const resp = await fetch(`${cleanBase}/api/extension/config`, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'X-Extension-Version': getInstalledExtensionVersion(),
        },
        signal: ctrl.signal,
      });
      if (!resp.ok) return null;
      return (await resp.json()) as RemoteExtensionConfig;
    } finally {
      clearTimeout(timer);
    }
  }

  public static async getCachedDomSelectors(platform = 'codechef'): Promise<Record<string, string[]> | null> {
    const cfg = await this.getCachedConfig();
    const entry = cfg?.dom_selectors?.[platform.toLowerCase()];
    return entry && typeof entry === 'object' ? entry : null;
  }

  public static async syncIfStale(baseUrl: string, force = false): Promise<RemoteExtensionConfig | null> {
    const existing = await this.getCachedConfig();
    if (!force && existing?.fetched_at && Date.now() - existing.fetched_at < OTA_CACHE_TTL_MS) {
      return existing;
    }

    if (this.pendingFetch) return this.pendingFetch;

    this.pendingFetch = (async () => {
      try {
        const data = await this.fetchConfigJson(baseUrl);
        if (!data || typeof data !== 'object' || !data.latest_version) return existing;

        const enriched: RemoteExtensionConfig = {
          ...data,
          fetched_at: Date.now(),
        };
        this.cachedConfig = enriched;
        this.applyConfig(enriched);

        if (typeof chrome !== 'undefined' && chrome.storage?.local) {
          await chrome.storage.local.set({ [OTA_CACHE_KEY]: enriched }).catch(() => {});
        }
        return enriched;
      } catch {
        return existing;
      } finally {
        this.pendingFetch = null;
      }
    })();

    return this.pendingFetch;
  }

  public static async getUpdateStatus(baseUrl: string, forceSync = false): Promise<ExtensionUpdateStatus | null> {
    const cfg = await this.syncIfStale(baseUrl, forceSync);
    if (!cfg) return null;
    const current = getInstalledExtensionVersion();
    const updateAvailable = compareSemver(current, cfg.latest_version) < 0;
    const isBelowMinimum = compareSemver(current, cfg.minimum_supported_version) < 0;
    return {
      currentVersion: current,
      latestVersion: cfg.latest_version,
      minimumSupportedVersion: cfg.minimum_supported_version,
      updateAvailable,
      isBelowMinimum,
      downloadUrl: cfg.download_url,
      releaseNotes: cfg.release_notes,
    };
  }
}
