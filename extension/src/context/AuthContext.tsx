import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import {
  UserProfile,
  SubscriptionSummary,
  UserDevice,
  UserSession,
  SubscriptionPlan,
} from '../types/auth';
import { AuthService } from '../services/auth-service';

export interface AuthContextType {
  user: UserProfile | null;
  subscription: SubscriptionSummary | null;
  devices: UserDevice[];
  sessions: UserSession[];
  plans: SubscriptionPlan[];
  isLoading: boolean;
  error: string | null;
  login: (email: string, pwd: string) => Promise<void>;
  loginWithToken: (token: string) => Promise<void>;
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
    description: '5 requests / day • Practice & analysis hints',
    price: 0,
    currency: 'INR',
    billing_interval: 'lifetime',
    device_limit: 1,
    concurrent_session_limit: 1,
    ai_usage_limit: 5,
    feature_entitlements: ['analyze', 'explain', 'generate'],
    active: true,
  },
  {
    id: 'PLAN_CORE_PASS',
    name: 'Core Pass',
    description: 'Daily Pass • Standard AI models, 25 requests/day on 1 device',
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
    description: 'Weekly Pass • Direct insertion, practice assistant & BYOK integration',
    price: 6100, // ₹61
    currency: 'INR',
    billing_interval: 'week',
    device_limit: 3,
    concurrent_session_limit: 2,
    ai_usage_limit: 100,
    feature_entitlements: [
      'analyze',
      'explain',
      'generate',
      'optimize',
      'fix',
      'autopilot',
      'one_click_insert',
      'byok',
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

  const clearError = () => setError(null);

  const refreshSubscription = useCallback(async () => {
    try {
      const sub = await AuthService.getSubscription();
      setSubscription(sub);
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        chrome.storage.local.set({ fastac_subscription_v1: sub });
      }
    } catch {
      // Ignored if unauthenticated or offline
    }
  }, []);

  const refreshDevices = useCallback(async () => {
    try {
      const devList = await AuthService.getDevices();
      setDevices(devList);
    } catch {
      // Ignored
    }
  }, []);

  const refreshSessions = useCallback(async () => {
    try {
      const sessList = await AuthService.getSessions();
      setSessions(sessList);
    } catch {
      // Ignored
    }
  }, []);

  const refreshAuth = useCallback(async () => {
    try {
      const profile = await AuthService.getProfile();
      setUser(profile);
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        chrome.storage.local.set({ fastac_user_v1: profile });
      }
      await Promise.all([refreshSubscription(), refreshDevices(), refreshSessions()]);
    } catch {
      setUser(null);
      setSubscription(null);
      setDevices([]);
      setSessions([]);
    } finally {
      setIsLoading(false);
    }
  }, []); // Empty deps — refreshSubscription/refreshDevices/refreshSessions all have [] deps

  useEffect(() => {
    // Initial silent hydration from local cache
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.get(
        ['fastac_user_v1', 'fastac_subscription_v1'],
        (st) => {
          const cachedUser = st?.fastac_user_v1;
          const cachedSub = st?.fastac_subscription_v1;
          if (cachedUser) setUser(cachedUser);
          if (cachedSub) setSubscription(cachedSub);
        }
      );
    }
    refreshAuth();
    AuthService.getPlans()
      .then((p) => {
        if (Array.isArray(p) && p.length > 0) {
          setPlans(p);
        }
      })
      .catch(() => {});

    // Reactive listener for storage updates (e.g. login sync from web frontend)
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
      const handleStorageChange = (changes: { [key: string]: chrome.storage.StorageChange }, areaName: string) => {
        if (
          areaName === 'local' &&
          (changes.fastac_auth_tokens_v1 ||
            changes.fastac_user_v1)
        ) {
          refreshAuth();
        }
      };
      chrome.storage.onChanged.addListener(handleStorageChange);
      return () => {
        chrome.storage.onChanged.removeListener(handleStorageChange);
      };
    }
  }, []); // Empty deps — refreshAuth is stable ([] deps)

  const login = async (email: string, pwd: string) => {
    setIsLoading(true);
    setError(null);
    try {
      const tokens = await AuthService.login(email, pwd);
      setUser(tokens.user);
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        chrome.storage.local.set({ fastac_user_v1: tokens.user });
      }
      await Promise.all([refreshSubscription(), refreshDevices(), refreshSessions()]);
    } catch (err: any) {
      const msg = err.data?.detail || err.message || 'Login failed';
      setError(msg);
      throw err;
    } finally {
      setIsLoading(false);
    }
  };

  const loginWithToken = async (token: string) => {
    setIsLoading(true);
    setError(null);
    try {
      const profile = await AuthService.loginWithToken(token);
      setUser(profile);
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        chrome.storage.local.set({ fastac_user_v1: profile });
      }
      await Promise.all([refreshSubscription(), refreshDevices(), refreshSessions()]);
    } catch (err: any) {
      const msg = err.data?.detail || err.message || 'Invalid session token';
      setError(msg);
      throw err;
    } finally {
      setIsLoading(false);
    }
  };

  const register = async (email: string, pwd: string, name?: string) => {
    setIsLoading(true);
    setError(null);
    try {
      await AuthService.register(email, pwd, name);
      await login(email, pwd);
    } catch (err: any) {
      const msg = err.data?.detail || err.message || 'Registration failed';
      setError(msg);
      throw err;
    } finally {
      setIsLoading(false);
    }
  };

  const logout = async () => {
    setIsLoading(true);
    try {
      await AuthService.logout();
    } finally {
      setUser(null);
      setSubscription(null);
      setDevices([]);
      setSessions([]);
      setIsLoading(false);
    }
  };

  const logoutAll = async () => {
    setIsLoading(true);
    try {
      await AuthService.logoutAll();
    } finally {
      setUser(null);
      setSubscription(null);
      setDevices([]);
      setSessions([]);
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
