import { ClipboardStatus, ClipboardPermissionState } from '../types/clipboard';
import { FastACError } from './clipboard-errors';

export class ClipboardPermissions {
  /**
   * Queries browser clipboard permission readiness safely.
   */
  public static async queryStatus(): Promise<ClipboardStatus> {
    const hasNavigator = typeof navigator !== 'undefined' && !!navigator.clipboard;
    const canExecPaste =
      typeof document !== 'undefined' &&
      typeof document.queryCommandSupported === 'function' &&
      document.queryCommandSupported('paste');
    const canExecCopy =
      typeof document !== 'undefined' &&
      typeof document.queryCommandSupported === 'function' &&
      document.queryCommandSupported('copy');

    if (!hasNavigator && !canExecPaste) {
      return {
        permission: 'unknown',
        readSupported: false,
        writeSupported: canExecCopy,
        error: FastACError.getMessage('CLIPBOARD_UNAVAILABLE'),
        errorCode: 'CLIPBOARD_UNAVAILABLE',
      };
    }

    let permState: ClipboardPermissionState = 'prompt';

    try {
      if (navigator.permissions && typeof navigator.permissions.query === 'function') {
        const queryResult = await navigator.permissions.query({
          name: 'clipboard-read' as PermissionName,
        });
        permState = queryResult.state as ClipboardPermissionState;
      }
    } catch {
      // Permission query not supported or restricted in some Chrome extension contexts
      permState = 'prompt';
    }

    // In MV3 extension pages declaring "clipboardRead", execCommand('paste') works even if
    // navigator.permissions.query reports 'prompt' or throws in a side panel context.
    if (permState === 'denied' && canExecPaste) {
      permState = 'prompt';
    }

    return {
      permission: permState,
      readSupported: (hasNavigator && typeof navigator.clipboard.readText === 'function') || canExecPaste,
      writeSupported: (hasNavigator && typeof navigator.clipboard.writeText === 'function') || canExecCopy,
    };
  }
}

