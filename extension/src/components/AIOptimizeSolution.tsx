import React, { useState, useEffect } from 'react';
import {
  Zap,
  Copy,
  Check,
  ArrowRight,
  RefreshCw,
  AlertTriangle,
  FileCode,
  Square,
  Sparkles,
  Lock,
  Download,
} from 'lucide-react';
import { ClipboardManager } from '../clipboard/clipboard-manager';
import { ExtensionMessagingService } from '../services/extension-messaging';
import { OptimizationResponseDTO } from '../types/ai';
import { downloadSingleFile } from '../utils/solution-download';
import { useAuth } from '../context/AuthContext';

interface AIOptimizeSolutionProps {
  optimizationResult: OptimizationResponseDTO | null;
  currentCode: string;
  onCodeChange: (code: string) => void;
  onFetchFromEditor: () => Promise<void>;
  onOptimize: () => void;
  onStop?: () => void;
  isLoading: boolean;
  error: string | null;
  language: string;
  targetFilename?: string | null;
  problemName?: string | null;
  onNotify?: (message: string, isError?: boolean) => void;
}

export const AIOptimizeSolution: React.FC<AIOptimizeSolutionProps> = ({
  optimizationResult,
  currentCode,
  onCodeChange,
  onFetchFromEditor,
  onOptimize,
  onStop,
  isLoading,
  error,
  language,
  targetFilename = null,
  problemName = null,
  onNotify,
}) => {
  const { user, subscription } = useAuth();
  const userRole = (user?.role || '').toUpperCase();
  const isPrivileged = userRole === 'ADMIN';
  const planId = (subscription?.plan_id || '').toUpperCase();
  const hasOneClick =
    isPrivileged ||
    planId === 'PLAN_CORE_PASS' ||
    planId === 'PLAN_AUTOPILOT_PASS' ||
    (subscription?.entitlements?.includes('one_click_insert') ?? false);

  const [copied, setCopied] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const [applying, setApplying] = useState(false);
  const [applied, setApplied] = useState(false);
  const [fetchingEditor, setFetchingEditor] = useState(false);
  const [activeView, setActiveView] = useState<'comparison' | 'optimized'>('optimized');
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    if (!isLoading) {
      setElapsedMs(0);
      return;
    }
    const start = Date.now();
    setElapsedMs(0);
    const id = setInterval(() => {
      setElapsedMs(Date.now() - start);
    }, 100);
    return () => clearInterval(id);
  }, [isLoading]);

  const handleCopyOptimized = async () => {
    if (!optimizationResult?.improved_code) return;
    const res = await ClipboardManager.copyCode(optimizationResult.improved_code);
    if (res.success) {
      setCopied(true);
      onNotify?.('Optimized code copied to clipboard');
      setTimeout(() => setCopied(false), 2200);
    } else {
      onNotify?.(res.error || 'Could not copy code', true);
    }
  };

  const handleDownloadOptimized = () => {
    if (!optimizationResult?.improved_code) return;
    try {
      const res = downloadSingleFile({
        code: optimizationResult.improved_code,
        language: optimizationResult.language || language,
        targetFilename,
        problemName: problemName || 'optimized-solution',
      });
      setDownloaded(true);
      onNotify?.(`Downloaded ${res.filename}`);
      setTimeout(() => setDownloaded(false), 2200);
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Download failed', true);
    }
  };

  const handleApplyToEditor = async () => {
    if (!optimizationResult?.improved_code) return;
    if (!hasOneClick) {
      await handleCopyOptimized();
      onNotify?.('1-click apply requires Core or AutoPilot pass — copied to clipboard instead');
      return;
    }

    setApplying(true);
    try {
      const res = await ExtensionMessagingService.insertCode({
        code: optimizationResult.improved_code,
        mode: 'replace',
      });
      if (res?.success && res.data?.success !== false) {
        setApplied(true);
        onNotify?.('Applied optimized code to editor');
        setTimeout(() => setApplied(false), 2500);
      } else {
        await handleCopyOptimized();
      }
    } catch {
      await handleCopyOptimized();
    } finally {
      setApplying(false);
    }
  };

  const handleFetchClick = async () => {
    setFetchingEditor(true);
    try {
      await onFetchFromEditor();
    } finally {
      setFetchingEditor(false);
    }
  };

  return (
    <div className="fa-card flex flex-col gap-3 p-3 text-xs">
      {/* Header */}
      <div className="flex items-center justify-between pb-2 border-b border-slate-800">
        <div className="flex items-center gap-1.5 font-semibold text-slate-100">
          <Zap className="w-3.5 h-3.5 text-indigo-400" />
          <span>Code Optimizer</span>
        </div>
        <button
          onClick={handleFetchClick}
          disabled={fetchingEditor}
          className="fa-btn-secondary flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-1 cursor-pointer disabled:opacity-50"
          title="Pull current code from active editor"
        >
          <FileCode className={`w-3 h-3 text-indigo-400 ${fetchingEditor ? 'animate-pulse' : ''}`} />
          <span>{fetchingEditor ? 'Reading...' : 'Fetch from editor'}</span>
        </button>
      </div>

      {/* Input Code Area */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between text-[11px] text-slate-400">
          <span>Input code ({language})</span>
          <span className="text-[10px] font-mono tabular-nums">
            {currentCode ? `${currentCode.split('\n').length} lines • ` : ''}
            {currentCode.length.toLocaleString()} chars
          </span>
        </div>
        <textarea
          value={currentCode}
          onChange={(e) => onCodeChange(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && currentCode.trim() && !isLoading) {
              e.preventDefault();
              onOptimize();
            }
          }}
          spellCheck={false}
          placeholder={`// Paste ${language} code here or click "Fetch from editor" (⌘/Ctrl+Enter to optimize)`}
          className="fa-input w-full h-28 p-2.5 font-mono text-[11px] leading-relaxed resize-y"
        />

        {isLoading ? (
          <div className="fa-well p-3 flex flex-col gap-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-[11.5px] font-medium text-slate-200">
                <span className="w-2 h-2 rounded-full bg-indigo-400 animate-pulse" />
                <span>Profiling bottlenecks & refactoring...</span>
              </div>
              <span className="text-[10.5px] font-mono text-slate-400 tabular-nums">
                {(elapsedMs / 1000).toFixed(1)}s
              </span>
            </div>
            <div className="h-2 w-4/5 rounded-full fa-shimmer" />
            <div className="h-2 w-2/3 rounded-full fa-shimmer" />
            {onStop && (
              <button
                onClick={onStop}
                className="self-start py-1 px-2.5 rounded-lg text-[11px] font-medium text-rose-300 bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Square className="w-2.5 h-2.5 fill-current" />
                <span>Stop</span>
              </button>
            )}
          </div>
        ) : (
          <button
            onClick={onOptimize}
            disabled={!currentCode.trim()}
            className="fa-btn-primary w-full flex items-center justify-center gap-2 py-2 px-3 text-xs font-semibold disabled:opacity-45 cursor-pointer"
          >
            <Zap className="w-3.5 h-3.5" />
            <span>Optimize code</span>
          </button>
        )}
      </div>

      {/* Actionable Error Notice */}
      {error && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-300 flex flex-col gap-2 text-[11px]">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
            <span className="font-medium text-slate-100 leading-snug">{error}</span>
          </div>
          {error.toLowerCase().includes('empty response') && (
            <p className="text-[10.5px] text-slate-300 pl-6 leading-relaxed">
              Upstream model returned blank output. Retry to invoke FastAC multi-model fallback.
            </p>
          )}
          {error.toLowerCase().includes('quota') && (
            <p className="text-[10.5px] text-slate-300 pl-6 leading-relaxed">
              Daily quota limit reached. Switch to Free Models or add a personal key (BYOK) in Settings.
            </p>
          )}
          <div className="flex items-center justify-end pt-1">
            <button
              onClick={onOptimize}
              className="fa-btn-secondary px-2.5 py-1 text-[10.5px] font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Retry with Fallback</span>
            </button>
          </div>
        </div>
      )}

      {/* Optimization Result */}
      {optimizationResult && !isLoading && (
        <div className="flex flex-col gap-2.5 pt-2.5 border-t border-slate-800 animate-fade-in">
          {/* Telemetry Bar */}
          <div className="flex items-center justify-between px-2.5 py-1.5 fa-well text-[10.5px] text-slate-400">
            <span className="flex items-center gap-1.5 min-w-0">
              <Sparkles className="w-3 h-3 text-indigo-400 shrink-0" />
              <span className="truncate font-mono text-slate-200">
                {(optimizationResult as any)._meta?.model || (optimizationResult as any)._meta?.provider || 'AI Engine'}
              </span>
            </span>
            <div className="flex items-center gap-2 shrink-0 tabular-nums">
              {(optimizationResult as any)._meta?.fallbackUsed && (
                <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/25 font-medium text-[9.5px]">
                  Auto-healed
                </span>
              )}
              {(optimizationResult as any)._meta?.latencyMs && (
                <span className="font-mono text-slate-400">
                  {((optimizationResult as any)._meta.latencyMs / 1000).toFixed(1)}s
                </span>
              )}
            </div>
          </div>

          {/* Complexity Delta */}
          <div className="grid grid-cols-2 gap-2">
            <div className="p-2 fa-well flex flex-col gap-0.5 font-mono text-[10.5px]">
              <span className="text-[9.5px] text-slate-400 font-sans uppercase tracking-wider">Time</span>
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-amber-400 line-through opacity-80">
                  {optimizationResult.original_complexity.time.notation}
                </span>
                <ArrowRight className="w-3 h-3 text-slate-500" />
                <span className="text-emerald-400 font-semibold">
                  {optimizationResult.optimized_complexity.time.notation}
                </span>
              </div>
            </div>

            <div className="p-2 fa-well flex flex-col gap-0.5 font-mono text-[10.5px]">
              <span className="text-[9.5px] text-slate-400 font-sans uppercase tracking-wider">Space</span>
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-amber-400 opacity-80">
                  {optimizationResult.original_complexity.space.notation}
                </span>
                <ArrowRight className="w-3 h-3 text-slate-500" />
                <span className="text-cyan-400 font-semibold">
                  {optimizationResult.optimized_complexity.space.notation}
                </span>
              </div>
            </div>
          </div>

          {/* Explanation */}
          <div className="p-2.5 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-[11px] text-slate-200 leading-relaxed">
            <span className="font-semibold text-slate-100">Changes: </span>
            {optimizationResult.explanation_of_changes}
          </div>

          {/* Bottlenecks Eliminated */}
          {optimizationResult.bottlenecks_eliminated &&
            optimizationResult.bottlenecks_eliminated.length > 0 && (
              <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-[11px] text-slate-200">
                <span className="font-semibold text-emerald-400">Improvements</span>
                <ul className="list-disc list-inside mt-1 space-y-0.5 text-slate-300">
                  {optimizationResult.bottlenecks_eliminated.map((b, i) => (
                    <li key={i}>{b}</li>
                  ))}
                </ul>
              </div>
            )}

          {optimizationResult.tradeoffs && optimizationResult.tradeoffs.length > 0 && (
            <div className="p-2 fa-well text-[10.5px] text-slate-400">
              <span className="font-semibold text-slate-300">Trade-offs: </span>
              {optimizationResult.tradeoffs.join(' • ')}
            </div>
          )}

          {/* View Switcher & Copy */}
          <div className="flex items-center justify-between gap-2">
            <div role="tablist" aria-label="Code view mode" className="fa-segment-track flex items-center text-[10.5px]">
              <button
                role="tab"
                aria-selected={activeView === 'optimized'}
                onClick={() => setActiveView('optimized')}
                className={`fa-segment-pill px-2.5 py-1 cursor-pointer ${
                  activeView === 'optimized'
                    ? 'fa-segment-pill-active font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Optimized
              </button>
              <button
                role="tab"
                aria-selected={activeView === 'comparison'}
                onClick={() => setActiveView('comparison')}
                className={`fa-segment-pill px-2.5 py-1 cursor-pointer ${
                  activeView === 'comparison'
                    ? 'fa-segment-pill-active font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Compare
              </button>
            </div>

            <div className="flex items-center gap-1">
              <button
                onClick={handleCopyOptimized}
                className="fa-btn-secondary flex items-center gap-1 text-[10.5px] font-medium px-2 py-1 cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-400" />
                    <span className="text-emerald-400 font-semibold">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3 text-indigo-400" />
                    <span>Copy</span>
                  </>
                )}
              </button>

              <button
                onClick={handleDownloadOptimized}
                className="fa-btn-secondary flex items-center gap-1 text-[10.5px] font-medium px-2 py-1 cursor-pointer"
                title="Download optimized code file"
              >
                {downloaded ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-400" />
                    <span className="text-emerald-400 font-semibold">Saved</span>
                  </>
                ) : (
                  <>
                    <Download className="w-3 h-3 text-indigo-400" />
                    <span>Download</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Code Viewer */}
          {activeView === 'comparison' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[10.5px] font-mono">
              <div className="flex flex-col gap-1">
                <span className="text-slate-400 font-sans text-[10.5px]">Original</span>
                <div className="p-2.5 fa-well max-h-48 overflow-auto whitespace-pre text-slate-400 select-text">
                  {currentCode}
                </div>
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-emerald-400 font-sans text-[10.5px]">Optimized</span>
                <div className="p-2.5 rounded-[10px] bg-slate-950/60 border border-emerald-500/30 max-h-48 overflow-auto whitespace-pre text-emerald-300 select-text">
                  {optimizationResult.improved_code}
                </div>
              </div>
            </div>
          ) : (
            <div className="p-3 fa-well font-mono text-[11px] text-slate-200 max-h-56 overflow-auto whitespace-pre select-text">
              {optimizationResult.improved_code}
            </div>
          )}

          {/* 1-Click Apply Optimized Code */}
          <button
            onClick={handleApplyToEditor}
            disabled={applying}
            className={`w-full py-2 px-3 rounded-[11px] font-semibold text-xs flex items-center justify-center gap-1.5 transition-all active:scale-[0.985] cursor-pointer ${
              hasOneClick
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm'
                : 'bg-amber-500/12 hover:bg-amber-500/20 text-amber-300 border border-amber-500/25'
            }`}
          >
            {applying ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                <span>Applying to editor...</span>
              </>
            ) : applied ? (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>Applied to editor</span>
              </>
            ) : hasOneClick ? (
              <>
                <Zap className="w-3.5 h-3.5 fill-current" />
                <span>Apply Optimized Code to Editor</span>
              </>
            ) : (
              <>
                <Lock className="w-3.5 h-3.5" />
                <span>Copy Optimized Code (1-Click on Core/AutoPilot)</span>
              </>
            )}
          </button>
        </div>
      )}
    </div>
  );
};

export default AIOptimizeSolution;
