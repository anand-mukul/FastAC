import { ClipboardStatus, ClipboardValidationResult } from '../types/clipboard';
import { ClipboardPermissions } from './clipboard-permissions';
import { ClipboardValidator } from './clipboard-validator';
import { FastACError } from './clipboard-errors';

export class ClipboardManager {
  /**
   * Queries clipboard permission status safely without reading data
   */
  public static async checkAvailability(): Promise<ClipboardStatus> {
    return ClipboardPermissions.queryStatus();
  }

  /**
   * Backward-compatible alias for checkAvailability
   */
  public static async getPermissionStatus(): Promise<ClipboardStatus> {
    return this.checkAvailability();
  }

  /**
   * Attempts MV3-compatible execCommand('paste') via a temporary focused textarea.
   * Honors the manifest "clipboardRead" permission even when Async Clipboard API rejects
   * due to side-panel focus nuances.
   */
  private static readViaExecCommand(): string | null {
    if (typeof document === 'undefined' || !document.body) return null;
    const prevActive = document.activeElement as HTMLElement | null;
    const el = document.createElement('textarea');
    el.setAttribute('aria-hidden', 'true');
    el.style.position = 'fixed';
    el.style.top = '-9999px';
    el.style.left = '-9999px';
    el.style.opacity = '0';
    document.body.appendChild(el);
    try {
      el.focus({ preventScroll: true });
      const ok = document.execCommand('paste');
      if (ok) {
        return el.value;
      }
      return null;
    } catch {
      return null;
    } finally {
      el.remove();
      try {
        prevActive?.focus?.({ preventScroll: true });
      } catch {}
    }
  }

  /**
   * Attempts execCommand('copy') fallback via a temporary focused textarea.
   */
  private static writeViaExecCommand(text: string): boolean {
    if (typeof document === 'undefined' || !document.body) return false;
    const prevActive = document.activeElement as HTMLElement | null;
    const el = document.createElement('textarea');
    el.value = text;
    el.setAttribute('readonly', 'true');
    el.setAttribute('aria-hidden', 'true');
    el.style.position = 'fixed';
    el.style.top = '-9999px';
    el.style.left = '-9999px';
    el.style.opacity = '0';
    document.body.appendChild(el);
    try {
      el.focus({ preventScroll: true });
      el.select();
      return document.execCommand('copy');
    } catch {
      return false;
    } finally {
      el.remove();
      try {
        prevActive?.focus?.({ preventScroll: true });
      } catch {}
    }
  }

  /**
   * User-activated clipboard read.
   * Reads raw string from browser clipboard and validates it.
   * Never logs raw clipboard contents.
   */
  public static async readText(): Promise<ClipboardValidationResult> {
    const hasNavigator = typeof navigator !== 'undefined' && !!navigator.clipboard;
    const canAsyncRead = hasNavigator && typeof navigator.clipboard.readText === 'function';

    let rawText: string | null = null;
    let lastError: unknown = null;

    if (canAsyncRead) {
      try {
        if (typeof window !== 'undefined' && typeof window.focus === 'function') {
          window.focus();
        }
        rawText = await navigator.clipboard.readText();
      } catch (err) {
        lastError = err;
      }
    }

    // Tier-2 fallback: execCommand('paste') (honored under MV3 "clipboardRead" in extension pages)
    if (rawText === null) {
      const fallbackText = this.readViaExecCommand();
      if (fallbackText !== null) {
        rawText = fallbackText;
      }
    }

    if (rawText === null) {
      if (!canAsyncRead && !lastError) {
        throw new FastACError('CLIPBOARD_UNAVAILABLE');
      }
      const errName =
        lastError instanceof Error || (typeof DOMException !== 'undefined' && lastError instanceof DOMException)
          ? lastError.name
          : '';
      const msg = lastError instanceof Error ? lastError.message : String(lastError || '');
      const lower = msg.toLowerCase();
      if (errName === 'NotAllowedError' || lower.includes('denied') || lower.includes('permission')) {
        const isFocusIssue = lower.includes('not focused') || lower.includes('focus');
        throw new FastACError(
          'CLIPBOARD_PERMISSION_DENIED',
          isFocusIssue
            ? 'Side panel did not have focus. Click inside the Preview box and press Ctrl+V, or click Read clipboard again.'
            : 'Clipboard read was blocked by the browser. Reload the extension if you just updated it, or paste directly with Ctrl+V inside the Preview box below.'
        );
      }
      throw new FastACError('CLIPBOARD_UNAVAILABLE', msg || undefined);
    }

    const validation = ClipboardValidator.validate(rawText);
    if (!validation.isValid) {
      throw new FastACError('CLIPBOARD_EMPTY');
    }

    return validation;
  }

  /**
   * User-activated clipboard write.
   * Preserves formatting, indentation, newlines, Unicode, and handles large source files.
   */
  public static async writeText(text: string): Promise<boolean> {
    const hasNavigator = typeof navigator !== 'undefined' && !!navigator.clipboard;
    if (hasNavigator && typeof navigator.clipboard.writeText === 'function') {
      try {
        if (typeof window !== 'undefined' && typeof window.focus === 'function') {
          window.focus();
        }
        await navigator.clipboard.writeText(text);
        return true;
      } catch (err) {
        if (this.writeViaExecCommand(text)) {
          return true;
        }
        const msg = err instanceof Error ? err.message : String(err);
        throw new FastACError('CLIPBOARD_PERMISSION_DENIED', `Clipboard write failed: ${msg}`);
      }
    }

    if (this.writeViaExecCommand(text)) {
      return true;
    }

    throw new FastACError('CLIPBOARD_UNAVAILABLE');
  }

  /**
   * Copies code snippet to clipboard with error encapsulation
   */
  public static async copyCode(code: string): Promise<{ success: boolean; error?: string }> {
    try {
      await this.writeText(code);
      return { success: true };
    } catch (err) {
      return {
        success: false,
        error: err instanceof FastACError ? err.userMessage : String(err),
      };
    }
  }

  /**
   * User-activated test read returning ClipboardStatus for diagnostic display
   */
  public static async testRead(): Promise<ClipboardStatus> {
    try {
      const res = await this.readText();
      const snippet = res.text.length > 80 ? res.text.slice(0, 80) + '...' : res.text;

      return {
        permission: 'granted',
        readSupported: true,
        writeSupported: true,
        lastReadLength: res.charCount,
        lastReadSnippet: snippet,
      };
    } catch (err) {
      const code = err instanceof FastACError ? err.code : 'CLIPBOARD_UNAVAILABLE';
      const userMsg = err instanceof FastACError ? err.userMessage : String(err);

      return {
        permission: code === 'CLIPBOARD_PERMISSION_DENIED' ? 'denied' : 'prompt',
        readSupported: false,
        writeSupported: true,
        error: userMsg,
        errorCode: code,
      };
    }
  }
}
