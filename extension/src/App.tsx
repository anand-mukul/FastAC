import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Header } from './components/Header';
import { ProblemCard } from './components/ProblemCard';
import { SmartClipboard } from './components/SmartClipboard';
import { AIActions } from './components/AIActions';
import { AISettingsModal } from './components/AISettingsModal';
import { LoadingState } from './components/LoadingState';
import { useEditorStatus } from './hooks/useEditorStatus';
import { AISystemService } from './services/api';
import { StorageService, AIMode, getDefaultApiBaseUrl } from './services/storage';
import { AIStatusResponseDTO } from './types/ai';
import { Sparkles, ClipboardList, Zap, Lock, ArrowLeft, ArrowUpCircle, X } from 'lucide-react';
import { ReliabilityEngine } from './services/reliability-engine';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { AccountView } from './components/AccountView';
import { AuthGate } from './components/AuthGate';
import { SafeAutoPilot } from './components/SafeAutoPilot';
import { Toast, ToastNotification, ToastVariant } from './components/Toast';
import { AnalyticsService } from './services/analytics-service';
import { AuthService } from './services/auth-service';
import {
  RemoteConfigService,
  ExtensionUpdateStatus,
  getInstalledExtensionVersion,
} from './services/remote-config';

const DISMISSED_UPDATE_KEY = 'fastac_dismissed_update_ver_v1';

export interface AppProps {
  isSidePanel?: boolean;
}

type SubView = 'code' | 'autopilot' | 'clipboard' | 'full_account';

const AppContent: React.FC<AppProps> = ({ isSidePanel = false }) => {
  const {
    editorStatus,
    problemContext,
    isSupportedPage,
    loading,
    isRefreshing,
    refreshStatus,
  } = useEditorStatus();

  const { user, subscription, refreshAuth, isLoading: loadingSession } = useAuth();
  const userRole = (user?.role || '').toUpperCase();
  const isPrivileged = userRole === 'ADMIN';
  const hasAutopilot = isPrivileged || (subscription?.entitlements?.includes('autopilot') ?? false);

  const [selectedLanguage, setSelectedLanguage] = useState<string>('C++');
  const [activeToast, setActiveToast] = useState<ToastNotification | null>(null);
  const toastSeqRef = useRef<number>(1);

  // Backend & AI Status
  const [backendOnline, setBackendOnline] = useState<boolean>(false);
  const [activeProvider, setActiveProvider] = useState<string>('openrouter');
  const [aiMode, setAiMode] = useState<AIMode>('free');
  const [aiStatus, setAiStatus] = useState<AIStatusResponseDTO | null>(null);

  // In-flow settings drawer
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);

  // 3 Core navigation tabs: Practice | Assistant | Clipboard
  const [activeSubView, setActiveSubView] = useState<SubView>('code');
  const [otaUpdate, setOtaUpdate] = useState<ExtensionUpdateStatus | null>(null);
  const [dismissedUpdateVer, setDismissedUpdateVer] = useState<string | null>(null);

  // Auto-sync selected language with detected problem language
  useEffect(() => {
    if (problemContext?.language && problemContext.language !== 'Unknown') {
      setSelectedLanguage(problemContext.language);
    }
  }, [problemContext?.language]);

  useEffect(() => {
    AnalyticsService.init();
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      chrome.storage.local.get([DISMISSED_UPDATE_KEY], (res) => {
        if (typeof res?.[DISMISSED_UPDATE_KEY] === 'string') {
          setDismissedUpdateVer(res[DISMISSED_UPDATE_KEY]);
        }
      });
    }
  }, []);

  // Global Escape shortcut to dismiss settings drawer
  useEffect(() => {
    if (!isSettingsOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsSettingsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isSettingsOpen]);

  const showToast = useCallback((message: string, isError = false, variant?: ToastVariant) => {
    toastSeqRef.current += 1;
    setActiveToast({
      id: toastSeqRef.current,
      message: message.replace(/^[✓⚠️🚀🎉🔒]+\s*/u, ''),
      isError,
      variant: variant || (isError ? 'error' : 'success'),
    });
  }, []);

  const handleDismissToast = useCallback(() => {
    setActiveToast(null);
  }, []);

  // Keep backendOnline synchronized with any successful API/auth call across the extension
  useEffect(() => {
    const unsub = ReliabilityEngine.subscribe((metrics) => {
      if (metrics.backendOnline) {
        setBackendOnline(true);
      }
    });
    return unsub;
  }, []);

  const checkBackendStatus = useCallback(async (forceOtaSync = false) => {
    try {
      const s = await StorageService.getSettings();
      setAiMode(s.aiMode);

      let isHealthy = false;
      const base = AISystemService.getBaseUrl();
      try {
        const health = await AISystemService.getHealth();
        isHealthy = health?.status === 'healthy';
      } catch {
        if (base.includes('localhost')) {
          try {
            const fallbackUrl = base.replace('localhost', '127.0.0.1');
            AISystemService.setBaseUrl(fallbackUrl);
            AuthService.setBaseUrl(fallbackUrl);
            const health = await AISystemService.getHealth();
            isHealthy = health?.status === 'healthy';
          } catch {}
        }
      }

      setBackendOnline(isHealthy);
      ReliabilityEngine.updateSystemStatus(isHealthy, activeProvider);

      if (!isHealthy) {
        setAiStatus(null);
        return;
      }

      try {
        const status = await AISystemService.getStatus(s.aiMode === 'managed' ? undefined : activeProvider);
        setAiStatus(status);
      } catch (aiErr) {
        console.warn('[FastAC] AI provider status check warning:', aiErr);
        setAiStatus(null);
      }

      RemoteConfigService.getUpdateStatus(AISystemService.getBaseUrl(), forceOtaSync)
        .then((upd) => {
          setOtaUpdate(upd?.updateAvailable ? upd : null);
        })
        .catch(() => {});
    } catch {
      setBackendOnline(false);
      setAiStatus(null);
      ReliabilityEngine.updateSystemStatus(false, activeProvider);
    }
  }, [activeProvider]);

  useEffect(() => {
    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    StorageService.getSettings().then(async (s) => {
      if (cancelled) return;
      const defaultUrl = getDefaultApiBaseUrl();
      const activeUrl = s.backendUrl || defaultUrl;
      AISystemService.setBaseUrl(activeUrl);
      AuthService.setBaseUrl(activeUrl);
      setActiveProvider(s.activeProvider);
      setAiMode(s.aiMode);
      await checkBackendStatus();
    });

    const handleOnlineOrFocus = () => {
      checkBackendStatus();
    };
    window.addEventListener('online', handleOnlineOrFocus);
    window.addEventListener('focus', handleOnlineOrFocus);

    const handleSettingsChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area !== 'local' || !changes.fastac_settings_v1) return;
      const next = changes.fastac_settings_v1.newValue;
      if (!next || typeof next !== 'object') return;
      if (['managed', 'byok', 'free'].includes(next.aiMode)) {
        setAiMode(next.aiMode as AIMode);
      }
      if (typeof next.activeProvider === 'string' && next.activeProvider) {
        setActiveProvider(next.activeProvider);
      }
    };
    if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
      chrome.storage.onChanged.addListener(handleSettingsChange);
    }

    // If still offline after initial mount, perform one quiet background re-check
    retryTimer = setTimeout(() => {
      if (!cancelled && !ReliabilityEngine.getMetrics().backendOnline) {
        checkBackendStatus();
      }
    }, 3500);

    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
      window.removeEventListener('online', handleOnlineOrFocus);
      window.removeEventListener('focus', handleOnlineOrFocus);
      if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
        chrome.storage.onChanged.removeListener(handleSettingsChange);
      }
    };
  }, [checkBackendStatus]);

  const handleFullRefresh = useCallback(() => {
    refreshStatus();
    refreshAuth();
    checkBackendStatus(true);
    showToast('Workspace & status refreshed', false, 'info');
  }, [refreshStatus, refreshAuth, checkBackendStatus, showToast]);

  const getFooterAIStatus = () => {
    if (!backendOnline) return 'Offline';
    if (aiMode === 'managed') return 'Cloud Connected';
    switch (activeProvider?.toLowerCase()) {
      case 'deepseek':
        return 'DeepSeek Ready';
      case 'gemini':
        return 'Gemini Ready';
      case 'openai':
        return 'OpenAI Ready';
      case 'openrouter':
        return 'OpenRouter Ready';
      default:
        return 'Connected';
    }
  };

  return (
    <div className="w-full h-full bg-slate-950 text-slate-100 flex flex-col select-none font-sans overflow-hidden">
      <Header
        onRefresh={handleFullRefresh}
        onOpenSettings={() => setIsSettingsOpen((prev) => !prev)}
        planName={isPrivileged ? "Admin" : subscription?.plan_name}
        isLoading={loading || isRefreshing}
        isSidePanel={isSidePanel}
      />

      {otaUpdate?.updateAvailable &&
        (otaUpdate.isBelowMinimum || dismissedUpdateVer !== otaUpdate.latestVersion) && (
          <div
            className={`mx-3 mt-2 px-2.5 py-1.5 rounded-xl border flex items-center justify-between gap-2 text-[11px] ${
              otaUpdate.isBelowMinimum
                ? 'border-amber-500/45 bg-amber-500/15'
                : 'border-indigo-500/35 bg-indigo-500/12'
            }`}
          >
            <button
              onClick={() => chrome.tabs?.create?.({ url: otaUpdate.downloadUrl })}
              className={`flex items-center gap-1.5 font-medium text-left cursor-pointer truncate ${
                otaUpdate.isBelowMinimum
                  ? 'text-amber-200 hover:text-white'
                  : 'text-indigo-200 hover:text-white'
              }`}
              title={otaUpdate.releaseNotes || 'Download latest FastAC extension release'}
            >
              <ArrowUpCircle
                className={`w-3.5 h-3.5 shrink-0 ${
                  otaUpdate.isBelowMinimum ? 'text-amber-400' : 'text-indigo-400'
                }`}
              />
              <span className="truncate">
                {otaUpdate.isBelowMinimum
                  ? `Update required (v${otaUpdate.latestVersion}) — Install`
                  : `Update v${otaUpdate.latestVersion} available`}
              </span>
            </button>
            {!otaUpdate.isBelowMinimum && (
              <button
                onClick={() => {
                  setDismissedUpdateVer(otaUpdate.latestVersion);
                  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
                    chrome.storage.local.set({ [DISMISSED_UPDATE_KEY]: otaUpdate.latestVersion });
                  }
                }}
                aria-label="Dismiss update notice"
                className="text-slate-400 hover:text-slate-200 p-0.5 cursor-pointer shrink-0"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        )}

      <div className="flex-1 overflow-y-auto px-3 py-2.5 flex flex-col gap-2.5">
        {isSettingsOpen ? (
          <div className="flex-1 flex flex-col animate-fade-in pb-2">
            <AISettingsModal
              isOpen={isSettingsOpen}
              onClose={() => setIsSettingsOpen(false)}
              activeProvider={activeProvider}
              onSelectProvider={(p) => {
                if (p !== activeProvider) {
                  setActiveProvider(p);
                  showToast(`Switched AI provider to ${p}`, false, 'info');
                }
              }}
              aiStatus={aiStatus}
              onRefreshStatus={checkBackendStatus}
              onOpenFullAccount={() => setActiveSubView('full_account')}
            />
          </div>
        ) : !user ? (
          loadingSession ? <LoadingState message="Checking your session…" /> : <AuthGate />
        ) : loading && !problemContext && !editorStatus && activeSubView === 'code' ? (
          <LoadingState message="Connecting to your editor…" />
        ) : (
          <main className="flex flex-col gap-2.5 pb-1">
            {(activeSubView === 'code' || activeSubView === 'autopilot') && (
              <ProblemCard
                problem={problemContext}
                editorStatus={editorStatus}
                isSupported={isSupportedPage}
                onRefresh={handleFullRefresh}
                isLoading={loading || isRefreshing}
              />
            )}

            {activeSubView !== 'full_account' && (
              <nav
                role="tablist"
                aria-label="Primary workspace views"
                className="fa-segment-track flex items-center text-[11.5px]"
              >
                <button
                  role="tab"
                  aria-selected={activeSubView === 'code'}
                  onClick={() => setActiveSubView('code')}
                  className={`fa-segment-pill flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2 font-medium whitespace-nowrap cursor-pointer ${
                    activeSubView === 'code'
                      ? 'fa-segment-pill-active font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5 shrink-0 text-indigo-400" />
                  <span>Practice</span>
                </button>

                <button
                  role="tab"
                  aria-selected={activeSubView === 'autopilot'}
                  onClick={() => setActiveSubView('autopilot')}
                  className={`fa-segment-pill flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2 font-medium whitespace-nowrap cursor-pointer ${
                    activeSubView === 'autopilot'
                      ? 'fa-segment-pill-active font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Zap className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>Assistant</span>
                  {!hasAutopilot && (
                    <Lock className="w-2.5 h-2.5 text-amber-400 shrink-0" />
                  )}
                </button>

                <button
                  role="tab"
                  aria-selected={activeSubView === 'clipboard'}
                  onClick={() => setActiveSubView('clipboard')}
                  className={`fa-segment-pill flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2 font-medium whitespace-nowrap cursor-pointer ${
                    activeSubView === 'clipboard'
                      ? 'fa-segment-pill-active font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <ClipboardList className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                  <span>Clipboard</span>
                </button>
              </nav>
            )}

            {activeSubView === 'code' && (
              <div className="flex flex-col gap-2.5 animate-fade-in">
                <AIActions
                  problemContext={problemContext}
                  selectedLanguage={selectedLanguage}
                  onSelectLanguage={setSelectedLanguage}
                  providerOverride={aiMode === 'managed' ? undefined : activeProvider}
                  onNotify={showToast}
                  onOpenSettings={() => setIsSettingsOpen(true)}
                />
              </div>
            )}

            {activeSubView === 'autopilot' && (
              <div className="animate-fade-in">
                <SafeAutoPilot
                  problemContext={problemContext}
                  selectedLanguage={selectedLanguage}
                  providerOverride={aiMode === 'managed' ? undefined : activeProvider}
                  onNotify={showToast}
                />
              </div>
            )}

            {activeSubView === 'clipboard' && (
              <div className="animate-fade-in">
                <SmartClipboard onNotify={showToast} />
              </div>
            )}

            {activeSubView === 'full_account' && (
              <div className="animate-fade-in flex flex-col gap-2.5">
                <button
                  onClick={() => setActiveSubView('code')}
                  className="fa-btn-secondary self-start text-[11px] flex items-center gap-1.5 px-2.5 py-1 font-medium cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back to Practice</span>
                </button>
                <AccountView onNotify={showToast} />
              </div>
            )}
          </main>
        )}
      </div>

      <Toast
        notification={activeToast}
        onDismiss={handleDismissToast}
        duration={3000}
      />

      {user && <footer className="shrink-0 px-3 py-1.5 border-t fa-glass-bar flex items-center justify-between text-[11px] text-slate-400">
        <button
          type="button"
          onClick={() => {
            if (user) {
              setIsSettingsOpen(false);
              setActiveSubView('full_account');
            }
          }}
          className="truncate max-w-[180px] hover:text-slate-200 transition-colors cursor-pointer text-left"
          title={user?.email ? `Account: ${user.email}` : 'Not signed in'}
        >
          {user?.email ? user.email.split('@')[0] : 'Guest'}
        </button>

        <button
          type="button"
          onClick={() => {
            if (!backendOnline) {
              checkBackendStatus();
              showToast('Checking service connection...', false, 'info');
            } else {
              setIsSettingsOpen(true);
            }
          }}
          className="flex items-center gap-1.5 shrink-0 hover:text-slate-200 transition-colors cursor-pointer"
          title={
            backendOnline
              ? `Open AI Model Settings (v${getInstalledExtensionVersion()})`
              : `Click to retry backend connection (v${getInstalledExtensionVersion()})`
          }
        >
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              backendOnline ? 'bg-emerald-400' : 'bg-amber-400'
            }`}
          />
          <span className="font-medium">
            {backendOnline ? getFooterAIStatus() : 'Offline • Retry'}
          </span>
        </button>
      </footer>}
    </div>
  );
};

export const App: React.FC<AppProps> = ({ isSidePanel = false }) => {
  return (
    <AuthProvider>
      <ThemeProvider>
        <AppContent isSidePanel={isSidePanel} />
      </ThemeProvider>
    </AuthProvider>
  );
};

export default App;
