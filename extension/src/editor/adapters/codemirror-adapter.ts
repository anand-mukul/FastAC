import { BaseEditorAdapter } from './base-adapter';
import { EditorStatus, InsertionMode, InsertionResult } from '../../types/editor';

interface CM6SelectionRange {
  from: number;
  to: number;
}

interface CM6View {
  state: {
    doc: {
      toString(): string;
      length: number;
      lines?: number;
      line?(lineNumber: number): { text: string };
    };
    selection: {
      main: CM6SelectionRange;
    };
    readOnly?: boolean;
  };
  dispatch: (spec: Record<string, unknown>) => void;
  focus?: () => void;
  contentDOM?: HTMLElement;
}

interface CM5Pos {
  line: number;
  ch: number;
}

interface CM5Instance {
  getValue(): string;
  setValue(value: string): void;
  replaceSelection(replacement: string): void;
  replaceRange?(replacement: string, from: CM5Pos, to?: CM5Pos): void;
  getSelection(): string;
  getCursor(start?: 'from' | 'to'): CM5Pos;
  getLine?(line: number): string;
  lineCount?(): number;
  getOption?(option: string): unknown;
  focus(): void;
  undo?(): void;
  redo?(): void;
}

export class CodeMirrorEditorAdapter extends BaseEditorAdapter {
  private selector: string;

  constructor(selector: string = '.cm-editor, .CodeMirror') {
    super();
    this.selector = selector;
  }

  private getRootElement(): HTMLElement | null {
    const candidates = Array.from(document.querySelectorAll(this.selector)) as HTMLElement[];
    if (candidates.length === 0) return null;

    const visible = candidates.find((el) => {
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    });
    return visible || candidates[0];
  }

  private isCM6View(candidate: unknown): candidate is CM6View {
    if (!candidate || typeof candidate !== 'object') return false;
    const obj = candidate as Record<string, unknown>;
    const state = obj.state as Record<string, unknown> | undefined;
    const doc = state?.doc as Record<string, unknown> | undefined;
    return typeof obj.dispatch === 'function' && !!doc && typeof doc.toString === 'function';
  }

  private findCM6View(root: Element): CM6View | null {
    const contentEl = root.querySelector('.cm-content');
    const lineNodes = Array.from(root.querySelectorAll('.cm-line')).slice(0, 3);
    const targets: (Element | null)[] = [contentEl, root, ...lineNodes];

    for (const target of targets) {
      if (!target) continue;
      const anyTarget = target as unknown as Record<string, any>;
      const cmViewObj = anyTarget.cmView as Record<string, any> | undefined;
      if (cmViewObj) {
        if (this.isCM6View(cmViewObj.view)) return cmViewObj.view;
        if (this.isCM6View(cmViewObj.rootView?.view)) return cmViewObj.rootView.view;
        if (this.isCM6View(cmViewObj)) return cmViewObj;
      }

      // Inspect own properties and symbols in case a wrapper stores the CM6 view under an internal key
      try {
        const keys: (string | symbol)[] = [
          ...Object.getOwnPropertyNames(target),
          ...Object.getOwnPropertySymbols(target),
        ];
        for (const key of keys) {
          const val = (target as unknown as Record<string | symbol, any>)[key];
          if (this.isCM6View(val)) return val;
          if (val && typeof val === 'object') {
            if (this.isCM6View(val.view)) return val.view;
            if (this.isCM6View(val.rootView?.view)) return val.rootView.view;
            if (this.isCM6View(val.editorView)) return val.editorView;
          }
        }
      } catch {
        // Ignore restricted host objects
      }
    }

    return null;
  }

  private findCM5Instance(root: Element): CM5Instance | null {
    const cmTarget = root.classList.contains('CodeMirror') ? root : root.closest('.CodeMirror');
    if (!cmTarget) return null;

    const instance = (cmTarget as unknown as { CodeMirror?: CM5Instance }).CodeMirror;
    if (instance && typeof instance.getValue === 'function' && typeof instance.setValue === 'function') {
      return instance;
    }
    return null;
  }

  private readDomLines(root: Element): string {
    const cm6Lines = root.querySelectorAll('.cm-content .cm-line');
    if (cm6Lines.length > 0) {
      return Array.from(cm6Lines)
        .map((line) => (line.textContent || '').replace(/\u200b/g, ''))
        .join('\n');
    }

    const cm5Lines = root.querySelectorAll('.CodeMirror-code .CodeMirror-line');
    if (cm5Lines.length > 0) {
      return Array.from(cm5Lines)
        .map((line) => (line.textContent || '').replace(/\u200b/g, ''))
        .join('\n');
    }

    return '';
  }

  detect(): boolean {
    const root = this.getRootElement();
    if (!root) return false;
    return !!(
      this.findCM6View(root) ||
      this.findCM5Instance(root) ||
      root.querySelector('.cm-content, .CodeMirror-code')
    );
  }

  getValue(): string {
    const root = this.getRootElement();
    if (!root) return '';

    const cm6 = this.findCM6View(root);
    if (cm6) {
      try {
        return cm6.state.doc.toString();
      } catch {
        // Fall through to DOM extraction
      }
    }

    const cm5 = this.findCM5Instance(root);
    if (cm5) {
      try {
        return cm5.getValue();
      } catch {
        // Fall through to DOM extraction
      }
    }

    return this.readDomLines(root);
  }

  public async getFullValue(): Promise<string> {
    const root = this.getRootElement();
    if (!root) return '';

    const cm6 = this.findCM6View(root);
    if (cm6) {
      try {
        return cm6.state.doc.toString();
      } catch {}
    }

    const cm5 = this.findCM5Instance(root);
    if (cm5) {
      try {
        return cm5.getValue();
      } catch {}
    }

    // Virtualized CodeMirror 6 DOM scroll-stitching fallback
    const scroller = root.querySelector('.cm-scroller') as HTMLElement | null;
    const fallback = this.readDomLines(root);
    if (!scroller || scroller.scrollHeight <= scroller.clientHeight + 4) {
      return fallback;
    }

    const prevScrollTop = scroller.scrollTop;
    const lineEntries = new Map<number, string>();
    const waitFrame = () => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 35)));

    try {
      scroller.scrollTop = 0;
      await waitFrame();
      const scrollerRect = scroller.getBoundingClientRect();
      const step = Math.max(120, Math.floor((scroller.clientHeight || 300) * 0.6));

      for (let i = 0; i < 120; i++) {
        const cm6Lines = Array.from(root.querySelectorAll('.cm-content .cm-line')) as HTMLElement[];
        for (const el of cm6Lines) {
          const rect = el.getBoundingClientRect();
          const absTop = Math.round(scroller.scrollTop + (rect.top - scrollerRect.top));
          const text = (el.textContent || '').replace(/\u200b/g, '');
          if (!lineEntries.has(absTop)) {
            lineEntries.set(absTop, text);
          }
        }
        const atBottom = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2;
        if (atBottom) break;
        const prev = scroller.scrollTop;
        scroller.scrollTop = Math.min(scroller.scrollHeight, scroller.scrollTop + step);
        if (scroller.scrollTop === prev) break;
        await waitFrame();
      }
    } finally {
      scroller.scrollTop = prevScrollTop;
    }

    if (lineEntries.size > 0) {
      const stitched = Array.from(lineEntries.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([, txt]) => txt)
        .join('\n');
      if (stitched.length >= fallback.length) return stitched;
    }
    return fallback;
  }

  focus(): void {
    const root = this.getRootElement();
    if (!root) return;

    const cm6 = this.findCM6View(root);
    if (cm6) {
      if (typeof cm6.focus === 'function') {
        cm6.focus();
      } else {
        (root.querySelector('.cm-content') as HTMLElement | null)?.focus();
      }
      return;
    }

    const cm5 = this.findCM5Instance(root);
    if (cm5) {
      cm5.focus();
      return;
    }

    (root.querySelector('.cm-content, textarea') as HTMLElement | null)?.focus();
  }

  getSelection(): { start: unknown; end: unknown; text?: string } | null {
    const root = this.getRootElement();
    if (!root) return null;

    const cm6 = this.findCM6View(root);
    if (cm6) {
      const sel = cm6.state.selection.main;
      const docStr = cm6.state.doc.toString();
      return {
        start: sel.from,
        end: sel.to,
        text: docStr.slice(sel.from, sel.to),
      };
    }

    const cm5 = this.findCM5Instance(root);
    if (cm5) {
      return {
        start: cm5.getCursor('from'),
        end: cm5.getCursor('to'),
        text: cm5.getSelection(),
      };
    }

    return null;
  }

  insertText(code: string, mode: InsertionMode = 'cursor', _targetFilename?: string): InsertionResult {
    const root = this.getRootElement();
    if (!root) {
      return {
        success: false,
        error: 'CodeMirror container not found in DOM',
        errorCode: 'EDITOR_NOT_FOUND',
      };
    }

    const cm6 = this.findCM6View(root);
    if (cm6) {
      try {
        const initialText = cm6.state.doc.toString();
        const docLen = cm6.state.doc.length;
        const sel = cm6.state.selection.main;

        cm6.focus?.();

        let from = sel.from;
        let to = sel.to;
        if (mode === 'replace') {
          from = 0;
          to = docLen;
        } else if (mode === 'start') {
          from = 0;
          to = 0;
        } else if (mode === 'end') {
          from = docLen;
          to = docLen;
        }

        cm6.dispatch({
          changes: { from, to, insert: code },
          selection: { anchor: from + code.length },
        });

        const updatedText = cm6.state.doc.toString();
        return {
          success: true,
          method: 'CODEMIRROR_6_VIEW_DISPATCH',
          mode,
          initialLength: initialText.length,
          newLength: updatedText.length,
          lines: updatedText.split('\n').length,
          verified: mode === 'replace' ? updatedText === code : updatedText.length >= code.length,
        };
      } catch (err) {
        return {
          success: false,
          method: 'CODEMIRROR_6_VIEW_DISPATCH',
          error: err instanceof Error ? err.message : String(err),
          errorCode: 'CODEMIRROR_INSERT_FAILED',
        };
      }
    }

    const cm5 = this.findCM5Instance(root);
    if (cm5) {
      try {
        const initialText = cm5.getValue();
        cm5.focus();

        if (mode === 'replace') {
          cm5.setValue(code);
        } else if (mode === 'start' && typeof cm5.replaceRange === 'function') {
          cm5.replaceRange(code, { line: 0, ch: 0 });
        } else if (mode === 'end' && typeof cm5.replaceRange === 'function') {
          const lineCount = typeof cm5.lineCount === 'function' ? cm5.lineCount() : initialText.split('\n').length;
          const lastLine = Math.max(0, lineCount - 1);
          const lastCh = typeof cm5.getLine === 'function' ? cm5.getLine(lastLine).length : 0;
          cm5.replaceRange(code, { line: lastLine, ch: lastCh });
        } else {
          cm5.replaceSelection(code);
        }

        const updatedText = cm5.getValue();
        return {
          success: true,
          method: 'CODEMIRROR_5_API',
          mode,
          initialLength: initialText.length,
          newLength: updatedText.length,
          lines: updatedText.split('\n').length,
          verified: mode === 'replace' ? updatedText === code : updatedText.length >= code.length,
        };
      } catch (err) {
        return {
          success: false,
          method: 'CODEMIRROR_5_API',
          error: err instanceof Error ? err.message : String(err),
          errorCode: 'CODEMIRROR_INSERT_FAILED',
        };
      }
    }

    // ContentEditable DOM fallback if neither CM6 view nor CM5 instance was accessible
    const contentEl = root.querySelector('.cm-content[contenteditable="true"]') as HTMLElement | null;
    if (contentEl) {
      try {
        const initialText = this.readDomLines(root);
        contentEl.focus();

        const selection = window.getSelection();
        if (mode === 'replace') {
          let selectedAll = false;
          try {
            selectedAll = document.execCommand('selectAll', false);
          } catch {}
          if (!selectedAll && selection) {
            const range = document.createRange();
            range.selectNodeContents(contentEl);
            selection.removeAllRanges();
            selection.addRange(range);
          }
        }

        const inserted = document.execCommand('insertText', false, code);
        contentEl.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: code }));
        const updatedText = this.readDomLines(root);

        if (inserted || updatedText === code) {
          return {
            success: true,
            method: 'CODEMIRROR_DOM_EXEC_COMMAND',
            mode,
            initialLength: initialText.length,
            newLength: updatedText.length,
            lines: updatedText.split('\n').length,
            verified: updatedText.includes(code.slice(0, Math.min(32, code.length))),
          };
        }
      } catch (err) {
        return {
          success: false,
          method: 'CODEMIRROR_DOM_EXEC_COMMAND',
          error: err instanceof Error ? err.message : String(err),
          errorCode: 'CODEMIRROR_DOM_INSERT_FAILED',
        };
      }
    }

    return {
      success: false,
      error: 'CodeMirror detected in DOM, but editor instance could not be mutated',
      errorCode: 'CODEMIRROR_NO_INSTANCE',
    };
  }

  undo(): boolean {
    const root = this.getRootElement();
    if (!root) return false;

    const cm5 = this.findCM5Instance(root);
    if (cm5 && typeof cm5.undo === 'function') {
      cm5.undo();
      return true;
    }

    const contentEl = root.querySelector('.cm-content') as HTMLElement | null;
    if (contentEl) {
      this.focus();
      return contentEl.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ctrlKey: true, bubbles: true, cancelable: true })
      );
    }

    return false;
  }

  redo(): boolean {
    const root = this.getRootElement();
    if (!root) return false;

    const cm5 = this.findCM5Instance(root);
    if (cm5 && typeof cm5.redo === 'function') {
      cm5.redo();
      return true;
    }

    const contentEl = root.querySelector('.cm-content') as HTMLElement | null;
    if (contentEl) {
      this.focus();
      return contentEl.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'y', code: 'KeyY', ctrlKey: true, bubbles: true, cancelable: true })
      );
    }

    return false;
  }

  getStatus(): EditorStatus {
    const root = this.getRootElement();
    if (!root) {
      return {
        detected: false,
        framework: 'CODEMIRROR',
        version: null,
        mode: null,
        readOnly: false,
        lineCount: 0,
        characterCount: 0,
        adapterReady: false,
        insertionSupported: false,
        containerId: null,
        domPresent: false,
        error: 'CodeMirror not mounted in DOM',
      };
    }

    const cm6 = this.findCM6View(root);
    const cm5 = this.findCM5Instance(root);
    const contentEl = root.querySelector('.cm-content');
    const code = this.getValue();
    const lines = code ? code.split('\n').length : 0;
    const readOnly = cm6
      ? !!cm6.state.readOnly
      : cm5 && typeof cm5.getOption === 'function'
      ? !!cm5.getOption('readOnly')
      : contentEl?.getAttribute('aria-readonly') === 'true';

    return {
      detected: true,
      framework: 'CODEMIRROR',
      version: cm6 ? '6.x' : cm5 ? '5.x' : 'DOM',
      mode: root.getAttribute('data-language') || null,
      readOnly,
      lineCount: lines,
      characterCount: code.length,
      adapterReady: !!(cm6 || cm5 || contentEl),
      insertionSupported: !!(cm6 || cm5 || contentEl?.getAttribute('contenteditable') === 'true'),
      containerId: root.id || root.className.split(' ')[0] || 'codemirror',
      domPresent: true,
    };
  }
}
