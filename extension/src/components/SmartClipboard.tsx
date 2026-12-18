import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Clipboard,
  ClipboardPaste,
  FileCode2,
  Trash2,
  Undo2,
  Redo2,
  ArrowRight,
  CornerDownLeft,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Copy,
  Check,
  WrapText,
  X,
} from 'lucide-react';
import { ClipboardManager } from '../clipboard/clipboard-manager';
import { ClipboardStatus } from '../types/clipboard';
import { InsertionMode } from '../types/editor';
import { ExtensionMessagingService } from '../services/extension-messaging';
import { ConfirmationModal } from './ConfirmationModal';
import { FastACError } from '../clipboard/clipboard-errors';
import { usePersistentDraft } from '../hooks/usePersistentDraft';

interface SmartClipboardProps {
  onInsertionSuccess?: () => void;
  onNotify?: (message: string, isError?: boolean) => void;
}

function detectCodeLanguage(code: string, fileName?: string): string {
  if (fileName) {
    const fn = fileName.toLowerCase();
    if (fn.endsWith('.java')) return 'Java';
    if (fn.endsWith('.cs')) return 'C#';
    if (fn.endsWith('.csproj')) return 'XML';
    if (fn.endsWith('.py')) return 'Python';
    if (fn.endsWith('.cpp') || fn.endsWith('.cc') || fn.endsWith('.cxx') || fn.endsWith('.hpp')) return 'C++';
    if (fn.endsWith('.c') || fn.endsWith('.h')) return 'C';
    if (fn.endsWith('.ts') || fn.endsWith('.tsx')) return 'TypeScript';
    if (fn.endsWith('.js') || fn.endsWith('.jsx')) return 'JavaScript';
    if (fn.endsWith('.go')) return 'Go';
    if (fn.endsWith('.rs')) return 'Rust';
    if (fn.endsWith('.kt')) return 'Kotlin';
    if (fn.endsWith('.sql')) return 'SQL';
    if (fn.endsWith('.css')) return 'CSS';
    if (fn.endsWith('.html') || fn.endsWith('.xml')) return 'XML/HTML';
    if (fn.endsWith('.json')) return 'JSON';
  }
  const clean = code.trim();
  if (!clean) return 'Text';
  if (
    /\busing\s+System\b|\bnamespace\s+[A-Z][A-Za-z0-9_.]+\s*[;{]|\[ApiController\]|\bConsole\.WriteLine\b|\bWebApplication\.CreateBuilder\b/.test(
      clean
    )
  ) {
    return 'C#';
  }
  if (
    /package\s+[a-zA-Z0-9_.]+;|import\s+java\.|import\s+org\.springframework\.|@Service|@RestController|@SpringBootApplication|@Component|@Autowired|@Test|public\s+class\s+|System\.out\.println|public\s+static\s+void\s+main/i.test(
      clean
    )
  ) {
    return 'Java';
  }
  if (/#include\s+<|std::|int\s+main\s*\(|cout\s*<<|cin\s*>>|vector\s*</.test(clean)) return 'C++';
  if (/def\s+[a-zA-Z0-9_]+\s*\(|import\s+sys|print\s*\(|class\s+[a-zA-Z0-9_]+:/.test(clean)) return 'Python';
  if (/^\s*(SELECT|INSERT|UPDATE|DELETE|CREATE\s+TABLE|WITH)\b/im.test(clean)) return 'SQL';
  if (/(interface|type)\s+[A-Z][a-zA-Z0-9_]*\s*=|export\s+default\s+function|:\s*React\.FC/.test(clean)) return 'TypeScript';
  if (/const\s+|let\s+|function\s*\(|console\.log|document\./.test(clean)) return 'JavaScript';
  if (/^\s*(<!DOCTYPE|<html|<div|<section|<main)\b/i.test(clean)) return 'HTML';
  return 'Text';
}

const INDENT_UNIT = '  ';

export const SmartClipboard: React.FC<SmartClipboardProps> = ({
  onInsertionSuccess,
  onNotify,
}) => {
  const [status, setStatus] = useState<ClipboardStatus | null>(null);
  const [previewText, setPreviewText, clearPreviewDraft] = usePersistentDraft('clipboard_preview', '');
  const [activeFileName, setActiveFileName, clearActiveFileDraft] = usePersistentDraft('clipboard_target_file', '');
  const [storedMode, setStoredMode] = usePersistentDraft('clipboard_insert_mode', 'cursor');
  const insertionMode: InsertionMode = storedMode === 'replace' ? 'replace' : 'cursor';

  const [wrapLines, setWrapLines] = useState(false);
  const [copiedPreview, setCopiedPreview] = useState(false);
  const [isReading, setIsReading] = useState(false);
  const [isCopyingEditor, setIsCopyingEditor] = useState(false);
  const [isInserting, setIsInserting] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; isError?: boolean } | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const isMac = useMemo(
    () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent),
    []
  );
  const pasteShortcut = isMac ? '⌘V' : 'Ctrl+V';
  const insertShortcut = isMac ? '⌘+Enter' : 'Ctrl+Enter';

  const { charCount, lineCount, detectedLang } = useMemo(() => {
    const chars = previewText.length;
    const lines = previewText ? previewText.split(/\r?\n/).length : 0;
    const lang = detectCodeLanguage(previewText, activeFileName || undefined);
    return { charCount: chars, lineCount: lines, detectedLang: lang };
  }, [previewText, activeFileName]);

  useEffect(() => {
    ClipboardManager.checkAvailability().then(setStatus).catch(() => {});
  }, []);

  const notify = (msg: string, isError = false) => {
    setFeedback({ text: msg, isError });
    if (onNotify) onNotify(msg, isError);
    setTimeout(() => {
      setFeedback((prev) => (prev?.text === msg ? null : prev));
    }, 4200);
  };

  const handleReadClipboard = async () => {
    setIsReading(true);
    setFeedback(null);

    try {
      const result = await ClipboardManager.readText();
      setPreviewText(result.text);
      clearActiveFileDraft();

      setStatus({
        permission: 'granted',
        readSupported: true,
        writeSupported: true,
        lastReadLength: result.charCount,
      });

      notify(`Loaded ${result.lineCount} lines from clipboard`);
    } catch (err) {
      const code = err instanceof FastACError ? err.code : 'UNKNOWN_ERROR';
      const msg = err instanceof FastACError ? err.userMessage : String(err);

      if (code === 'CLIPBOARD_EMPTY') {
        setStatus((prev) => ({
          permission: prev?.permission === 'granted' ? 'granted' : 'prompt',
          readSupported: true,
          writeSupported: true,
          error: msg,
          errorCode: code,
        }));
      } else {
        setStatus((prev) => ({
          permission: code === 'CLIPBOARD_PERMISSION_DENIED' ? 'denied' : prev?.permission || 'prompt',
          readSupported: false,
          writeSupported: true,
          error: msg,
          errorCode: code,
        }));
        textareaRef.current?.focus();
      }

      notify(msg, true);
    } finally {
      setIsReading(false);
    }
  };

  const handleCopyEditorCode = async () => {
    setIsCopyingEditor(true);
    setFeedback(null);

    try {
      const res = await ExtensionMessagingService.getEditorCode();
      if (!res.success || !res.data) {
        throw new Error(res.error || 'Could not read code from active editor.');
      }

      const editorCode = res.data.code;
      const activeTab = res.data.activeTab || '';
      if (!editorCode || editorCode.trim().length === 0) {
        notify('Active editor is empty', true);
        return;
      }

      setPreviewText(editorCode);
      setActiveFileName(activeTab);

      try {
        await ClipboardManager.writeText(editorCode);
        notify(
          activeTab
            ? `Pulled ${res.data.lineCount} lines from ${activeTab} & copied`
            : `Pulled ${res.data.lineCount} lines from editor & copied`
        );
      } catch {
        notify(
          activeTab
            ? `Loaded ${res.data.lineCount} lines from ${activeTab}`
            : `Loaded ${res.data.lineCount} lines from editor`,
          false
        );
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setIsCopyingEditor(false);
    }
  };

  const handleCopyPreview = async () => {
    if (!previewText) return;
    const res = await ClipboardManager.copyCode(previewText);
    if (res.success) {
      setCopiedPreview(true);
      notify(`Copied ${lineCount} lines to clipboard`);
      setTimeout(() => setCopiedPreview(false), 2000);
    } else {
      notify(res.error || 'Could not copy preview', true);
    }
  };

  const handleClearPreview = () => {
    clearPreviewDraft();
    clearActiveFileDraft();
    setFeedback(null);
    textareaRef.current?.focus();
  };

  const handlePreviewKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && previewText.trim() && !isInserting) {
      e.preventDefault();
      handlePasteIntoEditor();
      return;
    }
    if (e.key !== 'Tab') return;
    e.preventDefault();
    const el = e.currentTarget;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const val = el.value;

    if (!e.shiftKey && start === end) {
      if (typeof document.execCommand === 'function' && document.execCommand('insertText', false, INDENT_UNIT)) {
        setPreviewText(el.value);
        return;
      }
      el.setRangeText(INDENT_UNIT, start, end, 'end');
      setPreviewText(el.value);
      return;
    }

    const lineStart = val.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
    const nextNewline = val.indexOf('\n', end);
    const blockEnd = nextNewline === -1 ? val.length : nextNewline;
    const block = val.slice(lineStart, blockEnd);
    const lines = block.split('\n');

    let newStart = start;
    let newEnd = end;

    const updatedLines = lines.map((line, idx) => {
      if (e.shiftKey) {
        const removeLen = line.startsWith(INDENT_UNIT)
          ? INDENT_UNIT.length
          : line.startsWith('\t') || line.startsWith(' ')
          ? 1
          : 0;
        if (idx === 0) newStart = Math.max(lineStart, start - removeLen);
        newEnd = Math.max(newStart, newEnd - removeLen);
        return line.slice(removeLen);
      }
      if (idx === 0) newStart = start + INDENT_UNIT.length;
      newEnd += INDENT_UNIT.length;
      return INDENT_UNIT + line;
    });

    const replacement = updatedLines.join('\n');
    el.setSelectionRange(lineStart, blockEnd);
    if (!(typeof document.execCommand === 'function' && document.execCommand('insertText', false, replacement))) {
      el.setRangeText(replacement, lineStart, blockEnd, 'preserve');
    }
    el.setSelectionRange(newStart, newEnd);
    setPreviewText(el.value);
  };

  const handlePreviewPaste = () => {
    setStatus((prev) => ({
      permission: 'granted',
      readSupported: true,
      writeSupported: prev?.writeSupported ?? true,
    }));
  };

  const handlePasteIntoEditor = async () => {
    if (!previewText.trim()) {
      notify(`Code Preview is empty — paste (${pasteShortcut}) or load code first`, true);
      textareaRef.current?.focus();
      return;
    }

    if (insertionMode === 'replace') {
      setIsModalOpen(true);
      return;
    }

    await executeInsertion();
  };

  const executeInsertion = async () => {
    setIsInserting(true);
    setFeedback(null);

    try {
      const res = await ExtensionMessagingService.insertCode({
        code: previewText,
        mode: insertionMode,
        targetFile: insertionMode === 'replace' ? (activeFileName || undefined) : undefined,
      });

      if (res.success && res.data && res.data.success) {
        notify(
          insertionMode === 'replace' && activeFileName
            ? `Inserted ${res.data.lines || lineCount} lines into ${activeFileName}`
            : `Inserted ${res.data.lines || lineCount} lines into editor`
        );
        if (onInsertionSuccess) onInsertionSuccess();
      } else {
        const errorMsg =
          res.data?.error || res.error || 'Could not update editor document.';
        if (
          res.data?.errorCode === 'REPLACE_SELECTION_FAILED' ||
          res.data?.errorCode === 'CURSOR_INSERTION_FAILED'
        ) {
          await ClipboardManager.copyCode(previewText).catch(() => {});
          setFeedback({ text: `${errorMsg} (Copied to clipboard)`, isError: true });
          onNotify?.(`Click inside editor once and retry, or paste (${pasteShortcut})`, true);
        } else {
          notify(`Insertion failed: ${errorMsg}`, true);
        }
      }
    } catch (err) {
      notify(`Insertion error: ${err instanceof Error ? err.message : String(err)}`, true);
    } finally {
      setIsInserting(false);
      setIsModalOpen(false);
    }
  };

  const handleUndo = async () => {
    const res = await ExtensionMessagingService.undoEditor();
    if (res.success && res.data?.success) {
      notify('Undid last change in editor');
      if (onInsertionSuccess) onInsertionSuccess();
    } else {
      notify('Nothing to undo in editor', true);
    }
  };

  const handleRedo = async () => {
    const res = await ExtensionMessagingService.redoEditor();
    if (res.success && res.data?.success) {
      notify('Redid change in editor');
      if (onInsertionSuccess) onInsertionSuccess();
    } else {
      notify('Nothing to redo in editor', true);
    }
  };

  const primaryCtaLabel =
    insertionMode === 'replace'
      ? activeFileName
        ? `Replace ${activeFileName}`
        : 'Replace entire editor'
      : 'Insert at cursor';

  return (
    <div className="fa-card flex flex-col gap-3 p-3 text-xs">
      {/* Header */}
      <div className="flex items-center justify-between pb-2 border-b border-slate-800">
        <div className="flex items-center gap-1.5 font-semibold text-slate-100">
          <Clipboard className="w-3.5 h-3.5 text-indigo-400" />
          <span>Smart Clipboard</span>
        </div>

        {status?.permission === 'denied' ? (
          <span className="flex items-center gap-1.5 text-[10.5px] text-rose-400 font-medium">
            <span className="w-1.5 h-1.5 rounded-full bg-rose-400" />
            <span>Use {pasteShortcut} below</span>
          </span>
        ) : status?.permission === 'granted' ? (
          <span className="flex items-center gap-1.5 text-[10.5px] text-emerald-400 font-medium">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
            <span>Ready</span>
          </span>
        ) : (
          <span className="text-[10.5px] text-slate-400">Sync & insert code</span>
        )}
      </div>

      {/* Clear Two-Source Loaders */}
      <div className="grid grid-cols-2 gap-2">
        <button
          onClick={handleReadClipboard}
          disabled={isReading}
          className="fa-btn-secondary flex items-center justify-center gap-1.5 py-2 px-2.5 font-medium text-[11.5px] disabled:opacity-50 cursor-pointer"
          title="Load copied text from your OS clipboard"
        >
          <ClipboardPaste className="w-3.5 h-3.5 text-indigo-400" />
          <span>{isReading ? 'Loading...' : 'From Clipboard'}</span>
        </button>

        <button
          onClick={handleCopyEditorCode}
          disabled={isCopyingEditor}
          className="fa-btn-secondary flex items-center justify-center gap-1.5 py-2 px-2.5 font-medium text-[11.5px] disabled:opacity-50 cursor-pointer"
          title="Pull current code from the active editor and copy it"
        >
          <FileCode2 className="w-3.5 h-3.5 text-indigo-400" />
          <span>{isCopyingEditor ? 'Pulling...' : 'From Editor'}</span>
        </button>
      </div>

      {/* Editable Code Preview */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
          <div className="flex items-center gap-1.5 flex-wrap min-w-0">
            <span className="font-medium text-slate-200">Code Preview</span>
            {activeFileName && (
              <span
                className="inline-flex items-center gap-1 font-mono px-1.5 py-0.5 rounded-md bg-indigo-500/15 text-indigo-300 border border-indigo-500/25 font-medium max-w-[125px]"
                title={`Target file: ${activeFileName}`}
              >
                <span className="truncate">{activeFileName}</span>
                <button
                  type="button"
                  onClick={clearActiveFileDraft}
                  className="p-0.5 rounded opacity-75 hover:opacity-100 cursor-pointer shrink-0"
                  title="Clear target file binding"
                  aria-label="Clear target file binding"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
            {previewText && (
              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded-md fa-well text-slate-300">
                {detectedLang}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setWrapLines((w) => !w)}
              className={`flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10.5px] font-medium transition-colors cursor-pointer ${
                wrapLines
                  ? 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30'
                  : 'fa-icon-btn border-transparent'
              }`}
              title={wrapLines ? 'Disable line wrap' : 'Enable line wrap'}
            >
              <WrapText className="w-3 h-3" />
              <span>Wrap</span>
            </button>
            {previewText && (
              <>
                <button
                  type="button"
                  onClick={handleCopyPreview}
                  className="fa-icon-btn p-1 cursor-pointer"
                  title="Copy preview to clipboard"
                  aria-label="Copy preview to clipboard"
                >
                  {copiedPreview ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleClearPreview}
                  className="fa-icon-btn p-1 hover:text-rose-400 cursor-pointer"
                  title="Clear preview"
                  aria-label="Clear preview"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </>
            )}
          </div>
        </div>

        <textarea
          ref={textareaRef}
          value={previewText}
          onChange={(e) => setPreviewText(e.target.value)}
          onKeyDown={handlePreviewKeyDown}
          onPaste={handlePreviewPaste}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          autoComplete="off"
          aria-label="Editable clipboard code preview"
          placeholder={`Paste code here (${pasteShortcut}), or load from Clipboard / Editor above...`}
          className={`fa-input w-full p-2.5 font-mono text-[11px] leading-relaxed min-h-[124px] max-h-60 resize-y overflow-auto select-text ${
            wrapLines || !previewText ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'
          }`}
        />

        <div className="flex items-center justify-between text-[10px] text-slate-400 px-0.5 tabular-nums">
          <span>
            {previewText ? (
              <span className="font-mono">
                {lineCount} {lineCount === 1 ? 'line' : 'lines'} • {charCount.toLocaleString()} chars
              </span>
            ) : (
              <span>Tab indents • {insertShortcut} inserts</span>
            )}
          </span>
          {previewText && <span>Auto-saved</span>}
        </div>
      </div>

      {/* Apple Segmented Insertion Mode */}
      <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800 text-[11px]">
        <span id="fa-insert-mode-label" className="text-slate-400 font-medium">
          Insert mode
        </span>
        <div
          role="radiogroup"
          aria-labelledby="fa-insert-mode-label"
          className="fa-segment-track flex items-center text-[10.5px]"
        >
          <button
            type="button"
            role="radio"
            aria-checked={insertionMode === 'cursor'}
            onClick={() => setStoredMode('cursor')}
            className={`fa-segment-pill px-2.5 py-1 cursor-pointer ${
              insertionMode === 'cursor'
                ? 'fa-segment-pill-active font-semibold'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            At cursor
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={insertionMode === 'replace'}
            onClick={() => setStoredMode('replace')}
            className={`fa-segment-pill px-2.5 py-1 cursor-pointer ${
              insertionMode === 'replace'
                ? 'fa-segment-pill-active font-semibold'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Replace all
          </button>
        </div>
      </div>

      {/* Primary Action + Clearly Scoped Editor Undo/Redo */}
      <div className="flex items-center gap-2">
        <button
          onClick={handlePasteIntoEditor}
          disabled={isInserting || !previewText.trim()}
          className="fa-btn-primary flex-1 flex items-center justify-center gap-2 py-2 px-3 text-xs font-semibold disabled:opacity-45 disabled:pointer-events-none cursor-pointer truncate"
        >
          {isInserting ? (
            <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
          ) : insertionMode === 'replace' ? (
            <CornerDownLeft className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <ArrowRight className="w-3.5 h-3.5 shrink-0" />
          )}
          <span className="truncate">{primaryCtaLabel}</span>
        </button>

        <div
          className="fa-well flex items-center gap-0.5 p-0.5 shrink-0"
          title="Undo or Redo inside page editor"
        >
          <button
            onClick={handleUndo}
            title="Undo in page editor"
            aria-label="Undo in page editor"
            className="fa-icon-btn p-1.5 cursor-pointer"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={handleRedo}
            title="Redo in page editor"
            aria-label="Redo in page editor"
            className="fa-icon-btn p-1.5 cursor-pointer"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-2 rounded-xl text-[11px] leading-snug flex items-start gap-1.5 animate-fade-in border ${
            feedback.isError
              ? 'bg-rose-500/10 text-rose-300 border-rose-500/25'
              : 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25'
          }`}
        >
          {feedback.isError ? (
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          ) : (
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      <ConfirmationModal
        isOpen={isModalOpen}
        title="Replace Entire Document?"
        message={
          activeFileName
            ? `This will replace all existing code in ${activeFileName}. Ctrl+Z undo remains available in the editor.`
            : 'This will replace all existing code in the active editor. Ctrl+Z undo remains available.'
        }
        confirmLabel="Replace Code"
        cancelLabel="Cancel"
        onConfirm={executeInsertion}
        onCancel={() => setIsModalOpen(false)}
      />
    </div>
  );
};
