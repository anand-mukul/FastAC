import React, { useState, useEffect } from 'react';
import {
  Copy,
  Check,
  FileCode2,
  AlertTriangle,
  RefreshCw,
  Zap,
  Lock,
  Square,
  WrapText,
  Clock,
  Layers,
  Undo2,
  ChevronDown,
  Settings,
  Download,
  Pencil,
  Eye,
  Maximize2,
  Minimize2,
  Trash2,
} from 'lucide-react';
import { ClipboardManager } from '../clipboard/clipboard-manager';
import { ExtensionMessagingService } from '../services/extension-messaging';
import { ComplexityAnalysisDTO } from '../types/ai';
import { getLanguageDisplayName, inferTargetFilename } from '../utils/language';
import {
  DownloadFileEntry,
  downloadSolution,
  resolveSingleFilename,
} from '../utils/solution-download';
import { useAuth } from '../context/AuthContext';

interface SolutionPreviewProps {
  code?: string;
  language: string;
  targetFilename?: string | null;
  problemName?: string | null;
  multiFileEntries?: DownloadFileEntry[];
  isMultiFileProblem?: boolean;
  algorithm?: string;
  complexity?: ComplexityAnalysisDTO;
  edgeCases?: string[];
  warnings?: string[];
  latencyMs?: number;
  fallbackUsed?: boolean;
  isLoading?: boolean;
  loadingPhase?: string;
  error?: string | null;
  emptyMessage?: string;
  onCodeChange?: (nextCode: string) => void;
  onClear?: () => void;
  onRetry?: () => void;
  onStop?: () => void;
  onOpenSettings?: () => void;
  onNotify?: (message: string, isError?: boolean) => void;
}

export const SolutionPreview: React.FC<SolutionPreviewProps> = ({
  code,
  language,
  targetFilename = null,
  problemName = null,
  multiFileEntries,
  isMultiFileProblem: _isMultiFileProblem = false,
  algorithm,
  complexity,
  edgeCases,
  warnings,
  latencyMs,
  fallbackUsed,
  isLoading = false,
  loadingPhase = 'Synthesizing optimal solution',
  error = null,
  emptyMessage = 'Click "Generate solution" above to write optimal code.',
  onCodeChange,
  onClear,
  onRetry,
  onStop,
  onOpenSettings,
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
  const [copyFeedback, setCopyFeedback] = useState<{ text: string; isInfo?: boolean } | null>(null);
  const [inserting, setInserting] = useState(false);
  const [insertSuccess, setInsertSuccess] = useState(false);
  const [wrapLines, setWrapLines] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [downloadedLabel, setDownloadedLabel] = useState<string | null>(null);
  const [showEdgeCases, setShowEdgeCases] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    setIsEditing(false);
  }, [problemName, targetFilename, isLoading]);

  // Live tabular elapsed timer while generating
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

  const handleCopy = async () => {
    if (!code) return;
    const res = await ClipboardManager.copyCode(code);
    if (res.success) {
      setCopied(true);
      setCopyFeedback({ text: 'Copied to clipboard — ready to paste (Ctrl+V).' });
      onNotify?.('Copied code to clipboard');
      setTimeout(() => {
        setCopied(false);
        setCopyFeedback(null);
      }, 2400);
    } else {
      setCopyFeedback({ text: `Copy failed: ${res.error || 'Permission denied'}`, isInfo: true });
      setTimeout(() => setCopyFeedback(null), 3200);
    }
  };

  const explicitBaseName =
    targetFilename && targetFilename.trim().toLowerCase() !== 'main'
      ? targetFilename.trim().split(/[\\/]/).pop() || null
      : null;
  const inferredFile = inferTargetFilename(code || '', language);
  const isMultiFile = Boolean(multiFileEntries && multiFileEntries.length >= 2);
  const resolvedSingleFilename = code
    ? resolveSingleFilename({
        code,
        language,
        targetFilename: explicitBaseName,
        problemName,
      })
    : null;
  const targetFile = explicitBaseName || inferredFile || resolvedSingleFilename;
  const displayLangLabel = getLanguageDisplayName(language);

  const handleDownload = () => {
    if (!code && (!multiFileEntries || multiFileEntries.length === 0)) return;
    try {
      const filesForArchive =
        multiFileEntries && multiFileEntries.length > 0 ? multiFileEntries : undefined;

      const result = downloadSolution({
        code,
        files: filesForArchive,
        language,
        targetFilename: explicitBaseName,
        problemName,
        forceZip: isMultiFile,
      });

      const msg =
        result.mode === 'zip'
          ? `Downloaded ${result.filename} (${result.fileCount} files)`
          : `Downloaded ${result.filename}`;
      setDownloadedLabel(result.mode === 'zip' ? 'ZIP saved' : 'Saved');
      setCopyFeedback({ text: msg });
      onNotify?.(msg);
      setTimeout(() => {
        setDownloadedLabel(null);
        setCopyFeedback((prev) => (prev?.text === msg ? null : prev));
      }, 2500);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Download failed';
      setCopyFeedback({ text: errMsg, isInfo: true });
      onNotify?.(errMsg, true);
      setTimeout(() => setCopyFeedback(null), 3200);
    }
  };

  const handleReplaceInEditor = async () => {
    if (!code) return;
    if (!hasOneClick) {
      setCopyFeedback({
        text: '1-click editor replace requires Core Pass (₹21/day) or AutoPilot Pass. Copying code instead.',
        isInfo: true,
      });
      await ClipboardManager.copyCode(code);
      setTimeout(() => setCopyFeedback(null), 4000);
      return;
    }

    setInserting(true);
    try {
      let resolvedTarget: string | undefined;
      try {
        const activeRes = await ExtensionMessagingService.getEditorCode();
        if (activeRes?.success && activeRes.data?.activeTab) {
          resolvedTarget = activeRes.data.activeTab;
        }
      } catch {}

      const res = await ExtensionMessagingService.insertCode({
        code,
        mode: 'replace',
        targetFile: resolvedTarget || undefined,
      });
      if (res && res.success && res.data?.success !== false) {
        setInsertSuccess(true);
        onNotify?.(`Replaced code in ${resolvedTarget || targetFile || 'editor'}`);
        setTimeout(() => setInsertSuccess(false), 3000);
      } else {
        await handleCopy();
      }
    } catch {
      await handleCopy();
    } finally {
      setInserting(false);
    }
  };

  const handleUndoInEditor = async () => {
    const res = await ExtensionMessagingService.undoEditor();
    if (res.success && res.data?.success) {
      onNotify?.('Undid last editor change');
    } else {
      onNotify?.('Nothing to undo in editor', true);
    }
  };

  if (!code && !isLoading && !error) {
    return (
      <p className="px-2 py-2.5 text-center text-[11px] text-slate-400 leading-relaxed">
        {emptyMessage}
      </p>
    );
  }

  const isQuotaError = Boolean(error && error.toLowerCase().includes('quota'));

  return (
    <div className="fa-card flex flex-col gap-2.5 p-3 animate-fade-in font-sans">
      {/* Header Bar — full-width filename + clean language badge */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <FileCode2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span
            className="text-[12px] font-semibold text-slate-100 truncate font-mono"
            title={targetFile || `${displayLangLabel} Solution`}
          >
            {targetFile || `${displayLangLabel} Solution`}
          </span>
        </div>

        <span className="text-[10px] font-medium px-2 py-0.5 rounded-md bg-slate-800/80 text-slate-300 border border-slate-700/70 shrink-0">
          {displayLangLabel}
        </span>
      </div>

      {/* Algorithm & Complexity Pills */}
      {(algorithm || complexity) && !isLoading && !error && (
        <div className="flex flex-col gap-1.5 pt-2 border-t border-slate-800">
          {algorithm && (
            <div className="text-[11px] text-slate-300 flex items-baseline gap-1.5">
              <span className="text-slate-400 text-[10px] font-medium uppercase tracking-wider shrink-0">
                Approach
              </span>
              <span className="font-semibold text-slate-100 leading-snug">{algorithm}</span>
            </div>
          )}
          {(complexity?.time || complexity?.space) && (
            <div className="flex items-center gap-1.5 flex-wrap">
              {complexity?.time && (
                <span className="px-2 py-0.5 rounded-md fa-well font-mono text-[10px] text-indigo-300 font-medium flex items-center gap-1 tabular-nums">
                  <Clock className="w-2.5 h-2.5 text-indigo-400" />
                  <span>Time {complexity.time.notation}</span>
                </span>
              )}
              {complexity?.space && (
                <span className="px-2 py-0.5 rounded-md fa-well font-mono text-[10px] text-emerald-300 font-medium flex items-center gap-1 tabular-nums">
                  <Layers className="w-2.5 h-2.5 text-emerald-400" />
                  <span>Space {complexity.space.notation}</span>
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {/* Code / Shimmer Loading / Actionable Error */}
      {isLoading ? (
        <div className="fa-well p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-2 h-2 rounded-full bg-indigo-400 animate-pulse shrink-0" />
              <span className="text-[11.5px] text-slate-200 font-medium truncate">
                {loadingPhase}...
              </span>
            </div>
            <span className="text-[10.5px] font-mono text-slate-400 tabular-nums shrink-0">
              {(elapsedMs / 1000).toFixed(1)}s
            </span>
          </div>

          {/* Code Skeleton Shimmer */}
          <div className="flex flex-col gap-1.5 py-1">
            <div className="h-2.5 w-2/3 rounded-full fa-shimmer" />
            <div className="h-2.5 w-5/6 rounded-full fa-shimmer" />
            <div className="h-2.5 w-3/4 rounded-full fa-shimmer" />
            <div className="h-2.5 w-4/6 rounded-full fa-shimmer" />
          </div>

          {onStop && (
            <button
              onClick={onStop}
              className="self-start text-[11px] font-medium px-3 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <Square className="w-2.5 h-2.5 fill-current" />
              <span>Stop generation</span>
            </button>
          )}
        </div>
      ) : error ? (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 flex flex-col gap-2.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-rose-300">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>Generation Interrupted</span>
          </div>
          <p className="text-[11px] leading-relaxed text-slate-200">{error}</p>
          <div className="flex items-center gap-2 flex-wrap">
            {onRetry && (
              <button
                onClick={onRetry}
                className="fa-btn-secondary text-[11px] font-semibold px-3 py-1 flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Retry</span>
              </button>
            )}
            {isQuotaError && onOpenSettings && (
              <button
                onClick={onOpenSettings}
                className="fa-btn-secondary text-[11px] font-medium px-2.5 py-1 flex items-center gap-1.5 cursor-pointer text-indigo-300"
              >
                <Settings className="w-3 h-3" />
                <span>Settings</span>
              </button>
            )}
          </div>
        </div>
      ) : code ? (
        <div className="flex flex-col gap-2">
          <div className="fa-well overflow-hidden border border-slate-800/90">
            {/* Attached Code Action & View Toolbar */}
            <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-slate-900/80 border-b border-slate-800/80">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleCopy}
                  className="fa-btn-secondary flex items-center gap-1 text-[10.5px] font-medium px-2 py-1 cursor-pointer"
                  title="Copy code to clipboard"
                >
                  {copied ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-400" />
                      <span className="text-emerald-400 font-semibold">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3 text-slate-400" />
                      <span>Copy</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleDownload}
                  className="fa-btn-secondary flex items-center gap-1 text-[10.5px] font-medium px-2 py-1 cursor-pointer"
                  title={
                    isMultiFile
                      ? 'Download multi-file solution (.zip)'
                      : `Download ${resolvedSingleFilename || 'solution file'}`
                  }
                >
                  {downloadedLabel ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-400" />
                      <span className="text-emerald-400 font-semibold">{downloadedLabel}</span>
                    </>
                  ) : (
                    <>
                      <Download className="w-3 h-3 text-indigo-400" />
                      <span>{isMultiFile ? 'Download ZIP' : 'Download'}</span>
                    </>
                  )}
                </button>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setWrapLines(!wrapLines)}
                  className={`p-1 rounded-md text-[10.5px] transition-colors cursor-pointer border ${
                    wrapLines
                      ? 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30'
                      : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-800/70'
                  }`}
                  title={wrapLines ? 'Disable line wrap' : 'Wrap long lines'}
                  aria-label={wrapLines ? 'Disable line wrap' : 'Wrap long lines'}
                >
                  <WrapText className="w-3.5 h-3.5" />
                </button>

                {onCodeChange && (
                  <button
                    type="button"
                    onClick={() => setIsEditing((v) => !v)}
                    className={`p-1 rounded-md text-[10.5px] transition-colors cursor-pointer border ${
                      isEditing
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                        : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-800/70'
                    }`}
                    title={isEditing ? 'Done editing preview' : 'Edit solution preview'}
                    aria-label={isEditing ? 'Done editing preview' : 'Edit solution preview'}
                  >
                    {isEditing ? <Eye className="w-3.5 h-3.5" /> : <Pencil className="w-3.5 h-3.5" />}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setIsExpanded((v) => !v)}
                  className={`p-1 rounded-md text-[10.5px] transition-colors cursor-pointer border ${
                    isExpanded
                      ? 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30'
                      : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-800/70'
                  }`}
                  title={isExpanded ? 'Collapse code view' : 'Expand code view'}
                  aria-label={isExpanded ? 'Collapse code view' : 'Expand code view'}
                >
                  {isExpanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                </button>

                {onClear && (
                  <button
                    type="button"
                    onClick={onClear}
                    className="p-1 rounded-md text-[10.5px] transition-colors cursor-pointer border border-transparent text-slate-400 hover:text-rose-400 hover:bg-rose-500/10"
                    title="Clear saved solution preview"
                    aria-label="Clear saved solution preview"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {isEditing && onCodeChange ? (
              <textarea
                value={code}
                onChange={(e) => onCodeChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setIsEditing(false);
                    return;
                  }
                  if (e.key === 'Tab') {
                    e.preventDefault();
                    const el = e.currentTarget;
                    const start = el.selectionStart;
                    const end = el.selectionEnd;
                    const nextVal = `${el.value.slice(0, start)}  ${el.value.slice(end)}`;
                    onCodeChange(nextVal);
                    requestAnimationFrame(() => {
                      el.selectionStart = el.selectionEnd = start + 2;
                    });
                  }
                }}
                spellCheck={false}
                style={{ tabSize: 2 }}
                aria-label="Editable solution preview"
                className={`w-full bg-slate-950/90 p-2.5 font-mono text-[11px] leading-[1.55] text-slate-100 focus:outline-none resize-y ${
                  isExpanded ? 'min-h-[260px] h-[360px]' : 'min-h-[160px] h-[220px]'
                }`}
              />
            ) : (
              <pre
                style={{ tabSize: 2 }}
                className={`m-0 px-2.5 py-2.5 font-mono text-[11px] leading-[1.55] text-slate-200 overflow-y-auto overflow-x-auto select-text selection:bg-indigo-600 selection:text-white ${
                  isExpanded ? 'max-h-[420px]' : 'max-h-56'
                } ${wrapLines ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'}`}
              >
                <code>{code}</code>
              </pre>
            )}
          </div>

          {hasOneClick ? (
            <button
              onClick={handleReplaceInEditor}
              disabled={inserting}
              className={`w-full py-2 px-3 rounded-[11px] font-semibold text-xs flex items-center justify-center gap-1.5 transition-all active:scale-[0.985] cursor-pointer text-white ${
                insertSuccess
                  ? 'bg-emerald-600 shadow-sm'
                  : 'bg-emerald-600 hover:bg-emerald-500 shadow-sm'
              }`}
              title={`Replace code in ${targetFile || 'Editor'} (Preserves Ctrl+Z undo)`}
            >
              {inserting ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>Replacing in {targetFile || 'Editor'}...</span>
                </>
              ) : insertSuccess ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>Replaced in {targetFile || 'Editor'}</span>
                </>
              ) : (
                <>
                  <Zap className="w-3.5 h-3.5 fill-current" />
                  <span>Replace in {targetFile || 'Editor'}</span>
                </>
              )}
            </button>
          ) : (
            <button
              onClick={handleReplaceInEditor}
              className="w-full py-2 px-3 rounded-[11px] font-semibold text-xs flex items-center justify-center gap-1.5 bg-amber-500/12 hover:bg-amber-500/20 text-amber-300 border border-amber-500/25 transition-colors cursor-pointer"
              title="1-Click direct insertion is included with Core Pass or AutoPilot Pass."
            >
              <Lock className="w-3.5 h-3.5 text-amber-400" />
              <span>1-Click Replace (Core / AutoPilot Pass)</span>
            </button>
          )}

          {/* Footer Info Row with instant Undo button & subtle telemetry */}
          <div className="flex items-center justify-between gap-2 px-0.5 text-[10.5px] text-slate-400">
            <button
              type="button"
              onClick={handleUndoInEditor}
              className="flex items-center gap-1 hover:text-slate-200 transition-colors cursor-pointer"
              title="Undo last editor insertion (Ctrl+Z)"
            >
              <Undo2 className="w-3 h-3 text-emerald-400" />
              <span>Undo preserved</span>
            </button>
            <div className="flex items-center gap-1.5 font-mono tabular-nums">
              {fallbackUsed && (
                <span className="font-sans text-[9.5px] px-1.5 py-0.5 rounded bg-emerald-500/12 text-emerald-400">
                  Fallback
                </span>
              )}
              {typeof latencyMs === 'number' && latencyMs > 0 && (
                <span>{(latencyMs / 1000).toFixed(1)}s •</span>
              )}
              <span>
                {code.split('\n').length}L • {code.length.toLocaleString()}c
              </span>
            </div>
          </div>
        </div>
      ) : null}

      {copyFeedback && (
        <div
          className={`text-[11px] px-2.5 py-1.5 rounded-lg border animate-fade-in ${
            copyFeedback.isInfo
              ? 'text-amber-300 bg-amber-500/10 border-amber-500/25'
              : 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20'
          }`}
        >
          {copyFeedback.text}
        </div>
      )}

      {/* Collapsible Edge Cases */}
      {edgeCases && edgeCases.length > 0 && !isLoading && !error && (
        <div className="pt-2 border-t border-slate-800 text-[11px]">
          <button
            type="button"
            aria-expanded={showEdgeCases}
            onClick={() => setShowEdgeCases((v) => !v)}
            className="w-full flex items-center justify-between text-slate-300 hover:text-slate-100 font-medium cursor-pointer"
          >
            <span>Edge Cases Covered ({edgeCases.length})</span>
            <ChevronDown
              className={`w-3.5 h-3.5 text-slate-400 transition-transform ${
                showEdgeCases ? 'rotate-180' : ''
              }`}
            />
          </button>
          {showEdgeCases && (
            <ul className="list-disc list-inside mt-1.5 space-y-1 text-slate-400 animate-fade-in">
              {edgeCases.map((ec, idx) => (
                <li key={idx} className="leading-snug">
                  {ec}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {warnings && warnings.length > 0 && !isLoading && !error && (
        <div className="p-2 rounded-lg bg-amber-500/10 border border-amber-500/20 text-[11px] text-amber-300 space-y-1">
          {warnings.map((w, idx) => {
            const urlMatch = w.match(/https:\/\/[^\s)]+/);
            if (!urlMatch || urlMatch.index === undefined) {
              return (
                <p key={idx}>
                  {idx === 0 && <span className="font-semibold">Note: </span>}
                  {w}
                </p>
              );
            }
            const cleanUrl = urlMatch[0].replace(/[.,;:!?]+$/, '');
            const before = w.slice(0, urlMatch.index);
            const after = w.slice(urlMatch.index + cleanUrl.length);
            return (
              <p key={idx}>
                {idx === 0 && <span className="font-semibold">Note: </span>}
                {before}
                <a
                  href={cleanUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline text-amber-200 hover:text-white"
                >
                  {cleanUrl}
                </a>
                {after}
              </p>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default SolutionPreview;
