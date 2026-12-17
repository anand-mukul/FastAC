import { useState, useEffect, useCallback, useRef } from 'react';
import { ExtensionMessagingService } from '../services/extension-messaging';
import { EditorStatus } from '../types/editor';
import { ProblemContext } from '../types/problem';

export function useEditorStatus() {
  const [editorStatus, setEditorStatus] = useState<EditorStatus | null>(null);
  const [problemContext, setProblemContext] = useState<ProblemContext | null>(null);
  const [isSupportedPage, setIsSupportedPage] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const hasHydratedRef = useRef<boolean>(false);
  const inFlightRef = useRef<Promise<void> | null>(null);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const fetchStatus = useCallback(async (options?: { silent?: boolean }) => {
    // Deduplicate overlapping status requests triggered by simultaneous listeners
    if (inFlightRef.current) {
      return inFlightRef.current;
    }

    const silent = options?.silent ?? hasHydratedRef.current;
    if (!silent) {
      setLoading(true);
    } else {
      setIsRefreshing(true);
    }
    setError(null);

    const run = (async () => {
      try {
        const res = await ExtensionMessagingService.getPageStatus();

        if (res.success && res.data) {
          hasHydratedRef.current = true;
          setIsSupportedPage(res.data.supported);
          setProblemContext(res.data.problem);
          setEditorStatus(res.data.editor);
        } else {
          setError(res.error || 'Failed to connect to page');
        }
      } finally {
        setLoading(false);
        setIsRefreshing(false);
        inFlightRef.current = null;
      }
    })();

    inFlightRef.current = run;
    return run;
  }, []);

  const scheduleSilentFetch = useCallback(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = setTimeout(() => {
      debounceTimerRef.current = null;
      fetchStatus({ silent: true });
    }, 180);
  }, [fetchStatus]);

  useEffect(() => {
    // Instant cache hydration from active problem snapshot so popup paints in <16ms without flash
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      chrome.storage.local.get(['fastac_active_problem_v1'], (res) => {
        const cached = res?.fastac_active_problem_v1 as ProblemContext | undefined;
        if (cached && cached.platform === 'CodeChef' && !hasHydratedRef.current) {
          setProblemContext(cached);
          setIsSupportedPage(true);
          hasHydratedRef.current = true;
          setLoading(false);
        }
      });
    }

    fetchStatus({ silent: false });

    const messageListener = (msg: any) => {
      if (msg && msg.type === 'PAGE_PROBLEM_UPDATED') {
        if (msg.problem) {
          hasHydratedRef.current = true;
          setProblemContext(msg.problem);
          setIsSupportedPage(true);
          setLoading(false);
        }
        scheduleSilentFetch();
      }
    };

    const storageListener = (changes: { [key: string]: chrome.storage.StorageChange }, areaName?: string) => {
      if (areaName && areaName !== 'local') return;
      if (changes.fastac_active_problem_v1?.newValue) {
        hasHydratedRef.current = true;
        setProblemContext(changes.fastac_active_problem_v1.newValue);
        setIsSupportedPage(true);
        setLoading(false);
      }
    };

    const handleTabActivated = () => {
      scheduleSilentFetch();
    };

    const handleTabUpdated = (
      _tabId: number,
      changeInfo: chrome.tabs.TabChangeInfo,
      tab: chrome.tabs.Tab
    ) => {
      if (!tab.active) return;
      if (changeInfo.status === 'complete' || typeof changeInfo.url === 'string') {
        scheduleSilentFetch();
      }
    };

    if (typeof chrome !== 'undefined') {
      chrome.runtime?.onMessage?.addListener(messageListener);
      chrome.storage?.onChanged?.addListener(storageListener);
      chrome.tabs?.onActivated?.addListener(handleTabActivated);
      chrome.tabs?.onUpdated?.addListener(handleTabUpdated);
    }

    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
      if (typeof chrome !== 'undefined') {
        chrome.runtime?.onMessage?.removeListener(messageListener);
        chrome.storage?.onChanged?.removeListener(storageListener);
        chrome.tabs?.onActivated?.removeListener(handleTabActivated);
        chrome.tabs?.onUpdated?.removeListener(handleTabUpdated);
      }
    };
  }, [fetchStatus, scheduleSilentFetch]);

  const refreshStatus = useCallback(() => fetchStatus({ silent: true }), [fetchStatus]);

  return {
    editorStatus,
    problemContext,
    isSupportedPage,
    loading,
    isRefreshing,
    error,
    refreshStatus,
  };
}
