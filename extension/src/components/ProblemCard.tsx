import React from 'react';
import { FileCode, RefreshCw, ExternalLink, CheckCircle2, AlertCircle } from 'lucide-react';
import { ProblemContext } from '../types/problem';
import { EditorStatus } from '../types/editor';

interface ProblemCardProps {
  problem: ProblemContext | null;
  editorStatus?: EditorStatus | null;
  isSupported: boolean;
  onRefresh?: () => void;
  isLoading?: boolean;
}

export const ProblemCard: React.FC<ProblemCardProps> = ({
  problem,
  editorStatus,
  isSupported,
  onRefresh,
  isLoading,
}) => {
  const handleOpenCodeChef = () => {
    const url = 'https://www.codechef.com/practice';
    if (typeof chrome !== 'undefined' && chrome.tabs?.create) {
      chrome.tabs.create({ url });
    } else {
      window.open(url, '_blank');
    }
  };

  if (!problem || !isSupported) {
    return (
      <div className="fa-card p-3 flex flex-col gap-2 text-xs">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-slate-500/70" />
            <span className="font-semibold text-slate-200 tracking-tight">No Active Problem</span>
          </div>
          {onRefresh && (
            <button
              onClick={onRefresh}
              disabled={isLoading}
              className="fa-icon-btn px-2 py-0.5 text-[10.5px] font-medium flex items-center gap-1 cursor-pointer"
              title="Re-scan active tab"
            >
              <RefreshCw className={`w-3 h-3 ${isLoading ? 'animate-spin' : ''}`} />
              <span>Detect</span>
            </button>
          )}
        </div>
        <p className="text-[11px] text-slate-400 leading-relaxed">
          Open a CodeChef problem or lab page to auto-detect the statement and editor, or paste one manually below.
        </p>
        <button
          onClick={handleOpenCodeChef}
          className="fa-btn-secondary self-start px-2.5 py-1 text-[11px] font-medium flex items-center gap-1.5 cursor-pointer"
        >
          <span>Open CodeChef Practice</span>
          <ExternalLink className="w-3 h-3 text-slate-400" />
        </button>
      </div>
    );
  }

  const platformName = problem.platform
    ? problem.platform.charAt(0).toUpperCase() + problem.platform.slice(1).toLowerCase()
    : 'CodeChef';

  const isGeneric = (title?: string | null) => {
    if (!title) return true;
    const lower = title.trim().toLowerCase();
    return (
      lower.includes('code - oss') ||
      lower.includes('workspace') ||
      lower.includes('terminal') ||
      lower.includes('fileedit') ||
      lower.includes('selectionview') ||
      lower.startsWith('experiment ') ||
      lower.startsWith('practice experiment ') ||
      lower === 'statement' ||
      lower === 'submissions' ||
      lower === 'submission' ||
      lower === 'help' ||
      lower === 'tests' ||
      lower === 'test' ||
      lower === 'overview' ||
      lower === 'instructions' ||
      lower === 'description' ||
      lower === 'practice' ||
      lower === 'problem' ||
      lower === 'codechef problem' ||
      lower.startsWith('statement')
    );
  };

  const rawTitle = problem.problemTitle?.trim();
  const displayTitle: string =
    !isGeneric(rawTitle) && rawTitle ? rawTitle : problem.problemCode || 'Practice Problem';

  const showCodeInSub = !!(
    problem.problemCode && problem.problemCode.toLowerCase() !== displayTitle.toLowerCase()
  );

  const editorLabel = editorStatus?.detected
    ? editorStatus.framework === 'MONACO'
      ? 'Monaco IDE'
      : editorStatus.framework === 'ACE'
      ? 'Ace Editor'
      : editorStatus.framework === 'CODEMIRROR'
      ? 'CodeMirror'
      : 'Editor Ready'
    : null;

  return (
    <div className="fa-card p-2.5 flex flex-col gap-1.5">
      <div className="flex items-start justify-between gap-2 min-w-0">
        <div className="flex items-start gap-2 min-w-0">
          <div
            style={{
              backgroundColor: 'var(--fa-accent-soft)',
              color: 'var(--fa-accent-text)',
            }}
            className="w-6 h-6 rounded-[8px] flex items-center justify-center shrink-0 mt-0.5"
          >
            <FileCode className="w-3.5 h-3.5" />
          </div>
          <div className="min-w-0">
            <h2
              className="text-[12px] font-semibold text-slate-100 tracking-tight line-clamp-1 leading-snug"
              title={displayTitle}
            >
              {displayTitle}
            </h2>
            <div className="flex items-center flex-wrap gap-1.5 mt-0.5 text-[10.5px] text-slate-400">
              {showCodeInSub && (
                <span className="font-mono font-medium text-slate-200">{problem.problemCode}</span>
              )}
              {showCodeInSub && <span className="opacity-40">•</span>}
              <span>{platformName}</span>
              {editorLabel && (
                <>
                  <span className="opacity-40">•</span>
                  <span className="text-slate-300">{editorLabel}</span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Readiness Status Pill */}
        <div
          className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-medium flex items-center gap-1 border ${
            problem.extractionSuccess
              ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
              : 'bg-amber-500/10 text-amber-400 border-amber-500/20'
          }`}
          title={
            problem.extractionSuccess
              ? 'Problem statement automatically extracted'
              : 'Statement not auto-extracted — use Edit Statement to paste manually'
          }
        >
          {problem.extractionSuccess ? (
            <CheckCircle2 className="w-2.5 h-2.5" />
          ) : (
            <AlertCircle className="w-2.5 h-2.5" />
          )}
          <span>{problem.extractionSuccess ? 'Ready' : 'Manual'}</span>
        </div>
      </div>
    </div>
  );
};

export default ProblemCard;
