/**
 * FastAC — MAIN World Script (content-main.ts)
 * 
 * Runs in the webpage execution realm to directly access `window.ace`
 * and DOM expando properties (`#submit-ide-v2.env.editor`).
 * 
 * SECURITY: Never expose privileged extension APIs in the MAIN world.
 */

import { EditorManager } from '../editor/editor-manager';
import { VsCodeWebAdapter } from '../editor/adapters/vscode-web-adapter';
import { EditorOperation, InsertionMode } from '../types/editor';

(function () {
  'use strict';

  const CHANNEL_REQUEST = 'FASTAC_REQUEST';
  const CHANNEL_RESPONSE = 'FASTAC_RESPONSE';

  // Secure session authentication handshake for isolated world bridge
  const sessionSecret =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2) + Date.now().toString(36);

  document.documentElement.setAttribute('data-fastac-sec', sessionSecret);
  const cleanupHandshakeSecret = () => {
    if (document.documentElement.hasAttribute('data-fastac-sec')) {
      document.documentElement.removeAttribute('data-fastac-sec');
    }
  };
  const onHandshakeAck = () => {
    cleanupHandshakeSecret();
    window.removeEventListener('FASTAC_HANDSHAKE', onHandshakeAck);
  };
  window.addEventListener('FASTAC_HANDSHAKE', onHandshakeAck);
  setTimeout(() => {
    cleanupHandshakeSecret();
    window.removeEventListener('FASTAC_HANDSHAKE', onHandshakeAck);
  }, 2000);

  const MAX_BRIDGE_CODE_BYTES = 512 * 1024;
  const MAX_BRIDGE_FILES = 75;
  const ALLOWED_BRIDGE_OPERATIONS = new Set([
    'GET_STATUS',
    'GET_EDITOR_STATUS',
    'GET_VALUE',
    'GET_EDITOR_CODE',
    'HARVEST_WORKSPACE',
    'APPLY_MULTIFILE_PATCH',
    'SWITCH_TAB',
    'OPEN_FILE',
    'INSERT_AT_CURSOR',
    'REPLACE_ALL',
    'INSERT_CODE',
    'FOCUS',
    'FOCUS_EDITOR',
    'GET_SELECTION',
    'UNDO',
    'UNDO_EDITOR',
    'REDO',
    'REDO_EDITOR',
    'TRIGGER_RUN',
    'TRIGGER_SUBMIT',
    'TRIGGER_NEXT',
    'GET_RUN_STATUS',
    'UPDATE_OTA_SELECTORS',
  ]);
  const ALLOWED_INSERTION_MODES = new Set(['cursor', 'replace', 'append']);

  let dynamicOtaSelectors: Record<string, string[]> = {};

  function sanitizeOtaSelectors(raw: unknown): Record<string, string[]> {
    const clean: Record<string, string[]> = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return clean;
    for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof key !== 'string' || !Array.isArray(val)) continue;
      const list = val
        .filter((item): item is string => typeof item === 'string')
        .map((s) => s.trim())
        .filter((s) => s.length > 0 && s.length <= 200 && s !== '*')
        .slice(0, 25);
      if (list.length > 0) clean[key] = list;
    }
    return clean;
  }

  function queryOtaButton(targetKey: string, requireEnabled = false): HTMLElement | null {
    const list = dynamicOtaSelectors[targetKey];
    if (!Array.isArray(list)) return null;
    for (const sel of list) {
      try {
        const el = document.querySelector(sel);
        if (el instanceof HTMLElement && (!requireEnabled || !el.hasAttribute('disabled'))) {
          return el;
        }
      } catch {}
    }
    return null;
  }

  const editorManager = EditorManager.getInstance();

  interface CustomEventDetail {
    secret?: string;
    nonce?: string;
    requestId?: string; // backwards compatibility
    operation?: EditorOperation;
    action?: string;    // backwards compatibility
    payload?: {
      text?: string;
      code?: string;
      mode?: InsertionMode;
      confirmReplace?: boolean;
      fileName?: string;
      targetFile?: string;
      files?: Record<string, string>;
      selectors?: Record<string, string[]>;
    };
  }

  const handleBridgeRequest = async (event: Event) => {
    const customEvent = event as CustomEvent<CustomEventDetail>;
    const detail = customEvent.detail;
    if (!detail) return;

    // Reject unauthenticated requests from untrusted webpage scripts
    if (typeof detail !== 'object' || !detail.secret || detail.secret !== sessionSecret) {
      console.warn('[FastAC Security] Rejected unauthenticated editor bridge request');
      return;
    }

    // Support both nonce and requestId
    const nonce = detail.nonce || detail.requestId;
    if (!nonce || typeof nonce !== 'string' || nonce.length > 128) return;

    const op = String(detail.operation || detail.action || '').toUpperCase().trim();
    const payload = detail.payload;

    if (!ALLOWED_BRIDGE_OPERATIONS.has(op)) {
      window.dispatchEvent(
        new CustomEvent(CHANNEL_RESPONSE, {
          detail: {
            nonce,
            requestId: nonce,
            success: false,
            data: null,
            error: { code: 'UNSUPPORTED_OPERATION', message: `Unsupported editor operation: ${op}` },
          },
        }),
      );
      return;
    }

    if (payload !== undefined && payload !== null) {
      if (typeof payload !== 'object' || Array.isArray(payload)) {
        return;
      }
      const codeStr = payload.text ?? payload.code;
      if (typeof codeStr === 'string' && codeStr.length > MAX_BRIDGE_CODE_BYTES) {
        return;
      }
      if (payload.mode !== undefined && !ALLOWED_INSERTION_MODES.has(String(payload.mode))) {
        return;
      }
      for (const pathCandidate of [payload.fileName, payload.targetFile]) {
        if (typeof pathCandidate === 'string' && (pathCandidate.length > 260 || pathCandidate.includes('..'))) {
          return;
        }
      }
      if (payload.files && typeof payload.files === 'object') {
        const entries = Object.entries(payload.files);
        if (entries.length > MAX_BRIDGE_FILES) {
          return;
        }
        let totalSize = 0;
        for (const [fKey, fVal] of entries) {
          if (typeof fVal !== 'string' || fKey.length > 260 || fKey.includes('..')) {
            return;
          }
          totalSize += fVal.length;
          if (totalSize > MAX_BRIDGE_CODE_BYTES) {
            return;
          }
        }
      }
    }

    let success = false;
    let responseData: unknown = null;
    let errorCode = 'UNKNOWN_ERROR';
    let errorMessage = '';

    try {
      switch (op) {
        case 'GET_STATUS':
        case 'GET_EDITOR_STATUS': {
          responseData = editorManager.getStatus();
          success = true;
          break;
        }

        case 'GET_VALUE':
        case 'GET_EDITOR_CODE': {
          const adapter = editorManager.getActiveAdapter();
          const activeTab = adapter instanceof VsCodeWebAdapter ? adapter.getActiveTab() : null;
          const activeFilePath =
            adapter instanceof VsCodeWebAdapter
              ? adapter.getActiveBreadcrumbPath() || activeTab
              : null;
          const code =
            adapter && typeof adapter.getFullValue === 'function'
              ? await adapter.getFullValue()
              : editorManager.getValue();
          const lines = code ? code.split('\n').length : 0;
          responseData = {
            code,
            lineCount: lines,
            charCount: code.length,
            activeTab,
            activeFilePath,
          };
          success = true;
          break;
        }

        case 'HARVEST_WORKSPACE': {
          const adapter = editorManager.getActiveAdapter();
          if (adapter instanceof VsCodeWebAdapter) {
            responseData = await adapter.harvestAllOpenFiles();
            success = true;
          } else {
            const code = editorManager.getValue();
            responseData = { 'main': code };
            success = true;
          }
          break;
        }

        case 'APPLY_MULTIFILE_PATCH': {
          const files = payload?.files || {};
          const adapter = editorManager.getActiveAdapter();
          if (adapter instanceof VsCodeWebAdapter) {
            const res = await adapter.applyMultiFileUpdates(files);
            responseData = res;
            success = res.success;
            if (!res.success) {
              errorCode = 'PATCH_APPLY_FAILED';
              errorMessage = 'Failed to apply updates to workspace files';
            }
          } else {
            const code = Object.values(files)[0] || '';
            const res = await editorManager.insertCode(code, 'replace');
            responseData = res;
            success = res.success;
            if (!res.success) {
              errorCode = res.errorCode || 'INSERTION_FAILED';
              errorMessage = res.error || 'Replacement failed';
            }
          }
          break;
        }

        case 'SWITCH_TAB': {
          const fileName = payload?.fileName || '';
          const adapter = editorManager.getActiveAdapter();
          if (adapter instanceof VsCodeWebAdapter) {
            const switched = await adapter.switchTab(fileName);
            responseData = { switched };
            success = switched;
          } else {
            responseData = { switched: false };
            success = false;
          }
          break;
        }

        case 'OPEN_FILE': {
          const fileName = payload?.fileName || '';
          const adapter = editorManager.getActiveAdapter();
          if (adapter instanceof VsCodeWebAdapter) {
            const opened = await adapter.openWorkspaceFile(fileName);
            responseData = { opened };
            success = opened;
          } else {
            responseData = { opened: false };
            success = false;
          }
          break;
        }

        case 'INSERT_AT_CURSOR': {
          const text = payload?.text || payload?.code || '';
          const res = await editorManager.insertCode(text, 'cursor');
          responseData = res;
          success = res.success;
          if (!res.success) {
            errorCode = res.errorCode || 'INSERTION_FAILED';
            errorMessage = res.error || 'Insertion failed';
          }
          break;
        }

        case 'REPLACE_ALL': {
          const text = payload?.text || payload?.code || '';
          const res = await editorManager.insertCode(text, 'replace');
          responseData = res;
          success = res.success;
          if (!res.success) {
            errorCode = res.errorCode || 'INSERTION_FAILED';
            errorMessage = res.error || 'Replacement failed';
          }
          break;
        }

        case 'INSERT_CODE': {
          const text = payload?.text || payload?.code || '';
          const mode = payload?.mode || 'cursor';
          const explicitTarget = payload?.targetFile || payload?.fileName;

          // Target tab safety guard for VS Code Web / Monaco
          const adapter = editorManager.getActiveAdapter();
          if (adapter instanceof VsCodeWebAdapter && text && explicitTarget) {
            const targetFile = explicitTarget;
            const openTabs = adapter.getOpenTabs();
            if (openTabs.length > 1) {
              const activeTab = adapter.getActiveTab();
              if (activeTab && !adapter.isMatchingFile(activeTab, targetFile)) {
                console.log(`[FastAC] Auto-switching tab from '${activeTab}' to '${targetFile}' before insertion`);
                const switched = await adapter.switchTab(targetFile);
                if (!switched) {
                  await adapter.openWorkspaceFile(targetFile);
                }
                await new Promise((r) => setTimeout(r, 300));
              }

              // Verify active tab matches target file before modifying!
              let currentActive = adapter.getActiveTab();
              let retries = 0;
              while (retries < 5 && currentActive && !adapter.isMatchingFile(currentActive, targetFile)) {
                await adapter.switchTab(targetFile);
                await new Promise((r) => setTimeout(r, 200));
                currentActive = adapter.getActiveTab();
                retries++;
              }

              if (currentActive && !adapter.isMatchingFile(currentActive, targetFile)) {
                console.warn(
                  `[FastAC] Active editor tab '${currentActive}' did not switch to '${targetFile}', but Tier-1 will locate model by URI path.`
                );
              }
            }

            // Pass explicit targetFilename to insertText so it can find the correct Monaco model
            // by URI path instead of relying on getActiveTab() which may still reflect old breadcrumb
            const res = await adapter.insertText(text, mode, targetFile);
            responseData = res;
            success = res.success;
            if (!res.success) {
              errorCode = res.errorCode || 'INSERTION_FAILED';
              errorMessage = res.error || 'Insertion failed';
            }
            break;
          }

          const res = await editorManager.insertCode(text, mode);
          responseData = res;
          success = res.success;
          if (!res.success) {
            errorCode = res.errorCode || 'INSERTION_FAILED';
            errorMessage = res.error || 'Insertion failed';
          }
          break;
        }

        case 'FOCUS':
        case 'FOCUS_EDITOR': {
          editorManager.focus();
          responseData = { success: true };
          success = true;
          break;
        }

        case 'GET_SELECTION': {
          responseData = editorManager.getSelection();
          success = true;
          break;
        }

        case 'UNDO':
        case 'UNDO_EDITOR': {
          const undone = editorManager.undo();
          responseData = { success: undone };
          success = undone;
          if (!undone) {
            errorMessage = 'Undo unavailable or nothing to undo';
          }
          break;
        }

        case 'REDO':
        case 'REDO_EDITOR': {
          const redone = editorManager.redo();
          responseData = { success: redone };
          success = redone;
          if (!redone) {
            errorMessage = 'Redo unavailable or nothing to redo';
          }
          break;
        }

        case 'TRIGGER_RUN': {
          const adapter = editorManager.getActiveAdapter();
          if (adapter instanceof VsCodeWebAdapter) {
            await adapter.waitForSaveSettle(1800, 450);
          } else {
            await new Promise((r) => setTimeout(r, 250));
          }
          const runBtn = findRunButton();
          if (runBtn) {
            lastRunBaseline = captureOutputSnapshot();
            lastRunStartedAt = Date.now();
            runBtn.click();
            responseData = { triggered: true, startedAt: lastRunStartedAt };
            success = true;
          } else {
            errorCode = 'BUTTON_NOT_FOUND';
            errorMessage = 'Could not locate Run button on page';
            success = false;
          }
          break;
        }

        case 'TRIGGER_SUBMIT': {
          const submitBtn = findSubmitButton();
          if (submitBtn) {
            submitBtn.click();
            responseData = { triggered: true };
            success = true;
          } else {
            errorCode = 'BUTTON_NOT_FOUND';
            errorMessage = 'Could not locate Submit button on page';
            success = false;
          }
          break;
        }

        case 'TRIGGER_NEXT': {
          const nextBtn = findNextButton();
          if (nextBtn) {
            nextBtn.click();
            responseData = { triggered: true };
            success = true;
          } else {
            errorCode = 'BUTTON_NOT_FOUND';
            errorMessage = 'Could not locate Next problem / Next module button on page';
            success = false;
          }
          break;
        }

        case 'GET_RUN_STATUS': {
          responseData = readTestResults();
          success = true;
          break;
        }

        case 'UPDATE_OTA_SELECTORS': {
          dynamicOtaSelectors = sanitizeOtaSelectors(payload?.selectors);
          responseData = { appliedKeys: Object.keys(dynamicOtaSelectors) };
          success = true;
          break;
        }

        default: {
          errorCode = 'UNSUPPORTED_OPERATION';
          errorMessage = `Unsupported editor operation: ${op}`;
          success = false;
        }
      }
    } catch (err) {
      success = false;
      errorCode = 'RUNTIME_ERROR';
      errorMessage = err instanceof Error ? err.message : String(err);
    }

    // Dispatch typed response back to isolated world
    const responseDetail = {
      nonce,
      requestId: nonce, // backwards compatibility
      success,
      data: responseData,
      error: success ? undefined : { code: errorCode, message: errorMessage },
    };
    window.dispatchEvent(new CustomEvent(CHANNEL_RESPONSE, { detail: responseDetail }));
  };

  window.addEventListener(CHANNEL_REQUEST, handleBridgeRequest);

  function findRunButton(): HTMLElement | null {
    const otaEl = queryOtaButton('compile_btn');
    if (otaEl) return otaEl;

    const selectors = [
      '#compile_btn',
      'button._compile__btn_lh4w3_8',
      'button[id="compile_btn"]',
      'button[data-testid*="run"]',
      'button[id*="run"]',
      '#run-btn',
      '#run-code-button',
      '.run-button',
    ];
    for (const s of selectors) {
      const el = document.querySelector(s);
      if (el instanceof HTMLElement) return el;
    }
    const buttons = Array.from(document.querySelectorAll('button'));
    for (const btn of buttons) {
      const t = (btn.textContent || '').trim().toLowerCase();
      if (t === 'run' || t.startsWith('run ') || t === '▶ run' || t.includes('run code')) {
        return btn;
      }
    }
    return null;
  }

  function findSubmitButton(): HTMLElement | null {
    const otaEl = queryOtaButton('submit_btn');
    if (otaEl) return otaEl;

    const selectors = [
      '#submit_btn',
      'button[id="submit_btn"]',
      'button[class*="_submit__btn_"]',
      'button[data-testid*="submit"]',
      'button[id*="submit"]',
      '#submit-code-button',
      '#submit-btn',
    ];
    for (const s of selectors) {
      const el = document.querySelector(s);
      if (el instanceof HTMLElement) return el;
    }
    const buttons = Array.from(document.querySelectorAll('button'));
    for (const btn of buttons) {
      const t = (btn.textContent || '').trim().toLowerCase();
      if (t === 'submit' || t === 'submit code') {
        return btn;
      }
    }
    return null;
  }

  function findNextButton(): HTMLElement | null {
    const otaEl = queryOtaButton('next_btn', true);
    if (otaEl) return otaEl;

    const selectors = [
      'button[data-testid*="next"]',
      'a[data-testid*="next"]',
      'button[class*="next"]',
      'a[class*="next"]',
      'button._next__btn',
      '#next-problem-btn',
      '.next-problem',
    ];
    for (const s of selectors) {
      const el = document.querySelector(s);
      if (el instanceof HTMLElement && !el.hasAttribute('disabled')) return el;
    }

    const candidates = Array.from(document.querySelectorAll('button, a, div[role="button"]'));
    for (const el of candidates) {
      const t = (el.textContent || '').trim().toLowerCase();
      if (
        (t === 'next' || t.startsWith('next ') || t.includes('next module') || t.includes('next problem') || t.startsWith('next >') || t.endsWith('> next')) &&
        !t.includes('previous') && !t.includes('prev')
      ) {
        if (el instanceof HTMLElement && !el.hasAttribute('disabled')) {
          return el;
        }
      }
    }
    return null;
  }

  let lastRunBaseline = '';
  let lastRunStartedAt = 0;

  function isExcludedFromOutput(el: Element): boolean {
    if (
      el.closest(
        '#problem-statement, .monaco-editor, .ace_editor, .cm-editor, .CodeMirror, #fastac-floating-launcher, #fa-designer-toast, #fastac-min-tab'
      )
    ) {
      return true;
    }
    return !!el.querySelector('#problem-statement, .monaco-workbench, .ace_editor, .cm-editor, .CodeMirror');
  }

  function isVisibleElement(el: Element): boolean {
    if (!(el instanceof HTMLElement)) return false;
    if (el.hidden) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function collectScopedOutputText(): { outputText: string; terminalText: string; testStatusSummary: { passedCount: number; failedCount: number; failedNames: string[] } } {
    const outputChunks: string[] = [];
    const seen = new Set<Element>();

    const outputSelectors = [
      '#vertical-tab-panel-1',
      '[data-testid*="output" i]',
      '[data-testid*="result" i]',
      '[data-testid*="verdict" i]',
      '[class*="_output" i]',
      '[class*="_result" i]',
      '[class*="verdict" i]',
      '[class*="status" i]',
      '[class*="compile" i]',
      '[class*="submission" i]',
      '[id*="output" i]',
      '[id*="result" i]',
      '[role="status"]',
    ];

    for (const sel of outputSelectors) {
      let nodes: Element[] = [];
      try {
        nodes = Array.from(document.querySelectorAll(sel));
      } catch {
        continue;
      }
      for (const node of nodes) {
        if (seen.has(node) || isExcludedFromOutput(node)) continue;
        // Skip hidden inactive panels
        if (node instanceof HTMLElement && node.hidden) continue;
        const txt = (node.textContent || '').trim();
        if (txt) {
          seen.add(node);
          outputChunks.push(txt);
        }
      }
    }

    // Parse Code-OSS Cloud Lab #vertical-tab-panel-1 SVG/CSS test case icons
    const testsPanel = document.querySelector('#vertical-tab-panel-1');
    let passedCount = 0;
    let failedCount = 0;
    const failedNames: string[] = [];
    if (testsPanel && isVisibleElement(testsPanel)) {
      const failedIcons = Array.from(testsPanel.querySelectorAll('svg[data-testid="CloseIcon"], [class*="_failed" i]'));
      const passedIcons = Array.from(testsPanel.querySelectorAll('svg[data-testid="CheckIcon"], [class*="_passed" i]'));
      const seenTestRows = new Set<Element>();
      for (const icon of failedIcons) {
        const row = (icon.closest('li, tr, div[class*="_test"], div') || icon.parentElement) as Element | null;
        if (row && !seenTestRows.has(row)) {
          seenTestRows.add(row);
          failedCount++;
          const rowTxt = (row.textContent || '').replace(/\s+/g, ' ').trim();
          if (rowTxt) failedNames.push(rowTxt.slice(0, 400));
        }
      }
      const seenPassRows = new Set<Element>();
      for (const icon of passedIcons) {
        const row = (icon.closest('li, tr, div[class*="_test"], div') || icon.parentElement) as Element | null;
        if (row && !seenTestRows.has(row) && !seenPassRows.has(row)) {
          seenPassRows.add(row);
          passedCount++;
        }
      }
      if (failedCount === 0 && passedCount === 0) {
        // Check badge fallback when icons don't carry data-testid
        passedCount = testsPanel.querySelectorAll('[class*="_pass" i], [data-testid*="pass" i]').length;
      }
    }

    const terminalChunks: string[] = [];
    const termNodes = Array.from(
      document.querySelectorAll(
        '#workbench\\.parts\\.panel .xterm-rows, .terminal-wrapper .xterm-rows, .xterm-rows, ' +
        '#workbench\\.parts\\.panel .xterm-accessibility-tree, .xterm-accessibility-tree, ' +
        '#workbench\\.parts\\.panel .markers-panel .monaco-list-row, [id*="workbench.parts.markers"] .monaco-list-row'
      )
    );
    for (const t of termNodes) {
      if (isExcludedFromOutput(t)) continue;
      if (!isVisibleElement(t) && !t.classList.contains('xterm-accessibility-tree')) continue;
      const txt = (t.textContent || '').trim();
      if (txt) terminalChunks.push(txt);
    }

    // Status bar problems count fallback when WebGL terminal hides DOM text (e.g. "1 Error")
    const statusProblems = document.querySelector('[id="status.problems"]');
    const problemAria = statusProblems?.getAttribute('aria-label') || statusProblems?.textContent || '';
    if (/\b[1-9]\d*\s+error/i.test(problemAria)) {
      terminalChunks.push(problemAria.trim());
    }

    return {
      outputText: outputChunks.join('\n').trim(),
      terminalText: terminalChunks.join('\n').trim(),
      testStatusSummary: { passedCount, failedCount, failedNames },
    };
  }

  function captureOutputSnapshot(): string {
    const { outputText, terminalText, testStatusSummary } = collectScopedOutputText();
    return `${outputText}\n::TESTS::p=${testStatusSummary.passedCount},f=${testStatusSummary.failedCount}\n::TERM::\n${terminalText}`;
  }

  function isExecutionInProgress(combinedLower: string): boolean {
    const runBtn = findRunButton();
    if (runBtn) {
      if (runBtn.hasAttribute('disabled') || runBtn.getAttribute('aria-busy') === 'true') {
        return true;
      }
      const btnText = (runBtn.textContent || '').trim().toLowerCase();
      if (/running|compiling|executing|evaluating|queued|judging/.test(btnText)) {
        return true;
      }
    }

    // Check visible platform progress bars / backdrops
    const progressNodes = Array.from(
      document.querySelectorAll(
        'span.MuiLinearProgress-root[role="progressbar"], div.MuiBackdrop-root[class*="_backdrop" i], [role="progressbar"]'
      )
    );
    for (const p of progressNodes) {
      if (isExcludedFromOutput(p)) continue;
      if (isVisibleElement(p)) {
        // Ignore VS Code's always-mounted zero-height hidden progress container
        const rect = p.getBoundingClientRect();
        if (rect.height >= 2) return true;
      }
    }

    return /\b(running\.\.\.|compiling\.\.\.|executing|evaluating|queued|judging)\b/.test(combinedLower);
  }

  function extractActualAndExpectedDiff(outputText: string): { actualOutput?: string; expectedOutput?: string } {
    const actualMatch = outputText.match(/Your Output\s*([\s\S]*?)(?=Expected Output|Failed test case|Wrong Answer|Sub-?Task|$)/i);
    const expectedMatch = outputText.match(/Expected Output\s*([\s\S]*?)(?=Failed test case|Download output|Sub-?Task|$)/i);
    return {
      actualOutput: actualMatch?.[1]?.trim().slice(0, 1500) || undefined,
      expectedOutput: expectedMatch?.[1]?.trim().slice(0, 1500) || undefined,
    };
  }

  function readTestResults(): {
    status: 'RUNNING' | 'SUCCESS' | 'ERROR' | 'IDLE';
    details?: string;
    rawError?: string;
    actualOutput?: string;
    expectedOutput?: string;
  } {
    const { outputText, terminalText, testStatusSummary } = collectScopedOutputText();
    const snapshotNow = `${outputText}\n::TESTS::p=${testStatusSummary.passedCount},f=${testStatusSummary.failedCount}\n::TERM::\n${terminalText}`;
    const combinedLower = `${outputText}\n${terminalText}`.toLowerCase();

    if (isExecutionInProgress(combinedLower)) {
      return { status: 'RUNNING' };
    }

    // Ignore stale pre-run DOM output shortly after TRIGGER_RUN until the page updates
    const elapsedSinceRun = lastRunStartedAt > 0 ? Date.now() - lastRunStartedAt : Infinity;
    if (lastRunStartedAt > 0 && snapshotNow === lastRunBaseline && elapsedSinceRun < 3500) {
      return { status: 'RUNNING' };
    }
    if (!outputText && !terminalText && testStatusSummary.passedCount === 0 && testStatusSummary.failedCount === 0) {
      return elapsedSinceRun < 2500 ? { status: 'RUNNING' } : { status: 'IDLE' };
    }

    // If snapshot has not changed since before Run even after settle, avoid reporting old results as new
    if (lastRunStartedAt > 0 && snapshotNow === lastRunBaseline) {
      return { status: 'IDLE' };
    }

    const combinedDiagnostics = `${terminalText}\n${outputText}`;
    const errorMatch = combinedDiagnostics.match(
      /(\[ERROR\][^\n]*|Exception in thread[^\n]*|SyntaxError:[^\n]*|TypeError:[^\n]*|ReferenceError:[^\n]*|Traceback[^\n]*|[^\n]*:\d+:\s*error:\s*[^\n]*|\berror:\s*[^\n]*)/i
    );
    const rawError = errorMatch ? errorMatch[0].trim().slice(0, 500) : undefined;
    const diff = extractActualAndExpectedDiff(outputText);

    if (
      testStatusSummary.failedCount === 0 &&
      (testStatusSummary.passedCount > 0 ||
        /\b(correct answer|all (?:sample )?tests? passed|sample test cases passed|accepted|100\/100|100\s*%)\b/.test(
          combinedLower
        )) &&
      !/\b(wrong answer|compilation error|runtime error|time limit exceeded|failed)\b/.test(combinedLower) &&
      !rawError
    ) {
      return { status: 'SUCCESS', details: 'All sample cases passed!' };
    }

    if (
      testStatusSummary.failedCount > 0 ||
      /\b(wrong answer|compilation error|runtime error|time limit exceeded|memory limit exceeded)\b/.test(
        combinedLower
      ) ||
      rawError
    ) {
      const failedDesc =
        testStatusSummary.failedNames.length > 0
          ? `Failed Tests: ${testStatusSummary.failedNames.join('; ').slice(0, 1500)}`
          : undefined;
      const bestError = failedDesc || rawError || 'Sample tests failed or compiler error detected';
      return {
        status: 'ERROR',
        details: bestError,
        rawError: (failedDesc && rawError ? `${rawError}\n${failedDesc}` : bestError) || diff.actualOutput || outputText.slice(-600) || undefined,
        actualOutput: diff.actualOutput,
        expectedOutput: diff.expectedOutput,
      };
    }

    return { status: 'IDLE' };
  }

  console.log('[FastAC] Main world adapter initialized.');
})();
