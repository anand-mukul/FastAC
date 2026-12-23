import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import {
  UserProfile,
  SubscriptionSummary,
  UserDevice,
  UserSession,
  SubscriptionPlan,
} from '../types/auth';
import { AuthService } from '../services/auth-service';
import { ReliabilityEngine } from '../services/reliability-engine';
import { StorageService } from '../services/storage';

export interface AuthContextType {
  user: UserProfile | null;
  subscription: SubscriptionSummary | null;
  devices: UserDevice[];
  sessions: UserSession[];
  plans: SubscriptionPlan[];
  isLoading: boolean;
  error: string | null;
  login: (email: string, pwd: string, replaceOldest?: boolean) => Promise<void>;
  loginWithToken: (token: string, replaceOldest?: boolean) => Promise<void>;
  register: (email: string, pwd: string, name?: string) => Promise<void>;
  logout: () => Promise<void>;
  logoutAll: () => Promise<void>;
  refreshAuth: () => Promise<void>;
  refreshSubscription: () => Promise<void>;
  refreshDevices: () => Promise<void>;
  refreshSessions: () => Promise<void>;
  clearError: () => void;
}

const CANONICAL_FALLBACK_PLANS: SubscriptionPlan[] = [
  {
    id: 'FREE',
    name: 'Free Tier',
    description: 'Standard tier • 3 reliable requests/day on 1 device · copy-paste',
    price: 0,
    currency: 'INR',
    billing_interval: 'lifetime',
    device_limit: 1,
    concurrent_session_limit: 1,
    ai_usage_limit: 3,
    feature_entitlements: ['analyze', 'explain', 'generate'],
    active: true,
  },
  {
    id: 'PLAN_CORE_PASS',
    name: 'Core Pass',
    description: 'Daily Pass • High reasoning tier, 25 requests per 24-hour pass on 1 device',
    price: 2100, // ₹21
    currency: 'INR',
    billing_interval: 'day',
    device_limit: 1,
    concurrent_session_limit: 1,
    ai_usage_limit: 25,
    feature_entitlements: ['analyze', 'explain', 'generate', 'optimize', 'fix', 'one_click_insert'],
    active: true,
  },
  {
    id: 'PLAN_AUTOPILOT_PASS',
    name: 'AutoPilot Pass',
    description: 'Weekly Pass • Max reasoning tier, 200 requests per 7-day pass, multi-file edits',
    price: 6100, // ₹61
    currency: 'INR',
    billing_interval: 'week',
    device_limit: 3,
    concurrent_session_limit: 2,
    ai_usage_limit: 200,
    feature_entitlements: [
      'analyze',
      'explain',
      'generate',
      'optimize',
      'fix',
      'autopilot',
      'one_click_insert',
      'project_intelligence',
    ],
    active: true,
  },
];

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [subscription, setSubscription] = useState<SubscriptionSummary | null>(null);
  const [devices, setDevices] = useState<UserDevice[]>([]);
  const [sessions, setSessions] = useState<UserSession[]>([]);
  const [plans, setPlans] = useState<SubscriptionPlan[]>(CANONICAL_FALLBACK_PLANS);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const revision = useRef(0);
  const userRef = useRef<UserProfile | null>(null);

  const clearError = () => setError(null);

  const refreshSubscription = useCallback(async () => {
    try {
      const request = revision.current;
      const sub = await AuthService.getSubscription();
      if (request !== revision.current) return;
      setSubscription(sub);
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        chrome.storage.local.set({ fastac_subscription_v1: sub });
      }
      if (userRef.current) {
        await StorageService.reconcileAiMode(userRef.current, sub);
      }
    } catch {
      // Ignored if unauthenticated or offline
    }
  }, []);

  const refreshDevices = useCallback(async () => {
    try {
      const request = revision.current;
      const devList = await AuthService.getDevices();
      if (request !== revision.current) return;
      setDevices(devList);
    } catch {
      // Ignored
    }
  }, []);

  const refreshSessions = useCallback(async () => {
    try {
      const request = revision.current;
      const sessList = await AuthService.getSessions();
      if (request !== revision.current) return;
      setSessions(sessList);
    } catch {
      // Ignored
    }
  }, []);

  const resetProfile = useCallback(() => {
    userRef.current = null;
    setUser(null);
    setSubscription(null);
    setDevices([]);
    setSessions([]);
  }, []);

  const refreshAuth = useCallback(async () => {
    const request = ++revision.current;
    try {
      const accessToken = await AuthService.getAccessToken();
      if (request !== revision.current) return;
      if (!accessToken) {
        resetProfile();
        return;
      }
      const profile = await AuthService.getProfile();
      if (request !== revision.current) return;
      if (profile.email_verified !== true) {
        await AuthService.clearTokens();
        resetProfile();
        return;
      }
      userRef.current = profile;
      setUser(profile);
      ReliabilityEngine.updateSystemStatus(true, ReliabilityEngine.getMetrics().activeProvider);
      if (typeof chrome !== 'undefined' && chrome.storage?.local) {
        chrome.storage.local.set({ fastac_user_v1: profile });
      }
      if ((profile.role || '').toUpperCase() === 'ADMIN') {
        await StorageService.reconcileAiMode(profile, null);
      }
      await Promise.all([refreshSubscription(), refreshDevices(), refreshSessions()]);
    } catch {
      if (request === revision.current) resetProfile();
    } finally {
      if (request === revision.current) setIsLoading(false);
    }
  }, [refreshSubscription, refreshDevices, refreshSessions, resetProfile]);

  useEffect(() => {
    let active = true;
    void refreshAuth();
    AuthService.getPlans()
      .then((p) => {
        if (active && Array.isArray(p) && p.length > 0) {
          setPlans(p);
        }
      })
      .catch(() => {});

    // Always honor removals, even if a different context just signed in.
    const handleStorageChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area !== 'local' || !changes.fastac_auth_tokens_v1) return;
      const next = changes.fastac_auth_tokens_v1.newValue?.access_token;
      if (next && next === AuthService.getCachedAccessToken()) return;
      AuthService.forgetCachedTokens();
      resetProfile();
      if (next) setIsLoading(true);
      void refreshAuth();
    };
    const refreshOnFocus = () => {
      if (AuthService.getCachedAccessToken()) void refreshAuth();
    };
    const timer = window.setInterval(() => {
      if (!document.hidden && userRef.current) void refreshSubscription();
    }, 30000);
    window.addEventListener('focus', refreshOnFocus);
    if (typeof chrome !== 'undefined') chrome.storage?.onChanged?.addListener(handleStorageChange);
    return () => {
      active = false;
      window.clearInterval(timer);
      revision.current++;
      window.removeEventListener('focus', refreshOnFocus);
      if (typeof chrome !== 'undefined') chrome.storage?.onChanged?.removeListener(handleStorageChange);
    };
  }, [refreshAuth, refreshSubscription, resetProfile]);

  const startSession = async (authenticate: () => Promise<UserProfile>) => {
    setError(null);
    const request = ++revision.current;
    const profile = await authenticate();
    if (request !== revision.current) return;
    userRef.current = profile;
    setUser(profile);
    if ((profile.role || '').toUpperCase() === 'ADMIN') {
      await StorageService.reconcileAiMode(profile, null);
    }
    await Promise.all([refreshSubscription(), refreshDevices(), refreshSessions()]);
  };

  const login = (email: string, pwd: string, replaceOldest = false) =>
    startSession(async () => (await AuthService.login(email, pwd, replaceOldest)).user);

  const loginWithToken = (token: string, replaceOldest = false) =>
    startSession(() => AuthService.loginWithToken(token, replaceOldest));

  const register = async (email: string, pwd: string, name?: string) => {
    setError(null);
    await AuthService.register(email, pwd, name);
  };

  const logout = async () => {
    revision.current++;
    setIsLoading(true);
    try {
      await AuthService.logout();
    } finally {
      resetProfile();
      setIsLoading(false);
    }
  };

  const logoutAll = async () => {
    revision.current++;
    setIsLoading(true);
    try {
      await AuthService.logoutAll();
    } finally {
      resetProfile();
      setIsLoading(false);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        subscription,
        devices,
        sessions,
        plans,
        isLoading,
        error,
        login,
        loginWithToken,
        register,
        logout,
        logoutAll,
        refreshAuth,
        refreshSubscription,
        refreshDevices,
        refreshSessions,
        clearError,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
