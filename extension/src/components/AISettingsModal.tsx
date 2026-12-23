import React, { useState, useEffect } from 'react';
import { ArrowLeft, ExternalLink, LogOut, CreditCard, RefreshCw } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { AIStatusResponseDTO } from '../types/ai';
import { StorageService, UserSettings, getDefaultWebPortalUrl } from '../services/storage';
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
  aiStatus,
  onRefreshStatus,
  onOpenFullAccount,
}) => {
  const { theme, setTheme } = useTheme();
  const { user, subscription, logout } = useAuth();
  const [floatingLauncherEnabled, setFloatingLauncherEnabled] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    StorageService.getSettings().then((s: UserSettings) => {
      setFloatingLauncherEnabled(s.floatingLauncherEnabled !== false);
    });
  }, [isOpen]);

  if (!isOpen) return null;

  const isAdmin = (user?.role || '').toUpperCase() === 'ADMIN';
  const planId = (subscription?.plan_id || 'FREE').toUpperCase();
  const tierLabel = isAdmin || planId === 'PLAN_AUTOPILOT_PASS'
    ? 'Max'
    : planId === 'PLAN_CORE_PASS'
      ? 'High'
      : 'Standard';
  const portalUrl = getDefaultWebPortalUrl();

  const handleToggleLauncher = async () => {
    const next = !floatingLauncherEnabled;
    setFloatingLauncherEnabled(next);
    await StorageService.saveSettings({ floatingLauncherEnabled: next });
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefreshStatus();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-slate-950 text-slate-100">
      <div className="flex items-center justify-between border-b border-slate-800 px-3 py-2.5">
        <button
          onClick={onClose}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          Back
        </button>
        <span className="text-xs font-semibold text-white">Settings</span>
        <button
          onClick={handleRefresh}
          disabled={refreshing}
          className="p-1 text-slate-400 hover:text-white"
          title="Refresh status"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
        <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-white">Managed AI Engine</span>
            <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
              {tierLabel}
            </span>
          </div>
          <p className="text-[11px] leading-relaxed text-slate-400">
            Routing and failover are managed automatically by FastAC.
            {aiStatus?.available === false ? ' Engine temporarily unavailable.' : ''}
          </p>
          {subscription && (
            <div className="flex items-center justify-between border-t border-slate-800 pt-2 text-[11px] text-slate-300">
              <span>{subscription.plan_name}</span>
              <span className="font-mono">
                {isAdmin ? 'Unlimited' : `${subscription.remaining_quota_today}/${subscription.ai_usage_limit} left`}
                {(subscription.credit_balance ?? 0) > 0
                  ? ` (+${subscription.credit_balance} boost${subscription.plan_id === 'FREE' ? ' paused' : ''})`
                  : ''}
              </span>
            </div>
          )}
        </section>

        <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 space-y-2.5">
          <span className="text-xs font-semibold text-white block">Theme</span>
          <div className="grid grid-cols-3 gap-1.5">
            {THEME_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                onClick={() => setTheme(opt.id)}
                className={`rounded-lg border px-2 py-1.5 text-[11px] font-medium transition ${
                  theme === opt.id
                    ? 'border-indigo-500 bg-indigo-500/20 text-white'
                    : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:text-slate-200'
                }`}
              >
                {opt.name}
              </button>
            ))}
          </div>
        </section>

        <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
          <label className="flex items-center justify-between gap-3 cursor-pointer">
            <div>
              <span className="text-xs font-semibold text-white block">Floating Launcher</span>
              <span className="text-[11px] text-slate-400">Show quick button on CodeChef</span>
            </div>
            <input
              type="checkbox"
              checked={floatingLauncherEnabled}
              onChange={handleToggleLauncher}
              className="h-4 w-4 accent-indigo-500"
            />
          </label>
        </section>

        <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 space-y-2">
          <span className="text-xs font-semibold text-white block">Account</span>
          {user && <p className="truncate text-[11px] text-slate-400">{user.email}</p>}
          <div className="flex flex-col gap-1.5 pt-1">
            {onOpenFullAccount && (
              <button
                onClick={() => {
                  onClose();
                  onOpenFullAccount();
                }}
                className="flex items-center justify-between rounded-lg border border-slate-800 px-2.5 py-2 text-xs text-slate-200 hover:bg-slate-800/70"
              >
                <span className="inline-flex items-center gap-2">
                  <CreditCard className="h-3.5 w-3.5" />
                  Plan & Billing
                </span>
                <ArrowLeft className="h-3.5 w-3.5 rotate-180 text-slate-500" />
              </button>
            )}
            <a
              href={`${portalUrl}/dashboard`}
              target="_blank"
              rel="noreferrer"
              className="flex items-center justify-between rounded-lg border border-slate-800 px-2.5 py-2 text-xs text-slate-200 hover:bg-slate-800/70"
            >
              <span>Open Web Dashboard</span>
              <ExternalLink className="h-3.5 w-3.5 text-slate-500" />
            </a>
            <button
              onClick={async () => {
                await logout();
                onClose();
              }}
              className="flex items-center gap-2 rounded-lg border border-rose-500/20 bg-rose-500/10 px-2.5 py-2 text-xs text-rose-300 hover:bg-rose-500/20"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign out
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};
