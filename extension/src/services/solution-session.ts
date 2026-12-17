/**
 * FastAC — Active Problem Key & Solution Snapshot Synchronization
 *
 * Keeps the active single-file or multi-file solution scoped strictly to the
 * current problem across the Floating Launcher, SidePanel/Popup Practice tab,
 * and Assistant (SafeAutoPilot) tab, and evicts stale results on navigation.
 */

import { ProblemContext } from '../types/problem';
import { SolutionResponseDTO } from '../types/ai';

export const LAST_SOLUTION_STORAGE_KEY = 'fastac_last_solution_v1';
export const MULTIFILE_SESSION_STORAGE_KEY = 'fastac_multifile_session_v1';

export type SolutionSnapshotSource = 'practice' | 'autopilot' | 'floating_launcher';

export interface PersistedSolutionSnapshot {
  problemKey: string;
  problemCode?: string | null;
  problemTitle?: string | null;
  targetFilename?: string | null;
  source: SolutionSnapshotSource;
  solution: SolutionResponseDTO;
  completedFiles?: Record<string, string>;
  timestamp: number;
}

/**
 * Computes a stable, query/hash-insensitive key identifying the active problem.
 */
export function getProblemKey(problem?: ProblemContext | null): string | null {
  if (!problem) return null;

  let normPath = '';
  if (problem.url) {
    try {
      const parsed = new URL(problem.url);
      normPath = parsed.pathname.toLowerCase().replace(/\/+$/, '');
    } catch {
      normPath = problem.url.split('?')[0].split('#')[0].toLowerCase().replace(/\/+$/, '');
    }
  }

  const code = (problem.problemCode || '').trim().toUpperCase();
  if (normPath && code) {
    return `${normPath}::${code}`;
  }
  if (normPath) {
    return normPath;
  }
  if (code) {
    return `code:${code}`;
  }
  const title = (problem.problemTitle || '').trim().toLowerCase();
  return title ? `title:${title}` : null;
}

export class SolutionSessionService {
  public static async saveSnapshot(snapshot: PersistedSolutionSnapshot): Promise<void> {
    if (!snapshot?.problemKey) return;
    if (typeof chrome === 'undefined' || !chrome.storage?.local) return;
    return new Promise((resolve) => {
      chrome.storage.local.set({ [LAST_SOLUTION_STORAGE_KEY]: snapshot }, () => resolve());
    });
  }

  public static async loadSnapshotForProblem(
    problem?: ProblemContext | null
  ): Promise<PersistedSolutionSnapshot | null> {
    const key = getProblemKey(problem);
    if (!key) return null;
    if (typeof chrome === 'undefined' || !chrome.storage?.local) return null;

    return new Promise((resolve) => {
      chrome.storage.local.get([LAST_SOLUTION_STORAGE_KEY], (res) => {
        const snap = res?.[LAST_SOLUTION_STORAGE_KEY] as PersistedSolutionSnapshot | undefined;
        if (!snap || snap.problemKey !== key) {
          resolve(null);
          return;
        }
        resolve(snap);
      });
    });
  }

  public static async clearSnapshot(): Promise<void> {
    if (typeof chrome === 'undefined' || !chrome.storage?.local) return;
    return new Promise((resolve) => {
      chrome.storage.local.remove([LAST_SOLUTION_STORAGE_KEY], () => resolve());
    });
  }
}
