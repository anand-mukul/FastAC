import React from 'react';
import { RefreshCw, Settings, PanelRightOpen } from 'lucide-react';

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
  planName,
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

  const formattedPlan = (planName || "").replace(/PLAN_|_PASS/g, '').toLowerCase();
  const displayPlan = formattedPlan.charAt(0).toUpperCase() + formattedPlan.slice(1);

  return (
    <header className="shrink-0 px-3 py-2 border-b fa-glass-bar flex items-center justify-between gap-2 z-20">
      <div className="flex min-w-0 items-center gap-2.5">
        <div className="flex items-center gap-1.5">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 96 96"
            fill="none"
            aria-hidden="true"
            className="w-4 h-4 shrink-0 text-[#70DCCB]"
          >
            <path
              fill="currentColor"
              d="M0 36H17L26 48 50 0H66L34 64H21ZM69 8 96 32 60 64H42L46 56 73 32 62 22Z"
              transform="translate(0 16)"
            />
          </svg>
          <span className="text-base font-semibold tracking-tight">FastAC</span>
        </div>
        {displayPlan && (
          <button onClick={onOpenSettings} className="truncate text-xs text-slate-300 hover:underline" title="Manage plan">
            {displayPlan}
          </button>
        )}
      </div>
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
