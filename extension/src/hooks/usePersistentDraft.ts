import { useState, useEffect, useCallback, useRef } from 'react';

/**
 * Hook to persist transient user drafts across popup dismissals and reopens.
 * Updates React state synchronously for zero-latency typing and debounces
 * storage IPC writes (250ms), flushing cleanly on unmount.
 */
export function usePersistentDraft(key: string, initialValue: string = '') {
  const [value, setValue] = useState<string>(initialValue);
  const storageKey = `fastac_draft_${key}`;
  const writeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingWriteRef = useRef<string | null>(null);

  const persistValue = useCallback(
    (val: string) => {
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.session) {
        chrome.storage.session.set({ [storageKey]: val });
      } else {
        try {
          localStorage.setItem(storageKey, val);
        } catch {}
      }
    },
    [storageKey]
  );

  // Load persisted draft on mount
  useEffect(() => {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.session) {
      chrome.storage.session.get([storageKey], (result) => {
        if (result && typeof result[storageKey] === 'string') {
          setValue(result[storageKey]);
        }
      });
    } else {
      try {
        const local = localStorage.getItem(storageKey);
        if (local !== null) {
          setValue(local);
        }
      } catch {}
    }

    return () => {
      if (writeTimerRef.current) {
        clearTimeout(writeTimerRef.current);
        writeTimerRef.current = null;
        if (pendingWriteRef.current !== null) {
          persistValue(pendingWriteRef.current);
          pendingWriteRef.current = null;
        }
      }
    };
  }, [storageKey, persistValue]);

  // Synchronous UI update + debounced storage IPC write
  const setDraft = useCallback(
    (newValue: string) => {
      setValue(newValue);
      pendingWriteRef.current = newValue;
      if (writeTimerRef.current) {
        clearTimeout(writeTimerRef.current);
      }
      writeTimerRef.current = setTimeout(() => {
        writeTimerRef.current = null;
        if (pendingWriteRef.current !== null) {
          persistValue(pendingWriteRef.current);
          pendingWriteRef.current = null;
        }
      }, 250);
    },
    [persistValue]
  );

  // Clear draft immediately
  const clearDraft = useCallback(() => {
    if (writeTimerRef.current) {
      clearTimeout(writeTimerRef.current);
      writeTimerRef.current = null;
    }
    pendingWriteRef.current = null;
    setValue('');
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.session) {
      chrome.storage.session.remove([storageKey]);
    } else {
      try {
        localStorage.removeItem(storageKey);
      } catch {}
    }
  }, [storageKey]);

  return [value, setDraft, clearDraft] as const;
}
