import React from 'react';
import { Code2, RefreshCw, Settings, PanelRightOpen } from 'lucide-react';

interface HeaderProps {
  onRefresh: () => void;
  onOpenSettings?: () => void;
  planName?: string;
  isLoading: boolean;
  isSidePanel?: boolean;
}

export const Header: React.FC<HeaderProps> = ({
  onRefresh,
  onOpenSettings,
  planName = 'Free',
  isLoading,
  isSidePanel = false,
}) => {
  const handleOpenSidePanel = () => {
    if (typeof chrome !== 'undefined' && chrome.sidePanel && chrome.sidePanel.open) {
      chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
        if (tab?.id) {
          chrome.sidePanel.open({ tabId: tab.id });
          window.close();
        }
      });
    }
  };

  const formattedPlan = planName.replace(/PLAN_|_PASS/g, '').toLowerCase();
  const displayPlan = formattedPlan.charAt(0).toUpperCase() + formattedPlan.slice(1);

  return (
    <header className="shrink-0 px-3 py-2 border-b fa-glass-bar flex items-center justify-between gap-2 z-20">
      {/* Brand Squircle + Plan Capsule */}
      <div className="flex items-center gap-2 min-w-0">
        <div
          style={{
            background: 'linear-gradient(145deg, var(--fa-accent) 0%, var(--fa-accent-hover) 100%)',
            boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.28), 0 2px 8px rgba(0,0,0,0.25)',
          }}
          className="w-6 h-6 rounded-[8px] flex items-center justify-center text-white shrink-0"
        >
          <Code2 className="w-3.5 h-3.5" />
        </div>

        <div className="flex items-center gap-1.5 min-w-0">
          <span className="font-semibold text-slate-100 text-[13px] tracking-tight leading-none">
            FastAC
          </span>
          <button
            onClick={onOpenSettings}
            className="text-[10px] font-medium px-1.5 py-0.5 rounded-full border border-slate-800 bg-slate-800/70 text-slate-300 hover:text-slate-100 transition-colors cursor-pointer leading-none shrink-0"
            title="Manage plan & AI settings"
          >
            {displayPlan}
          </button>
        </div>
      </div>

      {/* Frosted Utility Controls */}
      <div className="flex items-center gap-0.5 shrink-0">
        {!isSidePanel && typeof chrome !== 'undefined' && chrome.sidePanel && (
          <button
            onClick={handleOpenSidePanel}
            className="fa-icon-btn p-1.5 cursor-pointer"
            title="Dock in Side Panel"
            aria-label="Dock in Side Panel"
          >
            <PanelRightOpen className="w-3.5 h-3.5" />
          </button>
        )}

        <button
          onClick={onRefresh}
          disabled={isLoading}
          className="fa-icon-btn p-1.5 disabled:opacity-50 cursor-pointer"
          title="Refresh problem & editor status"
          aria-label="Refresh problem & editor status"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin text-indigo-400' : ''}`} />
        </button>

        <button
          onClick={onOpenSettings}
          className="fa-icon-btn p-1.5 cursor-pointer"
          title="Settings (Model & Appearance)"
          aria-label="Settings"
        >
          <Settings className="w-3.5 h-3.5" />
        </button>
      </div>
    </header>
  );
};

export default Header;
