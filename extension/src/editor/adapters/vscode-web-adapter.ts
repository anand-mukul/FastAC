import { BaseEditorAdapter } from './base-adapter';
import { EditorStatus, InsertionMode, InsertionResult } from '../../types/editor';

interface VsCodeWorkbenchCommands {
  executeCommand(commandId: string, ...args: unknown[]): Promise<unknown>;
}

interface VsCodeWindow extends Window {
  workbench?: {
    commands?: VsCodeWorkbenchCommands;
    env?: Record<string, unknown>;
  };
  monaco?: {
    editor?: {
      getModels(): Array<{
        uri?: { path?: string; toString(): string };
        getValue(): string;
        getFullModelRange(): unknown;
        pushEditOperations(beforeCursor: unknown[], edits: Array<{ range: unknown; text: string }>, cursorStateComputer: () => unknown): unknown;
      }>;
    };
  };
}

export interface WorkspaceTabInfo {
  fileName: string;
  displayName: string;
  fullPath?: string;
  isActive: boolean;
  element: HTMLElement;
}

export interface WorkspaceTreeFile {
  name: string;
  fullPath?: string;
  isFolder: boolean;
  level?: number;
  element: HTMLElement;
}

/**
 * VsCodeWebAdapter
 * Seamlessly integrates FastAC with Code-OSS / VS Code Web / Monaco Workbench instances
 * embedded on CodeChef course, project, and lab practice pages.
 */
export class VsCodeWebAdapter extends BaseEditorAdapter {
  private containerSelector: string;

  constructor(containerSelector: string = '.monaco-workbench') {
    super();
    this.containerSelector = containerSelector;
  }

  private getPrimaryMonacoRoot(): HTMLElement | null {
    const candidates = Array.from(
      document.querySelectorAll('.part.editor .monaco-editor, .editor-instance .monaco-editor, .monaco-editor')
    ) as HTMLElement[];
    const valid = candidates.filter((el) => {
      if (el.closest('.find-widget, .part.panel, .monaco-inputbox')) return false;
      const r = el.getBoundingClientRect();
      return r.width > 40 && r.height > 40;
    });
    if (valid.length > 0) {
      valid.sort((a, b) => {
        const ra = a.getBoundingClientRect();
        const rb = b.getBoundingClientRect();
        return rb.width * rb.height - ra.width * ra.height;
      });
      return valid[0];
    }
    return document.querySelector('.monaco-editor') as HTMLElement | null;
  }

  private getContainer(): HTMLElement | null {
    return (
      document.querySelector(this.containerSelector) ||
      this.getPrimaryMonacoRoot()
    );
  }

  private isValidMonacoModel(m: any): boolean {
    return Boolean(m && typeof m.getValue === 'function' && typeof m.getFullModelRange === 'function');
  }

  private isValidCodeEditor(ed: any): boolean {
    if (!ed || typeof ed.getModel !== 'function') return false;
    try {
      const m = ed.getModel();
      return (
        this.isValidMonacoModel(m) &&
        (typeof ed.executeEdits === 'function' ||
          typeof ed.getPosition === 'function' ||
          typeof ed.getSelection === 'function')
      );
    } catch {
      return false;
    }
  }

  private getMonaco(): any {
    const win = window as any;
    const hasUsableMonacoApi = (api: any): boolean => {
      if (!api?.editor) return false;
      try {
        const eds = typeof api.editor.getEditors === 'function' ? api.editor.getEditors() : [];
        if (Array.isArray(eds) && eds.some((e: any) => this.isValidCodeEditor(e))) return true;
        const models = typeof api.editor.getModels === 'function' ? api.editor.getModels() : [];
        return Array.isArray(models) && models.some((m: any) => this.isValidMonacoModel(m));
      } catch {
        return false;
      }
    };

    if (hasUsableMonacoApi(win.monaco)) return win.monaco;
    if (hasUsableMonacoApi(win._monaco)) return win._monaco;
    if (hasUsableMonacoApi(win.vscode?.monaco)) return win.vscode.monaco;

    const wrapEditor = (ed: any) => ({
      editor: {
        getEditors: () => [ed],
        getModels: () => {
          try {
            const m = ed.getModel?.();
            return this.isValidMonacoModel(m) ? [m] : [];
          } catch {
            return [];
          }
        },
      },
    });

    const extractFromWorkbench = (wb: any): any => {
      if (!wb) return null;
      try {
        const ctrl =
          wb.editorService?.activeTextEditorControl ||
          wb.editorService?.activeEditorPane?.getControl?.() ||
          wb.activeTextEditorControl;
        if (this.isValidCodeEditor(ctrl)) {
          return wrapEditor(ctrl);
        }
      } catch {}
      return null;
    };

    const wbWrapped = extractFromWorkbench(win.workbench);
    if (wbWrapped) return wbWrapped;

    // Check AMD require loader
    try {
      if (typeof win.require === 'function') {
        const m = win.require('vs/editor/editor.main');
        if (hasUsableMonacoApi(m)) return m;
      }
    } catch {}

    const inspectDocNodes = (docRoot: Document): any => {
      try {
        const primary = docRoot.querySelector('.part.editor .monaco-editor') as HTMLElement | null;
        const rawNodes = Array.from(
          docRoot.querySelectorAll(
            '.part.editor .monaco-editor, .editor-instance .monaco-editor, .monaco-editor, .editor-instance, .monaco-workbench, .overflow-guard, .monaco-scrollable-element, .view-lines, textarea.inputarea'
          )
        );
        if (primary) rawNodes.unshift(primary);
        const rootWrapper = docRoot.querySelector('#codechef-code-editor');
        if (rootWrapper) rawNodes.push(rootWrapper);

        // Deduplicate while preserving priority (main editor before panel/find widgets)
        const editorNodes = Array.from(new Set(rawNodes)).filter(
          (n) => !(n as HTMLElement).closest?.('.find-widget')
        );

        const visited = new WeakSet<object>();
        const queue: Array<{ obj: any; depth: number }> = [];
        let inspected = 0;
        const MAX_INSPECTED = 320;
        const MAX_DEPTH = 5;

        const enqueue = (candidate: any, depth: number) => {
          if (!candidate || typeof candidate !== 'object' || depth > MAX_DEPTH) return;
          if (candidate instanceof Node || candidate === window || candidate === docRoot) return;
          if (visited.has(candidate)) return;
          visited.add(candidate);
          queue.push({ obj: candidate, depth });
        };

        for (const node of editorNodes) {
          const propKeys: (string | symbol)[] = [
            ...Object.getOwnPropertyNames(node),
            ...Object.getOwnPropertySymbols(node),
          ];
          for (const key of propKeys) {
            if (
              typeof key === 'string' &&
              /^(?:className|style|dataset|children|ownerDocument|parentNode|parentElement|nextSibling|previousSibling|firstChild|lastChild|__reactContainer)/.test(
                key
              )
            ) {
              continue;
            }
            try {
              const val = (node as any)[key];
              if (!val || typeof val !== 'object') continue;
              if (this.isValidCodeEditor(val)) {
                return wrapEditor(val);
              }
              if (hasUsableMonacoApi(val)) {
                return val;
              }
              enqueue(val, 1);
            } catch {}
          }
        }

        while (queue.length > 0 && inspected < MAX_INSPECTED) {
          const { obj, depth } = queue.shift()!;
          inspected++;
          if (this.isValidCodeEditor(obj)) {
            return wrapEditor(obj);
          }
          if (hasUsableMonacoApi(obj)) {
            return obj;
          }
          if (depth >= MAX_DEPTH) continue;

          const interestingKeys = [
            'editor',
            '_editor',
            '_codeEditor',
            'codeEditor',
            'control',
            'activeTextEditorControl',
            'editorService',
            'memoizedProps',
            'memoizedState',
            'stateNode',
            'current',
            'value',
            'props',
            'return',
            'child',
            'sibling',
          ];
          for (const k of interestingKeys) {
            try {
              const next = obj[k];
              if (next && typeof next === 'object') {
                if (this.isValidCodeEditor(next)) {
                  return wrapEditor(next);
                }
                enqueue(next, depth + 1);
              }
            } catch {}
          }
        }
      } catch {}
      return null;
    };

    // Check embedded same-origin iframes (globals, workbench, and DOM BFS)
    try {
      const iframes = Array.from(document.querySelectorAll('iframe'));
      for (const f of iframes) {
        try {
          const frameWin = f.contentWindow as any;
          if (hasUsableMonacoApi(frameWin?.monaco)) return frameWin.monaco;
          const frameWb = extractFromWorkbench(frameWin?.workbench);
          if (frameWb) return frameWb;
          if (typeof frameWin?.require === 'function') {
            const m = frameWin.require('vs/editor/editor.main');
            if (hasUsableMonacoApi(m)) return m;
          }
          if (f.contentDocument) {
            const foundInFrame = inspectDocNodes(f.contentDocument);
            if (foundInFrame) return foundInFrame;
          }
        } catch {}
      }
    } catch {}

    return inspectDocNodes(document);
  }

  public detect(): boolean {
    const hasWorkbench = !!document.querySelector('.monaco-workbench');
    const hasMonacoEditor = !!document.querySelector('.monaco-editor');
    // If the page contains an active Ace editor and no monaco workbench, yield to Ace
    if (document.querySelector('.ace_editor') && !hasWorkbench) {
      return false;
    }
    const container = this.getContainer();
    return !!(hasWorkbench || hasMonacoEditor || container);
  }

  public isMultiFileWorkspace(): boolean {
    if (!document.querySelector('.monaco-workbench')) return false;

    const openTabs = document.querySelectorAll('.tabs-container .tab, .tab[role="tab"]');
    if (openTabs.length >= 2) return true;

    // Check if explorer tree has multiple source code files even if unopened in tabs
    const CODE_EXT_REGEX = VsCodeWebAdapter.SOURCE_EXT_REGEX;
    const treeRows = Array.from(document.querySelectorAll('.monaco-list-row')) as HTMLElement[];
    const sourceRows = treeRows.filter((r) => {
      const rawName = (r.getAttribute('aria-label') || r.innerText.trim()).split(' ')[0];
      const name = this.normalizeName(rawName);
      const isFolder =
        r.classList.contains('expanded') ||
        r.classList.contains('collapsed') ||
        r.getAttribute('aria-expanded') !== null;
      return !isFolder && CODE_EXT_REGEX.test(name);
    });

    if (sourceRows.length >= 2) return true;

    // Check if Monaco models already contain multiple source files
    const monaco = this.getMonaco();
    if (monaco && typeof monaco.editor?.getModels === 'function') {
      try {
        const models = monaco.editor.getModels().filter((m: any) => {
          const p = m.uri?.path || m.uri?.toString() || '';
          return CODE_EXT_REGEX.test(p);
        });
        if (models.length >= 2) return true;
      } catch {}
    }

    // Check if breadcrumbs trail indicates a multi-directory package hierarchy
    const breadcrumbItems = document.querySelectorAll(
      '.breadcrumbs-control .monaco-breadcrumb-item, .monaco-breadcrumbs [role="listitem"]'
    );
    if (breadcrumbItems.length >= 3) return true;

    return false;
  }

  public getActiveTextarea(): HTMLTextAreaElement | null {
    const activeEditor = this.getPrimaryMonacoRoot();
    if (activeEditor) {
      const scoped = activeEditor.querySelector('textarea.inputarea') as HTMLTextAreaElement | null;
      if (scoped) return scoped;
    }
    return (
      (document.querySelector('.part.editor textarea.inputarea') as HTMLTextAreaElement | null) ||
      (document.querySelector('textarea.inputarea') as HTMLTextAreaElement | null)
    );
  }

  public focus(): void {
    const textarea = this.getActiveTextarea();
    if (textarea) {
      textarea.focus();
    }
  }

  private getActiveCodeEditor(targetFilename?: string, existingMonaco?: any): any {
    const monaco = existingMonaco || this.getMonaco();
    const win = window as any;

    if (monaco && typeof monaco.editor?.getEditors === 'function') {
      try {
        const editors = (monaco.editor.getEditors() || []).filter((e: any) => this.isValidCodeEditor(e));
        if (editors.length > 0) {
          if (targetFilename) {
            const matchedTarget = editors.find((e: any) => {
              const p = e.getModel?.()?.uri?.path || e.getModel?.()?.uri?.toString() || '';
              return this.isMatchingFile(p, targetFilename);
            });
            if (matchedTarget) return matchedTarget;
          }

          const activeTab = this.getActiveTab();
          if (activeTab) {
            const matchedActive = editors.find((e: any) => {
              const p = e.getModel?.()?.uri?.path || e.getModel?.()?.uri?.toString() || '';
              return this.isMatchingFile(p, activeTab);
            });
            if (matchedActive) return matchedActive;
          }

          const focused = editors.find((e: any) => e.hasTextFocus?.());
          if (focused) return focused;

          const visibleMain = editors.find((e: any) => {
            try {
              const dom: HTMLElement | null = e.getDomNode?.() || e.getContainerDomNode?.();
              if (!dom) return false;
              if (dom.closest?.('.find-widget, .part.panel')) return false;
              const r = dom.getBoundingClientRect();
              const scheme = e.getModel?.()?.uri?.scheme || '';
              return r.width > 60 && r.height > 60 && !/^(?:output|vscode-terminal|walkThrough)$/i.test(scheme);
            } catch {
              return false;
            }
          });
          return visibleMain || editors[0];
        }
      } catch {}
    }

    try {
      const ctrl =
        win.workbench?.editorService?.activeTextEditorControl ||
        win.workbench?.editorService?.activeEditorPane?.getControl?.() ||
        win.workbench?.activeTextEditorControl;
      if (this.isValidCodeEditor(ctrl)) return ctrl;
    } catch {}

    return null;
  }

  private doesModelMatchTarget(model: any, targetFilename?: string): boolean {
    if (!this.isValidMonacoModel(model)) return false;
    if (!targetFilename) return true;
    const rawPath = model.uri?.path || model.uri?.toString() || '';
    if (rawPath && !/^inmemory:/i.test(rawPath) && this.isMatchingFile(rawPath, targetFilename)) {
      return true;
    }
    const activeTab = this.getActiveTab();
    return Boolean(activeTab && this.isMatchingFile(activeTab, targetFilename));
  }

  /**
   * Reads the full underlying Monaco/Workbench text model ONLY (never partial DOM viewport lines).
   * Returns `null` when no live model API is accessible.
   */
  private getDirectModelValue(targetFilename?: string): string | null {
    const monaco = this.getMonaco();
    const hasVisibleText = this.readVisibleViewLines().trim().length > 0;

    // 1. Live active/matched code editor model
    const activeEd = this.getActiveCodeEditor(targetFilename, monaco);
    if (activeEd) {
      try {
        const model = activeEd.getModel?.();
        if (this.doesModelMatchTarget(model, targetFilename)) {
          const val = model.getValue();
          if ((val && val.trim().length > 0) || !hasVisibleText) {
            return val;
          }
        }
      } catch (e) {
        console.warn('[FastAC] getActiveCodeEditor getModel error:', e);
      }
    }

    // 2. Direct model lookup matching active tab / targetFilename
    if (monaco && typeof monaco.editor?.getModels === 'function') {
      try {
        const models = monaco.editor.getModels();
        if (models && models.length > 0) {
          const wanted = targetFilename || this.getActiveTab();
          if (wanted) {
            const target = models.find((m: any) => {
              const p = m.uri?.path || m.uri?.toString() || '';
              return this.isValidMonacoModel(m) && this.isMatchingFile(p, wanted);
            });
            if (target) {
              const val = target.getValue();
              if ((val && val.trim().length > 0) || !hasVisibleText) {
                return val;
              }
            }
          }

          if (!targetFilename) {
            const codeModel =
              models.find((m: any) => {
                const p = m.uri?.path || m.uri?.toString() || '';
                return (
                  this.isValidMonacoModel(m) &&
                  /\.(java|cs|cpp|cc|c|h|hpp|py|js|jsx|ts|tsx|html|css|json|sql|go|kt)$/i.test(p)
                );
              }) || models.find((m: any) => this.isValidMonacoModel(m));
            if (codeModel) {
              const val = codeModel.getValue();
              if (val && val.trim().length > 0) {
                return val;
              }
            }
          }
        }
      } catch (e) {
        console.warn('[FastAC] monaco.editor.getModels error:', e);
      }
    }

    return null;
  }

  public getValue(): string {
    const direct = this.getDirectModelValue();
    if (direct !== null && direct.trim().length > 0) {
      return direct;
    }

    // Fallback DOM Extraction: View lines strictly excluding Sticky Scroll headers
    const textFromLines = this.readVisibleViewLines();
    if (textFromLines.trim().length > 0) {
      return textFromLines;
    }

    if (direct !== null) {
      return direct;
    }

    const textarea = this.getActiveTextarea();
    if (textarea && textarea.value && textarea.value.trim().length > 0) {
      return textarea.value;
    }

    return '';
  }

  /**
   * Collects currently rendered .view-line elements strictly excluding Monaco Sticky Scroll (.sticky-widget).
   */
  private readVisibleViewLinesMap(root?: HTMLElement | null): Map<number, string> {
    const lineMap = new Map<number, string>();
    const editorRoot = root || this.getPrimaryMonacoRoot();
    if (!editorRoot) return lineMap;

    let lineElements = Array.from(
      editorRoot.querySelectorAll('.monaco-scrollable-element > .lines-content > .view-lines > .view-line')
    ) as HTMLElement[];
    if (lineElements.length === 0) {
      lineElements = (Array.from(editorRoot.querySelectorAll('.view-lines .view-line')) as HTMLElement[]).filter(
        (el) => !el.closest('.sticky-widget')
      );
    }

    for (const el of lineElements) {
      const top = Math.round(parseFloat(el.style.top || '0') || 0);
      const raw = (el.innerText || el.textContent || '').replace(/\u00a0/g, ' ').replace(/\r?\n$/, '');
      if (!lineMap.has(top)) {
        lineMap.set(top, raw);
      }
    }

    return lineMap;
  }

  /**
   * Inspects gutter `.line-numbers` synced with `.view-line` `style.top` offsets and detects offscreen virtualization.
   */
  private readVisibleLineEntriesWithNumbers(editorRoot: HTMLElement): {
    byTop: Map<number, string>;
    byLineNum: Map<number, string>;
    minLineNum: number;
    maxLineNum: number;
    minTop: number;
    maxTop: number;
  } {
    const byTop = this.readVisibleViewLinesMap(editorRoot);
    const topToLineNum = new Map<number, number>();
    let minLineNum = Infinity;
    let maxLineNum = 0;

    const lineNumNodes = Array.from(
      editorRoot.querySelectorAll('.margin-view-overlays > div, .margin-view-overlays .line-numbers')
    ) as HTMLElement[];
    for (const node of lineNumNodes) {
      const ownerRow = node.hasAttribute('style') && node.style.top ? node : (node.parentElement as HTMLElement | null);
      const numMatch = (node.textContent || '').trim().match(/^(\d+)$/);
      if (!numMatch) continue;
      const lineNum = parseInt(numMatch[1], 10);
      const topPx = Math.round(parseFloat((ownerRow?.style?.top || node.style.top || '0')) || 0);
      if (!Number.isNaN(lineNum) && lineNum > 0) {
        topToLineNum.set(topPx, lineNum);
        if (lineNum < minLineNum) minLineNum = lineNum;
        if (lineNum > maxLineNum) maxLineNum = lineNum;
      }
    }

    const byLineNum = new Map<number, string>();
    let minTop = Infinity;
    let maxTop = -1;
    for (const [top, text] of byTop.entries()) {
      if (top < minTop) minTop = top;
      if (top > maxTop) maxTop = top;
      const mapped = topToLineNum.get(top);
      if (mapped !== undefined) {
        byLineNum.set(mapped, text);
      }
    }

    return { byTop, byLineNum, minLineNum, maxLineNum, minTop, maxTop };
  }

  private hasOffscreenVirtualContent(editorRoot: HTMLElement | null): {
    hasOffscreen: boolean;
    minLineNum: number;
    maxLineNum: number;
  } {
    if (!editorRoot) return { hasOffscreen: false, minLineNum: Infinity, maxLineNum: 0 };
    const snap = this.readVisibleLineEntriesWithNumbers(editorRoot);
    if (snap.minLineNum > 1 && snap.minLineNum < Infinity) {
      return { hasOffscreen: true, minLineNum: snap.minLineNum, maxLineNum: snap.maxLineNum };
    }
    const scrollable = editorRoot.querySelector('.monaco-scrollable-element') as HTMLElement | null;
    const slider = editorRoot.querySelector('.scrollbar.vertical .slider') as HTMLElement | null;
    const trackHeight = slider?.parentElement?.getBoundingClientRect().height || 0;
    const sliderHeight = slider?.getBoundingClientRect().height || 0;
    const sliderShowsScroll = sliderHeight > 0 && trackHeight > 0 && sliderHeight < trackHeight - 2;
    const scrollExceedsClient = Boolean(scrollable && scrollable.scrollHeight > scrollable.clientHeight + 4);
    return {
      hasOffscreen: sliderShowsScroll || scrollExceedsClient,
      minLineNum: snap.minLineNum,
      maxLineNum: snap.maxLineNum,
    };
  }

  private readVisibleViewLines(): string {
    const lineMap = this.readVisibleViewLinesMap();
    if (lineMap.size === 0) return '';
    return Array.from(lineMap.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([, txt]) => txt)
      .join('\n');
  }

  private ensureMonacoFocus(textarea: HTMLTextAreaElement, allowClickFallback = true): void {
    textarea.focus({ preventScroll: true });
    const editorEl = textarea.closest('.monaco-editor') as HTMLElement | null;
    if (!document.hasFocus() || (editorEl && !editorEl.classList.contains('focused'))) {
      try {
        // Only synthesize .view-lines mousedown/mouseup when replacing entire file;
        // never click top-left in cursor/start/end modes because that overwrites user cursor!
        if (allowClickFallback) {
          const viewLines = editorEl?.querySelector('.view-lines') as HTMLElement | null;
          if (viewLines) {
            const rect = viewLines.getBoundingClientRect();
            const cx = rect.left + Math.min(20, Math.max(2, rect.width / 4));
            const cy = rect.top + Math.min(20, Math.max(2, rect.height / 4));
            const mouseOpts = { bubbles: true, cancelable: true, view: window, clientX: cx, clientY: cy, button: 0, buttons: 1 };
            viewLines.dispatchEvent(new MouseEvent('mousedown', mouseOpts));
            viewLines.dispatchEvent(new MouseEvent('mouseup', { ...mouseOpts, buttons: 0 }));
          }
        }
        textarea.focus({ preventScroll: true });
        textarea.dispatchEvent(new FocusEvent('focus', { bubbles: false, view: window }));
        textarea.dispatchEvent(new FocusEvent('focusin', { bubbles: true, view: window }));
        editorEl?.dispatchEvent(new FocusEvent('focus', { bubbles: false, view: window }));
        editorEl?.dispatchEvent(new FocusEvent('focusin', { bubbles: true, view: window }));
      } catch {}
    }
  }

  private isMonacoSelectionActive(
    textarea?: HTMLTextAreaElement | null,
    minExpectedLength = 1,
    requireFullCopyVerify = false,
    hasOffscreen = false
  ): boolean {
    const selStatus = document.querySelector('[id="status.editor.selection"]')?.textContent || '';
    const editorRoot = this.getPrimaryMonacoRoot();
    const selectedSpans = (editorRoot || document).querySelectorAll('.monaco-editor .selected-text, .selected-text');

    if (textarea) {
      try {
        const dt = new DataTransfer();
        textarea.dispatchEvent(
          new ClipboardEvent('copy', {
            clipboardData: dt,
            bubbles: true,
            cancelable: true,
            composed: true,
          })
        );
        const copiedRaw = dt.getData('text/plain') || '';
        const copiedNormLen = copiedRaw.replace(/\s+/g, '').length;
        if (copiedNormLen > 0) {
          if (copiedRaw.length >= minExpectedLength || copiedNormLen >= Math.max(1, Math.floor(minExpectedLength * 0.72))) {
            return true;
          }
          // Synthetic copy returned text that is genuinely shorter than expected (partial selection)
          if (requireFullCopyVerify && minExpectedLength > 1) {
            return false;
          }
        }
      } catch {}
    }

    // Synthetic copy was unpopulated or unavailable: fall back to status bar count & visible selection spans
    const countMatch = selStatus.match(/\b(\d+)\s+selected\b/i);
    if (countMatch) {
      const selCount = parseInt(countMatch[1], 10);
      if (selCount >= Math.max(1, Math.floor(minExpectedLength * 0.65))) {
        return true;
      }
      if (requireFullCopyVerify) {
        return false;
      }
    }

    if (/\bselected\b/i.test(selStatus) && (!requireFullCopyVerify || hasOffscreen || selectedSpans.length > 0)) {
      return true;
    }

    if (selectedSpans.length > 0) {
      if (!requireFullCopyVerify) return true;
      if (!hasOffscreen) {
        const lineMap = this.readVisibleViewLinesMap(editorRoot);
        let nonEmptyVisible = 0;
        for (const txt of lineMap.values()) {
          if (txt.trim().length > 0) nonEmptyVisible++;
        }
        return selectedSpans.length >= Math.min(Math.max(1, nonEmptyVisible), Math.max(1, Math.ceil(nonEmptyVisible * 0.5)));
      }
    }

    return false;
  }

  /**
   * Retrieves the full unvirtualized editor buffer without mutating OS clipboard.
   * Tier 1: Direct Monaco Model / Editor / Workbench API (<5ms).
   * Tier 2A: Workbench/Shortcut Select All + In-Memory ClipboardEvent('copy') (~60ms, handles any file length).
   * Tier 2B: Real Monaco WheelEvent scroll-stitching (line-number + style.top synced, handles 150-2000+ lines).
   */
  public async getFullValue(): Promise<string> {
    const win = window as any;

    const directModelVal = this.getDirectModelValue();
    if (directModelVal !== null && directModelVal.trim().length > 0) {
      return directModelVal;
    }

    const editorRoot = this.getPrimaryMonacoRoot();
    const visibleFallback = this.readVisibleViewLines();
    if (directModelVal !== null && !visibleFallback.trim()) {
      return directModelVal;
    }

    const virtMeta = this.hasOffscreenVirtualContent(editorRoot);
    const textarea = this.getActiveTextarea();
    const isMac = navigator.platform.toUpperCase().includes('MAC');
    let copiedFull = '';

    // Tier 2A: Select All (workbench command + synthetic shortcut) + In-Memory ClipboardEvent('copy')
    if (textarea || win.workbench?.commands?.executeCommand) {
      try {
        if (win.workbench?.commands?.executeCommand) {
          await win.workbench.commands.executeCommand('workbench.action.focusActiveEditorGroup').catch(() => {});
        }
        if (textarea) {
          this.ensureMonacoFocus(textarea, false);
          await new Promise((r) => setTimeout(r, 45));
        }

        if (win.workbench?.commands?.executeCommand) {
          await win.workbench.commands.executeCommand('editor.action.selectAll').catch(() => {});
          await new Promise((r) => setTimeout(r, 45));
        }

        const selectAllEvt = new KeyboardEvent('keydown', {
          key: 'a',
          code: 'KeyA',
          keyCode: 65,
          which: 65,
          ctrlKey: !isMac,
          metaKey: isMac,
          bubbles: true,
          cancelable: true,
          composed: true,
        });
        if (textarea && !this.isMonacoSelectionActive(textarea, Math.max(1, visibleFallback.trim().length))) {
          this.ensureMonacoFocus(textarea, false);
          await new Promise((r) => setTimeout(r, 45));
          textarea.dispatchEvent(selectAllEvt);
          await new Promise((r) => setTimeout(r, 50));
        }

        if (textarea && this.isMonacoSelectionActive(textarea, Math.max(1, visibleFallback.trim().length))) {
          const dt = new DataTransfer();
          const copyEvt = new ClipboardEvent('copy', {
            clipboardData: dt,
            bubbles: true,
            cancelable: true,
            composed: true,
          });
          textarea.dispatchEvent(copyEvt);
          const copied = dt.getData('text/plain');

          // Collapse selection cleanly without touching cursor scroll permanently
          if (win.workbench?.commands?.executeCommand) {
            await win.workbench.commands.executeCommand('cancelSelection').catch(() => {});
          } else {
            textarea.dispatchEvent(
              new KeyboardEvent('keydown', {
                key: 'ArrowLeft',
                code: 'ArrowLeft',
                keyCode: 37,
                which: 37,
                bubbles: true,
                cancelable: true,
                composed: true,
              })
            );
          }

          if (copied && copied.trim().length > 0) {
            const normCopied = copied.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
            const copiedLines = normCopied.split('\n').length;
            const visibleLines = visibleFallback ? visibleFallback.split('\n').length : 0;
            const coversOffscreen =
              !virtMeta.hasOffscreen ||
              (copiedLines > visibleLines && copiedLines >= virtMeta.maxLineNum);
            if (coversOffscreen && normCopied.trim().length >= visibleFallback.trim().length) {
              return normCopied;
            }
            copiedFull = normCopied;
          }
        }
      } catch (e) {
        console.warn('[FastAC] In-memory copy read fallback notice:', e);
      }
    }

    // Tier 2B: Real WheelEvent Scroll-Stitching (handles virtualized 150-2000+ line Monaco files cleanly)
    const wheelTarget = (editorRoot?.querySelector('.view-lines') || editorRoot) as HTMLElement | null;
    const viewportHeight = wheelTarget?.getBoundingClientRect().height || 300;
    const needStitch = Boolean(wheelTarget) && (virtMeta.hasOffscreen || Boolean(visibleFallback));

    if (editorRoot && wheelTarget && needStitch) {
      const collectedByTop = new Map<number, string>();
      const collectedByLineNum = new Map<number, string>();
      const waitPaint = () =>
        new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 45)));

      const dispatchWheel = (deltaY: number) => {
        wheelTarget.dispatchEvent(
          new WheelEvent('wheel', {
            deltaY,
            deltaMode: 0,
            bubbles: true,
            cancelable: true,
          })
        );
      };

      const initialSnap = this.readVisibleLineEntriesWithNumbers(editorRoot);
      const initialTopLine = initialSnap.minLineNum < Infinity ? initialSnap.minLineNum : 1;

      const recordSnap = (snap: ReturnType<VsCodeWebAdapter['readVisibleLineEntriesWithNumbers']>) => {
        for (const [top, txt] of snap.byTop.entries()) {
          if (!collectedByTop.has(top)) collectedByTop.set(top, txt);
        }
        for (const [ln, txt] of snap.byLineNum.entries()) {
          if (!collectedByLineNum.has(ln)) collectedByLineNum.set(ln, txt);
        }
      };

      try {
        // Phase 1: Scroll cleanly all the way to Line 1 / top=0
        if (win.workbench?.commands?.executeCommand) {
          await win.workbench.commands.executeCommand('revealLine', { lineNumber: 1, at: 'top' }).catch(() => {});
          await waitPaint();
        }
        let prevMinTop = Infinity;
        let topStagnant = 0;
        for (let upStep = 0; upStep < 45; upStep++) {
          const snap = this.readVisibleLineEntriesWithNumbers(editorRoot);
          recordSnap(snap);
          if (snap.minLineNum === 1 || snap.minTop === 0) break;
          if (snap.minTop >= prevMinTop) {
            topStagnant++;
            if (topStagnant >= 3) break;
          } else {
            topStagnant = 0;
          }
          prevMinTop = snap.minTop;
          dispatchWheel(-Math.max(400, Math.floor(viewportHeight * 1.5)));
          await waitPaint();
        }

        // Phase 2: Incremental downward sweep across the entire virtualized buffer
        const stepDelta = Math.max(120, Math.floor(viewportHeight * 0.55));
        let prevMaxTop = -1;
        let prevMaxLine = 0;
        let stagnantSteps = 0;

        for (let step = 0; step < 120; step++) {
          const snap = this.readVisibleLineEntriesWithNumbers(editorRoot);
          recordSnap(snap);

          if (step > 0 && snap.maxTop <= prevMaxTop && snap.maxLineNum <= prevMaxLine) {
            stagnantSteps++;
            if (stagnantSteps >= 3) break;
          } else {
            stagnantSteps = 0;
          }
          if (snap.maxTop > prevMaxTop) prevMaxTop = snap.maxTop;
          if (snap.maxLineNum > prevMaxLine) prevMaxLine = snap.maxLineNum;

          dispatchWheel(stepDelta);
          await waitPaint();
        }
      } finally {
        if (win.workbench?.commands?.executeCommand) {
          await win.workbench.commands
            .executeCommand('revealLine', { lineNumber: initialTopLine, at: 'top' })
            .catch(() => {});
        } else {
          for (let i = 0; i < 6; i++) dispatchWheel(-4000);
        }
      }

      let stitched = '';
      if (collectedByLineNum.size > 0 && collectedByLineNum.size >= Math.floor(collectedByTop.size * 0.85)) {
        const sortedLines = Array.from(collectedByLineNum.entries()).sort((a, b) => a[0] - b[0]);
        stitched = sortedLines.map(([, txt]) => txt).join('\n');
      } else if (collectedByTop.size > 0) {
        stitched = Array.from(collectedByTop.entries())
          .sort((a, b) => a[0] - b[0])
          .map(([, txt]) => txt)
          .join('\n');
      }

      if (stitched.length >= Math.max(visibleFallback.length, copiedFull.length)) {
        return stitched;
      }
    }

    return copiedFull.length >= visibleFallback.length ? copiedFull : visibleFallback;
  }

  public getSelection(): { start: unknown; end: unknown; text?: string } | null {
    const activeEd = this.getActiveCodeEditor();
    if (activeEd) {
      try {
        const sel = activeEd.getSelection?.();
        const model = activeEd.getModel?.();
        if (sel) {
          return {
            start: { lineNumber: sel.startLineNumber, column: sel.startColumn },
            end: { lineNumber: sel.endLineNumber, column: sel.endColumn },
            text: model?.getValueInRange?.(sel) || '',
          };
        }
      } catch {}
    }
    const textarea = this.getActiveTextarea();
    if (textarea) {
      return {
        start: textarea.selectionStart,
        end: textarea.selectionEnd,
        text: textarea.value.slice(textarea.selectionStart, textarea.selectionEnd),
      };
    }
    return null;
  }

  public getStatus(): EditorStatus {
    const container = this.getContainer();
    const isDetected = this.detect();
    const currentVal = this.getValue();
    const lines = currentVal ? currentVal.split('\n').length : 0;
    const chars = currentVal.length;

    return {
      detected: isDetected,
      framework: 'MONACO',
      version: 'Code-OSS Web',
      mode: 'java',
      readOnly: false,
      lineCount: lines,
      characterCount: chars,
      adapterReady: isDetected,
      insertionSupported: isDetected,
      containerId: container?.id || 'monaco-workbench',
      domPresent: !!container,
      error: isDetected ? undefined : 'Monaco / VS Code Web editor not found',
      errorCode: isDetected ? undefined : 'EDITOR_NOT_FOUND',
    };
  }

  /**
   * Indentation-safe, atomic, zero-duplication code replacement engine.
   * Priority 1: Direct Monaco Model pushEditOperations targeted by explicit targetFilename or active tab
   * Priority 2: Active Monaco Editor executeEdits
   * Priority 3: DOM SelectAll + Backspace wipe + execCommand('insertText') with buffer rescue
   * Self-Healing Guard: Detects and heals accidental duplicates
   */
  public async insertText(code: string, mode: InsertionMode = 'replace', targetFilename?: string): Promise<InsertionResult> {
    const textarea = this.getActiveTextarea();
    const cleanCode = (code || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const win = window as any;
    const monaco = this.getMonaco();
    const initialModelVal = this.getDirectModelValue(targetFilename);
    const initialLen = (initialModelVal ?? this.getValue()).length;

    // Locate target Monaco code editor & model (explicit target -> active tab -> focused/visible editor)
    const activeEd = this.getActiveCodeEditor(targetFilename, monaco);
    let targetModel: any = null;
    if (monaco && typeof monaco.editor?.getModels === 'function') {
      try {
        const models = monaco.editor.getModels();
        if (models && models.length > 0) {
          if (targetFilename) {
            targetModel = models.find((m: any) => {
              const rawPath = m.uri?.path || m.uri?.toString() || '';
              return this.isValidMonacoModel(m) && this.isMatchingFile(rawPath, targetFilename);
            });
          }
          if (!targetModel && activeEd) {
            const edModel = activeEd.getModel?.();
            if (this.doesModelMatchTarget(edModel, targetFilename)) targetModel = edModel;
          }
          if (!targetModel && !targetFilename) {
            const activeTab = this.getActiveTab();
            if (activeTab) {
              targetModel = models.find((m: any) => {
                const rawPath = m.uri?.path || m.uri?.toString() || '';
                return this.isValidMonacoModel(m) && this.isMatchingFile(rawPath, activeTab);
              });
            }
          }
          if (!targetModel && models.length === 1 && this.isValidMonacoModel(models[0])) {
            const singlePath = models[0].uri?.path || models[0].uri?.toString() || '';
            if (!targetFilename || this.isMatchingFile(singlePath, targetFilename)) {
              targetModel = models[0];
            }
          }
        }
      } catch (e) {
        console.warn('[FastAC] Monaco model lookup warning:', e);
      }
    }
    if (!targetModel && activeEd) {
      const edModel = activeEd.getModel?.();
      if (this.doesModelMatchTarget(edModel, targetFilename)) targetModel = edModel;
    }

    // 1A. For cursor/start/end modes, prefer live ICodeEditor executeEdits so cursor, selection & undo update cleanly
    if (mode !== 'replace' && activeEd && typeof activeEd.executeEdits === 'function') {
      try {
        const m = activeEd.getModel?.() || targetModel;
        if (this.doesModelMatchTarget(m, targetFilename)) {
          const beforeVal = m.getValue();
          const full = m.getFullModelRange?.();
          let range: any = null;
          let payload = cleanCode;

          if (mode === 'start') {
            range = { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 1 };
            payload = `${cleanCode}\n`;
          } else if (mode === 'end' && full) {
            range = {
              startLineNumber: full.endLineNumber,
              startColumn: full.endColumn,
              endLineNumber: full.endLineNumber,
              endColumn: full.endColumn,
            };
            payload = `\n${cleanCode}`;
          } else {
            const sel = activeEd.getSelection?.();
            if (sel) {
              range = sel;
            } else {
              const pos = activeEd.getPosition?.();
              if (pos) {
                range = {
                  startLineNumber: pos.lineNumber,
                  startColumn: pos.column,
                  endLineNumber: pos.lineNumber,
                  endColumn: pos.column,
                };
              }
            }
          }

          if (range) {
            const replacedText = m.getValueInRange?.(range) || '';
            activeEd.focus?.();
            activeEd.pushUndoStop?.();
            const applied = activeEd.executeEdits('fastac', [
              { range, text: payload, forceMoveMarkers: true },
            ]);
            activeEd.pushUndoStop?.();
            const afterVal = m.getValue();
            const didChange =
              applied !== false &&
              (afterVal !== beforeVal || payload.length === 0 || replacedText === payload);

            if (didChange) {
              await this.saveAll();
              return {
                success: true,
                method: 'monaco-editor-executeEdits',
                mode,
                initialLength: beforeVal.length,
                newLength: afterVal.length,
                lines: cleanCode.split('\n').length,
                verified: true,
              };
            }
          }
        }
      } catch (e) {
        console.warn('[FastAC] Live editor cursor executeEdits warning:', e);
      }
    }

    // 1B. Direct Monaco Model pushEditOperations (atomic full replacement or model-level range edit)
    if (targetModel) {
      try {
        const beforeVal = targetModel.getValue();
        if (mode === 'replace') {
          const range = targetModel.getFullModelRange();
          targetModel.pushEditOperations([], [{ range, text: cleanCode }], () => null);
          let currentVal = targetModel.getValue();
          if ((!currentVal || currentVal.trim() !== cleanCode.trim()) && typeof targetModel.setValue === 'function') {
            targetModel.setValue(cleanCode);
            currentVal = targetModel.getValue();
          }
          await this.saveAll();
          const finalLen = currentVal.length;
          return {
            success: finalLen > 0 || cleanCode.length === 0,
            method: 'monaco-model-pushEditOperations',
            mode,
            initialLength: beforeVal.length,
            newLength: finalLen,
            lines: cleanCode.split('\n').length,
            verified: currentVal.trim() === cleanCode.trim(),
          };
        }

        let insertRange: any = null;
        let insertTextPayload = cleanCode;
        if (mode === 'start') {
          insertRange = { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 1 };
          insertTextPayload = `${cleanCode}\n`;
        } else if (mode === 'end') {
          const full = targetModel.getFullModelRange?.();
          if (full) {
            insertRange = {
              startLineNumber: full.endLineNumber,
              startColumn: full.endColumn,
              endLineNumber: full.endLineNumber,
              endColumn: full.endColumn,
            };
            insertTextPayload = `\n${cleanCode}`;
          }
        } else if (activeEd) {
          insertRange = activeEd.getSelection?.() || null;
          if (!insertRange) {
            const pos = activeEd.getPosition?.();
            if (pos) {
              insertRange = {
                startLineNumber: pos.lineNumber,
                startColumn: pos.column,
                endLineNumber: pos.lineNumber,
                endColumn: pos.column,
              };
            }
          }
        }

        if (insertRange) {
          const replacedText = targetModel.getValueInRange?.(insertRange) || '';
          targetModel.pushEditOperations([], [{ range: insertRange, text: insertTextPayload }], () => null);
          const afterVal = targetModel.getValue();
          if (afterVal !== beforeVal || insertTextPayload.length === 0 || replacedText === insertTextPayload) {
            await this.saveAll();
            return {
              success: true,
              method: 'monaco-model-pushEditOperations',
              mode,
              initialLength: beforeVal.length,
              newLength: afterVal.length,
              lines: cleanCode.split('\n').length,
              verified: true,
            };
          }
        }
      } catch (e) {
        console.warn('[FastAC] Monaco direct pushEditOperations warning:', e);
      }
    }

    // 2. Second Priority: Active Editor executeEdits for replace fallback
    if (mode === 'replace' && activeEd && typeof activeEd.executeEdits === 'function') {
      try {
        const m = activeEd.getModel?.();
        if (this.doesModelMatchTarget(m, targetFilename)) {
          const beforeVal = m.getValue();
          activeEd.executeEdits('fastac', [
            { range: m.getFullModelRange(), text: cleanCode, forceMoveMarkers: true },
          ]);
          if (m.getValue().trim() !== cleanCode.trim() && typeof m.setValue === 'function') {
            m.setValue(cleanCode);
          }
          await this.saveAll();
          const finalVal = m.getValue();
          return {
            success: finalVal.length > 0 || cleanCode.length === 0,
            method: 'monaco-editor-executeEdits',
            mode,
            initialLength: beforeVal.length,
            newLength: finalVal.length,
            lines: cleanCode.split('\n').length,
            verified: finalVal.trim() === cleanCode.trim(),
          };
        }
      } catch (e) {
        console.warn('[FastAC] Editor executeEdits warning:', e);
      }
    }

    if (!textarea) {
      return {
        success: false,
        error: 'Monaco inputarea textarea not located.',
        errorCode: 'INPUT_AREA_MISSING',
      };
    }

    // 3. Third Priority: DOM-level Wipe / Cursor Insert with Strict Before/After Verification
    const curActiveTab = this.getActiveTab();
    if (targetFilename && curActiveTab && !this.isMatchingFile(curActiveTab, targetFilename)) {
      console.error(
        `[FastAC] SAFETY GUARD: Active editor '${curActiveTab}' does not match target '${targetFilename}'. Aborting DOM insertion to prevent file contamination!`
      );
      return {
        success: false,
        error: `Active editor '${curActiveTab}' does not match target '${targetFilename}'`,
        errorCode: 'TARGET_MISMATCH',
        mode,
        initialLength: initialLen,
        newLength: initialLen,
        lines: 0,
        verified: false,
      };
    }

    // Never click top-left .view-lines in cursor/start/end modes (would clobber user's cursor!)
    this.ensureMonacoFocus(textarea, mode === 'replace');
    await new Promise((r) => setTimeout(r, 55));

    const isMac = navigator.platform.toUpperCase().includes('MAC');
    const selectAllEvt = new KeyboardEvent('keydown', {
      key: 'a',
      code: 'KeyA',
      keyCode: 65,
      which: 65,
      ctrlKey: !isMac,
      metaKey: isMac,
      bubbles: true,
      cancelable: true,
      composed: true,
    });
    const backspaceEvt = new KeyboardEvent('keydown', {
      key: 'Backspace',
      code: 'Backspace',
      keyCode: 8,
      which: 8,
      bubbles: true,
      cancelable: true,
      composed: true,
    });

    if (mode === 'replace') {
      let selectionConfirmed = false;
      const editorRoot = this.getPrimaryMonacoRoot();
      const preVisibleVal = this.readVisibleViewLines();
      const virtBefore = this.hasOffscreenVirtualContent(editorRoot);

      // Step A: Primary Buffer Wipe via Native VS Code Workbench Commands (focusing editor group first)
      if (win.workbench?.commands?.executeCommand) {
        try {
          await win.workbench.commands.executeCommand('workbench.action.focusActiveEditorGroup').catch(() => {});
          await new Promise((r) => setTimeout(r, 35));
          await win.workbench.commands.executeCommand('editor.action.selectAll');
          await new Promise((r) => setTimeout(r, 45));
          await win.workbench.commands.executeCommand('deleteLeft');
          await new Promise((r) => setTimeout(r, 55));
          let postVisible = this.readVisibleViewLines().trim();
          if (postVisible.length === 0 && virtBefore.hasOffscreen) {
            // Allow Monaco virtual scrollbar one layout tick to collapse after bulk deletion
            await new Promise((r) => setTimeout(r, 60));
            postVisible = this.readVisibleViewLines().trim();
          }
          const snapAfterDelete = editorRoot ? this.readVisibleLineEntriesWithNumbers(editorRoot) : null;
          const virtAfterDelete = this.hasOffscreenVirtualContent(editorRoot);
          if (postVisible.length === 0 && (!virtAfterDelete.hasOffscreen || (snapAfterDelete !== null && snapAfterDelete.maxLineNum <= 1))) {
            selectionConfirmed = true;
          } else {
            selectionConfirmed = false;
          }
        } catch (e) {
          console.warn('[FastAC] Workbench selectAll + deleteLeft error:', e);
        }
      }

      // Fallback: Verified Select All covering current live buffer bounds before wiping
      if (!selectionConfirmed) {
        const curVisibleVal = this.readVisibleViewLines();
        const curVirt = this.hasOffscreenVirtualContent(editorRoot);
        const curNormLen = curVisibleVal.replace(/\s+/g, '').length;
        const curHasContent = curNormLen > 0 || curVirt.hasOffscreen;

        if (!curHasContent) {
          selectionConfirmed = true;
        } else {
          const minExpectedCopyLen = Math.max(1, curNormLen);
          const strictVerify = curVirt.hasOffscreen || minExpectedCopyLen > 20;

          for (let attempt = 0; attempt < 2; attempt++) {
            this.ensureMonacoFocus(textarea, true);
            await new Promise((r) => setTimeout(r, attempt === 0 ? 55 : 90));
            if (win.workbench?.commands?.executeCommand) {
              await win.workbench.commands.executeCommand('editor.action.selectAll').catch(() => {});
            }
            textarea.dispatchEvent(selectAllEvt);
            await new Promise((r) => setTimeout(r, 60));
            if (this.isMonacoSelectionActive(textarea, minExpectedCopyLen, strictVerify, curVirt.hasOffscreen)) {
              selectionConfirmed = true;
              break;
            }
          }

          if (selectionConfirmed) {
            textarea.dispatchEvent(backspaceEvt);
            await new Promise((r) => setTimeout(r, 45));
            const remainingVisible = this.readVisibleViewLines().trim();
            if (remainingVisible.length > 0 || (this.hasOffscreenVirtualContent(editorRoot).hasOffscreen && remainingVisible.length > 0)) {
              try {
                if (win.workbench?.commands?.executeCommand) {
                  await win.workbench.commands.executeCommand('editor.action.selectAll').catch(() => {});
                }
                textarea.dispatchEvent(selectAllEvt);
                await new Promise((r) => setTimeout(r, 35));
                document.execCommand('delete', false);
              } catch {}
              await new Promise((r) => setTimeout(r, 40));
            }
          } else {
            return {
              success: false,
              error: 'Click once inside the CodeChef editor to give it focus, then click Replace in editor again (or press Ctrl+A, Ctrl+V).',
              errorCode: 'REPLACE_SELECTION_FAILED',
              mode,
              initialLength: initialLen,
              newLength: preVisibleVal.length,
              lines: 0,
              verified: false,
            };
          }
        }
      }
    } else {
      // Preserve live cursor cleanly, positioning at start/end via workbench if requested
      if (win.workbench?.commands?.executeCommand) {
        await win.workbench.commands.executeCommand('workbench.action.focusActiveEditorGroup').catch(() => {});
        if (mode === 'start') {
          await win.workbench.commands.executeCommand('cursorTop').catch(() => {});
        } else if (mode === 'end') {
          await win.workbench.commands.executeCommand('cursorBottom').catch(() => {});
        }
        await new Promise((r) => setTimeout(r, 35));
      }
    }

    const domBeforeInsert = this.getValue();
    const hasChangedFromBefore = (afterVal: string): boolean => {
      if (mode === 'replace') return afterVal.trim().length > 0 || cleanCode.length === 0;
      if (cleanCode.length === 0) return true;
      return afterVal !== domBeforeInsert;
    };

    // Step B1: Synthetic ClipboardEvent paste (preserves exact formatting without auto-indent compounding)
    let inserted = false;
    let methodUsed = 'dom-paste';
    try {
      textarea.focus({ preventScroll: true });
      const dt = new DataTransfer();
      dt.setData('text/plain', cleanCode);
      const pasteEvt = new ClipboardEvent('paste', {
        clipboardData: dt,
        bubbles: true,
        cancelable: true,
        composed: true,
      });
      textarea.dispatchEvent(pasteEvt);
      await new Promise((r) => setTimeout(r, 85));
      const afterB1 = this.getValue();
      if (hasChangedFromBefore(afterB1)) {
        inserted = true;
        methodUsed = 'synthetic-paste';
      }
    } catch (pasteErr) {
      console.warn('[FastAC] Synthetic paste notice:', pasteErr);
    }

    // Step B2: Native Workbench Snippet fallback (escaped for template syntax)
    if (!inserted && win.workbench?.commands?.executeCommand) {
      try {
        textarea.focus({ preventScroll: true });
        const safeSnippet = cleanCode.replace(/\\/g, '\\\\').replace(/\$/g, '\\$').replace(/\}/g, '\\}');
        await win.workbench.commands.executeCommand('editor.action.insertSnippet', { snippet: safeSnippet });
        await new Promise((r) => setTimeout(r, 75));
        const afterB2 = this.getValue();
        if (hasChangedFromBefore(afterB2)) {
          inserted = true;
          methodUsed = 'workbench-insertSnippet';
        }
      } catch (e) {
        console.warn('[FastAC] Workbench insertSnippet notice:', e);
      }
    }

    // Step B3: Standard DOM execCommand('insertText') Fallback
    if (!inserted) {
      try {
        textarea.focus({ preventScroll: true });
        const cmdOk = document.execCommand('insertText', false, cleanCode);
        await new Promise((r) => setTimeout(r, 65));
        const afterB3 = this.getValue();
        if (hasChangedFromBefore(afterB3) && (cmdOk || afterB3 !== domBeforeInsert)) {
          inserted = true;
          methodUsed = 'execCommand-insertText';
        }
      } catch (insertErr) {
        console.warn('[FastAC] execCommand insertText fallback notice:', insertErr);
      }
    }

    if (inserted) {
      await this.saveAll();
      if (mode === 'replace') {
        await this.deduplicateEditorContent(cleanCode);
      }
    }

    const finalVal = this.getValue();
    const hasContent = finalVal.trim().length > 0;
    const expectedNorm = cleanCode.replace(/\s+/g, '');
    const actualNorm = finalVal.replace(/\s+/g, '');

    if (mode !== 'replace') {
      const changed = inserted && (finalVal !== domBeforeInsert || cleanCode.length === 0);
      const snippetNorm = expectedNorm.slice(0, Math.min(24, expectedNorm.length));
      const verified = changed && (snippetNorm.length === 0 || actualNorm.includes(snippetNorm));
      return {
        success: changed,
        method: methodUsed,
        mode,
        initialLength: domBeforeInsert.length,
        newLength: finalVal.length,
        lines: cleanCode.split('\n').length,
        verified,
        error: changed
          ? undefined
          : 'Could not insert at cursor because the editor did not receive focus. Click at your target line in the editor and retry (or press Ctrl+V).',
        errorCode: changed ? undefined : 'CURSOR_INSERTION_FAILED',
      };
    }

    const matchesExpected =
      actualNorm === expectedNorm ||
      (expectedNorm.length > 0 && actualNorm.includes(expectedNorm.slice(0, Math.min(40, expectedNorm.length))));
    const hasChanged = finalVal !== domBeforeInsert || finalVal.trim() === cleanCode.trim();
    const success = hasContent && (hasChanged || matchesExpected || inserted);

    return {
      success,
      method: methodUsed,
      mode,
      initialLength: initialLen,
      newLength: Math.max(finalVal.length, inserted ? cleanCode.length : 0),
      lines: cleanCode.split('\n').length,
      verified: success && matchesExpected,
      error: success ? undefined : 'Editor buffer is empty after insertion. Please refresh or paste manually.',
    };
  }

  /**
   * Self-Healing Deduplication Guard:
   * Inspects editor contents and heals duplicate class/package declarations into a single pristine copy.
   */
  private async deduplicateEditorContent(expectedCode: string): Promise<void> {
    const val = this.getValue();
    if (!val || !expectedCode) return;

    const normVal = val.replace(/\s+/g, '');
    const normExp = expectedCode.replace(/\s+/g, '');
    if (normVal.length <= Math.floor(normExp.length * 1.15)) {
      return;
    }

    const activeOnly = val.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    const isBloatedDuplicate =
      normExp.length > 40 &&
      normVal.length > Math.floor(normExp.length * 1.35) &&
      (normVal.includes(normExp) || val.split('\n').length > expectedCode.split('\n').length + 10);

    // Check duplicate package or repeated identical class/type declarations outside comments
    const packageMatches = activeOnly.match(/^\s*package\s+[a-zA-Z0-9_.]+;/gm);
    const hasDuplicatePackage = !!(packageMatches && packageMatches.length >= 2);

    const classMatches = activeOnly.match(/^\s*(?:public\s+|static\s+|final\s+|abstract\s+)*(?:class|interface|record|enum)\s+([A-Za-z0-9_]+)/gm) || [];
    const seenClasses = new Set<string>();
    let hasDuplicateClass = false;
    for (const c of classMatches) {
      const name = c.trim().split(/\s+/).pop() || '';
      if (name && seenClasses.has(name)) {
        hasDuplicateClass = true;
        break;
      }
      if (name) seenClasses.add(name);
    }

    if (isBloatedDuplicate || hasDuplicatePackage || hasDuplicateClass) {
      console.warn('[FastAC] Detected duplicate code block in editor! Healing editor with single copy...');
      const monaco = this.getMonaco();
      if (monaco && typeof monaco.editor?.getModels === 'function') {
        try {
          const models = monaco.editor.getModels();
          const activeTab = this.getActiveTab();
          const target = models.find((m: any) => {
            const p = this.normalizeName(m.uri?.path || m.uri?.toString() || '');
            return activeTab && this.normalizeName(activeTab) === p;
          }) || models[0];
          if (target) {
            target.setValue(expectedCode);
            return;
          }
        } catch {}
      }

      const win = window as any;
      const textarea = this.getActiveTextarea();
      if (textarea) {
        try {
          textarea.focus();
          const isMac = navigator.platform.toUpperCase().includes('MAC');
          const selectAllEvt = new KeyboardEvent('keydown', {
            key: 'a',
            code: 'KeyA',
            keyCode: 65,
            which: 65,
            ctrlKey: !isMac,
            metaKey: isMac,
            bubbles: true,
            cancelable: true,
            composed: true,
          });
          const backspaceEvt = new KeyboardEvent('keydown', {
            key: 'Backspace',
            code: 'Backspace',
            keyCode: 8,
            which: 8,
            bubbles: true,
            cancelable: true,
            composed: true,
          });

          if (win.workbench?.commands?.executeCommand) {
            await win.workbench.commands.executeCommand('editor.action.selectAll');
          }
          textarea.dispatchEvent(selectAllEvt);
          await new Promise((r) => setTimeout(r, 30));

          textarea.dispatchEvent(backspaceEvt);
          try {
            document.execCommand('delete', false);
          } catch {}
          await new Promise((r) => setTimeout(r, 30));

          const dt = new DataTransfer();
          dt.setData('text/plain', expectedCode);
          const pasteEvent = new ClipboardEvent('paste', {
            clipboardData: dt,
            bubbles: true,
            cancelable: true,
          });
          textarea.dispatchEvent(pasteEvent);
          await new Promise((r) => setTimeout(r, 50));
        } catch (e) {
          console.warn('[FastAC] deduplicateEditorContent fallback warning:', e);
        }
      }
    }
  }

  public undo(): boolean {
    const win = window as unknown as VsCodeWindow;
    if (win.workbench?.commands?.executeCommand) {
      win.workbench.commands.executeCommand('undo');
      return true;
    }
    return false;
  }

  public redo(): boolean {
    const win = window as unknown as VsCodeWindow;
    if (win.workbench?.commands?.executeCommand) {
      win.workbench.commands.executeCommand('redo');
      return true;
    }
    return false;
  }

  // ==========================================
  // MULTI-FILE WORKSPACE ORCHESTRATION METHODS
  // ==========================================

  private stripVsCodeAriaDecorations(raw: string): string {
    let cleaned = (raw || '').trim();
    cleaned = cleaned.replace(
      /\s*[•·]\s*(?:\d+\s+(?:problems?|errors?|warnings?)\s+in\s+this\s+file|contains\s+emphasized\s+items|modified|readonly|untracked|ignored|deleted|added|renamed|git\b).*$/i,
      ''
    );
    cleaned = cleaned.replace(/,\s*(?:readonly|modified|pinned|preview|tab|file|java|class|document|folder)\s*$/i, '');
    cleaned = cleaned.replace(/,\s*\d+\s+(?:problems?|errors?|warnings?)\b.*$/i, '');
    return cleaned.trim();
  }

  public normalizeName(name: string): string {
    let raw = this.stripVsCodeAriaDecorations(name || '');
    try {
      raw = this.stripVsCodeAriaDecorations(decodeURIComponent(raw));
    } catch {}
    let clean = raw
      .split('/')
      .pop()
      ?.split('\\')
      .pop()
      ?.trim() || '';

    // Remove aria-label ", tab", ", file", ", Java", etc.
    clean = clean.replace(/,\s*(?:tab|file|java|class|document|folder)?\s*$/i, '');
    clean = clean.replace(/[,;]+$/, '');
    // Remove dirty dot indicator
    clean = clean.replace(/[\u25cf\u2022\*\.]\s*$/g, '');
    // Remove close button symbol (×, ✕, ✖, ⨉) or whitespace-separated close button 'x'/'X'
    clean = clean.replace(/[\u00d7\u2715\u2716\u2a09]\s*$/g, '');
    clean = clean.replace(/[\s\t]+[xX]$/g, '');
    // Remove trailing diagnostic problem count badge (e.g. "App.jsx 1")
    clean = clean.replace(/(\.[a-z0-9]+)[\s\t]+\d+\s*$/i, '$1');
    // Remove non-standard whitespace
    clean = clean.replace(/[\r\n\t]/g, ' ').replace(/\s+/g, ' ');
    // Strip leading icon font glyphs (Private Use Area & symbols) without eating valid ASCII filename letters!
    clean = clean.replace(/^[\uE000-\uF8FF\u2000-\u2BFF\s]+/, '');
    return clean.trim().toLowerCase();
  }

  public isMatchingFile(a: string, b: string): boolean {
    if (!a || !b) return false;
    const cleanA = this.cleanWorkspacePath(a);
    const cleanB = this.cleanWorkspacePath(b);
    const normA = this.normalizeName(cleanA || a);
    const normB = this.normalizeName(cleanB || b);
    if (normA === normB) return true;

    // Direct path equality or full suffix match before basename fallback
    const slashA = (cleanA || normA).replace(/\\/g, '/').toLowerCase();
    const slashB = (cleanB || normB).replace(/\\/g, '/').toLowerCase();
    if (slashA === slashB || slashA.endsWith('/' + slashB) || slashB.endsWith('/' + slashA)) {
      return true;
    }

    // Only compare bare basenames when at least one side has no directory path
    const baseA = slashA.split('/').pop() || slashA;
    const baseB = slashB.split('/').pop() || slashB;
    const hasDirA = slashA.includes('/');
    const hasDirB = slashB.includes('/');
    if (!hasDirA || !hasDirB) {
      if (baseA === baseB) return true;
    }

    // Extension-less comparison ONLY if one side lacks an extension and directories do not conflict
    const hasExtA = /\.[a-z0-9]+$/i.test(baseA);
    const hasExtB = /\.[a-z0-9]+$/i.test(baseB);
    if (hasExtA !== hasExtB && (!hasDirA || !hasDirB)) {
      const noExtA = baseA.replace(/\.[a-z0-9]+$/i, '');
      const noExtB = baseB.replace(/\.[a-z0-9]+$/i, '');
      if (noExtA && noExtB && noExtA === noExtB) return true;
    }

    return false;
  }

  public getDisplayName(name: string): string {
    let clean = this.stripVsCodeAriaDecorations(name || '')
      .split('/')
      .pop()
      ?.split('\\')
      .pop()
      ?.trim() || '';

    clean = clean.replace(/,\s*tab\s*$/i, '');
    clean = clean.replace(/[\u25cf\u2022\*]\s*$/g, '');
    clean = clean.replace(/[\u00d7\u2715\u2716\u2a09]\s*$/g, '');
    clean = clean.replace(/[\s\t]+[xX]$/g, '');
    clean = clean.replace(/(\.[a-z0-9]+)[\s\t]+\d+\s*$/i, '$1');
    clean = clean.replace(/[\r\n\t]/g, ' ').replace(/\s+/g, ' ');
    clean = clean.replace(/^[\uE000-\uF8FF\u2000-\u2BFF\s]+/, '');
    return clean.trim();
  }

  public getOpenTabs(): WorkspaceTabInfo[] {
    // 1. Strict editor tabs scoping: only query inside .monaco-workbench .part.editor / .editor-group-container
    let tabNodes: HTMLElement[] = [];

    const editorGroupTabs = Array.from(
      document.querySelectorAll(
        '.monaco-workbench .part.editor .tabs-container .tab, .monaco-workbench .editor-group-container .tabs-container .tab'
      )
    ) as HTMLElement[];

    if (editorGroupTabs.length > 0) {
      tabNodes = editorGroupTabs;
    } else {
      const wideTabs = Array.from(
        document.querySelectorAll('.monaco-workbench .tabs-and-actions-container .tab, .monaco-workbench .tabs-container .tab')
      ) as HTMLElement[];
      tabNodes = wideTabs;
    }

    if (tabNodes.length === 0) {
      tabNodes = Array.from(
        document.querySelectorAll('.monaco-workbench .tab[role="tab"], .monaco-workbench [role="tablist"] [role="tab"]')
      ).filter((el) => {
        return !el.closest('.part.activitybar, .part.panel, .part.statusbar, #activitybar, .part.sidebar, .pane-header');
      }) as HTMLElement[];
    }

    // Safety: exclude anything outside .part.editor if .part.editor is present
    const editorPart = document.querySelector('.part.editor');
    if (editorPart && tabNodes.length > 0) {
      const strictlyInside = tabNodes.filter((el) => editorPart.contains(el));
      if (strictlyInside.length > 0) {
        tabNodes = strictlyInside;
      }
    }

    const seen = new Set<string>();
    const result: WorkspaceTabInfo[] = [];
    const CODE_EXT_REGEX = /\.(java|cs|csproj|sln|razor|py|cpp|cc|c|h|hpp|js|jsx|ts|tsx|html|css|json|xml|sql|txt|md|properties|gradle|kt|swift|rb|go|rs|php)$/i;

    for (const tab of tabNodes) {
      const resourceName = this.stripVsCodeAriaDecorations(tab.getAttribute('data-resource-name') || '');
      // Query .label-name BEFORE generic [class*="label"] so outer .monaco-icon-label doesn't drag in problem badge digits
      const exactLabelEl = tab.querySelector(
        '.monaco-icon-name-container .label-name, a.label-name, .label-name, .tab-label'
      ) as HTMLElement | null;
      const tabAriaLabel = this.stripVsCodeAriaDecorations(tab.getAttribute('aria-label') || '');
      const rawName =
        resourceName ||
        exactLabelEl?.innerText?.trim() ||
        tabAriaLabel ||
        this.stripVsCodeAriaDecorations(tab.getAttribute('title') || '') ||
        tab.innerText?.trim() ||
        '';
      const fileName = this.normalizeName(rawName);

      // Extract accurate full relative workspace path from .monaco-icon-label, stripping problem/git decorations
      const fullPathRaw = tab.querySelector('.monaco-icon-label')?.getAttribute('aria-label') || '';
      const cleanFullPath = this.cleanWorkspacePath(fullPathRaw);
      const dedupeKey = (cleanFullPath || fileName).toLowerCase();

      // CRITICAL: Reject tabs that do not have a source code file extension (e.g. explorer, problems, terminal)
      if (!fileName || !CODE_EXT_REGEX.test(fileName) || seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);

      const displayName = resourceName || this.getDisplayName(rawName);
      const isActive =
        tab.classList.contains('active') ||
        tab.getAttribute('aria-selected') === 'true' ||
        tab.classList.contains('tab-selected') ||
        (tab.className && (tab.className.includes('active') || tab.className.includes('selected'))) ||
        tab.getAttribute('data-active') === 'true';

      result.push({
        fileName,
        displayName,
        fullPath: cleanFullPath || undefined,
        isActive,
        element: tab,
      });
    }

    return result;
  }

  public getActiveBreadcrumbPath(): string | null {
    const breadcrumbItems = Array.from(
      document.querySelectorAll(
        '.breadcrumbs-control .monaco-breadcrumb-item, .monaco-breadcrumbs [role="listitem"], .monaco-breadcrumb-item'
      )
    ) as HTMLElement[];
    if (breadcrumbItems.length === 0) return null;

    const segments: string[] = [];
    for (const item of breadcrumbItems) {
      const iconAria = item.querySelector('.monaco-icon-label')?.getAttribute('aria-label') || '';
      if (iconAria) {
        const cleanedAria = this.cleanWorkspacePath(iconAria);
        if (cleanedAria && /\.[a-zA-Z0-9]+$/i.test(cleanedAria)) {
          return cleanedAria;
        }
      }
      const labelEl = item.querySelector('.label-name, .monaco-icon-label-name') as HTMLElement | null;
      const segText = this.stripVsCodeAriaDecorations((labelEl?.innerText || item.innerText || '').trim())
        .replace(/^[\u25cf\u2022\*\>\/\\\s]+|[\u25cf\u2022\*\>\/\\\s]+$/g, '')
        .trim();
      if (!segText || segText === '…' || segText === '...') break;
      segments.push(segText);
      if (/\.[a-zA-Z0-9]+$/i.test(segText)) {
        return segments.join('/');
      }
    }
    return null;
  }

  public getActiveTab(): string | null {
    // 1. First Priority: Active Breadcrumbs file segment (ignores trailing outline symbols / overflow '…')
    const breadcrumbItems = Array.from(
      document.querySelectorAll(
        '.breadcrumbs-control .monaco-breadcrumb-item, .monaco-breadcrumbs [role="listitem"], .monaco-breadcrumb-item'
      )
    ) as HTMLElement[];

    if (breadcrumbItems.length > 0) {
      for (let i = breadcrumbItems.length - 1; i >= 0; i--) {
        const labelEl = breadcrumbItems[i]?.querySelector('.label-name, .monaco-icon-label-name') as HTMLElement | null;
        const text = this.stripVsCodeAriaDecorations((labelEl?.innerText || breadcrumbItems[i]?.innerText || '').trim());
        const clean = text.replace(/^[\u25cf\u2022\*\>\/\\\s]+|[\u25cf\u2022\*\>\/\\\s]+$/g, '').trim();
        if (clean && /\.[a-zA-Z0-9]+$/i.test(clean)) {
          return this.getDisplayName(clean);
        }
      }
    }

    // 2. Second Priority: Open Tabs list
    const tabs = this.getOpenTabs();
    const active = tabs.find((t) => t.isActive);
    if (active) return active.displayName || active.fileName;

    // 3. Third Priority: Active textarea aria-label
    const textarea = this.getActiveTextarea();
    if (textarea) {
      const ariaLabel = textarea.getAttribute('aria-label') || '';
      const cleanAria = ariaLabel.replace(/,\s*(editor|tab)\s*$/i, '').trim();
      if (cleanAria && /\.[a-z0-9]+$/i.test(cleanAria)) {
        return cleanAria;
      }
    }

    return null;
  }

  public async switchTab(fileName: string): Promise<boolean> {
    const targetRef = this.cleanWorkspacePath(fileName) || this.normalizeName(fileName);
    const targetClean = this.normalizeName(fileName);
    if (!targetClean) return false;

    const tabs = this.getOpenTabs();
    // Check if already on this tab (preferring full path match to avoid basename collisions across folders)
    const activeTabObj = tabs.find((t) => t.isActive);
    const curActive = activeTabObj?.fullPath || this.getActiveTab() || '';
    if (this.isMatchingFile(curActive, targetRef)) {
      return true;
    }

    const tabIdx = tabs.findIndex(
      (t) => this.isMatchingFile(t.fullPath || t.displayName || t.fileName, targetRef)
    );
    const target = tabIdx >= 0 ? tabs[tabIdx] : null;

    // Layer 1: VS Code Native Workbench Command (1-indexed)
    const win = window as any;
    if (win.workbench?.commands?.executeCommand && tabIdx >= 0 && tabIdx < 9) {
      try {
        await win.workbench.commands.executeCommand(`workbench.action.openEditorAtIndex${tabIdx + 1}`);
        await new Promise((r) => setTimeout(r, 150));
        const activeAfterCmd = this.getActiveTab() || '';
        if (this.isMatchingFile(activeAfterCmd, targetRef)) {
          return true;
        }
      } catch (cmdErr) {
        console.warn('[FastAC] openEditorAtIndex warning:', cmdErr);
      }
    }

    // Layer 2: Synthetic Mouse Interaction with proper button and which codes
    if (target) {
      const tabEl = target.element;
      const clickTarget = (tabEl.querySelector('.label-name, .tab-label, .monaco-icon-label') as HTMLElement) || tabEl;

      try {
        tabEl.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      } catch {}

      const rect = clickTarget.getBoundingClientRect();
      const x = rect.left > 0 ? rect.left + rect.width / 2 : window.innerWidth / 2;
      const y = rect.top > 0 ? rect.top + rect.height / 2 : 100;
      const win = tabEl.ownerDocument.defaultView || window;
      const mouseOpts = {
        bubbles: true,
        cancelable: true,
        view: win,
        clientX: x,
        clientY: y,
        button: 0,
        buttons: 1,
        which: 1,
      };

      const pointerOpts = {
        ...mouseOpts,
        pointerId: 1,
        pointerType: 'mouse',
        isPrimary: true,
      };

      // Dispatch one clean focused event sequence directly to clickTarget
      clickTarget.dispatchEvent(new PointerEvent('pointerdown', pointerOpts));
      clickTarget.dispatchEvent(new MouseEvent('mousedown', mouseOpts));
      clickTarget.dispatchEvent(new PointerEvent('pointerup', { ...pointerOpts, buttons: 0 }));
      clickTarget.dispatchEvent(new MouseEvent('mouseup', { ...mouseOpts, buttons: 0 }));
      clickTarget.dispatchEvent(new MouseEvent('click', { ...mouseOpts, buttons: 0 }));
      try { clickTarget.click(); } catch {}

      // Wait and verify active status (poll up to 600ms)
      const start = Date.now();
      while (Date.now() - start < 600) {
        const activeTabName = this.normalizeName(this.getActiveTab() || '');
        if (
          tabEl.classList.contains('active') ||
          tabEl.getAttribute('aria-selected') === 'true' ||
          activeTabName === targetClean ||
          activeTabName.replace(/\.[a-z0-9]+$/i, '') === targetClean.replace(/\.[a-z0-9]+$/i, '')
        ) {
          await new Promise((resolve) => setTimeout(resolve, 80));
          return true;
        }
        await new Promise((resolve) => setTimeout(resolve, 35));
      }
    }

    // Layer 3: Breadcrumbs Picker Fallback (for unopened sibling files)
    const openedFromBreadcrumbs = await this.openFileViaBreadcrumbs(fileName);
    if (openedFromBreadcrumbs) {
      await new Promise((r) => setTimeout(r, 200));
      const finalActive = this.normalizeName(this.getActiveTab() || '');
      if (
        finalActive === targetClean ||
        finalActive.replace(/\.[a-z0-9]+$/i, '') === targetClean.replace(/\.[a-z0-9]+$/i, '')
      ) {
        return true;
      }
    }

    // Layer 4: Workspace Explorer Tree Fallback
    console.warn(`[FastAC] Direct tab click did not activate ${fileName}, falling back to Explorer tree...`);
    const openedFromTree = await this.openWorkspaceFile(fileName);
    if (openedFromTree) {
      await new Promise((r) => setTimeout(r, 200));
      const finalActive = this.normalizeName(this.getActiveTab() || '');
      return (
        finalActive === targetClean ||
        finalActive.replace(/\.[a-z0-9]+$/i, '') === targetClean.replace(/\.[a-z0-9]+$/i, '')
      );
    }

    return false;
  }

  private dispatchDomClick(el: HTMLElement): void {
    const rect = el.getBoundingClientRect();
    const x = rect.left > 0 ? rect.left + rect.width / 2 : window.innerWidth / 2;
    const y = rect.top > 0 ? rect.top + rect.height / 2 : 100;
    const win = el.ownerDocument?.defaultView || window;
    const mouseOpts = { bubbles: true, cancelable: true, view: win, clientX: x, clientY: y, button: 0, buttons: 1, which: 1 };
    const pointerOpts = { ...mouseOpts, pointerId: 1, pointerType: 'mouse', isPrimary: true };

    el.dispatchEvent(new PointerEvent('pointerdown', pointerOpts));
    el.dispatchEvent(new MouseEvent('mousedown', mouseOpts));
    el.dispatchEvent(new PointerEvent('pointerup', { ...pointerOpts, buttons: 0 }));
    el.dispatchEvent(new MouseEvent('mouseup', { ...mouseOpts, buttons: 0 }));
    el.dispatchEvent(new MouseEvent('click', { ...mouseOpts, buttons: 0 }));
    try { el.click(); } catch {}
  }

  private closeBreadcrumbsPicker(): void {
    const esc = new KeyboardEvent('keydown', {
      key: 'Escape',
      code: 'Escape',
      keyCode: 27,
      which: 27,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(esc);
    document.dispatchEvent(esc);
    (document.activeElement as HTMLElement | null)?.dispatchEvent?.(esc);
  }

  private getRowFileName(row: HTMLElement): string {
    const labelEl = row.querySelector('.label-name, .monaco-icon-label-name, .monaco-icon-label') as HTMLElement | null;
    const rawText = labelEl?.innerText?.trim() || row.getAttribute('aria-label')?.split(',')[0]?.trim() || row.innerText?.trim() || '';
    return this.normalizeName(rawText);
  }

  /**
   * Opens an unopened sibling file via the VS Code breadcrumbs picker dropdown.
   */
  public async openFileViaBreadcrumbs(fileName: string): Promise<boolean> {
    const targetClean = this.normalizeName(fileName);
    if (!targetClean) return false;

    const curActive = this.normalizeName(this.getActiveTab() || '');
    if (this.isMatchingFile(curActive, targetClean)) return true;

    const breadcrumbItems = Array.from(
      document.querySelectorAll(
        '.breadcrumbs-control .monaco-breadcrumb-item, .monaco-breadcrumbs [role="listitem"], .monaco-breadcrumb-item'
      )
    ) as HTMLElement[];
    if (breadcrumbItems.length === 0) return false;

    const trigger = breadcrumbItems[breadcrumbItems.length - 1];
    this.dispatchDomClick(trigger);
    await new Promise((r) => setTimeout(r, 150));

    let picker = document.querySelector('.monaco-breadcrumbs-picker');
    if (!picker && breadcrumbItems.length >= 2) {
      const folderTrigger = breadcrumbItems[breadcrumbItems.length - 2];
      this.dispatchDomClick(folderTrigger);
      await new Promise((r) => setTimeout(r, 150));
      picker = document.querySelector('.monaco-breadcrumbs-picker');
    }

    if (!picker) return false;

    const rows = Array.from(picker.querySelectorAll('.monaco-list-row')) as HTMLElement[];
    let targetRow: HTMLElement | null = null;
    for (const r of rows) {
      const rName = this.getRowFileName(r);
      if (this.isMatchingFile(rName, targetClean)) {
        targetRow = r;
        break;
      }
    }

    if (targetRow) {
      this.dispatchDomClick(targetRow);
      await new Promise((r) => setTimeout(r, 250));
      this.closeBreadcrumbsPicker();
      return true;
    }

    this.closeBreadcrumbsPicker();
    return false;
  }

  /**
   * Auto-discovers and opens unopened sibling source files via VS Code Breadcrumbs picker.
   * Breadcrumbs (.breadcrumbs-control) are located in .part.editor and remain active
   * even when the Explorer sidebar is collapsed (0px width) in CodeChef's split layout.
   */
  public async autoDiscoverViaBreadcrumbs(): Promise<string[]> {
    const CODE_EXT_REGEX = VsCodeWebAdapter.SOURCE_EXT_REGEX;
    const openedFiles: string[] = [];

    const breadcrumbsBar = document.querySelector('.breadcrumbs-control, .monaco-breadcrumbs');
    if (!breadcrumbsBar) return openedFiles;

    const getTrigger = (): HTMLElement | null => {
      const items = Array.from(
        document.querySelectorAll(
          '.breadcrumbs-control .monaco-breadcrumb-item, .monaco-breadcrumbs [role="listitem"], .monaco-breadcrumb-item'
        )
      ) as HTMLElement[];
      if (items.length === 0) return null;
      // Pick the filename breadcrumb item rather than trailing outline symbols / overflow '…'
      for (let i = items.length - 1; i >= 0; i--) {
        const txt = this.stripVsCodeAriaDecorations(
          ((items[i].querySelector('.label-name, .monaco-icon-label-name') as HTMLElement | null)?.innerText ||
            items[i].innerText ||
            '').trim()
        );
        if (/\.[a-zA-Z0-9]+$/i.test(txt)) {
          return items[i];
        }
      }
      return items[items.length - 1];
    };

    // Up to 15 iterations to discover unopened sibling files
    for (let iter = 0; iter < 15; iter++) {
      const openTabs = this.getOpenTabs();
      const openNames = new Set(openTabs.map((t) => this.normalizeName(t.fileName).toLowerCase()));

      const trigger = getTrigger();
      if (!trigger) break;

      this.dispatchDomClick(trigger);
      await new Promise((r) => setTimeout(r, 150));

      const picker = document.querySelector('.monaco-breadcrumbs-picker');
      if (!picker) break;

      const rows = Array.from(picker.querySelectorAll('.monaco-list-row')) as HTMLElement[];
      if (rows.length === 0) {
        this.closeBreadcrumbsPicker();
        await new Promise((r) => setTimeout(r, 60));
        break;
      }

      let unopenedRow: HTMLElement | null = null;
      let unopenedName = '';

      for (const row of rows) {
        const normName = this.getRowFileName(row);
        if (
          CODE_EXT_REGEX.test(normName) &&
          this.isHarvestableProjectFile(normName) &&
          !openNames.has(normName.toLowerCase())
        ) {
          unopenedRow = row;
          unopenedName = normName;
          break;
        }
      }

      if (!unopenedRow) {
        this.closeBreadcrumbsPicker();
        await new Promise((r) => setTimeout(r, 60));
        break;
      }

      console.log(`[FastAC] Auto-opening sibling project file via breadcrumbs: ${unopenedName}`);
      this.dispatchDomClick(unopenedRow);
      openedFiles.push(unopenedName);
      await new Promise((r) => setTimeout(r, 250));
    }

    this.closeBreadcrumbsPicker();
    return openedFiles;
  }

  private static readonly SOURCE_EXT_REGEX =
    /\.(java|cs|csproj|sln|razor|py|cpp|cc|c|h|hpp|js|jsx|ts|tsx|html|css|json|xml|sql|properties|gradle|kt|swift|rb|go|rs|php)$/i;

  private static readonly IGNORED_TREE_DIRS = new Set([
    'node_modules',
    '.git',
    '.m2',
    '.mvn',
    '.nuget',
    'target',
    'build',
    'dist',
    'out',
    '.next',
    '.nuxt',
    '.turbo',
    '__pycache__',
    '.pytest_cache',
    '.venv',
    'venv',
    'classes',
    'test-classes',
    'generated-sources',
    'generated-test-sources',
    'maven-status',
    '.idea',
    '.vscode',
    'coverage',
    'bin',
    'obj',
    'testresults',
  ]);

  private static readonly IGNORED_HARVEST_FILE_REGEX =
    /^(?:\.|mvnw(?:\.cmd)?$|gradlew(?:\.bat)?$|package-lock\.json$|yarn\.lock$|pnpm-lock\.yaml$|npm-shrinkwrap\.json$|help\.md$|readme\.md$|eslint\.config\.(?:js|mjs|cjs|ts)$|prettier\.config\.(?:js|mjs|cjs)$|stylelint\.config\.(?:js|mjs|cjs)$|postcss\.config\.(?:js|mjs|cjs)$|tailwind\.config\.(?:js|ts|mjs|cjs)$|babel\.config\.(?:js|json)$|webpack\.config\.(?:js|ts)$|rollup\.config\.(?:js|ts|mjs)$|craco\.config\.js$|vite\.config\.(?:js|ts|mjs|mts)$|vitest\.config\.(?:js|ts|mjs)$|jest\.config\.(?:js|ts|mjs)$|tsconfig(?:\.[^.]+)?\.json$|jsconfig\.json$|.*\.(?:log|xml|md|lock|jar|class|dll|exe|pdb)$)/i;

  private cleanWorkspacePath(raw: string): string {
    return this.stripVsCodeAriaDecorations(raw)
      .replace(/^~[\\\/]workspace[\\\/]/i, '')
      .replace(/^~[\\\/]/, '')
      .replace(/^\/home\/[^\/]+\/workspace[\\\/]/i, '')
      .replace(/^[\\\/]+/, '')
      .trim();
  }

  private getScopedTreeRows(): HTMLElement[] {
    const strict = Array.from(
      document.querySelectorAll('.explorer-viewlet [role="tree"] .monaco-list-rows > .monaco-list-row[role="treeitem"]')
    ) as HTMLElement[];
    const rows =
      strict.length > 0
        ? strict
        : (Array.from(
            document.querySelectorAll('.monaco-list[role="tree"] .monaco-list-rows > .monaco-list-row[role="treeitem"]')
          ) as HTMLElement[]);
    return rows.filter((r) => !r.closest('.monaco-tree-sticky-container'));
  }

  private parseTreeRow(r: HTMLElement): WorkspaceTreeFile & { isCollapsed: boolean } {
    const labelNameEl = r.querySelector('.monaco-icon-name-container .label-name, .label-name, .monaco-icon-label-name') as HTMLElement | null;
    const labelText = labelNameEl?.innerText?.trim() || '';
    const ariaLabel = this.stripVsCodeAriaDecorations(r.getAttribute('aria-label') || '');
    const rawText = labelText || ariaLabel.split(',')[0].trim() || r.innerText.trim().split('\n')[0].trim();
    const name = this.normalizeName(rawText);
    const iconLabel = r.querySelector('.monaco-icon-label.explorer-item, .monaco-icon-label');
    const rawFullPath = iconLabel?.getAttribute('aria-label') || '';
    const fullPath = this.cleanWorkspacePath(rawFullPath) || undefined;
    const expandedAttr = r.getAttribute('aria-expanded');
    const twistie = r.querySelector('.monaco-tl-twistie') as HTMLElement | null;
    const isFolder =
      r.classList.contains('expanded') ||
      r.classList.contains('collapsed') ||
      expandedAttr !== null ||
      Boolean(twistie?.classList.contains('collapsible'));
    const isCollapsed = expandedAttr === 'false' || Boolean(twistie?.classList.contains('collapsed'));
    const level = parseInt(r.getAttribute('aria-level') || '1', 10);
    return {
      name,
      fullPath,
      isFolder,
      isCollapsed,
      level,
      element: r,
    };
  }

  private isIgnoredDirectoryPath(pathOrName: string, allowTargetName?: string): boolean {
    const norm = this.cleanWorkspacePath(pathOrName).replace(/\\/g, '/').toLowerCase();
    const targetLower = allowTargetName ? this.cleanWorkspacePath(allowTargetName).toLowerCase() : '';
    const segments = norm.split('/').filter(Boolean);
    for (const seg of segments) {
      if (targetLower && (targetLower.includes(`/${seg}/`) || targetLower.startsWith(`${seg}/`))) {
        continue;
      }
      if (seg.startsWith('.') || VsCodeWebAdapter.IGNORED_TREE_DIRS.has(seg)) {
        return true;
      }
    }
    return false;
  }

  private isExplorerVisible(): boolean {
    const workbench = document.querySelector('.monaco-workbench');
    if (!workbench || workbench.classList.contains('nosidebar')) return false;
    const sidebar = document.getElementById('workbench.parts.sidebar');
    if (!sidebar || sidebar.getBoundingClientRect().width <= 20) return false;
    return !!document.querySelector('.explorer-viewlet [role="tree"] .monaco-list-rows');
  }

  private findRailToggleButton(testId: string, ariaLabel: string): HTMLElement | null {
    const svg = document.querySelector(`svg[data-testid="${testId}"], svg[aria-label="${ariaLabel}"]`);
    if (!svg) return null;
    return (svg.closest('button, [role="button"], [class*="actionButton"]') as HTMLElement | null) || svg.parentElement;
  }

  private async ensureExplorerOpen(): Promise<() => Promise<void>> {
    if (this.isExplorerVisible()) {
      return async () => {};
    }

    const folderBtn = this.findRailToggleButton('FolderIcon', 'File Explorer');
    const statementBtn = this.findRailToggleButton('ErrorOutlineIcon', 'Problem Statement');
    const wasStatementActive = Boolean(
      statementBtn &&
        (/active/i.test(statementBtn.className || '') ||
          statementBtn.getAttribute('aria-pressed') === 'true' ||
          statementBtn.getAttribute('aria-selected') === 'true')
    );

    const win = window as any;
    let triggered = false;
    if (folderBtn) {
      this.dispatchDomClick(folderBtn);
      triggered = true;
    } else {
      const activityExplorer = document.querySelector(
        '.part.activitybar .action-item a[aria-label*="Explorer"], .part.activitybar [role="tab"][aria-label*="Explorer"]'
      ) as HTMLElement | null;
      if (activityExplorer) {
        this.dispatchDomClick(activityExplorer);
        triggered = true;
      } else if (win.workbench?.commands?.executeCommand) {
        try {
          await win.workbench.commands.executeCommand('workbench.view.explorer');
          triggered = true;
        } catch {}
      }
    }

    if (triggered) {
      const deadline = Date.now() + 1400;
      while (Date.now() < deadline) {
        if (this.isExplorerVisible() && this.getScopedTreeRows().length > 0) {
          await new Promise((r) => setTimeout(r, 140));
          break;
        }
        await new Promise((r) => setTimeout(r, 60));
      }
    }

    return async () => {
      if (wasStatementActive && statementBtn) {
        this.dispatchDomClick(statementBtn);
        await new Promise((r) => setTimeout(r, 150));
        return;
      }
      if (this.isExplorerVisible()) {
        if (folderBtn) {
          this.dispatchDomClick(folderBtn);
          await new Promise((r) => setTimeout(r, 150));
        } else if (win.workbench?.commands?.executeCommand) {
          try {
            await win.workbench.commands.executeCommand('workbench.action.closeSidebar');
          } catch {}
        }
      }
    };
  }

  private async openTreeRowElement(row: HTMLElement, expectedMatchName?: string): Promise<boolean> {
    const targetEl = (row.querySelector('.monaco-icon-label') as HTMLElement) || row;
    try {
      targetEl.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    } catch {}

    const rect = targetEl.getBoundingClientRect();
    const x = rect.left > 0 ? rect.left + rect.width / 2 : window.innerWidth / 2;
    const y = rect.top > 0 ? rect.top + rect.height / 2 : 100;
    const win = targetEl.ownerDocument?.defaultView || window;
    const opts = {
      bubbles: true,
      cancelable: true,
      view: win,
      clientX: x,
      clientY: y,
      button: 0,
      buttons: 1,
    };

    targetEl.dispatchEvent(new PointerEvent('pointerdown', opts));
    targetEl.dispatchEvent(new MouseEvent('mousedown', opts));
    targetEl.dispatchEvent(new PointerEvent('pointerup', { ...opts, buttons: 0 }));
    targetEl.dispatchEvent(new MouseEvent('mouseup', { ...opts, buttons: 0 }));
    targetEl.dispatchEvent(new MouseEvent('click', { ...opts, buttons: 0 }));

    targetEl.dispatchEvent(new PointerEvent('pointerdown', opts));
    targetEl.dispatchEvent(new MouseEvent('mousedown', opts));
    targetEl.dispatchEvent(new PointerEvent('pointerup', { ...opts, buttons: 0 }));
    targetEl.dispatchEvent(new MouseEvent('mouseup', { ...opts, buttons: 0 }));
    targetEl.dispatchEvent(new MouseEvent('click', { ...opts, buttons: 0 }));
    targetEl.dispatchEvent(new MouseEvent('dblclick', { ...opts, buttons: 0 }));
    try { targetEl.click(); } catch {}

    if (!expectedMatchName) {
      await new Promise((resolve) => setTimeout(resolve, 260));
      return true;
    }

    const deadline = Date.now() + 900;
    while (Date.now() < deadline) {
      const active = this.getActiveTab() || '';
      const openTabs = this.getOpenTabs();
      if (
        this.isMatchingFile(active, expectedMatchName) ||
        openTabs.some((t) => this.isMatchingFile(t.fullPath || t.fileName, expectedMatchName))
      ) {
        await new Promise((r) => setTimeout(r, 120));
        return true;
      }
      await new Promise((r) => setTimeout(r, 60));
    }
    return false;
  }

  private isHarvestableProjectFile(fileName: string, fullPath?: string): boolean {
    const base = (fileName || '').split('/').pop()?.split('\\').pop()?.trim() || '';
    if (!base || !VsCodeWebAdapter.SOURCE_EXT_REGEX.test(base)) return false;
    if (VsCodeWebAdapter.IGNORED_HARVEST_FILE_REGEX.test(base.toLowerCase())) return false;
    if (fullPath && this.isIgnoredDirectoryPath(fullPath)) return false;
    return true;
  }

  private async expandTreeFolderRow(rawRow: HTMLElement): Promise<boolean> {
    const isExpandedNow = () =>
      rawRow.getAttribute('aria-expanded') === 'true' || rawRow.classList.contains('expanded');

    try {
      rawRow.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    } catch {}

    // Strategy 1: Click twistie element and wait for aria-expanded flip
    const twistie = (rawRow.querySelector('.monaco-tl-twistie') as HTMLElement) || rawRow;
    this.dispatchDomClick(twistie);
    for (let i = 0; i < 6; i++) {
      await new Promise((r) => setTimeout(r, 65));
      if (isExpandedNow()) {
        await new Promise((r) => setTimeout(r, 90));
        return true;
      }
    }

    // Strategy 2: Focus tree row + ArrowRight / label click fallback
    const rowLabel = (rawRow.querySelector('.monaco-icon-label') as HTMLElement) || rawRow;
    this.dispatchDomClick(rowLabel);
    await new Promise((r) => setTimeout(r, 50));
    if (!isExpandedNow()) {
      rawRow.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'ArrowRight',
          code: 'ArrowRight',
          keyCode: 39,
          which: 39,
          bubbles: true,
          cancelable: true,
        })
      );
      for (let i = 0; i < 6; i++) {
        await new Promise((r) => setTimeout(r, 65));
        if (isExpandedNow()) {
          await new Promise((r) => setTimeout(r, 90));
          return true;
        }
      }
    }

    return isExpandedNow();
  }

  private async closeTabElement(tabEl: HTMLElement): Promise<boolean> {
    if (!tabEl || tabEl.classList.contains('dirty')) return false;
    const closeBtn = tabEl.querySelector(
      '.tab-actions-container .action-label, [aria-label*="Close"], .codicon-close'
    ) as HTMLElement | null;
    if (!closeBtn) return false;
    this.dispatchDomClick(closeBtn);
    await new Promise((r) => setTimeout(r, 65));
    return true;
  }

  private async scanExplorerTreeAndOpen(options: {
    targetFile?: string;
    openAllSourceFiles?: boolean;
    maxOpens?: number;
    budgetMs?: number;
  }): Promise<{ openedTarget: boolean; openedCount: number }> {
    const scrollable = document.querySelector('.explorer-viewlet .monaco-scrollable-element') as HTMLElement | null;
    const prevScroll = scrollable ? scrollable.scrollTop : 0;
    if (scrollable) {
      scrollable.scrollTop = 0;
      await new Promise((r) => setTimeout(r, 60));
    }

    const startedAt = Date.now();
    const budgetMs = options.budgetMs ?? 6500;
    const maxOpens = options.maxOpens ?? 15;
    const maxFolderExpansions = 60;
    const maxSweeps = Math.max(90, maxFolderExpansions * 3);
    const attemptedFolders = new Set<string>();
    const attemptedFiles = new Set<string>();
    let expandedCount = 0;
    let openedCount = 0;

    for (let sweep = 0; sweep < maxSweeps; sweep++) {
      if (Date.now() - startedAt > budgetMs) break;

      const rows = this.getScopedTreeRows();
      if (rows.length === 0) break;

      let expandedThisPass = false;
      for (const rawRow of rows) {
        if (Date.now() - startedAt > budgetMs) break;
        const parsed = this.parseTreeRow(rawRow);
        const rowKey = (parsed.fullPath || `${parsed.level || 1}:${parsed.name}`).toLowerCase();

        if (!parsed.isFolder) {
          if (options.targetFile && this.isMatchingFile(parsed.fullPath || parsed.name, options.targetFile)) {
            const ok = await this.openTreeRowElement(rawRow, options.targetFile);
            if (scrollable) scrollable.scrollTop = prevScroll;
            return { openedTarget: ok, openedCount: ok ? 1 : 0 };
          }

          if (
            options.openAllSourceFiles &&
            openedCount < maxOpens &&
            !attemptedFiles.has(rowKey) &&
            this.isHarvestableProjectFile(parsed.name, parsed.fullPath)
          ) {
            attemptedFiles.add(rowKey);
            const openTabs = this.getOpenTabs();
            const alreadyOpen = openTabs.some((t) =>
              this.isMatchingFile(t.fullPath || t.fileName, parsed.fullPath || parsed.name)
            );
            if (!alreadyOpen) {
              console.log(`[FastAC] Auto-opening workspace file from Explorer: ${parsed.fullPath || parsed.name}`);
              const ok = await this.openTreeRowElement(rawRow, parsed.fullPath || parsed.name);
              if (ok) {
                openedCount++;
              }
            }
          }
          continue;
        }

        if (
          parsed.isCollapsed &&
          expandedCount < maxFolderExpansions &&
          !attemptedFolders.has(rowKey) &&
          !this.isIgnoredDirectoryPath(parsed.fullPath || parsed.name, options.targetFile)
        ) {
          const didExpand = await this.expandTreeFolderRow(rawRow);
          if (didExpand || !this.isExplorerVisible()) {
            attemptedFolders.add(rowKey);
          } else {
            // Allow one retry if asynchronous FS expansion took longer than expected
            attemptedFolders.add(rowKey);
          }
          expandedCount++;
          expandedThisPass = true;
          break;
        }
      }

      if (expandedThisPass) {
        continue;
      }
      if (options.openAllSourceFiles && openedCount >= maxOpens) {
        break;
      }
      if (!scrollable) break;

      const atBottom = scrollable.scrollTop + scrollable.clientHeight >= scrollable.scrollHeight - 2;
      if (atBottom) break;
      const stepPx = Math.max(120, Math.floor((scrollable.clientHeight || 360) * 0.7));
      scrollable.scrollTop = Math.min(scrollable.scrollHeight, scrollable.scrollTop + stepPx);
      await new Promise((r) => setTimeout(r, 80));
    }

    if (scrollable) scrollable.scrollTop = prevScroll;
    return { openedTarget: false, openedCount };
  }

  public getWorkspaceFiles(): WorkspaceTreeFile[] {
    return this.getScopedTreeRows().map((r) => this.parseTreeRow(r));
  }

  public async openWorkspaceFile(fileName: string): Promise<boolean> {
    const targetRef = this.cleanWorkspacePath(fileName) || this.normalizeName(fileName);
    if (!targetRef) return false;

    // 1. Check already-visible scoped Explorer rows first
    const visibleFiles = this.getWorkspaceFiles();
    const visibleTarget = visibleFiles.find(
      (f) => !f.isFolder && this.isMatchingFile(f.fullPath || f.name, targetRef)
    );
    if (visibleTarget) {
      const opened = await this.openTreeRowElement(visibleTarget.element, targetRef);
      if (opened) return true;
    }

    // 2. If sidebar or parent folder was collapsed (common in CodeChef labs), expand & search
    const restore = await this.ensureExplorerOpen();
    try {
      const res = await this.scanExplorerTreeAndOpen({ targetFile: targetRef, budgetMs: 5500 });
      return res.openedTarget;
    } finally {
      await restore();
    }
  }

  public async harvestAllOpenFiles(): Promise<Record<string, string>> {
    // Capture user's original tabs & active file content FIRST so the active editor file is never lost
    const initialTabs = this.getOpenTabs();
    const initialTabKeys = new Set(
      initialTabs.map((t) => (t.fullPath || t.displayName || t.fileName).toLowerCase())
    );
    const originalTab = this.getActiveTab();
    const initialActiveObj = initialTabs.find((t) => t.isActive);
    const baselineKey =
      initialActiveObj?.fullPath ||
      this.getActiveBreadcrumbPath() ||
      initialActiveObj?.displayName ||
      originalTab;
    const fileBundle: Record<string, string> = {};

    if (baselineKey && !/^main$/i.test(baselineKey)) {
      try {
        const baselineCode = await this.getFullValue();
        if (typeof baselineCode === 'string') {
          fileBundle[baselineKey] = baselineCode;
        }
      } catch (e) {
        console.warn('[FastAC] Initial baseline capture notice:', e);
      }
    }

    // Step 0A: Auto-discover unopened sibling files via Breadcrumbs picker
    try {
      await this.autoDiscoverViaBreadcrumbs();
    } catch (e) {
      console.warn('[FastAC] Breadcrumbs auto-discovery notice:', e);
    }

    // Step 0B: Open collapsed Explorer sidebar & expand non-ignored source folders to find unopened project files
    const restoreExplorer = await this.ensureExplorerOpen();
    try {
      await this.scanExplorerTreeAndOpen({
        openAllSourceFiles: true,
        maxOpens: 65,
        budgetMs: 24000,
      });
    } catch (e) {
      console.warn('[FastAC] Explorer tree harvest notice:', e);
    } finally {
      await restoreExplorer();
    }

    const tabs = this.getOpenTabs();

    // If there is only 1 or 0 open tabs after discovery, return single active file with real filename
    if (tabs.length <= 1) {
      if (originalTab) {
        await this.switchTab(originalTab);
      }
      if (Object.keys(fileBundle).length > 0) {
        return fileBundle;
      }
      const activeName = this.getActiveBreadcrumbPath() || this.getActiveTab() || originalTab || 'main';
      const activeCode = await this.getFullValue();
      return { [activeName]: activeCode };
    }

    const tabNameSet = new Set(tabs.map((t) => this.normalizeName(t.fileName).toLowerCase()));

    // 1. Direct Monaco model harvest if accessible, matching full paths cleanly to avoid basename collisions
    const monaco = this.getMonaco();
    if (monaco && typeof monaco.editor?.getModels === 'function') {
      try {
        const models = monaco.editor.getModels();
        if (models && models.length > 0) {
          for (const m of models) {
            const rawPath = m.uri?.path || m.uri?.toString() || '';
            const baseName = rawPath.split('/').pop() || '';
            const normalized = this.normalizeName(baseName).toLowerCase();

            let matchedTab = tabs.find(
              (t) =>
                (t.fullPath || t.displayName) &&
                this.isMatchingFile(t.fullPath || t.displayName || '', rawPath)
            );
            if (!matchedTab) {
              const baseMatches = tabs.filter(
                (t) => this.normalizeName(t.fileName).toLowerCase() === normalized
              );
              if (baseMatches.length === 1) {
                matchedTab = baseMatches[0];
              }
            }

            if (matchedTab || tabNameSet.has(normalized)) {
              const val = m.getValue();
              if (val && val.trim().length > 0) {
                const cleanRawPath = this.cleanWorkspacePath(rawPath);
                const key = matchedTab?.fullPath || matchedTab?.displayName || cleanRawPath || baseName;
                fileBundle[key] = val;
              }
            }
          }
        }
      } catch (e) {
        console.warn('[FastAC] Monaco direct model harvest failed, falling back to tab switching:', e);
      }
    }

    // 2. Identify any tabs that are missing or empty in fileBundle (e.g. lazy-loaded background tabs or Code-OSS without global monaco)
    const missingTabs = tabs.filter((t) => {
      const targetKey = t.fullPath || t.displayName || t.fileName;
      return !Object.keys(fileBundle).some((k) => this.isMatchingFile(k, targetKey));
    });

    if (missingTabs.length > 0) {
      for (const tab of missingTabs) {
        const targetRef = tab.fullPath || tab.displayName || tab.fileName;
        const switched = await this.switchTab(targetRef);
        if (switched) {
          await new Promise((r) => setTimeout(r, 110));
          const code = await this.getFullValue();
          if (typeof code === 'string') {
            const key = tab.fullPath || tab.displayName || tab.fileName;
            fileBundle[key] = code;
          }
        }
      }
    }

    if (originalTab) {
      await this.switchTab(originalTab);
    }

    // 3. Close temporary read-only tabs opened purely during workspace harvesting to keep editor tab bar clean
    for (const tab of tabs) {
      const tabKey = (tab.fullPath || tab.displayName || tab.fileName).toLowerCase();
      const wasInitiallyOpen =
        initialTabKeys.has(tabKey) ||
        (originalTab ? this.isMatchingFile(tab.fullPath || tab.fileName, originalTab) : false);
      if (!wasInitiallyOpen) {
        await this.closeTabElement(tab.element);
      }
    }

    if (originalTab) {
      await this.switchTab(originalTab);
    }

    if (Object.keys(fileBundle).length > 0) {
      return fileBundle;
    }

    return { [this.getActiveBreadcrumbPath() || this.getActiveTab() || originalTab || 'main']: await this.getFullValue() };
  }

  public async applyMultiFileUpdates(
    updates: Record<string, string> | Array<{ filename?: string; fileName?: string; code?: string }>
  ): Promise<{ success: boolean; updatedFiles: string[] }> {
    const updatedFiles: string[] = [];

    // Normalize updates to clean Record<string, string>
    const fileMap: Record<string, string> = {};
    if (Array.isArray(updates)) {
      for (const item of updates) {
        const name = item.filename || item.fileName || (item as any).name;
        if (name && item.code) {
          fileMap[name] = item.code;
        }
      }
    } else if (typeof updates === 'object' && updates !== null) {
      for (const [k, v] of Object.entries(updates)) {
        if (typeof v === 'string') {
          fileMap[k] = v;
        } else if (v && typeof v === 'object' && (v as any).code) {
          fileMap[(v as any).filename || (v as any).fileName || k] = (v as any).code;
        }
      }
    }

    const monaco = this.getMonaco();

    // 1. First priority: Direct Monaco Model Updates
    // Bypasses keystroke typing, eliminates auto-indent compounding, and preserves undo buffer!
    if (monaco && typeof monaco.editor?.getModels === 'function') {
      try {
        const models = monaco.editor.getModels();
        for (const [fileName, code] of Object.entries(fileMap)) {
          const model = models.find((m: any) => {
            const path = m.uri?.path || m.uri?.toString() || '';
            return this.isMatchingFile(path, fileName);
          });

          if (model) {
            model.pushEditOperations(
              [],
              [{ range: model.getFullModelRange(), text: code }],
              () => null
            );
            updatedFiles.push(fileName);
          }
        }

        if (updatedFiles.length === Object.keys(fileMap).length) {
          await this.saveAll();
          return { success: true, updatedFiles };
        }
      } catch (e) {
        console.warn('[FastAC] Direct Monaco model update failed, falling back to UI tab switching:', e);
      }
    }

    // 2. High-precision DOM Tab Switching Fallback for remaining files
    const remainingFiles = Object.entries(fileMap).filter(([fn]) => !updatedFiles.includes(fn));
    for (const [fileName, code] of remainingFiles) {
      let opened = await this.openWorkspaceFile(fileName);
      if (!opened) {
        opened = await this.switchTab(fileName);
      }
      if (!opened) {
        console.warn(`[FastAC] Could not open file tab for update: ${fileName}`);
        continue;
      }

      // Safeguard: Wait for active tab to settle and verify match before inserting
      let activeTab = this.getActiveTab();
      let poll = 0;
      while (poll < 6) {
        if (activeTab && this.isMatchingFile(activeTab, fileName)) {
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 80));
        activeTab = this.getActiveTab();
        poll++;
      }

      const isMatch = Boolean(activeTab && this.isMatchingFile(activeTab, fileName));

      if (!isMatch) {
        console.error(`[FastAC] SAFETY GUARD: Active editor is '${activeTab}', expected '${fileName}'. Aborting insertion into wrong file to prevent file contamination!`);
        continue;
      }

      const res = await this.insertText(code, 'replace', fileName);
      if (res.success) {
        updatedFiles.push(fileName);
      }
    }

    // Save all files
    await this.saveAll();

    return {
      success: updatedFiles.length > 0,
      updatedFiles,
    };
  }

  public isDirty(): boolean {
    return !!document.querySelector('.monaco-workbench .part.editor .tabs-container .tab.dirty');
  }

  public async waitForSaveSettle(timeoutMs = 1800, minDelayMs = 450): Promise<boolean> {
    await this.saveAll();
    const start = Date.now();
    await new Promise((r) => setTimeout(r, minDelayMs));
    while (Date.now() - start < timeoutMs) {
      if (!this.isDirty()) {
        return true;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    return !this.isDirty();
  }

  public async saveAll(): Promise<boolean> {
    const win = window as unknown as VsCodeWindow;
    if (win.workbench?.commands?.executeCommand) {
      try {
        await win.workbench.commands.executeCommand('workbench.action.files.saveAll');
        return true;
      } catch (e) {
        console.warn('[FastAC] saveAll command warning:', e);
      }
    }

    // Fallback: dispatch OS-accurate Ctrl+S (Win/Linux) or Cmd+S (macOS) — never both modifiers at once
    const textarea = this.getActiveTextarea();
    if (textarea) {
      const isMac = navigator.platform.toUpperCase().includes('MAC');
      textarea.focus();
      const sEvent = new KeyboardEvent('keydown', {
        key: 's',
        code: 'KeyS',
        keyCode: 83,
        which: 83,
        ctrlKey: !isMac,
        metaKey: isMac,
        bubbles: true,
        cancelable: true,
        composed: true,
      });
      textarea.dispatchEvent(sEvent);
      return true;
    }
    return false;
  }

  public triggerRun(): boolean {
    const buttons = Array.from(document.querySelectorAll('button'));
    const runBtn = buttons.find((b) => b.innerText.trim() === 'Run');
    if (runBtn) {
      runBtn.click();
      return true;
    }
    return false;
  }

  public triggerSubmit(): boolean {
    const buttons = Array.from(document.querySelectorAll('button'));
    const submitBtn = buttons.find((b) => b.innerText.trim() === 'Submit');
    if (submitBtn) {
      submitBtn.click();
      return true;
    }
    return false;
  }
}
