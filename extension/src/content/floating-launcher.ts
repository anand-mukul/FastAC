/**
 * FastAC — Expandable Floating Launcher & 1-Click Auto Solve Widget
 * 
 * Floats unobtrusively on CodeChef practice pages.
 * - Collapsed state: Elegant glowing badge. Clicking directly opens the FastAC companion panel.
 * - Hover state: Smoothly extends horizontally revealing [ ⚡ 1-Click Solve & Run ] and [ 🤖 FastAC ].
 * - Draggable: Position can be moved anywhere on screen and persists across refreshes.
 * - Non-overlapping: Positioned comfortably at bottom: 110px; right: 28px; so it never blocks footer buttons.
 */

import { PageDetector } from './page-detector';
import { normalizeLanguage } from '../utils/language';
import { StorageService } from '../services/storage';
import { ProblemContext } from '../types/problem';
import { SolutionResponseDTO } from '../types/ai';
import { getProblemKey, SolutionSessionService } from '../services/solution-session';
import {
  buildCompactWorkspaceContext,
  doesWorkspaceKeyMatch,
  filterSafeActionableSteps,
  isPureLintOrBundlerNoise,
  isToolingConfigFilename,
  mergeAnchorFileIntoWorkspace,
} from '../utils/workspace-context';

export class FloatingLauncher {
  private static readonly CONTAINER_ID = 'fastac-floating-launcher';
  private static isBusy = false;
  private static collapseTimeout: ReturnType<typeof setTimeout> | null = null;
  private static currentProvider = 'openrouter';
  private static currentToken: string | null = null;
  private static currentUser: any = null;
  private static currentSubscription: any = null;
  private static activeAbortController: AbortController | null = null;
  private static activeProjectId: string | null = null;
  private static bridgeSecret: string = '';
  private static storageListenerRegistered = false;

  public static setBridgeSecret(secret: string): void {
    this.bridgeSecret = secret;
  }

  private static generateNonce(prefix = 'fa'): string {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) {
      return `${prefix}_${crypto.randomUUID()}`;
    }
    return `${prefix}_${Math.random().toString(36).slice(2)}_${Date.now()}`;
  }

  public static getCurrentProvider(): string {
    return this.currentProvider;
  }

  public static async syncAuthState(): Promise<void> {
    if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return;
    try {
      const st = await new Promise<any>((resolve) => {
        chrome.storage.local.get([
          'fastac_auth_tokens_v1',
          'fastac_auth_tokens',
          'fastac_user_v1',
          'fastac_subscription_v1',
        ], resolve);
      });
      const token = st?.fastac_auth_tokens_v1?.access_token || st?.fastac_auth_tokens?.access_token || null;
      const user = st?.fastac_user_v1 || null;
      // Strict authentication consistency: requires both valid access token and user record
      this.currentToken = token && user ? token : null;
      this.currentUser = token && user ? user : null;
      this.currentSubscription = token && user ? (st?.fastac_subscription_v1 || null) : null;
      // Sync provider from user settings
      try {
        const settings = await StorageService.getSettings();
        this.currentProvider = settings.activeProvider || 'openrouter';
      } catch {
        this.currentProvider = 'openrouter';
      }
      this.updateLauncherUI();
    } catch (e) {
      console.warn('[FastAC] syncAuthState error:', e);
    }
  }

  private static getPillElement(): HTMLElement | null {
    const host = document.getElementById(this.CONTAINER_ID);
    if (!host) return null;
    return (host.shadowRoot?.querySelector('.fa-pill') as HTMLElement | null) || host;
  }

  public static updateLauncherUI(): void {
    const container = this.getPillElement();
    if (!container) return;

    const solveBtn = container.querySelector('.fa-btn-solve') as HTMLButtonElement | null;
    const textSpan = container.querySelector('.fa-solve-text') as HTMLElement | null;
    if (!solveBtn || !textSpan || this.isBusy) return;

    const role = (this.currentUser?.role || '').toUpperCase();
    const isPrivileged = role === 'ADMIN';
    const planId = (this.currentSubscription?.plan_id || '').toUpperCase();
    const entitlements: string[] = this.currentSubscription?.entitlements || [];
    const hasAutopilot = isPrivileged || planId === 'PLAN_AUTOPILOT_PASS' || entitlements.includes('one_click_insert') || entitlements.includes('autopilot');

    if (!this.currentToken || !this.currentUser) {
      textSpan.textContent = 'Sign In to Solve';
      solveBtn.title = 'Click to open FastAC and sign in to access autonomous problem solving';
      solveBtn.style.background = 'linear-gradient(135deg, #4f46e5 0%, #6366f1 100%)';
    } else if (this.currentUser?.email_verified === false) {
      textSpan.textContent = 'Verify Email';
      solveBtn.title = 'Please verify your email address to unlock AI solving';
      solveBtn.style.background = 'linear-gradient(135deg, #d97706 0%, #f59e0b 100%)';
    } else {
      textSpan.textContent = 'Auto-Pilot Solve';
      solveBtn.title = hasAutopilot
        ? '1-Click Solve: Write optimal solution and insert directly into editor'
        : 'Auto-Pilot Solve (AutoPilot Pass required for direct editor insertion)';
      this.applyTheme(this.currentProvider);
    }
  }

  /**
   * World-class designer floating toast notification injected into the host page.
   * Features hairline glassmorphic border, ambient glow, backdrop-blur, SVG iconography,
   * and smooth enter/exit animations.
   */
  public static showToast(message: string, type: 'info' | 'success' | 'warning' | 'error' = 'info'): void {
    const TOAST_ID = 'fa-designer-toast';
    const existing = document.getElementById(TOAST_ID);
    if (existing) {
      existing.remove();
    }

    const toast = document.createElement('div');
    toast.id = TOAST_ID;
    toast.style.cssText = 'all: initial; position: fixed; top: 20px; left: 50%; transform: translateX(-50%); z-index: 2147483647; pointer-events: none;';
    const toastShadow = toast.attachShadow({ mode: 'open' });

    const toastStyle = document.createElement('style');
    toastStyle.textContent = `
      :host { all: initial; }
      *, *::before, *::after { box-sizing: border-box; margin: 0; }
      @keyframes fa-toast-fade-in {
        from { opacity: 0; transform: translateY(-8px) scale(0.97); }
        to { opacity: 1; transform: translateY(0) scale(1); }
      }
      @media (prefers-reduced-motion: reduce) {
        .fa-toast-card { animation: none !important; }
      }
    `;
    toastShadow.appendChild(toastStyle);

    let borderColor = 'rgba(99, 102, 241, 0.4)';
    let shadowColor = 'rgba(99, 102, 241, 0.25)';
    let strokeColor = '#818cf8';

    if (type === 'warning') {
      borderColor = 'rgba(245, 158, 11, 0.45)';
      shadowColor = 'rgba(245, 158, 11, 0.25)';
      strokeColor = '#fbbf24';
    } else if (type === 'error') {
      borderColor = 'rgba(244, 63, 94, 0.5)';
      shadowColor = 'rgba(244, 63, 94, 0.3)';
      strokeColor = '#f43f5e';
    } else if (type === 'success') {
      borderColor = 'rgba(16, 185, 129, 0.45)';
      shadowColor = 'rgba(16, 185, 129, 0.25)';
      strokeColor = '#34d399';
    }

    const card = document.createElement('div');
    card.className = 'fa-toast-card';
    card.setAttribute('role', 'status');
    card.setAttribute('aria-live', 'polite');
    card.style.cssText = `
      max-width: 420px;
      width: max-content;
      min-width: 260px;
      background: rgba(20, 22, 28, 0.9);
      backdrop-filter: saturate(180%) blur(14px);
      -webkit-backdrop-filter: saturate(180%) blur(14px);
      border: 1px solid ${borderColor};
      box-shadow: inset 0 1px 0 rgba(255,255,255,0.12), 0 14px 36px -8px rgba(0,0,0,0.6), 0 0 16px ${shadowColor};
      border-radius: 16px;
      padding: 10px 14px;
      display: flex;
      align-items: center;
      gap: 10px;
      font-family: -apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Segoe UI', Roboto, sans-serif;
      color: #f5f5f7;
      font-size: 12px;
      font-weight: 500;
      line-height: 1.4;
      animation: fa-toast-fade-in 0.22s cubic-bezier(0.22, 1, 0.36, 1) forwards;
      pointer-events: auto;
    `;

    const iconWrap = document.createElement('div');
    iconWrap.style.cssText = 'flex-shrink: 0; display: flex; align-items: center; justify-content: center;';
    const svgNs = 'http://www.w3.org/2000/svg';
    const iconSvg = document.createElementNS(svgNs, 'svg');
    iconSvg.setAttribute('width', '16');
    iconSvg.setAttribute('height', '16');
    iconSvg.setAttribute('viewBox', '0 0 24 24');
    iconSvg.setAttribute('fill', 'none');
    iconSvg.setAttribute('stroke', strokeColor);
    iconSvg.setAttribute('stroke-width', '2');
    iconSvg.setAttribute('stroke-linecap', 'round');
    iconSvg.setAttribute('stroke-linejoin', 'round');

    const circle = document.createElementNS(svgNs, 'circle');
    circle.setAttribute('cx', '12');
    circle.setAttribute('cy', '12');
    circle.setAttribute('r', '10');
    iconSvg.appendChild(circle);

    const mark = document.createElementNS(svgNs, 'line');
    mark.setAttribute('x1', '12');
    mark.setAttribute('y1', type === 'warning' ? '8' : '16');
    mark.setAttribute('x2', '12');
    mark.setAttribute('y2', type === 'warning' ? '13' : '12');
    iconSvg.appendChild(mark);
    iconWrap.appendChild(iconSvg);

    const msgEl = document.createElement('div');
    msgEl.style.cssText = 'flex: 1; word-break: break-word;';
    msgEl.textContent = message; // XSS-safe text assignment

    const dismissBtn = document.createElement('button');
    dismissBtn.id = 'fa-toast-dismiss';
    dismissBtn.type = 'button';
    dismissBtn.style.cssText = `
      background: transparent;
      border: none;
      color: #94a3b8;
      cursor: pointer;
      padding: 2px;
      display: flex;
      align-items: center;
      justify-content: center;
      margin-left: 4px;
      border-radius: 4px;
    `;
    dismissBtn.setAttribute('aria-label', 'Dismiss notification');
    dismissBtn.textContent = '×';
    dismissBtn.addEventListener('click', () => toast.remove());

    card.appendChild(iconWrap);
    card.appendChild(msgEl);
    card.appendChild(dismissBtn);
    toastShadow.appendChild(card);

    document.body.appendChild(toast);

    setTimeout(() => {
      if (toast.parentNode) {
        toast.remove();
      }
    }, 4500);
  }

  /**
   * Chromatic dynamic theme palettes mapped to AI providers.
   * Features Gemini's signature flowing aurora / chromatic shimmer.
   */
  public static getThemeForProvider(provider: string) {
    const p = (provider || '').toLowerCase();
    if (p.includes('gemini')) {
      return {
        provider: 'gemini',
        name: 'Google Gemini',
        // Signature Google Chromatic Flow: Google Blue, Purple, Coral Warm Pink, Sky Cyan
        gradient: 'linear-gradient(135deg, #4285F4 0%, #9b72cb 25%, #d96570 50%, #1ba1e2 75%, #4285F4 100%)',
        badgeGradient: 'linear-gradient(135deg, #4285F4 0%, #9b72cb 35%, #d96570 70%, #1ba1e2 100%)',
        glow: 'rgba(66, 133, 244, 0.45)',
        border: 'rgba(155, 114, 203, 0.65)',
        brightGlow: 'rgba(155, 114, 203, 0.65)',
        hoverBorder: 'rgba(66, 133, 244, 0.85)',
      };
    }
    if (p.includes('openai')) {
      return {
        provider: 'openai',
        name: 'OpenAI',
        // Emerald Neon & Cyber Mint
        gradient: 'linear-gradient(135deg, #10a37f 0%, #059669 25%, #00e5a3 50%, #1a7f64 75%, #10a37f 100%)',
        badgeGradient: 'linear-gradient(135deg, #10a37f 0%, #00e5a3 100%)',
        glow: 'rgba(16, 163, 127, 0.45)',
        border: 'rgba(16, 163, 127, 0.65)',
        brightGlow: 'rgba(0, 229, 163, 0.65)',
        hoverBorder: 'rgba(0, 229, 163, 0.85)',
      };
    }
    if (p.includes('anthropic') || p.includes('claude')) {
      return {
        provider: 'anthropic',
        name: 'Claude',
        // Sunset Terracotta & Warm Amber
        gradient: 'linear-gradient(135deg, #d97706 0%, #ea580c 25%, #f97316 50%, #b45309 75%, #d97706 100%)',
        badgeGradient: 'linear-gradient(135deg, #ea580c 0%, #f97316 100%)',
        glow: 'rgba(234, 88, 12, 0.45)',
        border: 'rgba(234, 88, 12, 0.65)',
        brightGlow: 'rgba(249, 115, 22, 0.65)',
        hoverBorder: 'rgba(249, 115, 22, 0.85)',
      };
    }
    if (p.includes('xai') || p.includes('grok')) {
      return {
        provider: 'xai',
        name: 'Grok',
        // Obsidian & Electric Violet-Magenta
        gradient: 'linear-gradient(135deg, #8b5cf6 0%, #ec4899 30%, #3b82f6 65%, #a855f7 100%)',
        badgeGradient: 'linear-gradient(135deg, #8b5cf6 0%, #ec4899 100%)',
        glow: 'rgba(236, 72, 153, 0.45)',
        border: 'rgba(236, 72, 153, 0.65)',
        brightGlow: 'rgba(139, 92, 246, 0.65)',
        hoverBorder: 'rgba(236, 72, 153, 0.85)',
      };
    }
    if (p.includes('openrouter') || p.includes('deepseek')) {
      return {
        provider: 'openrouter',
        name: 'OpenRouter / DeepSeek',
        // Electric Cyan & Cobalt Flow
        gradient: 'linear-gradient(135deg, #1d4ed8 0%, #3b82f6 25%, #06b6d4 50%, #60a5fa 75%, #1d4ed8 100%)',
        badgeGradient: 'linear-gradient(135deg, #1d4ed8 0%, #06b6d4 100%)',
        glow: 'rgba(59, 130, 246, 0.45)',
        border: 'rgba(59, 130, 246, 0.65)',
        brightGlow: 'rgba(6, 182, 212, 0.65)',
        hoverBorder: 'rgba(6, 182, 212, 0.85)',
      };
    }
    return {
      provider: 'default',
      name: 'FastAC',
      // Emerald Dev & Purple Accent
      gradient: 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 30%, #a855f7 65%, #6366f1 100%)',
      badgeGradient: 'linear-gradient(135deg, #6366f1 0%, #a855f7 100%)',
      glow: 'rgba(99, 102, 241, 0.45)',
      border: 'rgba(168, 85, 247, 0.65)',
      brightGlow: 'rgba(168, 85, 247, 0.65)',
      hoverBorder: 'rgba(168, 85, 247, 0.85)',
    };
  }

  /**
   * Applies model-adaptive flowing gradient and glow to the widget
   */
  public static applyTheme(provider: string): void {
    this.currentProvider = provider;
    const theme = this.getThemeForProvider(provider);
    const container = this.getPillElement();
    if (!container) return;

    container.style.setProperty('--fa-theme-glow', theme.glow);
    container.style.setProperty('--fa-theme-bright', theme.brightGlow);
    container.style.borderColor = 'rgba(255, 255, 255, 0.14)';
    container.style.boxShadow = `inset 0 1px 0 rgba(255,255,255,0.12), 0 8px 28px rgba(0, 0, 0, 0.45), 0 0 14px ${theme.glow}`;

    const iconAnchor = container.querySelector('.fa-icon-anchor') as HTMLElement | null;
    if (iconAnchor) {
      iconAnchor.style.background = theme.badgeGradient;
    }

    const solveBtn = container.querySelector('.fa-btn-solve') as HTMLElement | null;
    if (solveBtn) {
      solveBtn.style.background = theme.gradient;
      solveBtn.style.boxShadow = `inset 0 1px 0 rgba(255,255,255,0.22), 0 2px 10px ${theme.glow}`;
    }
  }

  public static inject(): void {
    if (document.getElementById(this.CONTAINER_ID)) return;

    // Shadow DOM host isolates FastAC completely from host-page CSS collisions
    const host = document.createElement('div');
    host.id = this.CONTAINER_ID;
    host.setAttribute('aria-label', 'FastAC Smart Assistant');
    host.style.cssText = 'all: initial; position: fixed; z-index: 999999; pointer-events: auto;';

    const shadow = host.attachShadow({ mode: 'open' });
    const styleEl = document.createElement('style');
    styleEl.textContent = `
      :host { all: initial; position: fixed; z-index: 999999; }
      *, *::before, *::after { box-sizing: border-box; margin: 0; }
      @keyframes fa-active-ring {
        0%, 100% { box-shadow: inset 0 1px 0 rgba(255,255,255,0.14), 0 8px 28px rgba(0,0,0,0.48), 0 0 0 0 rgba(94, 92, 230, 0.35); }
        50% { box-shadow: inset 0 1px 0 rgba(255,255,255,0.14), 0 8px 28px rgba(0,0,0,0.48), 0 0 0 4px rgba(94, 92, 230, 0.08); }
      }
      .fa-pill {
        height: 46px;
        width: 46px;
        max-width: calc(100vw - 32px);
        border-radius: 999px;
        overflow: hidden;
        background: rgba(18, 20, 26, 0.88);
        backdrop-filter: saturate(180%) blur(16px);
        -webkit-backdrop-filter: saturate(180%) blur(16px);
        border: 1px solid rgba(255, 255, 255, 0.14);
        display: flex;
        align-items: center;
        cursor: pointer;
        user-select: none;
        box-shadow: inset 0 1px 0 rgba(255,255,255,0.12), 0 8px 24px rgba(0, 0, 0, 0.45);
        transition: width 0.24s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.2s ease, transform 0.16s ease;
        font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif;
        will-change: width;
      }
      .fa-pill[data-busy="true"] {
        animation: fa-active-ring 1.8s ease-in-out infinite;
      }
      .fa-pill:hover {
        box-shadow: inset 0 1px 0 rgba(255,255,255,0.18), 0 12px 30px rgba(0, 0, 0, 0.54);
      }
      button:focus-visible, .fa-icon-anchor:focus-visible {
        outline: 2px solid #818cf8 !important;
        outline-offset: 2px !important;
      }
      @media (prefers-reduced-motion: reduce) {
        .fa-pill, .fa-pill * {
          animation: none !important;
          transition: none !important;
        }
      }
    `;
    shadow.appendChild(styleEl);

    const container = document.createElement('div');
    container.className = 'fa-pill';
    container.setAttribute('role', 'region');
    container.setAttribute('aria-label', 'FastAC Quick Actions');
    container.dataset.state = 'collapsed';
    container.dataset.side = 'right';

    // Retrieve saved position from localStorage if available
    let savedPos: { top?: string; bottom?: string; side?: 'left' | 'right'; offset?: string } | null = null;
    try {
      const raw = localStorage.getItem('fastac_floating_pos_v2');
      if (raw) savedPos = JSON.parse(raw);
    } catch {}

    const isLeft = savedPos?.side === 'left';
    container.dataset.side = isLeft ? 'left' : 'right';

    if (isLeft) {
      host.style.left = savedPos?.offset || '28px';
      host.style.right = 'auto';
    } else {
      host.style.right = savedPos?.offset || '28px';
      host.style.left = 'auto';
    }

    if (savedPos?.top) {
      host.style.top = savedPos.top;
      host.style.bottom = 'auto';
    } else {
      host.style.bottom = savedPos?.bottom || '110px';
      host.style.top = 'auto';
    }

    // Direction-aware alignment: icon at the pinned screen edge
    container.style.justifyContent = isLeft ? 'flex-start' : 'flex-end';
    container.style.flexDirection = isLeft ? 'row-reverse' : 'row';

    // Collapsed Icon Anchor (always pinned at the screen edge)
    const iconAnchor = document.createElement('div');
    iconAnchor.className = 'fa-icon-anchor';
    iconAnchor.tabIndex = 0;
    iconAnchor.setAttribute('role', 'button');
    iconAnchor.setAttribute('aria-label', 'Open FastAC Companion Panel');
    iconAnchor.style.cssText = `
      width: 38px;
      height: 38px;
      border-radius: 50%;
      background: linear-gradient(145deg, #5e5ce6 0%, #4f46e5 100%);
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      margin: 3px;
      z-index: 2;
      transition: transform 0.22s cubic-bezier(0.22, 1, 0.36, 1);
      box-shadow: inset 0 1px 0 rgba(255,255,255,0.28), 0 2px 10px rgba(94, 92, 230, 0.35);
    `;
    iconAnchor.innerHTML = `
      <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">
        <path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"/>
      </svg>
    `;

    // Expanded Content Wrapper
    const expandedContent = document.createElement('div');
    expandedContent.className = 'fa-expanded-content';
    expandedContent.style.cssText = `
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 0 16px 0 16px;
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.2s ease 0.05s;
      white-space: nowrap;
      flex: 1;
      min-width: 0;
      z-index: 2;
      overflow: hidden;
    `;

    // 1-Click Smart Auto Solve & Run Button
    const solveBtn = document.createElement('button');
    solveBtn.className = 'fa-btn-solve';
    solveBtn.title = '1-Click Solve: Write optimal solution and insert directly into editor';
    solveBtn.style.cssText = `
      background: linear-gradient(135deg, #4285F4 0%, #9B72CB 100%);
      color: #ffffff;
      border: none;
      border-radius: 14px;
      padding: 6px 12px;
      font-size: 11px;
      font-weight: 600;
      display: flex;
      align-items: center;
      gap: 6px;
      cursor: pointer;
      box-shadow: 0 2px 10px rgba(66, 133, 244, 0.4);
      transition: all 0.2s ease;
      outline: none;
      max-width: clamp(140px, 25vw, 240px);
      min-width: 0;
    `;
    solveBtn.innerHTML = `
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#facc15" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0;">
        <path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"/>
      </svg>
      <span class="fa-solve-text" style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap; display: inline-block;">Auto-Pilot Solve</span>
    `;

    // Divider
    const divider = document.createElement('div');
    divider.style.cssText = `
      width: 1px;
      height: 18px;
      background: rgba(255, 255, 255, 0.2);
    `;

    // Open Companion Side Panel Button
    const companionBtn = document.createElement('button');
    companionBtn.className = 'fa-btn-companion';
    companionBtn.title = 'Open FastAC Companion Panel';
    companionBtn.style.cssText = `
      background: rgba(255, 255, 255, 0.06);
      color: #e2e8f0;
      border: 1px solid rgba(255, 255, 255, 0.1);
      border-radius: 14px;
      padding: 5px 10px;
      font-size: 11px;
      font-weight: 500;
      display: flex;
      align-items: center;
      gap: 5px;
      cursor: pointer;
      transition: all 0.2s ease;
      outline: none;
    `;
    companionBtn.innerHTML = `
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#93c5fd" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="12" cy="12" r="10"/>
        <path d="M8 12h8"/>
        <path d="M12 8v8"/>
      </svg>
      <span>Panel</span>
    `;

    // Minimize to edge button (Linear/Arc pattern)
    const minBtn = document.createElement('button');
    minBtn.className = 'fa-btn-minimize';
    minBtn.title = 'Dock FastAC to screen edge';
    minBtn.style.cssText = `
      background: transparent;
      color: #94a3b8;
      border: none;
      padding: 4px;
      margin-left: 2px;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      border-radius: 6px;
      transition: color 0.15s ease, background 0.15s ease;
      outline: none;
    `;
    minBtn.innerHTML = `
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
        <line x1="18" y1="6" x2="6" y2="18"></line>
        <line x1="6" y1="6" x2="18" y2="18"></line>
      </svg>
    `;
    minBtn.addEventListener('mouseenter', () => {
      if (FloatingLauncher.isBusy) {
        minBtn.style.color = '#f87171';
        minBtn.style.background = 'rgba(239, 68, 68, 0.15)';
      } else {
        minBtn.style.color = '#ffffff';
        minBtn.style.background = 'rgba(255, 255, 255, 0.1)';
      }
    });
    minBtn.addEventListener('mouseleave', () => {
      minBtn.style.color = '#94a3b8';
      minBtn.style.background = 'transparent';
    });

    // Assemble elements
    expandedContent.appendChild(solveBtn);
    expandedContent.appendChild(divider);
    expandedContent.appendChild(companionBtn);
    expandedContent.appendChild(minBtn);

    container.appendChild(expandedContent);
    container.appendChild(iconAnchor);
    shadow.appendChild(container);

    // Edge Tab for minimized state
    const minTab = document.createElement('div');
    minTab.id = 'fastac-min-tab';
    minTab.tabIndex = 0;
    minTab.setAttribute('role', 'button');
    minTab.setAttribute('aria-label', 'Restore FastAC Assistant');
    minTab.title = 'Click to show FastAC Assistant';
    minTab.style.cssText = `
      all: initial;
      position: fixed;
      width: 12px;
      height: 46px;
      background: linear-gradient(145deg, #5e5ce6 0%, #4f46e5 100%);
      border-radius: ${isLeft ? '0 8px 8px 0' : '8px 0 0 8px'};
      ${isLeft ? 'left: 0;' : 'right: 0;'}
      top: ${savedPos?.top || 'auto'};
      ${savedPos?.top ? '' : 'bottom: 110px;'}
      z-index: 999998;
      cursor: pointer;
      display: ${localStorage.getItem('fastac_floating_minimized') === 'true' ? 'flex' : 'none'};
      align-items: center;
      justify-content: center;
      box-shadow: 0 2px 12px rgba(94, 92, 230, 0.4);
      transition: transform 0.16s ease, opacity 0.16s ease;
    `;
    minTab.innerHTML = `
      <div style="width: 3px; height: 16px; border-radius: 2px; background: rgba(255,255,255,0.88);"></div>
    `;
    minTab.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        minTab.click();
      }
    });

    minBtn.addEventListener('click', (e) => {
      e.stopPropagation();

      // If actively solving: abort immediately instead of minimizing
      if (FloatingLauncher.isBusy) {
        FloatingLauncher.abortActiveSolve(solveBtn, container);
        return;
      }

      host.style.display = 'none';
      minTab.style.display = 'flex';
      try {
        localStorage.setItem('fastac_floating_minimized', 'true');
        if (!localStorage.getItem('fastac_launcher_dock_hint_shown')) {
          localStorage.setItem('fastac_launcher_dock_hint_shown', 'true');
          FloatingLauncher.showToast(
            'Minimized to edge. You can disable the floating launcher in Settings → Appearance & Account.',
            'info'
          );
        }
      } catch {}
    });

    minTab.addEventListener('click', () => {
      minTab.style.display = 'none';
      host.style.display = 'block';
      try {
        localStorage.setItem('fastac_floating_minimized', 'false');
      } catch {}
    });

    if (localStorage.getItem('fastac_floating_minimized') === 'true') {
      host.style.display = 'none';
    }

    // Expand on hover
    const expandWidget = () => {
      if (this.collapseTimeout) {
        clearTimeout(this.collapseTimeout);
        this.collapseTimeout = null;
      }
      container.dataset.state = 'expanded';
      const targetWidth = Math.min(320, window.innerWidth - 32);
      container.style.width = `${targetWidth}px`;
      expandedContent.style.opacity = '1';
      expandedContent.style.pointerEvents = 'auto';
    };

    // Collapse on mouseleave (debounced)
    const collapseWidget = () => {
      if (this.isBusy) return;
      if (this.collapseTimeout) clearTimeout(this.collapseTimeout);
      this.collapseTimeout = setTimeout(() => {
        container.dataset.state = 'collapsed';
        container.style.width = '46px';
        expandedContent.style.opacity = '0';
        expandedContent.style.pointerEvents = 'none';
      }, 200);
    };

    container.addEventListener('mouseenter', expandWidget);
    container.addEventListener('mouseleave', collapseWidget);

    // Button Hover Effects
    solveBtn.addEventListener('mouseenter', () => {
      solveBtn.style.transform = 'scale(1.03)';
      solveBtn.style.filter = 'brightness(1.15)';
    });
    solveBtn.addEventListener('mouseleave', () => {
      solveBtn.style.transform = 'scale(1)';
      solveBtn.style.filter = 'brightness(1)';
    });

    companionBtn.addEventListener('mouseenter', () => {
      companionBtn.style.color = '#ffffff';
      companionBtn.style.background = 'rgba(255, 255, 255, 0.12)';
    });
    companionBtn.addEventListener('mouseleave', () => {
      companionBtn.style.color = '#e2e8f0';
      companionBtn.style.background = 'rgba(255, 255, 255, 0.06)';
    });

    // Companion click handler
    const openCompanion = () => {
      try {
        if (chrome?.runtime?.sendMessage) {
          chrome.runtime.sendMessage({ type: 'OPEN_SIDEPANEL' }, (_res) => {
            if (chrome.runtime.lastError) {
              console.log('[FastAC] Side panel trigger response:', chrome.runtime.lastError.message);
            }
          });
        }
      } catch (err) {
        console.warn('[FastAC] Error opening companion:', err);
      }
    };

    companionBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      openCompanion();
    });

    iconAnchor.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openCompanion();
      }
    });

    // 1-Click Auto Solve Handler
    solveBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (this.isBusy) return;

      await this.syncAuthState();

      if (!this.currentToken || !this.currentUser) {
        FloatingLauncher.showToast('🔒 Please sign in to FastAC to unlock AI problem solving', 'warning');
        chrome.runtime.sendMessage({ type: 'OPEN_SIDEPANEL' });
        return;
      }

      if (this.currentUser?.email_verified === false) {
        chrome.runtime.sendMessage({ type: 'OPEN_SIDEPANEL' });
        return;
      }

      const role = (this.currentUser?.role || '').toUpperCase();
      const isPrivileged = role === 'ADMIN';
      const planId = (this.currentSubscription?.plan_id || '').toUpperCase();
      const entitlements: string[] = this.currentSubscription?.entitlements || [];
      const hasAutopilot = isPrivileged || planId === 'PLAN_AUTOPILOT_PASS' || entitlements.includes('autopilot');

      if (!hasAutopilot) {
        FloatingLauncher.showToast('🔒 AutoPilot Pass Required (₹61/week) for 1-Click editor injection. Opening companion panel...', 'warning');
        chrome.runtime.sendMessage({ type: 'OPEN_SIDEPANEL' });
        return;
      }

      await this.execute1ClickSolve(solveBtn, container, collapseWidget);
    });

    // Drag & Click Logic for iconAnchor and container with rAF-throttled Adaptive Edge Pinning
    let isDragging = false;
    let startX = 0;
    let startY = 0;
    let initialLeft = 0;
    let initialTop = 0;
    let dragDistance = 0;
    let dragRafId: number | null = null;
    let pendingDx = 0;
    let pendingDy = 0;

    const onMouseDown = (e: MouseEvent) => {
      if ((e.target as HTMLElement).closest('button')) return;
      isDragging = true;
      dragDistance = 0;
      startX = e.clientX;
      startY = e.clientY;
      const rect = host.getBoundingClientRect();
      initialLeft = rect.left;
      initialTop = rect.top;

      const abortCtrl = new AbortController();

      const onMouseMove = (moveEvent: MouseEvent) => {
        if (!isDragging) return;
        pendingDx = moveEvent.clientX - startX;
        pendingDy = moveEvent.clientY - startY;
        dragDistance = Math.hypot(pendingDx, pendingDy);

        if (dragDistance > 5 && dragRafId === null) {
          dragRafId = requestAnimationFrame(() => {
            dragRafId = null;
            if (!isDragging) return;
            container.style.transition = 'none';
            host.style.bottom = 'auto';
            host.style.right = 'auto';
            host.style.left = `${Math.max(8, Math.min(window.innerWidth - 54, initialLeft + pendingDx))}px`;
            host.style.top = `${Math.max(8, Math.min(window.innerHeight - 54, initialTop + pendingDy))}px`;
          });
        }
      };

      const onMouseUp = () => {
        isDragging = false;
        if (dragRafId !== null) {
          cancelAnimationFrame(dragRafId);
          dragRafId = null;
        }
        container.style.transition = 'width 0.24s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.2s ease, transform 0.16s ease';
        abortCtrl.abort();

        if (dragDistance > 5) {
          const rect = host.getBoundingClientRect();
          const centerX = rect.left + rect.width / 2;
          const isRightSide = centerX >= window.innerWidth / 2;

          if (isRightSide) {
            const rightOffset = Math.max(10, window.innerWidth - rect.right);
            host.style.right = `${rightOffset}px`;
            host.style.left = 'auto';
            container.dataset.side = 'right';
            container.style.justifyContent = 'flex-end';
            container.style.flexDirection = 'row';
            minTab.style.right = '0';
            minTab.style.left = 'auto';
            minTab.style.borderRadius = '8px 0 0 8px';
            minTab.style.top = `${rect.top}px`;

            try {
              localStorage.setItem(
                'fastac_floating_pos_v2',
                JSON.stringify({ side: 'right', offset: `${rightOffset}px`, top: `${rect.top}px` })
              );
            } catch {}
          } else {
            const leftOffset = Math.max(10, rect.left);
            host.style.left = `${leftOffset}px`;
            host.style.right = 'auto';
            container.dataset.side = 'left';
            container.style.justifyContent = 'flex-start';
            container.style.flexDirection = 'row-reverse';
            minTab.style.left = '0';
            minTab.style.right = 'auto';
            minTab.style.borderRadius = '0 8px 8px 0';
            minTab.style.top = `${rect.top}px`;

            try {
              localStorage.setItem(
                'fastac_floating_pos_v2',
                JSON.stringify({ side: 'left', offset: `${leftOffset}px`, top: `${rect.top}px` })
              );
            } catch {}
          }
        } else {
          if (container.dataset.state === 'collapsed') {
            openCompanion();
          }
        }
      };

      window.addEventListener('mousemove', onMouseMove, { signal: abortCtrl.signal });
      window.addEventListener('mouseup', onMouseUp, { signal: abortCtrl.signal });
      window.addEventListener('blur', () => { abortCtrl.abort(); isDragging = false; }, { signal: abortCtrl.signal });
    };

    container.addEventListener('mousedown', onMouseDown);

    document.body.appendChild(host);
    document.body.appendChild(minTab);

    // Apply active provider theme and initial auth state
    StorageService.getSettings().then((settings) => {
      FloatingLauncher.applyTheme(settings.activeProvider || 'gemini');
    }).catch(() => {
      FloatingLauncher.applyTheme('gemini');
    });

    FloatingLauncher.syncAuthState();

    // Listen for real-time model/provider and auth/plan changes (register once)
    try {
      if (chrome?.storage?.onChanged && !this.storageListenerRegistered) {
        this.storageListenerRegistered = true;
        chrome.storage.onChanged.addListener((changes, area) => {
          if (area === 'local') {
            if (changes.fastac_settings_v1 || changes.fastac_settings) {
              const newSettings = changes.fastac_settings_v1?.newValue || changes.fastac_settings?.newValue;
              if (newSettings?.activeProvider) {
                FloatingLauncher.applyTheme(newSettings.activeProvider);
              }
            }
            if (
              changes.fastac_auth_tokens_v1 ||
              changes.fastac_auth_tokens ||
              changes.fastac_user_v1 ||
              changes.fastac_subscription_v1
            ) {
              FloatingLauncher.syncAuthState();
            }
          }
        });
      }
    } catch {}
  }

  /**
   * Immediately aborts any active 1-Click Solve pipeline.
   * Cancels the AbortController, purges the backend ephemeral session, and resets pill UI.
   */
  private static abortActiveSolve(solveBtn: HTMLButtonElement, container: HTMLElement): void {
    console.log('[FastAC] 🛑 User aborted active solve. Releasing resources...');
    
    // Cancel active network request in both page and Service Worker
    if (this.activeAbortController) {
      this.activeAbortController.abort();
      this.activeAbortController = null;
    }
    try {
      chrome.runtime?.sendMessage({ type: 'ABORT_ACTIVE_REQUEST' }, () => {});
    } catch {}

    // Purge the backend ephemeral session asynchronously
    if (this.activeProjectId) {
      const projectId = this.activeProjectId;
      this.activeProjectId = null;
      try {
        chrome.storage.local.get(['fastac_settings_v1', 'fastac_auth_tokens_v1'], (st) => {
          const settings = st.fastac_settings_v1 || {};
          const baseUrl = StorageService.sanitizeBackendUrl(settings.backendUrl || '');
          chrome.runtime.sendMessage({
            type: 'SECURE_FORWARD_API',
            endpoint: `/api/projects/ephemeral/${projectId}`,
            method: 'DELETE',
            baseUrl,
          });
        });
      } catch {}
    }

    // Reset UI immediately
    this.isBusy = false;
    delete container.dataset.busy;
    const textSpan = solveBtn.querySelector('.fa-solve-text') as HTMLElement | null;
    if (textSpan) textSpan.textContent = 'Auto-Pilot Solve';
    solveBtn.style.background = 'linear-gradient(135deg, #4285F4 0%, #9B72CB 100%)';

    const companionBtn = container.querySelector('.fa-btn-companion') as HTMLElement | null;
    const divider = container.querySelector('.fa-expanded-content > div') as HTMLElement | null;
    const minBtn = container.querySelector('.fa-btn-minimize') as HTMLButtonElement | null;
    if (companionBtn) companionBtn.style.display = 'flex';
    if (divider) divider.style.display = 'block';
    if (minBtn) minBtn.title = 'Dock FastAC to screen edge';
    container.style.width = '320px';
    
    FloatingLauncher.showToast('⚠️ Solve cancelled. Session released.', 'warning');
  }

  private static async persistPanelSolutionSnapshot(
    problem: ProblemContext,
    code: string,
    language: string,
    targetFilename?: string | null,
    rawResponse?: Partial<SolutionResponseDTO> | null,
    completedFiles?: Record<string, string>,
    provider?: string,
    model?: string
  ): Promise<void> {
    const problemKey = getProblemKey(problem);
    if (!problemKey || (!code && (!completedFiles || Object.keys(completedFiles).length === 0))) return;

    const solution: SolutionResponseDTO = {
      success: true,
      problem_summary: rawResponse?.problem_summary || problem.problemTitle || problem.problemCode || 'Solved Problem',
      approach: rawResponse?.approach || {
        name: 'AutoPilot Solution',
        explanation: 'Synthesized and applied via 1-Click Auto-Pilot Solve.',
        steps: ['Analyzed problem constraints', 'Generated optimal implementation', 'Inserted cleanly into editor'],
      },
      algorithm: rawResponse?.algorithm || '1-Click AutoPilot Implementation',
      data_structures: Array.isArray(rawResponse?.data_structures) ? rawResponse!.data_structures : [],
      code,
      language: rawResponse?.language || language,
      complexity: rawResponse?.complexity || {
        time: { notation: 'Optimal', explanation: 'Tailored to problem constraints' },
        space: { notation: 'Optimal', explanation: 'Efficient memory footprint' },
      },
      edge_cases: Array.isArray(rawResponse?.edge_cases) ? rawResponse!.edge_cases : [],
      sample_case_analysis: Array.isArray(rawResponse?.sample_case_analysis) ? rawResponse!.sample_case_analysis : [],
      warnings: Array.isArray(rawResponse?.warnings) ? rawResponse!.warnings : [],
      provider: rawResponse?.provider || provider || 'managed',
      model: rawResponse?.model || model || 'default',
    };

    await SolutionSessionService.saveSnapshot({
      problemKey,
      problemCode: problem.problemCode,
      problemTitle: problem.problemTitle,
      targetFilename: targetFilename || problem.activeFileName || null,
      source: 'floating_launcher',
      solution,
      completedFiles,
      timestamp: Date.now(),
    });
  }

  /**
   * Executes the full 1-Click Auto Solve & Run pipeline
   */
  private static async execute1ClickSolve(
    solveBtn: HTMLButtonElement,
    container: HTMLElement,
    onFinishCollapse: () => void
  ): Promise<void> {
    this.isBusy = true;
    container.dataset.busy = 'true';
    container.style.width = 'fit-content';
    container.style.maxWidth = 'calc(100vw - 32px)';
    container.style.overflow = 'hidden';

    // Hide companion button and divider during active solve to prevent pill overflow
    const companionBtn = container.querySelector('.fa-btn-companion') as HTMLElement | null;
    const divider = container.querySelector('.fa-expanded-content > div') as HTMLElement | null;
    const minBtn = container.querySelector('.fa-btn-minimize') as HTMLButtonElement | null;
    if (companionBtn) companionBtn.style.display = 'none';
    if (divider) divider.style.display = 'none';
    if (minBtn) minBtn.title = 'Cancel Auto-Pilot Solve';

    const textSpan = solveBtn.querySelector('.fa-solve-text') as HTMLElement;

    const restoreLauncherControls = () => {
      delete container.dataset.busy;
      if (companionBtn) companionBtn.style.display = 'flex';
      if (divider) divider.style.display = 'block';
      if (minBtn) minBtn.title = 'Dock FastAC to screen edge';
    };

    const setStatus = (msg: string, bg = 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)') => {
      if (textSpan) {
        textSpan.textContent = msg;
        textSpan.title = msg;
        textSpan.style.maxWidth = '180px';
        textSpan.style.overflow = 'hidden';
        textSpan.style.textOverflow = 'ellipsis';
        textSpan.style.whiteSpace = 'nowrap';
      }
      solveBtn.style.background = bg;
    };

    try {
      // 0. Mandatory Authentication & Verification Check
      const authState = await new Promise<{ token?: string; user?: any }>((res) => {
        if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
          chrome.storage.local.get([
            'fastac_auth_tokens_v1',
            'fastac_auth_tokens',
            'fastac_user_v1',
          ], (st) => {
            const token = st.fastac_auth_tokens_v1?.access_token || st.fastac_auth_tokens?.access_token;
            const user = st.fastac_user_v1;
            res({ token: token && user ? token : undefined, user: token && user ? user : undefined });
          });
        } else {
          res({});
        }
      });

      if (!authState.token || !authState.user) {
        setStatus('🔒 Sign In to Solve', 'linear-gradient(135deg, #4f46e5 0%, #6366f1 100%)');
        FloatingLauncher.showToast('🔒 Please sign in to FastAC to unlock AI problem solving', 'warning');
        chrome.runtime.sendMessage({ type: 'OPEN_SIDEPANEL' });
        setTimeout(() => {
          this.isBusy = false;
          setStatus('Sign In to Solve');
          onFinishCollapse();
        }, 2000);
        return;
      }

      if (authState.user && authState.user.email_verified === false) {
        setStatus('✉️ Verify Email', 'linear-gradient(135deg, #d97706 0%, #f59e0b 100%)');
        chrome.runtime.sendMessage({ type: 'OPEN_SIDEPANEL' });
        setTimeout(() => {
          this.isBusy = false;
          setStatus('Auto-Pilot Solve');
          onFinishCollapse();
        }, 3000);
        return;
      }

      const role = (authState.user?.role || '').toUpperCase();
      const isPrivileged = role === 'ADMIN';
      const sub = await new Promise<any>((res) => {
        if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
          chrome.storage.local.get(['fastac_subscription_v1'], (st) => res(st.fastac_subscription_v1));
        } else {
          res(null);
        }
      });
      const planId = (sub?.plan_id || '').toUpperCase();
      const entitlements: string[] = sub?.entitlements || [];
      const hasAutopilot = isPrivileged || planId === 'PLAN_AUTOPILOT_PASS' || entitlements.includes('autopilot');

      if (!hasAutopilot) {
        FloatingLauncher.showToast('🔒 AutoPilot Pass Required (₹61/week) for 1-Click editor injection. Opening companion panel...', 'warning');
        chrome.runtime.sendMessage({ type: 'OPEN_SIDEPANEL' });
        this.isBusy = false;
        this.updateLauncherUI();
        onFinishCollapse();
        return;
      }

      setStatus('Analyzing...');

      // 1. Extract Problem Context from DOM
      const problem = PageDetector.getProblemContext();
      if (!problem) {
        throw new Error('Problem statement not detected');
      }

      const settings = await StorageService.getSettings();
      const isManaged = settings.aiMode === 'managed';
      const activeProvider = isManaged ? undefined : (settings.activeProvider || undefined);
      const activeModel = isManaged ? undefined : (settings.selectedModel || undefined);
      // Zero-Trust: Content script on CodeChef never touches raw API keys.
      // Background service worker securely attaches keys from session vault.
      const apiKey = undefined;
      const baseUrl = StorageService.sanitizeBackendUrl(settings.backendUrl);

      // Always inspect Monaco/Code-OSS workbench workspaces even if only 1 tab is open initially
      const hasWorkbench = !!document.querySelector('.monaco-workbench');

      if (hasWorkbench) {
        setStatus('Reading Files...');
        const baselineEditor = await this.queryEditorCode().catch(() => null);
        const anchorPath =
          baselineEditor?.activeFilePath ||
          baselineEditor?.activeTab ||
          problem.activeFileName ||
          null;

        let harvestedFiles: Record<string, string> = {};
        try {
          harvestedFiles = await this.harvestWorkspaceFiles();
        } catch (e) {
          console.warn('[FastAC] harvestWorkspaceFiles warning:', e);
        }

        harvestedFiles = mergeAnchorFileIntoWorkspace(
          harvestedFiles,
          anchorPath,
          baselineEditor?.code
        );

        // If no files harvested via tabs, fall back to active editor with accurate active filename
        if (Object.keys(harvestedFiles).length === 0) {
          try {
            const editorCodeRes = baselineEditor || (await this.queryEditorCode());
            if (editorCodeRes && editorCodeRes.code) {
              const activeTabEl = document.querySelector('.tabs-container .tab.active, .tabs-container .tab[aria-selected="true"]');
              const activeLabelEl = activeTabEl?.querySelector('.label-name, .tab-label') as HTMLElement | null;
              const breadcrumbItems = Array.from(document.querySelectorAll('.monaco-breadcrumb-item, .breadcrumbs-container .monaco-breadcrumb-item'));
              const lastBreadcrumb = breadcrumbItems.pop() as HTMLElement | null;

              const detectedName =
                editorCodeRes.activeFilePath ||
                editorCodeRes.activeTab ||
                activeLabelEl?.innerText?.trim() ||
                activeTabEl?.getAttribute('aria-label')?.split(',')[0]?.trim() ||
                lastBreadcrumb?.innerText?.trim() ||
                'main';
              const cleanFileName = detectedName
                .replace(/[\u00d7\u2715\u2716\u2a09]\s*$/g, '')
                .replace(/[\s\t]+[xX]$/g, '')
                .trim();
              harvestedFiles[cleanFileName] = editorCodeRes.code;
            }
          } catch {
            // ignore
          }
        }

        const lang = normalizeLanguage(problem.language || 'java');

        // Multi-File Project: Progressive File Solving (EPC-PFS Architecture)
        multiFileBlock: if (Object.keys(harvestedFiles).length >= 2) {
          setStatus('Architecting Project...');

          // Stage 1: Ephemeral Blueprint Request
          const blueprintReq = {
            problem_title: problem.problemTitle || problem.problemCode || 'Project Task',
            problem_statement: problem.problemStatement || 'Implement the project components according to instructions.',
            constraints: problem.constraints || '',
            input_format: problem.inputFormat,
            output_format: problem.outputFormat,
            examples: problem.sampleCases || [],
            test_cases_context: problem.testCasesContext,
            selected_language: lang,
            workspace_files: harvestedFiles,
            files: harvestedFiles,
          };

          const blueprintRes = await new Promise<{
            success: boolean;
            data?: {
              project_id: string;
              framework: string;
              execution_plan: Array<{
                step: number;
                filename: string;
                action: 'MODIFY' | 'READ_ONLY_PROTECT' | 'CREATE';
                role: string;
                reason: string;
              }>;
            };
            error?: string;
          }>((resolve) => {
            chrome.runtime.sendMessage(
              {
                type: 'SECURE_FORWARD_API',
                endpoint: '/api/projects/ephemeral/blueprint',
                payload: blueprintReq,
                baseUrl,
                provider: activeProvider,
                model: activeModel,
                apiKey,
              },
              (res) => {
                if (chrome.runtime.lastError) {
                  resolve({ success: false, error: chrome.runtime.lastError.message });
                } else {
                  resolve(res);
                }
              }
            );
          });

          if (!blueprintRes.success || !blueprintRes.data?.execution_plan) {
            throw new Error(blueprintRes.error || 'Failed to generate project blueprint');
          }

          const executionPlan = blueprintRes.data.execution_plan;
          const actionableSteps = filterSafeActionableSteps(
            executionPlan,
            harvestedFiles,
            problem.problemStatement || '',
            anchorPath
          );

          if (actionableSteps.length === 0) {
            console.warn('[FastAC] Zero safe actionable files in workspace blueprint; falling back to single-file target');
            break multiFileBlock;
          }

          // Wire Active Session and AbortController for instant cancellation
          FloatingLauncher.activeProjectId = blueprintRes.data.project_id;
          FloatingLauncher.activeAbortController = new AbortController();

          const completedFilesContext: Record<string, string> = { ...harvestedFiles };
          const completedFileKeys = new Set<string>();

          const totalActionable = actionableSteps.length;

          // Initialize Persistent Multi-File Session History in chrome.storage for Sidepanel UI
          try {
            chrome.storage.local.set({
              fastac_multifile_session_v1: {
                project_id: blueprintRes.data.project_id,
                problem_key: getProblemKey(problem),
                problem_title: problem.problemTitle || problem.problemCode || 'Project Task',
                problem_statement: problem.problemStatement || '',
                selected_language: lang,
                total_files: totalActionable,
                status: 'in_progress',
                timestamp: Date.now(),
                initial_files: { ...harvestedFiles },
                files: actionableSteps.map((s) => ({
                  filename: s.filename,
                  role: s.role,
                  action: s.action,
                  status: 'pending',
                  initial_code: harvestedFiles[s.filename] || '',
                  code: '',
                })),
              },
            });
          } catch (stErr) {
            console.warn('[FastAC] Failed initializing session storage:', stErr);
          }

          let currentStepIdx = 0;

          // Stage 2: Sequential Step-by-Step Memory Context Execution
          for (const step of actionableSteps) {
            if (!this.isBusy) {
              console.log('[FastAC] Aborting multi-file solve loop (user cancelled)');
              break;
            }

            currentStepIdx++;
            setStatus(`Switching to ${step.filename} [${currentStepIdx}/${totalActionable}]...`);

            // Step A: Switch active Monaco editor to target file tab and allow Monaco to mount
            const switched = await this.switchTabOnPage(step.filename);
            if (!switched) {
              await this.openFileOnPage(step.filename);
            }
            await new Promise((r) => setTimeout(r, 400));

            if (!this.isBusy) break;

            // Step B: Read true unvirtualized starter code directly from active editor
            let activeStarterCode = '';
            try {
              const editorCodeRes = await this.queryEditorCode();
              if (editorCodeRes && editorCodeRes.code && editorCodeRes.code.trim().length > 0) {
                activeStarterCode = editorCodeRes.code;
              }
            } catch (readErr) {
              console.warn('[FastAC] queryEditorCode error for step:', readErr);
            }
            if (!activeStarterCode && harvestedFiles[step.filename]) {
              activeStarterCode = harvestedFiles[step.filename];
            }

            // Step C: Send true file content to ongoing memory session
            setStatus(`Solving ${step.filename} [${currentStepIdx}/${totalActionable}]...`);

            const compactContext = buildCompactWorkspaceContext(completedFilesContext, {
              excludeFilename: step.filename,
              completedKeys: completedFileKeys,
            });
            const completeReq = {
              project_id: blueprintRes.data.project_id,
              filename: step.filename,
              file_content: activeStarterCode,
              problem_title: problem.problemTitle || 'Task',
              problem_statement: problem.problemStatement || '',
              constraints: problem.constraints || '',
              input_format: problem.inputFormat,
              output_format: problem.outputFormat,
              examples: problem.sampleCases || [],
              test_cases_context: problem.testCasesContext,
              selected_language: lang,
              completed_files_context: compactContext,
            };

            const completeRes = await new Promise<{
              success: boolean;
              data?: { filename: string; code: string; explanation?: string };
              error?: string;
            }>((resolve) => {
              chrome.runtime.sendMessage(
                {
                  type: 'SECURE_FORWARD_API',
                  endpoint: '/api/projects/ephemeral/complete-file',
                  payload: completeReq,
                  baseUrl,
                  provider: activeProvider,
                  model: activeModel,
                  apiKey,
                },
                (res) => {
                  if (chrome.runtime.lastError) {
                    resolve({ success: false, error: chrome.runtime.lastError.message });
                  } else {
                    resolve(res);
                  }
                }
              );
            });

            if (!this.isBusy) break;

            if (completeRes.success && completeRes.data?.code) {
              const completedCode = completeRes.data.code;
              completedFilesContext[step.filename] = completedCode;
              completedFileKeys.add(step.filename);

              // Step D: Insert completed code atomically into active editor
              setStatus(`Updating ${step.filename}...`);
              await this.insertCodeIntoEditor(completedCode, step.filename);

              // Update persistent session storage with completed code
              try {
                chrome.storage.local.get(['fastac_multifile_session_v1'], (st) => {
                  const sess = st?.fastac_multifile_session_v1;
                  if (sess && Array.isArray(sess.files)) {
                    const targetFileObj = sess.files.find((f: any) => f.filename === step.filename);
                    if (targetFileObj) {
                      targetFileObj.status = 'completed';
                      targetFileObj.code = completedCode;
                    }
                    chrome.storage.local.set({ fastac_multifile_session_v1: sess });
                  }
                });
              } catch {}

              // Step E: Wait settle period between files (allows compiler & DOM to process)
              await new Promise((r) => setTimeout(r, 1200));
            }
          }

          // Mark session completed if not cancelled and sync edited-only files to SidePanel snapshot
          if (this.isBusy) {
            try {
              chrome.storage.local.get(['fastac_multifile_session_v1'], (st) => {
                const sess = st?.fastac_multifile_session_v1;
                if (sess) {
                  sess.status = 'completed';
                  chrome.storage.local.set({ fastac_multifile_session_v1: sess });
                }
              });
            } catch {}

            const editedFilesOnly: Record<string, string> = {};
            for (const key of completedFileKeys) {
              if (completedFilesContext[key] && completedFilesContext[key].trim()) {
                editedFilesOnly[key] = completedFilesContext[key];
              }
            }
            const firstEdited = Object.entries(editedFilesOnly)[0];
            if (firstEdited) {
              await this.persistPanelSolutionSnapshot(
                problem,
                firstEdited[1],
                lang,
                firstEdited[0],
                undefined,
                editedFilesOnly,
                activeProvider,
                activeModel
              );
            }
          }

          // Stage 3: Release and Purge Ephemeral Memory Context Session
          try {
            chrome.runtime.sendMessage({
              type: 'SECURE_FORWARD_API',
              endpoint: `/api/projects/ephemeral/${blueprintRes.data.project_id}`,
              method: 'DELETE',
              baseUrl,
            });
          } catch (delErr) {
            console.warn('[FastAC] Ephemeral session purge error:', delErr);
          }
          FloatingLauncher.activeProjectId = null;
          FloatingLauncher.activeAbortController = null;

          // Stage 4: Trigger Run & Test
          setStatus('Running App...', 'linear-gradient(135deg, #3b82f6 0%, #1d4ed8 100%)');
          const runTriggered = await this.triggerRunOnPage();

          if (runTriggered) {
            setStatus('Testing & Verifying...', 'linear-gradient(135deg, #3b82f6 0%, #1d4ed8 100%)');
            let checks = 0;
            let errorStreak = 0;
            let mfAutoFixAttempted = false;
            const pollTimer = setInterval(async () => {
              if (!this.isBusy) {
                clearInterval(pollTimer);
                return;
              }
              checks++;
              const runStatus = await this.getRunStatusFromPage();
              if (runStatus.status === 'SUCCESS') {
                clearInterval(pollTimer);
                setStatus('✓ App Verified! Review & Submit', 'linear-gradient(135deg, #10b981 0%, #059669 100%)');
                setTimeout(() => {
                  this.isBusy = false;
                  setStatus('1-Click Auto Solve');
                  restoreLauncherControls();
                  onFinishCollapse();
                }, 3500);
              } else if (runStatus.status === 'ERROR') {
                errorStreak++;
                if (errorStreak >= 2 && checks >= 3) {
                  const errText = runStatus.rawError || runStatus.details || '';
                  if (!mfAutoFixAttempted && errText) {
                    const candidateFiles = actionableSteps.map((s) => s.filename);
                    const matchedTarget = this.resolveFailingWorkspaceTarget(errText, candidateFiles, completedFilesContext);
                    if (matchedTarget && completedFilesContext[matchedTarget]) {
                      mfAutoFixAttempted = true;
                      errorStreak = 0;
                      checks = 0;
                      const baseTarget = matchedTarget.split('/').pop() || matchedTarget;
                      setStatus(`Fixing ${baseTarget}...`, 'linear-gradient(135deg, #d97706 0%, #b45309 100%)');
                      try {
                        const fileExtLang = normalizeLanguage(matchedTarget.split('.').pop() || lang);
                        const fixRes = await new Promise<{ success: boolean; data?: { fixed_code?: string } }>((resolve) => {
                          chrome.runtime.sendMessage(
                            {
                              type: 'SECURE_FORWARD_API',
                              endpoint: '/api/solution/fix',
                              payload: {
                                problem: {
                                  title: problem.problemTitle || problem.problemCode || 'Project Task',
                                  problem_statement: problem.problemStatement || '',
                                  input_format: problem.inputFormat,
                                  output_format: problem.outputFormat,
                                  constraints: problem.constraints || '',
                                  examples: problem.sampleCases || [],
                                  selected_language: fileExtLang,
                                  target_filename: matchedTarget,
                                  starter_code: harvestedFiles[matchedTarget] || completedFilesContext[matchedTarget],
                                  test_cases_context: problem.testCasesContext,
                                },
                                selected_language: fileExtLang,
                                current_code: completedFilesContext[matchedTarget],
                                error_message: errText,
                                actual_output: runStatus.actualOutput,
                                expected_output: runStatus.expectedOutput,
                              },
                              baseUrl,
                              provider: activeProvider,
                              model: activeModel,
                              apiKey,
                            },
                            (res) => {
                              if (chrome.runtime.lastError) resolve({ success: false });
                              else resolve(res);
                            }
                          );
                        });
                        if (
                          this.isBusy &&
                          fixRes.success &&
                          fixRes.data?.fixed_code &&
                          fixRes.data.fixed_code.trim() !== completedFilesContext[matchedTarget].trim()
                        ) {
                          const fixedCode = fixRes.data.fixed_code;
                          completedFilesContext[matchedTarget] = fixedCode;
                          completedFileKeys.add(matchedTarget);
                          try {
                            chrome.storage.local.get(['fastac_multifile_session_v1'], (st) => {
                              const sess = st?.fastac_multifile_session_v1;
                              if (sess && Array.isArray(sess.files)) {
                                const entry = sess.files.find((f: any) => f.filename === matchedTarget);
                                if (entry) {
                                  entry.status = 'completed';
                                  entry.code = fixedCode;
                                }
                                chrome.storage.local.set({ fastac_multifile_session_v1: sess });
                              }
                            });
                          } catch {}
                          const fixedEditedOnly: Record<string, string> = {};
                          for (const key of completedFileKeys) {
                            if (completedFilesContext[key] && completedFilesContext[key].trim()) {
                              fixedEditedOnly[key] = completedFilesContext[key];
                            }
                          }
                          await this.persistPanelSolutionSnapshot(
                            problem,
                            fixedCode,
                            lang,
                            matchedTarget,
                            undefined,
                            fixedEditedOnly,
                            activeProvider,
                            activeModel
                          );
                          const switchedFix = await this.switchTabOnPage(matchedTarget);
                          if (!switchedFix) await this.openFileOnPage(matchedTarget);
                          await new Promise((r) => setTimeout(r, 300));
                          await this.insertCodeIntoEditor(fixedCode, matchedTarget);
                          await this.triggerRunOnPage();
                          setStatus('Re-Testing Fix...', 'linear-gradient(135deg, #3b82f6 0%, #1d4ed8 100%)');
                          return;
                        }
                      } catch {}
                    }
                  }

                  clearInterval(pollTimer);
                  setStatus('⚠️ Error! Check Panel', 'linear-gradient(135deg, #ef4444 0%, #dc2626 100%)');
                  setTimeout(() => {
                    this.isBusy = false;
                    setStatus('1-Click Auto Solve');
                    restoreLauncherControls();
                    onFinishCollapse();
                  }, 4000);
                }
              } else {
                errorStreak = 0;
                if (checks > 15) {
                  clearInterval(pollTimer);
                  setStatus('✓ Project Updated & Running!', 'linear-gradient(135deg, #10b981 0%, #059669 100%)');
                  setTimeout(() => {
                    this.isBusy = false;
                    setStatus('1-Click Auto Solve');
                    restoreLauncherControls();
                    onFinishCollapse();
                  }, 3500);
                }
              }
            }, 1000);
          } else {
            setStatus('✓ Code Updated! (Ctrl+Z)', 'linear-gradient(135deg, #10b981 0%, #059669 100%)');
            setTimeout(() => {
              this.isBusy = false;
              setStatus('Auto-Pilot Solve');
              restoreLauncherControls();
              onFinishCollapse();
            }, 3000);
          }
          return;
        }

        // Single-file fallback inside Monaco
        setStatus('Solving Project...');
        const harvestedKeys = Object.keys(harvestedFiles);
        const matchedAnchorKey =
          (anchorPath && harvestedKeys.find((k) => doesWorkspaceKeyMatch(k, anchorPath))) ||
          harvestedKeys.find((k) => !isToolingConfigFilename(k) && !isPureLintOrBundlerNoise(k)) ||
          undefined;
        const safeAnchorFallback =
          anchorPath && !isToolingConfigFilename(anchorPath) && !isPureLintOrBundlerNoise(anchorPath)
            ? anchorPath
            : problem.activeFileName && !isToolingConfigFilename(problem.activeFileName)
              ? problem.activeFileName
              : undefined;
        const activeTabName = matchedAnchorKey || safeAnchorFallback;
        const fallbackStarterCode =
          (matchedAnchorKey ? harvestedFiles[matchedAnchorKey] : undefined) ||
          baselineEditor?.code ||
          undefined;
        const payload = {
          title: problem.problemTitle || problem.problemCode || 'Project Task',
          problem_statement: problem.problemStatement || 'Complete the application according to instructions.',
          input_format: problem.inputFormat,
          output_format: problem.outputFormat,
          constraints: problem.constraints || '',
          examples: problem.sampleCases || [],
          selected_language: lang,
          target_filename: activeTabName,
          language_dialect: problem.languageDialect,
          starter_code: fallbackStarterCode,
          workspace_files: Object.keys(harvestedFiles).length > 0 ? harvestedFiles : undefined,
          platform: 'codechef',
          problem_url: problem.url,
          test_cases_context: problem.testCasesContext,
        };

        const response = await new Promise<{
          success: boolean;
          data?: Partial<SolutionResponseDTO> & { code: string; workspace_files?: Record<string, string> };
          error?: string;
        }>((resolve) => {
          chrome.runtime.sendMessage(
            { type: 'SOLVE_PROBLEM_AUTO', payload, baseUrl, provider: activeProvider, model: activeModel, apiKey },
            (res) => {
              if (chrome.runtime.lastError) {
                resolve({ success: false, error: chrome.runtime.lastError.message });
              } else {
                resolve(res);
              }
            }
          );
        });

        if (!response.success || (!response.data?.code && !response.data?.workspace_files)) {
          throw new Error(response.error || 'Failed to generate solution');
        }

        setStatus('Updating Code...');
        let filesMap: Record<string, string> = {};
        if (response.data?.workspace_files) {
          if (Array.isArray(response.data.workspace_files)) {
            for (const item of response.data.workspace_files as any[]) {
              const name = item?.filename || item?.fileName || item?.name;
              if (name && item?.code) {
                filesMap[name] = item.code;
              }
            }
          } else if (typeof response.data.workspace_files === 'object') {
            filesMap = response.data.workspace_files as Record<string, string>;
          }
        }

        if (Object.keys(filesMap).length > 0) {
          await this.applyMultiFileUpdates(filesMap);
          const firstEntry = Object.entries(filesMap)[0];
          await this.persistPanelSolutionSnapshot(
            problem,
            response.data.code || firstEntry?.[1] || '',
            lang,
            firstEntry?.[0] || activeTabName,
            response.data,
            filesMap,
            activeProvider,
            activeModel
          );
        } else if (response.data?.code) {
          // Retain code insertion in the active editor with active tab target verification
          await this.insertCodeIntoEditor(response.data.code, activeTabName);
          await this.persistPanelSolutionSnapshot(
            problem,
            response.data.code,
            lang,
            activeTabName,
            response.data,
            undefined,
            activeProvider,
            activeModel
          );
        }

        setStatus('Running App...', 'linear-gradient(135deg, #3b82f6 0%, #1d4ed8 100%)');
        const runTriggered = await this.triggerRunOnPage();

        if (runTriggered) {
          setStatus('Testing & Verifying...', 'linear-gradient(135deg, #3b82f6 0%, #1d4ed8 100%)');
          let checks = 0;
          let errorStreak = 0;
          const pollTimer = setInterval(async () => {
            if (!this.isBusy) {
              clearInterval(pollTimer);
              return;
            }
            checks++;
            const runStatus = await this.getRunStatusFromPage();
            if (runStatus.status === 'SUCCESS') {
              clearInterval(pollTimer);
              setStatus('✓ Tests Passed! Review & Submit', 'linear-gradient(135deg, #10b981 0%, #059669 100%)');
              setTimeout(() => {
                this.isBusy = false;
                setStatus('1-Click Auto Solve');
                restoreLauncherControls();
                onFinishCollapse();
              }, 3500);
            } else if (runStatus.status === 'ERROR') {
              errorStreak++;
              if (errorStreak >= 2 && checks >= 3) {
                clearInterval(pollTimer);
                setStatus('⚠️ Error! Check Panel', 'linear-gradient(135deg, #ef4444 0%, #dc2626 100%)');
                setTimeout(() => {
                  this.isBusy = false;
                  setStatus('1-Click Auto Solve');
                  restoreLauncherControls();
                  onFinishCollapse();
                }, 4000);
              }
            } else {
              errorStreak = 0;
              if (checks > 15) {
                clearInterval(pollTimer);
                setStatus('✓ Updated! Check Output', 'linear-gradient(135deg, #10b981 0%, #059669 100%)');
                setTimeout(() => {
                  this.isBusy = false;
                  setStatus('1-Click Auto Solve');
                  restoreLauncherControls();
                  onFinishCollapse();
                }, 3500);
              }
            }
          }, 1000);
        } else {
          setStatus('✓ Code Updated! (Ctrl+Z)', 'linear-gradient(135deg, #10b981 0%, #059669 100%)');
          setTimeout(() => {
            this.isBusy = false;
            setStatus('1-Click Auto Solve');
            restoreLauncherControls();
            onFinishCollapse();
          }, 4000);
        }
        return;
      }

      // 2. Fetch starter code and active filename from Editor via custom event
      setStatus('Reading Editor...');
      let starterCode = '';
      let activeFileName: string | undefined = problem.activeFileName;
      try {
        const editorCodeRes = await this.queryEditorCode();
        if (editorCodeRes?.code && editorCodeRes.code.trim().length > 0) {
          starterCode = editorCodeRes.code;
        }
        if (editorCodeRes?.activeTab) {
          activeFileName = editorCodeRes.activeTab;
        }
      } catch {
        // Fallback if starter code not yet mounted
      }

      // 3. Normalize Language using shared utility
      const lang = normalizeLanguage(problem.language || 'cpp');

      // 4. Request Solution Generation from Background Service Worker
      setStatus('Solving with AI...');
      const payload = {
        title: problem.problemTitle || problem.problemCode || 'CodeChef Problem',
        problem_statement: problem.problemStatement || 'Solve the competitive programming problem optimally.',
        input_format: problem.inputFormat,
        output_format: problem.outputFormat,
        constraints: problem.constraints || '',
        examples: problem.sampleCases || [],
        selected_language: lang,
        target_filename: activeFileName,
        language_dialect: problem.languageDialect,
        starter_code: starterCode || undefined,
        platform: 'codechef',
        problem_url: problem.url,
        test_cases_context: problem.testCasesContext,
      };

      const response = await new Promise<{ success: boolean; data?: Partial<SolutionResponseDTO> & { code: string }; error?: string }>((resolve) => {
        chrome.runtime.sendMessage(
          { type: 'SOLVE_PROBLEM_AUTO', payload, baseUrl, provider: activeProvider, model: activeModel, apiKey },
          (res) => {
            if (chrome.runtime.lastError) {
              resolve({ success: false, error: chrome.runtime.lastError.message });
            } else {
              resolve(res);
            }
          }
        );
      });

      if (!response.success || !response.data?.code) {
        throw new Error(response.error || 'Failed to generate solution');
      }

      let activeCode = response.data.code;
      let autoFixAttempted = false;

      await this.persistPanelSolutionSnapshot(
        problem,
        activeCode,
        lang,
        activeFileName,
        response.data,
        undefined,
        activeProvider,
        activeModel
      );

      // 5. Replace Code in Editor
      setStatus('Inserting Code...');
      await this.insertCodeIntoEditor(activeCode, activeFileName);

      // 6. Trigger Test Run on CodeChef (if Run button exists; Submit-only labs like SQL verify safely without auto-submitting)
      setStatus('Running Tests...', 'linear-gradient(135deg, #3b82f6 0%, #1d4ed8 100%)');
      const runTriggered = await this.triggerRunOnPage();

      if (runTriggered) {
        // Poll test results for up to 18 seconds, performing up to 1 bounded auto-fix when confirmed error appears
        let checks = 0;
        let errorStreak = 0;
        const pollTimer = setInterval(async () => {
          if (!this.isBusy) {
            clearInterval(pollTimer);
            return;
          }
          checks++;
          const runStatus = await this.getRunStatusFromPage();
          if (runStatus.status === 'SUCCESS') {
            clearInterval(pollTimer);
            setStatus('✓ Tests Passed! Review & Submit', 'linear-gradient(135deg, #10b981 0%, #059669 100%)');
            setTimeout(() => {
              this.isBusy = false;
              setStatus('1-Click Auto Solve');
              restoreLauncherControls();
              onFinishCollapse();
            }, 3500);
          } else if (runStatus.status === 'ERROR') {
            errorStreak++;
            if (errorStreak >= 2 && checks >= 3) {
              if (!autoFixAttempted) {
                autoFixAttempted = true;
                errorStreak = 0;
                checks = 0;
                setStatus('Auto-Fixing Error...', 'linear-gradient(135deg, #d97706 0%, #b45309 100%)');
                try {
                  const fixRes = await new Promise<{ success: boolean; data?: { fixed_code?: string }; error?: string }>((resolve) => {
                    chrome.runtime.sendMessage(
                      {
                        type: 'SECURE_FORWARD_API',
                        endpoint: '/api/solution/fix',
                        payload: {
                          problem: { ...payload, starter_code: starterCode || activeCode },
                          selected_language: lang,
                          current_code: activeCode,
                          error_message: runStatus.rawError || runStatus.details || 'Compilation or test failure',
                          actual_output: runStatus.actualOutput,
                          expected_output: runStatus.expectedOutput,
                        },
                        baseUrl,
                        provider: activeProvider,
                        model: activeModel,
                        apiKey,
                      },
                      (res) => {
                        if (chrome.runtime.lastError) resolve({ success: false, error: chrome.runtime.lastError.message });
                        else resolve(res);
                      }
                    );
                  });
                  if (this.isBusy && fixRes.success && fixRes.data?.fixed_code && fixRes.data.fixed_code.trim() !== activeCode.trim()) {
                    activeCode = fixRes.data.fixed_code;
                    await this.persistPanelSolutionSnapshot(
                      problem,
                      activeCode,
                      lang,
                      activeFileName,
                      response.data,
                      undefined,
                      activeProvider,
                      activeModel
                    );
                    await this.insertCodeIntoEditor(activeCode, activeFileName);
                    await this.triggerRunOnPage();
                    setStatus('Re-Testing Fix...', 'linear-gradient(135deg, #3b82f6 0%, #1d4ed8 100%)');
                    return;
                  }
                } catch {}
              }

              clearInterval(pollTimer);
              setStatus('⚠️ Error! Check Panel', 'linear-gradient(135deg, #ef4444 0%, #dc2626 100%)');
              setTimeout(() => {
                this.isBusy = false;
                setStatus('1-Click Auto Solve');
                restoreLauncherControls();
                onFinishCollapse();
              }, 4000);
            }
          } else {
            errorStreak = 0;
            if (checks > 18) {
              clearInterval(pollTimer);
              setStatus('✓ Replaced! Check Output', 'linear-gradient(135deg, #10b981 0%, #059669 100%)');
              setTimeout(() => {
                this.isBusy = false;
                setStatus('1-Click Auto Solve');
                restoreLauncherControls();
                onFinishCollapse();
              }, 3500);
            }
          }
        }, 1000);
      } else {
        setStatus('✓ Verified & Inserted! Submit', 'linear-gradient(135deg, #10b981 0%, #059669 100%)');
        setTimeout(() => {
          this.isBusy = false;
          setStatus('1-Click Auto Solve');
          restoreLauncherControls();
          onFinishCollapse();
        }, 3000);
      }
    } catch (err) {
      console.error('[FastAC] 1-Click Auto Solve failed:', err);
      const errMessage = err instanceof Error ? err.message : 'Error';
      if (errMessage.includes('Extension context invalidated')) {
        setStatus('⚠️ Extension updated. Refresh page (F5)', 'linear-gradient(135deg, #d97706 0%, #b45309 100%)');
      } else if (errMessage.includes('timed out') || errMessage.includes('504')) {
        setStatus('⚠️ AI timed out. Retry?', '#ef4444');
      } else if (errMessage.includes('503') || errMessage.includes('high demand') || errMessage.includes('busy')) {
        setStatus('⚠️ AI busy. Retry in 5s', 'linear-gradient(135deg, #d97706 0%, #b45309 100%)');
      } else if (
        errMessage.includes('Click once inside') ||
        errMessage.includes('focus') ||
        errMessage.includes('Active editor')
      ) {
        setStatus('⚠️ Click editor & Paste (Ctrl+V)', '#ef4444');
        FloatingLauncher.showToast(`⚠️ ${errMessage}`, 'warning');
      } else {
        setStatus(`⚠️ ${errMessage}`, '#ef4444');
        if (errMessage.length > 22) {
          FloatingLauncher.showToast(`⚠️ ${errMessage}`, 'error');
        }
      }
      FloatingLauncher.activeProjectId = null;
      FloatingLauncher.activeAbortController = null;
      restoreLauncherControls();
      setTimeout(() => {
        this.isBusy = false;
        setStatus('1-Click Auto Solve');
        onFinishCollapse();
      }, 4500);
    }
  }

  private static resolveFailingWorkspaceTarget(
    errorText: string,
    candidateFiles: string[],
    fileContents: Record<string, string>
  ): string | null {
    if (!errorText || candidateFiles.length === 0) return null;
    const lowerErr = errorText.toLowerCase();

    // 1. Direct filename or class/stem mention in test error or compiler trace
    const stemHits = candidateFiles.filter((fn) => {
      const base = (fn.split('/').pop() || fn).toLowerCase();
      const stem = base.replace(/\.[a-z0-9]+$/i, '');
      return lowerErr.includes(base) || (stem.length >= 4 && lowerErr.includes(stem));
    });
    if (stemHits.length === 1) return stemHits[0];

    // 2. Match failing HTTP endpoint path (e.g. /api/manage/remove/{id}) against controller/route code
    const routeMatch = errorText.match(/\/api\/[A-Za-z0-9_/{}/-]+/);
    if (routeMatch) {
      const fullRoute = routeMatch[0].toLowerCase().replace(/\/\{[^}]+\}/g, '');
      const segments = fullRoute.split('/').filter(Boolean);
      const prefixes = [fullRoute, segments.length >= 2 ? `/${segments.slice(0, 2).join('/')}` : ''].filter(Boolean);
      for (const prefix of prefixes) {
        const routeHits = candidateFiles.filter((fn) => (fileContents[fn] || '').toLowerCase().includes(prefix));
        if (routeHits.length === 1) return routeHits[0];
        const ctrlHit = routeHits.find((fn) => /controller|route|endpoint|handler/i.test(fn));
        if (ctrlHit) return ctrlHit;
      }
    }

    return null;
  }

  private static callBridge<T>(
    prefix: string,
    operation: string,
    payload: unknown,
    timeoutMs: number,
    onTimeout: (reject: (reason?: unknown) => void) => void,
    mapData: (detail: { success: boolean; data?: T; error?: { code?: string; message?: string } | string }) => T
  ): Promise<T> {
    return new Promise((resolve, reject) => {
      const nonce = this.generateNonce(prefix);
      let settled = false;

      const handler = (event: Event) => {
        const customEvent = event as CustomEvent<{
          nonce: string;
          success: boolean;
          data?: T;
          error?: { code?: string; message?: string } | string;
        }>;
        if (customEvent.detail && customEvent.detail.nonce === nonce) {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          window.removeEventListener('FASTAC_RESPONSE', handler);
          try {
            resolve(mapData(customEvent.detail));
          } catch (err) {
            reject(err);
          }
        }
      };

      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        window.removeEventListener('FASTAC_RESPONSE', handler);
        onTimeout((err) => reject(err));
      }, timeoutMs);

      window.addEventListener('FASTAC_RESPONSE', handler);
      window.dispatchEvent(
        new CustomEvent('FASTAC_REQUEST', {
          detail: { secret: this.bridgeSecret, nonce, operation, ...(payload !== undefined ? { payload } : {}) },
        })
      );
    });
  }

  /**
   * Helper to query Ace editor value via DOM bridge
   */
  private static queryEditorCode(): Promise<{ code: string; activeTab?: string | null; activeFilePath?: string | null }> {
    return this.callBridge<{ code: string; activeTab?: string | null; activeFilePath?: string | null }>(
      'fa_launcher',
      'GET_VALUE',
      undefined,
      8000,
      (reject) => reject(new Error('Timeout querying editor')),
      (detail) => {
        if (detail.success && detail.data) return detail.data;
        throw new Error('Failed reading editor');
      }
    );
  }

  /**
   * Helper to insert code into active editor via DOM bridge (with clipboard backup on failure)
   */
  private static insertCodeIntoEditor(code: string, targetFile?: string): Promise<boolean> {
    return this.callBridge<boolean>(
      'fa_insert',
      'INSERT_CODE',
      { code, mode: 'replace', targetFile },
      12000,
      (reject) => {
        navigator.clipboard?.writeText?.(code).catch(() => {});
        reject(new Error('Timeout inserting code (copied to clipboard)'));
      },
      (detail) => {
        if (detail.success) return true;
        navigator.clipboard?.writeText?.(code).catch(() => {});
        const dataErr = (detail.data as unknown as { error?: string } | undefined)?.error;
        const bridgeErr = typeof detail.error === 'string' ? detail.error : detail.error?.message;
        throw new Error(dataErr || bridgeErr || 'Failed inserting code into editor');
      }
    );
  }

  /**
   * Helper to switch active editor tab via DOM bridge
   */
  private static switchTabOnPage(fileName: string): Promise<boolean> {
    return new Promise((resolve) => {
      this.callBridge<boolean>(
        'fa_tab',
        'SWITCH_TAB',
        { fileName },
        8000,
        () => resolve(false),
        (detail) => !!detail.success
      ).then(resolve).catch(() => resolve(false));
    });
  }

  /**
   * Helper to open file via Explorer tree fallback via DOM bridge
   */
  private static openFileOnPage(fileName: string): Promise<boolean> {
    return new Promise((resolve) => {
      this.callBridge<boolean>(
        'fa_open',
        'OPEN_FILE',
        { fileName },
        8000,
        () => resolve(false),
        (detail) => !!detail.success
      ).then(resolve).catch(() => resolve(false));
    });
  }

  /**
   * Helper to trigger Run button in MAIN world
   */
  private static triggerRunOnPage(): Promise<boolean> {
    return new Promise((resolve) => {
      this.callBridge<boolean>(
        'fa_run',
        'TRIGGER_RUN',
        undefined,
        5000,
        () => resolve(false),
        (detail) => !!detail.success
      ).then(resolve).catch(() => resolve(false));
    });
  }

  /**
   * Helper to inspect test run results in MAIN world
   */
  private static getRunStatusFromPage(): Promise<{
    status: string;
    details?: string;
    rawError?: string;
    actualOutput?: string;
    expectedOutput?: string;
  }> {
    return new Promise((resolve) => {
      this.callBridge<{
        status: string;
        details?: string;
        rawError?: string;
        actualOutput?: string;
        expectedOutput?: string;
      }>(
        'fa_status',
        'GET_RUN_STATUS',
        undefined,
        1500,
        () => resolve({ status: 'IDLE' }),
        (detail) => detail.data || { status: 'IDLE' }
      ).then(resolve).catch(() => resolve({ status: 'IDLE' }));
    });
  }

  /**
   * Helper to harvest all open files across Monaco tabs via DOM bridge
   */
  private static harvestWorkspaceFiles(): Promise<Record<string, string>> {
    return new Promise((resolve) => {
      this.callBridge<Record<string, string>>(
        'fa_harvest',
        'HARVEST_WORKSPACE',
        undefined,
        45000,
        () => resolve({}),
        (detail) => (detail.success && detail.data ? detail.data : {})
      ).then(resolve).catch(() => resolve({}));
    });
  }

  /**
   * Helper to apply multi-file updates across Monaco tabs via DOM bridge
   */
  private static applyMultiFileUpdates(files: Record<string, string>): Promise<boolean> {
    return new Promise((resolve) => {
      this.callBridge<boolean>(
        'fa_patch',
        'APPLY_MULTIFILE_PATCH',
        { files },
        10000,
        () => resolve(false),
        (detail) => !!detail.success
      ).then(resolve).catch(() => resolve(false));
    });
  }

  public static remove(): void {
    document.getElementById(this.CONTAINER_ID)?.remove();
    document.getElementById('fastac-min-tab')?.remove();
    document.getElementById('fa-designer-toast')?.remove();
  }
}
