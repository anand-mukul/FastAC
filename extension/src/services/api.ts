import { installationFetch } from "../services/installation";
/**
 * FastAC — Frontend Backend API Client (api.ts)
 * 
 * Provides typed methods connecting the Chrome extension to the FastAPI backend.
 * Integrated with the Adaptive Activity & Reliability Engine:
 * - Request Scheduler (concurrency control & duplicate suppression)
 * - Adaptive Backoff with bounded random jitter
 * - Idempotency-Key generation
 * - Retry-After compliance
 */

import {
  ProblemRequestDTO,
  ProblemAnalysisDTO,
  ProblemExplanationDTO,
  SolutionResponseDTO,
  OptimizationRequestDTO,
  OptimizationResponseDTO,
  SolutionFixRequestDTO,
  SolutionFixResponseDTO,
  HealthResponseDTO,
  AIStatusResponseDTO,
  BackendErrorDTO,
} from '../types/ai';
import { ReliabilityEngine, ReliabilityActionType } from './reliability-engine';
import { AuthService } from './auth-service';
import { StorageService, getDefaultApiBaseUrl } from './storage';

export class FastACAPIError extends Error {
  public errorCode: string;
  public status?: number;
  public retryAfter?: number;

  constructor(message: string, errorCode = 'API_ERROR', status?: number, retryAfter?: number) {
    super(message);
    this.name = 'FastACAPIError';
    this.errorCode = errorCode;
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

export class FastACApiClient {
  private static baseUrl: string = getDefaultApiBaseUrl();

  private static defaultTimeoutMs = 65000;

  public static setBaseUrl(url: string): void {
    this.baseUrl = url.replace(/\/$/, '');
    AuthService.setBaseUrl(this.baseUrl);
  }

  public static getBaseUrl(): string {
    return this.baseUrl;
  }

  public static getWebPortalUrl(): string {
    return AuthService.getWebPortalUrl();
  }

  public static setWebPortalUrl(url: string): void {
    AuthService.setWebPortalUrl(url);
  }

  /**
   * Core typed HTTP fetch wrapper routed through the Reliability Engine.
   */
  public static async request<T>(
    endpoint: string,
    options: RequestInit = {},
    maxRetries = 2,
    providerOverride?: string,
    action?: ReliabilityActionType,
    context?: { problemTitle?: string; language?: string },
    timeoutMs?: number,
    lightweightProbe = false
  ): Promise<T> {
    const key = `${options.method || 'GET'}:${endpoint}`;
    const effectiveTimeoutMs = timeoutMs ?? this.defaultTimeoutMs;

    return ReliabilityEngine.scheduleRequest<T>(
      key,
      async (idempotencyKey, _attempt) => {
        const url = `${this.baseUrl}${endpoint.startsWith('/') ? '' : '/'}${endpoint}`;
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), effectiveTimeoutMs);

        // Forward user signal cancellation if provided
        if (options.signal) {
          options.signal.addEventListener('abort', () => controller.abort(), { once: true });
        }

        const extVersion =
          (typeof chrome !== 'undefined' && chrome.runtime?.getManifest ? chrome.runtime.getManifest().version : undefined) ||
          (import.meta as any).env?.VITE_EXT_VERSION ||
          '1.0.0';

        const headers: Record<string, string> = {
          Accept: 'application/json',
          'X-Request-ID': `req_${Math.random().toString(36).substring(2, 10)}_${Date.now().toString(36)}`,
          'X-Extension-Version': extVersion,
          ...(options.headers as Record<string, string> || {}),
        };

        let token: string | null = null;
        if (!lightweightProbe) {
          token = await AuthService.getAccessToken();
          const deviceId = await AuthService.getDeviceId();
          headers['Content-Type'] = 'application/json';
          headers['Idempotency-Key'] = idempotencyKey;
          headers['X-Device-ID'] = deviceId;

          if (token) {
            headers['Authorization'] = `Bearer ${token}`;
          }

          const settings = await StorageService.getSettings();
          if (settings.aiMode === 'managed') {
            // In Managed AI mode, admin controls active provider & model.
          } else if (settings.aiMode === 'byok') {
            const activeProvider = providerOverride || settings.activeProvider;
            headers['X-FastAC-Provider'] = activeProvider;
            if (settings.selectedModel) {
              headers['X-FastAC-Model'] = settings.selectedModel;
            }
            if (settings.byokVault[activeProvider.toLowerCase()]) {
              headers['X-FastAC-API-Key'] = settings.byokVault[activeProvider.toLowerCase()];
            }
          } else {
            const activeProvider = providerOverride || settings.activeProvider || 'openrouter';
            headers['X-FastAC-Provider'] = activeProvider;
            if (settings.selectedModel) {
              headers['X-FastAC-Model'] = settings.selectedModel;
            }
          }
        }

        const config: RequestInit = {
          ...options,
          signal: controller.signal,
          headers,
        };

        try {
          let response = await installationFetch(url, config);
          clearTimeout(timeoutId);

          // Handle token expiration & automatic rotation (HTTP 401)
          if (response.status === 401 && token) {
            const refreshed = await AuthService.refreshTokens();
            if (refreshed) {
              headers['Authorization'] = `Bearer ${refreshed.access_token}`;
              // Create fresh AbortController — original may already be aborted by timeout
              const retryController = new AbortController();
              const retryTimeout = setTimeout(() => retryController.abort(), 15000);
              // Propagate caller's cancellation signal to retry too
              if (options.signal) {
                options.signal.addEventListener('abort', () => retryController.abort(), { once: true });
              }
              try {
                response = await installationFetch(url, {
                  ...options,
                  signal: retryController.signal,
                  headers,
                });
              } finally {
                clearTimeout(retryTimeout);
              }
            } else {
              await AuthService.clearTokensIfCurrent(token);
            }
          }

          const metaProvider = response.headers.get('x-fastac-provider') || undefined;
          const metaModel = response.headers.get('x-fastac-model') || undefined;
          const metaFallbackUsed = response.headers.get('x-fastac-fallback-used') === 'true';
          const metaLatency = response.headers.get('x-fastac-latency');
          const latencyMs = metaLatency ? parseInt(metaLatency, 10) : undefined;
          const errorCategory = response.headers.get('x-fastac-error-category') || undefined;

          if (!response.ok) {
            let errorData: BackendErrorDTO | null = null;
            try {
              errorData = (await response.json()) as BackendErrorDTO;
            } catch {
              // Non-JSON error payload
            }

            if (token && errorData?.error_code === 'EMAIL_NOT_VERIFIED') {
              await AuthService.clearTokensIfCurrent(token);
            }
            const rawDetail = errorData?.detail as unknown;
            const detail = typeof rawDetail === 'string'
              ? rawDetail
              : (rawDetail && typeof rawDetail === 'object'
                  ? String((rawDetail as { detail?: unknown; message?: unknown }).detail || (rawDetail as { message?: unknown }).message || `HTTP ${response.status}: ${response.statusText}`)
                  : `HTTP ${response.status}: ${response.statusText}`);
            const nestedCode = rawDetail && typeof rawDetail === 'object'
              ? (rawDetail as { code?: unknown }).code
              : undefined;
            const errorCode = errorCategory || (typeof nestedCode === 'string' ? nestedCode : undefined) || errorData?.error_code || `HTTP_${response.status}`;

            // Parse Retry-After header (in seconds) if present
            let retryAfterSec: number | undefined;
            const retryHeader = response.headers.get('retry-after');
            if (retryHeader) {
              const parsed = parseInt(retryHeader, 10);
              if (!isNaN(parsed) && parsed > 0) retryAfterSec = parsed;
            }

            if (response.status === 429) {
              const quotaMsg =
                typeof errorData?.detail === 'string'
                  ? errorData.detail
                  : typeof (errorData?.detail as any)?.detail === 'string'
                  ? (errorData?.detail as any).detail
                  : 'Daily quota limit reached. Please wait or upgrade your plan.';
              throw new FastACAPIError(
                quotaMsg,
                errorCode || 'RATE_LIMITED',
                429,
                retryAfterSec || 5
              );
            }

            throw new FastACAPIError(detail, errorCode, response.status, retryAfterSec);
          }

          const data = (await response.json()) as T;

          // Attach telemetry metadata if data is an object
          if (data && typeof data === 'object') {
            (data as any)._meta = {
              provider: metaProvider,
              model: metaModel,
              fallbackUsed: metaFallbackUsed,
              latencyMs,
            };
          }

          // Update persistent live engine health status
          if (metaProvider && metaModel) {
            StorageService.setEngineStatus({
              provider: metaProvider,
              model: metaModel,
              latencyMs,
              fallbackUsed: metaFallbackUsed,
              timestamp: Date.now(),
            }).catch(() => {});
          }

          // Auto-record successful operation in local activity log
          if (action) {
            const title = context?.problemTitle || 'Current Problem';
            const lang = context?.language || 'C++';

            const actionMap: Record<string, 'GENERATE' | 'OPTIMIZE' | 'FIX_CODE' | 'EXPLAIN' | 'ANALYZE'> = {
              GENERATE: 'GENERATE',
              OPTIMIZE: 'OPTIMIZE',
              FIX: 'FIX_CODE',
              EXPLAIN: 'EXPLAIN',
              ANALYZE: 'ANALYZE',
            };

            const mappedAction = actionMap[action];
            if (mappedAction) {
              StorageService.logActivity({
                action: mappedAction,
                problemTitle: title,
                language: lang,
                status: 'SUCCESS',
                modelUsed: metaModel,
                providerUsed: metaProvider,
                latencyMs,
                fallbackTriggered: metaFallbackUsed,
                details: metaFallbackUsed
                  ? `Recovered via ${metaProvider || 'fallback'}`
                  : `Completed in ${latencyMs ? (latencyMs / 1000).toFixed(1) + 's' : 'standard time'}`,
              }).catch(() => {});
            }
          }

          return { status: response.status, data };
        } catch (err) {
          clearTimeout(timeoutId);

          // Auto-record failed operation in local activity log
          if (action && !(err instanceof DOMException && err.name === 'AbortError')) {
            const title = context?.problemTitle || 'Current Problem';
            const lang = context?.language || 'C++';

            const actionMap: Record<string, 'GENERATE' | 'OPTIMIZE' | 'FIX_CODE' | 'EXPLAIN' | 'ANALYZE'> = {
              GENERATE: 'GENERATE',
              OPTIMIZE: 'OPTIMIZE',
              FIX: 'FIX_CODE',
              EXPLAIN: 'EXPLAIN',
              ANALYZE: 'ANALYZE',
            };

            const mappedAction = actionMap[action];
            if (mappedAction) {
              const errorMsg = err instanceof Error ? err.message : String(err);
              const cat = (err as any)?.errorCode || 'SERVER_ERROR';
              StorageService.logActivity({
                action: mappedAction,
                problemTitle: title,
                language: lang,
                status: 'ERROR',
                errorCategory: cat,
                errorMessage: errorMsg,
                details: errorMsg.slice(0, 100),
              }).catch(() => {});
            }
          }

          if (err instanceof FastACAPIError) {
            throw err;
          }

          if (err instanceof DOMException && err.name === 'AbortError') {
            throw new FastACAPIError(
              'Request timed out. Please check your connection and try again.',
              'GATEWAY_TIMEOUT',
              504
            );
          }

          throw new FastACAPIError(
            'Unable to connect to FastAC services. Please verify your connection or ensure the service is running.',
            'NETWORK_OFFLINE',
            503
          );
        }
      },
      {
        action,
        maxRetries,
        signal: options.signal || undefined,
        isInteractive: !lightweightProbe && options.method === 'POST',
      }
    );
  }

  /**
   * GET /api/health — lightweight probe skipping vault/settings overhead (8s timeout for Windows localhost IPv6 fallback)
   */
  public static async getBackendHealth(): Promise<HealthResponseDTO> {
    return this.request<HealthResponseDTO>('/api/health', { method: 'GET' }, 0, undefined, undefined, undefined, 8000, true);
  }

  /**
   * GET /api/ai/status — quick provider status probe (8s timeout)
   */
  public static async getAIStatus(providerOverride?: string, modelOverride?: string): Promise<AIStatusResponseDTO> {
    const params = new URLSearchParams();
    if (providerOverride) params.set('provider', providerOverride);
    if (modelOverride) params.set('model', modelOverride);
    const query = params.toString() ? `?${params.toString()}` : '';
    return this.request<AIStatusResponseDTO>(`/api/ai/status${query}`, { method: 'GET' }, 0, providerOverride, undefined, undefined, 8000);
  }

  public static async analyzeProblem(
    problem: ProblemRequestDTO,
    providerOverride?: string
  ): Promise<ProblemAnalysisDTO> {
    return this.request<ProblemAnalysisDTO>(
      '/api/problem/analyze',
      {
        method: 'POST',
        body: JSON.stringify(problem),
      },
      2,
      providerOverride,
      'ANALYZE',
      { problemTitle: problem.title, language: problem.selected_language }
    );
  }

  public static async explainProblem(
    problem: ProblemRequestDTO,
    providerOverride?: string
  ): Promise<ProblemExplanationDTO> {
    return this.request<ProblemExplanationDTO>(
      '/api/problem/explain',
      {
        method: 'POST',
        body: JSON.stringify(problem),
      },
      2,
      providerOverride,
      'EXPLAIN',
      { problemTitle: problem.title, language: problem.selected_language }
    );
  }

  public static async generateSolution(
    problem: ProblemRequestDTO,
    providerOverride?: string,
    signal?: AbortSignal
  ): Promise<SolutionResponseDTO> {
    return this.request<SolutionResponseDTO>(
      '/api/solution/generate',
      {
        method: 'POST',
        body: JSON.stringify(problem),
        signal,
      },
      2,
      providerOverride,
      'GENERATE',
      { problemTitle: problem.title, language: problem.selected_language }
    );
  }

  public static async optimizeSolution(
    request: OptimizationRequestDTO,
    providerOverride?: string,
    signal?: AbortSignal
  ): Promise<OptimizationResponseDTO> {
    return this.request<OptimizationResponseDTO>(
      '/api/solution/optimize',
      {
        method: 'POST',
        body: JSON.stringify(request),
        signal,
      },
      2,
      providerOverride,
      'OPTIMIZE',
      { problemTitle: request.problem?.title, language: request.current_language }
    );
  }

  public static async diagnoseAndFixSolution(
    request: SolutionFixRequestDTO,
    providerOverride?: string
  ): Promise<SolutionFixResponseDTO> {
    return this.request<SolutionFixResponseDTO>(
      '/api/solution/fix',
      {
        method: 'POST',
        body: JSON.stringify(request),
      },
      2,
      providerOverride,
      'FIX',
      { problemTitle: request.problem?.title, language: request.selected_language }
    );
  }

  public static async getBackendReadiness(): Promise<{ status: string; environment: string; provider?: string }> {
    return this.request<{ status: string; environment: string; provider?: string }>('/api/ready', { method: 'GET' }, 1);
  }
}

export const ProblemService = {
  analyze: (problem: ProblemRequestDTO, provider?: string) =>
    FastACApiClient.analyzeProblem(problem, provider),
  explain: (problem: ProblemRequestDTO, provider?: string) =>
    FastACApiClient.explainProblem(problem, provider),
};

export const SolutionService = {
  generate: (problem: ProblemRequestDTO, provider?: string, signal?: AbortSignal) =>
    FastACApiClient.generateSolution(problem, provider, signal),
  optimize: (request: OptimizationRequestDTO, provider?: string, signal?: AbortSignal) =>
    FastACApiClient.optimizeSolution(request, provider, signal),
  fix: (request: SolutionFixRequestDTO, provider?: string) =>
    FastACApiClient.diagnoseAndFixSolution(request, provider),
};

export const AISystemService = {
  getHealth: () => FastACApiClient.getBackendHealth(),
  getReadiness: () => FastACApiClient.getBackendReadiness(),
  getStatus: (provider?: string, model?: string) => FastACApiClient.getAIStatus(provider, model),
  setBaseUrl: (url: string) => FastACApiClient.setBaseUrl(url),
  getBaseUrl: () => FastACApiClient.getBaseUrl(),
  getWebPortalUrl: () => FastACApiClient.getWebPortalUrl(),
  setWebPortalUrl: (url: string) => FastACApiClient.setWebPortalUrl(url),
};
