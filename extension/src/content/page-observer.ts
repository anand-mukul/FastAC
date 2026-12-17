export type PageChangeCallback = (changeType: 'NAVIGATION' | 'TAB_CHANGE' | 'EDITOR_MOUNT') => void;

export class PageObserver {
  private observer: MutationObserver | null = null;
  private intervalId: number | null = null;
  private lastUrl: string = window.location.href;
  private lastIdePresent: boolean = false;
  private lastTitle: string = '';
  private callback: PageChangeCallback;
  private throttleTimer: number | null = null;

  constructor(callback: PageChangeCallback) {
    this.callback = callback;
    this.lastIdePresent = this.detectEditorMounted();
  }

  private detectEditorMounted(): boolean {
    return !!(
      document.querySelector('#submit-ide-v2') ||
      document.querySelector('.monaco-workbench') ||
      document.querySelector('.ace_editor')
    );
  }

  public start(): void {
    if (this.observer) return;

    window.addEventListener('popstate', this.handleNavigation);
    window.addEventListener('hashchange', this.handleNavigation);

    this.observer = new MutationObserver((mutations) => {
      // Ignore high-frequency typing/cursor/UI mutations inside code editors or FastAC overlays
      const hasRelevantMutation = mutations.some((m) => {
        const target = m.target as HTMLElement | null;
        if (!target || typeof target.closest !== 'function') return true;
        if (
          target.closest('.ace_content') ||
          target.closest('.monaco-editor .view-lines') ||
          target.closest('.CodeMirror-code') ||
          target.closest('#fastac-floating-launcher') ||
          target.closest('#fa-designer-toast')
        ) {
          return false;
        }
        return true;
      });

      if (hasRelevantMutation) {
        this.throttleCheck();
      }
    });

    this.observer.observe(document.body, {
      childList: true,
      subtree: true,
    });

    // Low-overhead fallback interval for SPA pushState routes without popstate
    this.intervalId = window.setInterval(() => {
      this.checkChanges();
    }, 2000);
  }

  private handleNavigation = (): void => {
    if (window.location.href !== this.lastUrl) {
      this.lastUrl = window.location.href;
      this.callback('NAVIGATION');
    }
  };

  private throttleCheck(): void {
    if (this.throttleTimer !== null) return;

    this.throttleTimer = window.setTimeout(() => {
      this.throttleTimer = null;
      this.checkChanges();
    }, 450);
  }

  private checkChanges(): void {
    if (window.location.href !== this.lastUrl) {
      this.lastUrl = window.location.href;
      this.callback('NAVIGATION');
      return;
    }

    const titleEl = document.querySelector('h1, h2, ._title_bh3c4_14, [class*="problem-title"]');
    const currentTitle = titleEl?.textContent?.trim() || '';
    if (currentTitle && this.lastTitle && currentTitle !== this.lastTitle) {
      this.lastTitle = currentTitle;
      this.callback('NAVIGATION');
      return;
    }
    if (currentTitle && !this.lastTitle) {
      this.lastTitle = currentTitle;
    }

    const currentIdePresent = this.detectEditorMounted();
    if (currentIdePresent !== this.lastIdePresent) {
      this.lastIdePresent = currentIdePresent;
      this.callback(currentIdePresent ? 'EDITOR_MOUNT' : 'TAB_CHANGE');
    }
  }

  public stop(): void {
    if (this.observer) {
      this.observer.disconnect();
      this.observer = null;
    }
    if (this.intervalId !== null) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
    window.removeEventListener('popstate', this.handleNavigation);
    window.removeEventListener('hashchange', this.handleNavigation);
    if (this.throttleTimer !== null) {
      clearTimeout(this.throttleTimer);
      this.throttleTimer = null;
    }
  }
}
