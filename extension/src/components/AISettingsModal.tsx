import React, { useState, useEffect } from 'react';
import {
  ArrowLeft,
  Check,
  RefreshCw,
  Eye,
  EyeOff,
  ExternalLink,
  Lock,
  LogOut,
  CreditCard,
  Settings2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { AISystemService } from '../services/api';
import { AIStatusResponseDTO } from '../types/ai';
import { StorageService, AIMode, UserSettings, DEFAULT_FREE_MODEL, getDefaultWebPortalUrl } from '../services/storage';
import { PROVIDER_REGISTRY, ProviderRegistryService } from '../services/provider-registry';
import { AIProviderId } from '../types/providers';
import { useTheme, THEME_OPTIONS } from '../context/ThemeContext';

interface AISettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeProvider: string;
  onSelectProvider: (provider: string) => void;
  aiStatus: AIStatusResponseDTO | null;
  onRefreshStatus: () => Promise<void>;
  onOpenFullAccount?: () => void;
}

export const AISettingsModal: React.FC<AISettingsModalProps> = ({
  isOpen,
  onClose,
  activeProvider,
  onSelectProvider,
  aiStatus: _aiStatus,
  onRefreshStatus,
  onOpenFullAccount,
}) => {
  const { theme, setTheme } = useTheme();
  const { user, subscription, logout } = useAuth();
  const userRole = (user?.role || '').toUpperCase();
  const isPrivileged = userRole === 'ADMIN';
  const planId = (subscription?.plan_id || '').toUpperCase();
  const isFreeUser = !isPrivileged && (planId === 'FREE' || !planId);
  const hasByok =
    isPrivileged ||
    planId === 'PLAN_AUTOPILOT_PASS' ||
    (subscription?.entitlements?.includes('byok') ?? false);

  const [activeSettingsTab, setActiveSettingsTab] = useState<'ai' | 'account'>('ai');

  const [aiMode, setAiMode] = useState<AIMode>(isFreeUser ? 'free' : 'managed');
  const [selectedProvider, setSelectedProvider] = useState<AIProviderId>(
    isFreeUser ? 'openrouter' : 'deepseek'
  );
  const [selectedModel, setSelectedModel] = useState<string>(
    isFreeUser ? DEFAULT_FREE_MODEL : 'deepseek-flash'
  );

  const [keyInput, setKeyInput] = useState<string>('');
  const [showKey, setShowKey] = useState<boolean>(false);
  const [byokVault, setByokVault] = useState<Record<string, string>>({});

  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null);

  const [floatingLauncherEnabled, setFloatingLauncherEnabled] = useState<boolean>(true);

  useEffect(() => {
    StorageService.getSettings().then((s: UserSettings) => {
      let mode = s.aiMode || (isFreeUser ? 'free' : 'managed');
      let prov = (s.activeProvider || (isFreeUser ? 'openrouter' : 'deepseek')) as AIProviderId;
      let model = s.selectedModel;

      if (isFreeUser && mode === 'managed') {
        mode = 'free';
        prov = 'openrouter';
      }

      if (mode === 'free') {
        const freeModels = ProviderRegistryService.getFreeModels();
        if (!model || !freeModels.some((m) => m.id === model)) {
          model = ProviderRegistryService.getDefaultModelForProvider('openrouter', 'free');
        }
      } else if (mode === 'byok') {
        if (!model || model.includes(':free')) {
          model = ProviderRegistryService.getDefaultModelForProvider(prov, 'byok');
        }
      } else if (!model) {
        model = ProviderRegistryService.getDefaultModelForProvider(prov, 'managed');
      }

      setAiMode(mode);
      setSelectedProvider(prov);
      setSelectedModel(model);
      setByokVault(s.byokVault || {});
      setFloatingLauncherEnabled(s.floatingLauncherEnabled !== false);
      if (s.byokVault && s.byokVault[prov.toLowerCase()]) {
        setKeyInput(s.byokVault[prov.toLowerCase()]);
      }
    });
  }, [isOpen, activeProvider, isFreeUser]);

  useEffect(() => {
    const existingKey = byokVault[selectedProvider.toLowerCase()] || '';
    setKeyInput(existingKey);
    if (aiMode === 'byok') {
      const byokModels = ProviderRegistryService.getByokModels(selectedProvider);
      if (
        byokModels.length > 0 &&
        (!selectedModel || selectedModel.includes(':free'))
      ) {
        setSelectedModel(byokModels[0].id);
      }
    } else if (aiMode === 'free') {
      const freeModels = ProviderRegistryService.getFreeModels();
      if (!selectedModel || !freeModels.some((m) => m.id === selectedModel)) {
        setSelectedModel(ProviderRegistryService.getDefaultModelForProvider('openrouter', 'free'));
      }
    } else {
      const provConfig = PROVIDER_REGISTRY[selectedProvider];
      if (provConfig && provConfig.models.length > 0) {
        if (!provConfig.models.some((m) => m.id === selectedModel)) {
          setSelectedModel(provConfig.models[0].id);
        }
      }
    }
  }, [selectedProvider, byokVault, aiMode]);

  if (!isOpen) return null;

  const handleSaveMode = async (mode: AIMode) => {
    if (mode === 'managed' && isFreeUser) return;
    if (mode === 'byok' && !hasByok) return;

    setAiMode(mode);
    setTestResult(null);

    if (mode === 'managed') {
      await StorageService.saveSettings({
        aiMode: mode,
        aiModeExplicit: true,
        aiModeOwnerUserId: user?.id,
      });
      await onRefreshStatus();
      return;
    }

    let targetProvider: AIProviderId = selectedProvider;
    let targetModel = selectedModel;

    if (mode === 'free') {
      targetProvider = 'openrouter';
      targetModel = ProviderRegistryService.getDefaultModelForProvider('openrouter', 'free');
    } else if (mode === 'byok') {
      const byokModels = ProviderRegistryService.getByokModels(targetProvider);
      if (
        byokModels.length > 0 &&
        (!targetModel || targetModel.includes(':free') || !byokModels.some((m) => m.id === targetModel))
      ) {
        targetModel = byokModels[0].id;
      }
    }

    setSelectedProvider(targetProvider);
    setSelectedModel(targetModel);

    await StorageService.saveSettings({
      aiMode: mode,
      aiModeExplicit: true,
      aiModeOwnerUserId: user?.id,
      activeProvider: targetProvider,
      selectedModel: targetModel,
    });
    onSelectProvider(targetProvider);
    await onRefreshStatus();
  };

  const handleProviderChange = async (providerId: AIProviderId) => {
    if (!hasByok) return;
    setSelectedProvider(providerId);
    const existingKey = byokVault[providerId.toLowerCase()] || '';
    setKeyInput(existingKey);
    setTestResult(null);

    const byokModels = ProviderRegistryService.getByokModels(providerId);
    let nextModel = selectedModel;
    if (
      byokModels.length > 0 &&
      (!nextModel || nextModel.includes(':free') || !byokModels.some((m) => m.id === nextModel))
    ) {
      nextModel = byokModels[0].id;
      setSelectedModel(nextModel);
    }

    await StorageService.saveSettings({
      activeProvider: providerId,
      selectedModel: nextModel,
      aiMode: 'byok',
      aiModeExplicit: true,
      aiModeOwnerUserId: user?.id,
    });
    onSelectProvider(providerId);
  };

  const handleSelectModel = async (modelId: string, providerId: AIProviderId) => {
    if (aiMode === 'byok' && !hasByok) return;
    if (aiMode === 'managed' && isFreeUser) return;
    setSelectedModel(modelId);
    setSelectedProvider(providerId);

    await StorageService.saveSettings({
      selectedModel: modelId,
      activeProvider: providerId,
      aiMode,
      aiModeExplicit: true,
      aiModeOwnerUserId: user?.id,
    });
    onSelectProvider(providerId);
  };

  const handleSaveByokKey = async () => {
    if (!keyInput.trim()) return;
    await StorageService.saveByokKey(selectedProvider, keyInput.trim());
    setByokVault((prev) => ({ ...prev, [selectedProvider.toLowerCase()]: keyInput.trim() }));
    setTestResult({
      success: true,
      message: `API key saved for ${PROVIDER_REGISTRY[selectedProvider]?.name || selectedProvider}`,
    });
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const trimmedKey = keyInput.trim();
      if (trimmedKey) {
        await StorageService.saveByokKey(selectedProvider, trimmedKey);
        setByokVault((prev) => ({ ...prev, [selectedProvider.toLowerCase()]: trimmedKey }));
      }

      await StorageService.saveSettings({
        activeProvider: selectedProvider,
        selectedModel: selectedModel,
        aiMode,
      });

      const sanitizeMessage = (raw: string | undefined): string => {
        if (!raw) return 'Check key and permissions';
        return raw
          .replace(/https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?/gi, 'FastAC service')
          .replace(/\bport \d+\b/gi, 'service port')
          .replace(/\bbackend\/\.env\b/gi, 'Settings')
          .replace(/Python server/gi, 'backend service');
      };

      const status = await AISystemService.getStatus(selectedProvider, selectedModel);
      const errStr = typeof status.details?.error === 'string' ? status.details.error : undefined;
      setTestResult({
        success: status.available,
        message: status.available
          ? `Connected to ${PROVIDER_REGISTRY[selectedProvider]?.name || selectedProvider} (${selectedModel})`
          : sanitizeMessage(errStr),
      });
      await onRefreshStatus();
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : 'Connection failed';
      const cleanMsg = rawMsg
        .replace(/https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?/gi, 'FastAC service')
        .replace(/\bport \d+\b/gi, 'service port')
        .replace(/\bbackend\/\.env\b/gi, 'Settings')
        .replace(/Python server/gi, 'backend service');
      setTestResult({ success: false, message: cleanMsg });
    } finally {
      setTesting(false);
    }
  };

  const handleToggleFloatingLauncher = async () => {
    const next = !floatingLauncherEnabled;
    setFloatingLauncherEnabled(next);
    await StorageService.saveSettings({ floatingLauncherEnabled: next });
  };

  const handleSaveAndClose = async () => {
    await StorageService.saveSettings({ floatingLauncherEnabled });
    onClose();
  };

  const currentProviderConfig = PROVIDER_REGISTRY[selectedProvider];
  const freeModels = ProviderRegistryService.getFreeModels();
  const byokModels = ProviderRegistryService.getByokModels(selectedProvider);
  const portalUrl = getDefaultWebPortalUrl();

  const planDisplayName = isPrivileged
    ? 'Admin pass'
    : planId === 'PLAN_AUTOPILOT_PASS'
    ? 'AutoPilot pass'
    : planId === 'PLAN_CORE_PASS'
    ? 'Core pass'
    : 'Free tier';

  return (
    <div className="fa-card w-full p-3.5 flex flex-col gap-3 text-xs font-sans animate-fade-in">
      {/* Header */}
      <div className="flex items-center justify-between pb-2 border-b border-slate-800">
        <div className="flex items-center gap-1.5">
          <button
            onClick={onClose}
            className="fa-icon-btn p-1 cursor-pointer"
            title="Back (Esc)"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <span className="font-semibold text-slate-100 text-[13px] tracking-tight">Settings</span>
        </div>
        <button
          onClick={handleSaveAndClose}
          className="fa-btn-secondary text-[11px] font-semibold px-3 py-1 cursor-pointer"
        >
          Done
        </button>
      </div>

      <div role="tablist" aria-label="Settings sections" className="fa-segment-track flex items-center text-[11px]">
        <button
          role="tab"
          aria-selected={activeSettingsTab === 'ai'}
          onClick={() => setActiveSettingsTab('ai')}
          className={`fa-segment-pill flex-1 py-1.5 text-center font-medium cursor-pointer ${
            activeSettingsTab === 'ai'
              ? 'fa-segment-pill-active font-semibold'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Model & Engine
        </button>

        <button
          role="tab"
          aria-selected={activeSettingsTab === 'account'}
          onClick={() => setActiveSettingsTab('account')}
          className={`fa-segment-pill flex-1 py-1.5 text-center font-medium cursor-pointer ${
            activeSettingsTab === 'account'
              ? 'fa-segment-pill-active font-semibold'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Appearance & Account
        </button>
      </div>

      {activeSettingsTab === 'ai' && (
        <div className="flex flex-col gap-2.5">
          <div role="tablist" aria-label="AI execution mode" className="fa-segment-track grid grid-cols-3 gap-1 text-[11px]">
            <button
              role="tab"
              aria-selected={aiMode === 'managed'}
              onClick={() => handleSaveMode('managed')}
              className={`fa-segment-pill py-1.5 px-1 text-center flex flex-col items-center gap-0.5 cursor-pointer ${
                aiMode === 'managed'
                  ? 'fa-segment-pill-active font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <div className="flex items-center gap-1">
                <span>Cloud</span>
                {isFreeUser && <Lock className="w-2.5 h-2.5 text-amber-400" />}
              </div>
              <span className="text-[9.5px] text-slate-400 font-normal">
                {isFreeUser ? 'Pass req.' : 'Managed'}
              </span>
            </button>

            <button
              role="tab"
              aria-selected={aiMode === 'byok'}
              onClick={() => handleSaveMode('byok')}
              className={`fa-segment-pill py-1.5 px-1 text-center flex flex-col items-center gap-0.5 cursor-pointer ${
                aiMode === 'byok'
                  ? 'fa-segment-pill-active font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <div className="flex items-center gap-1">
                <span>BYOK</span>
                {!hasByok && <Lock className="w-2.5 h-2.5 text-amber-400" />}
              </div>
              <span className="text-[9.5px] text-slate-400 font-normal">
                {!hasByok ? 'AutoPilot' : 'Personal key'}
              </span>
            </button>

            <button
              role="tab"
              aria-selected={aiMode === 'free'}
              onClick={() => handleSaveMode('free')}
              className={`fa-segment-pill py-1.5 px-1 text-center flex flex-col items-center gap-0.5 cursor-pointer ${
                aiMode === 'free'
                  ? 'fa-segment-pill-active font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <span>Free</span>
              <span className="text-[9.5px] text-slate-400 font-normal">Zero cost</span>
            </button>
          </div>

          {aiMode === 'managed' && (
            <div className="fa-well p-3 flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-100 text-xs">Included Cloud Models</span>
                <span className="text-[10.5px] text-slate-400">{planDisplayName}</span>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                {!isFreeUser
                  ? 'High-speed coding models included with your pass and tuned for problem solving.'
                  : 'Included cloud models require Core pass (₹21/day) or AutoPilot pass (₹61/week).'}
              </p>

              {isFreeUser && (
                <div className="p-2 rounded-lg bg-amber-500/10 border border-amber-500/25 text-amber-300 text-[11px] flex items-center justify-between">
                  <span>Use zero-cost models in Free</span>
                  <button
                    onClick={() => handleSaveMode('free')}
                    className="font-semibold hover:underline cursor-pointer"
                  >
                    Switch →
                  </button>
                </div>
              )}

              <div className="flex items-center justify-between pt-1.5 border-t border-slate-800 text-[11px]">
                <span className="text-slate-400">Status</span>
                <div className="flex items-center gap-1.5 text-emerald-400 font-medium">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                  <span>Ready</span>
                </div>
              </div>
            </div>
          )}

          {aiMode === 'byok' && (
            <div className="flex flex-col gap-2">
              {!hasByok && (
                <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-300 text-[11px]">
                  Custom API keys (BYOK) require an active AutoPilot pass.
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                {ProviderRegistryService.getAllProviders().map((p) => {
                  const isSelected = selectedProvider === p.id;
                  const hasKey = !!byokVault[p.id.toLowerCase()];
                  return (
                    <button
                      key={p.id}
                      disabled={!hasByok || !p.enabled}
                      onClick={() => handleProviderChange(p.id)}
                      className={`p-2 rounded-xl border text-center transition-all cursor-pointer ${
                        isSelected
                          ? 'border-indigo-500 bg-indigo-500/12 text-slate-100'
                          : 'fa-well text-slate-400 hover:text-slate-200 disabled:opacity-40 disabled:cursor-not-allowed'
                      }`}
                    >
                      <div className="font-semibold text-[11.5px] truncate">{p.name}</div>
                      <div className="text-[10px] mt-0.5">
                        {!p.enabled ? (
                          <span className="opacity-60">Soon</span>
                        ) : hasKey ? (
                          <span className="text-emerald-400 font-medium">Saved</span>
                        ) : (
                          <span>No key</span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>

              {currentProviderConfig && (
                <div className="fa-well p-3 flex flex-col gap-2.5">
                  <div className="flex items-center gap-1.5">
                    <div className="relative flex-1">
                      <input
                        type={showKey ? 'text' : 'password'}
                        disabled={!hasByok}
                        value={keyInput}
                        onChange={(e) => setKeyInput(e.target.value)}
                        placeholder={`Paste ${currentProviderConfig.name} API key...`}
                        className="fa-input w-full px-2.5 py-1.5 font-mono text-[11px] pr-7 disabled:cursor-not-allowed"
                      />
                      <button
                        type="button"
                        disabled={!hasByok}
                        onClick={() => setShowKey(!showKey)}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200 disabled:opacity-40 cursor-pointer"
                      >
                        {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                    <button
                      disabled={!hasByok}
                      onClick={handleSaveByokKey}
                      className="fa-btn-primary px-3 py-1.5 disabled:opacity-40 text-[11.5px] font-semibold shrink-0 cursor-pointer"
                    >
                      Save
                    </button>
                  </div>

                  <div className="flex flex-col gap-1 text-[11px]">
                    <span className="text-slate-400 font-medium">Model</span>
                    <select
                      aria-label="Select AI model"
                      disabled={!hasByok}
                      value={byokModels.some((m) => m.id === selectedModel) ? selectedModel : '__custom__'}
                      onChange={(e) => {
                        if (e.target.value !== '__custom__') {
                          handleSelectModel(e.target.value, selectedProvider);
                        }
                      }}
                      className="fa-input w-full px-2.5 py-1.5 text-xs disabled:cursor-not-allowed cursor-pointer"
                    >
                      {byokModels.map((m) => (
                        <option
                          key={m.id}
                          value={m.id}
                          style={{ backgroundColor: 'var(--fa-surface)', color: 'var(--fa-text)' }}
                        >
                          {m.name}
                        </option>
                      ))}
                      <option
                        value="__custom__"
                        style={{ backgroundColor: 'var(--fa-surface)', color: 'var(--fa-text)' }}
                      >
                        Custom model ID...
                      </option>
                    </select>
                    <input
                      type="text"
                      aria-label="Custom model identifier"
                      disabled={!hasByok}
                      value={selectedModel}
                      onChange={(e) => handleSelectModel(e.target.value.trim(), selectedProvider)}
                      placeholder="e.g. anthropic/claude-sonnet-5.5"
                      className="fa-input w-full px-2.5 py-1 font-mono text-[10.5px] text-slate-300 mt-1 disabled:cursor-not-allowed"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {aiMode === 'free' && (
            <div className="flex flex-col gap-1.5 max-h-56 overflow-y-auto pr-0.5">
              {freeModels.map((m) => {
                const isSelected = selectedModel === m.id;
                return (
                  <button
                    key={m.id}
                    onClick={() => handleSelectModel(m.id, m.provider)}
                    className={`p-2.5 rounded-xl border text-left flex items-start justify-between gap-2 transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-indigo-500/12 border-indigo-500/50 text-slate-100'
                        : 'fa-well text-slate-300 hover:text-slate-100'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-[11.5px] text-slate-100">{m.name}</div>
                      <div className="text-[10.5px] text-slate-400 mt-0.5 leading-snug">
                        {m.description}
                      </div>
                    </div>
                    {isSelected && <Check className="w-3.5 h-3.5 text-indigo-400 shrink-0 mt-0.5" />}
                  </button>
                );
              })}
            </div>
          )}

          {aiMode !== 'managed' && (
            <div className="pt-1 flex items-center justify-between">
              <button
                onClick={handleTestConnection}
                disabled={testing}
                className="fa-btn-secondary px-3 py-1.5 text-[11.5px] font-medium disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`w-3 h-3 ${testing ? 'animate-spin' : ''}`} />
                <span>{testing ? 'Testing...' : 'Test connection'}</span>
              </button>
            </div>
          )}

          {testResult && (
            <div
              className={`p-2.5 rounded-xl text-[11px] font-medium leading-snug border animate-fade-in ${
                testResult.success
                  ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25'
                  : 'bg-rose-500/10 text-rose-300 border-rose-500/25'
              }`}
            >
              {testResult.message}
            </div>
          )}
        </div>
      )}

      {activeSettingsTab === 'account' && (
        <div className="flex flex-col gap-3">
          {/* User Summary */}
          <div className="fa-well p-3 flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="font-semibold text-slate-100 text-xs truncate">
                  {user?.display_name || user?.email?.split('@')[0] || 'Developer'}
                </div>
                <div className="text-[11px] text-slate-400 truncate">
                  {user?.email || 'Not signed in'}
                </div>
              </div>
              <span className="text-[10.5px] px-2 py-0.5 rounded-full fa-card text-slate-200 font-medium shrink-0">
                {planDisplayName}
              </span>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-slate-800 text-[11px] text-slate-400">
              <span>
                Role: <span className="text-slate-200 font-medium">{userRole === 'ADMIN' ? 'Admin' : 'Developer'}</span>
              </span>
              <span>
                Email:{' '}
                <span className={user?.email_verified ? 'text-emerald-400 font-medium' : 'text-amber-400 font-medium'}>
                  {user?.email_verified ? 'Verified' : 'Unverified'}
                </span>
              </span>
            </div>
          </div>

          {/* macOS-Inspired Theme Selector */}
          <div className="fa-well p-3 flex flex-col gap-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-100">Appearance</span>
              <span className="text-[11px] text-slate-400">
                {THEME_OPTIONS.find((t) => t.id === theme)?.name}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2 pt-0.5">
              {THEME_OPTIONS.map((t) => {
                const isSelected = theme === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTheme(t.id)}
                    className={`flex flex-col items-start p-2 rounded-xl border text-left transition-all cursor-pointer ${
                      isSelected
                        ? 'border-indigo-500 bg-indigo-500/12'
                        : 'border-slate-800 bg-slate-900/50 hover:border-slate-700'
                    }`}
                  >
                    <div
                      className="w-full h-8 rounded-lg mb-1.5 flex flex-col overflow-hidden border"
                      style={{
                        backgroundColor: t.previewBg,
                        borderColor: isSelected ? t.previewAccent : 'rgba(128,128,128,0.22)',
                      }}
                    >
                      <div
                        className="h-2.5 w-full flex items-center px-1.5 gap-0.5 border-b"
                        style={{
                          borderColor: t.isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)',
                          backgroundColor: t.isDark ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.03)',
                        }}
                      >
                        <span className="w-1 h-1 rounded-full bg-rose-400/70" />
                        <span className="w-1 h-1 rounded-full bg-amber-400/70" />
                        <span className="w-1 h-1 rounded-full bg-emerald-400/70" />
                      </div>
                      <div className="flex-1 w-full px-1.5 flex items-center justify-between">
                        <div
                          className="w-5 h-1.5 rounded-full opacity-45"
                          style={{ backgroundColor: t.isDark ? '#94a3b8' : '#64748b' }}
                        />
                        <span
                          className="w-2.5 h-2.5 rounded-full"
                          style={{ backgroundColor: t.previewAccent }}
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-between w-full">
                      <span className="text-[11px] font-medium text-slate-200 truncate">
                        {t.name}
                      </span>
                      {isSelected && <Check className="w-3 h-3 text-indigo-400 shrink-0 ml-0.5" />}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="fa-well p-3 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="font-semibold text-slate-100 text-xs">Floating launcher</div>
              <div className="text-[10.5px] text-slate-400 leading-snug mt-0.5">
                Quick-solve pill on CodeChef problem pages
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={floatingLauncherEnabled}
              aria-label="Toggle floating launcher on CodeChef pages"
              onClick={handleToggleFloatingLauncher}
              className={`relative inline-flex h-[22px] w-[38px] shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                floatingLauncherEnabled ? 'bg-emerald-500' : 'bg-slate-700'
              }`}
            >
              <span
                className={`inline-block h-[18px] w-[18px] rounded-full bg-white shadow-sm transition-transform ${
                  floatingLauncherEnabled ? 'translate-x-[18px]' : 'translate-x-[2px]'
                }`}
              />
            </button>
          </div>

          {/* Navigation Links */}
          <div className="flex flex-col gap-1.5">
            <a
              href={`${portalUrl}/dashboard`}
              target="_blank"
              rel="noopener noreferrer"
              className="fa-btn-secondary p-2.5 flex items-center justify-between text-xs cursor-pointer"
            >
              <div className="flex items-center gap-2">
                <CreditCard className="w-3.5 h-3.5 text-slate-400" />
                <span className="font-medium">Web dashboard & billing</span>
              </div>
              <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
            </a>

            {onOpenFullAccount && (
              <button
                onClick={() => {
                  onClose();
                  onOpenFullAccount();
                }}
                className="fa-btn-secondary p-2.5 flex items-center justify-between text-xs cursor-pointer text-left"
              >
                <div className="flex items-center gap-2">
                  <Settings2 className="w-3.5 h-3.5 text-slate-400" />
                  <span className="font-medium">Devices, logs & support</span>
                </div>
                <ArrowLeft className="w-3.5 h-3.5 rotate-180 text-slate-400" />
              </button>
            )}

            <button
              onClick={async () => {
                await logout();
                onClose();
              }}
              className="p-2 rounded-xl text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 border border-slate-800 transition-colors flex items-center justify-center gap-1.5 text-xs font-medium cursor-pointer mt-0.5"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign out</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default AISettingsModal;
