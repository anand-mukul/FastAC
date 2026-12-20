"use client";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  useRef,
  type ReactNode,
} from "react";
import {
  ApiError,
  authApi,
  clearSessionRequests,
  type UserProfile,
} from "./api";
import { toast } from "sonner";

interface AuthContextType {
  user: UserProfile | null;
  token: string | null;
  isLoading: boolean;
  verificationRequired: boolean;
  isAdmin: boolean;
  isSupport: boolean;
  loginWithGoogle: (credential: string) => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  register: (
    email: string,
    password: string,
    displayName: string,
  ) => Promise<void>;
  logout: () => Promise<void>;
  clearSession: () => void;
  resendVerification: (email?: string) => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | null>(null);

function notifyExtension(type: string, code?: string) {
  if (document.documentElement.dataset.fastacExtension === "ready") {
    window.postMessage({ type, handoff_code: code }, location.origin);
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [isLoading, setLoading] = useState(true);
  const [verificationRequired, setRequired] = useState(false);
  const generation = useRef(0);
  const expectingSync = useRef(false);
  const started = useRef(false);

  const apply = useCallback((profile: UserProfile | null, pending = false) => {
    generation.current++;
    clearSessionRequests();
    expectingSync.current = false;
    setUser(profile?.email_verified === true ? profile : null);
    setRequired(pending || profile?.email_verified === false);
    setLoading(false);
  }, []);

  const clearSession = useCallback(() => {
    apply(null);
    notifyExtension("FASTAC_WEB_LOGOUT_SYNC");
    if ("BroadcastChannel" in window) {
      const channel = new BroadcastChannel("fastac-session");
      channel.postMessage("logout");
      channel.close();
    }
  }, [apply]);

  const refreshUser = useCallback(
    async (handoff?: string) => {
      const version = ++generation.current;
      try {
        const profile = handoff
          ? (await authApi.exchangeHandoffCode(handoff)).user
          : await authApi.getMe();
        if (generation.current === version) apply(profile);
      } catch (error) {
        if (generation.current !== version) return;
        if (handoff && error instanceof ApiError && error.status === 401) {
          toast.error("This sign-in link expired. Sign in again.");
        }
        apply(
          null,
          error instanceof ApiError && error.code === "EMAIL_NOT_VERIFIED",
        );
      }
    },
    [apply],
  );

  useEffect(() => {
    function ended(event: Event) {
      const reason = (event as CustomEvent<string>).detail;
      apply(null, reason === "EMAIL_NOT_VERIFIED");
      if (
        reason === "UNAUTHORIZED" &&
        !/^\/(login|register|verify-email|forgot-password|reset-password)/.test(
          location.pathname,
        )
      ) {
        expectingSync.current = true;
        notifyExtension("FASTAC_REQUEST_AUTH_SYNC");
      }
    }
    function sync(event: MessageEvent) {
      if (
        !expectingSync.current ||
        event.origin !== location.origin ||
        event.source !== window
      )
        return;
      if (event.data?.type === "FASTAC_EXTENSION_READY") {
        notifyExtension("FASTAC_REQUEST_AUTH_SYNC");
        return;
      }
      if (
        event.data?.type !== "FASTAC_EXT_AUTH_SYNC" ||
        typeof event.data.handoff_code !== "string" ||
        !event.data.handoff_code.startsWith("fa_ho_")
      )
        return;
      expectingSync.current = false;
      setLoading(true);
      void refreshUser(event.data.handoff_code);
    }
    window.addEventListener("fastac-session-ended", ended);
    window.addEventListener("message", sync);
    const channel =
      "BroadcastChannel" in window
        ? new BroadcastChannel("fastac-session")
        : null;
    if (channel)
      channel.onmessage = (e) => {
        if (e.data === "logout") apply(null);
      };
    if (!started.current) {
      started.current = true;
      const url = new URL(location.href);
      const fragment = new URLSearchParams(url.hash.slice(1));
      const code =
        fragment.get("handoff_code") || url.searchParams.get("handoff_code");
      if (
        code ||
        url.searchParams.has("session_token") ||
        url.searchParams.has("refresh_token")
      ) {
        for (const key of ["handoff_code", "session_token", "refresh_token"])
          url.searchParams.delete(key);
        history.replaceState(null, "", url.pathname + url.search);
      }
      try {
        for (const key of [
          "fastac_web_token",
          "fastac_refresh_token",
          "fastac_user_role",
        ])
          localStorage.removeItem(key);
      } catch {
        // Storage can be disabled independently of the session cookie.
      }
      void refreshUser(code || undefined);
    }
    return () => {
      channel?.close();
      window.removeEventListener("fastac-session-ended", ended);
      window.removeEventListener("message", sync);
    };
  }, [apply, refreshUser]);

  async function login(email: string, password: string) {
    expectingSync.current = false;
    finishLogin(await authApi.login(email, password));
  }

  async function loginWithGoogle(credential: string) {
    expectingSync.current = false;
    finishLogin(await authApi.google(credential));
  }

  function finishLogin(result: { user: UserProfile }) {
    apply(result.user);
    if (!result.user?.email_verified)
      throw new Error("Verify your email before signing in.");
    if (new URLSearchParams(location.search).get("connect") === "extension")
      return;
    if (document.documentElement.dataset.fastacExtension === "ready") {
      const version = generation.current;
      void authApi
        .createHandoffCode()
        .then(({ handoff_code }) => {
          if (generation.current === version)
            notifyExtension("FASTAC_WEB_AUTH_SYNC", handoff_code);
        })
        .catch(() =>
          toast.info("Signed in here. Sign in separately in the extension."),
        );
    }
  }

  async function logout() {
    try {
      await authApi.logout();
    } catch (error) {
      if (!(error instanceof ApiError && [401, 403].includes(error.status))) {
        toast.error(
          "Could not reach the server to end the session. Please retry.",
        );
        throw error;
      }
    }
    clearSession();
  }

  const isAdmin = user?.role === "ADMIN";
  return (
    <AuthContext.Provider
      value={{
        user,
        token: user ? "cookie_session" : null,
        isLoading,
        verificationRequired,
        isAdmin,
        isSupport: isAdmin || user?.role === "SUPPORT_AGENT",
        login,
        loginWithGoogle,
        logout,
        clearSession,
        refreshUser,
        register: async (email, password, name) => {
          await authApi.register(email, password, name);
        },
        resendVerification: async (email = user?.email) => {
          if (!email) throw new Error("Enter your email address.");
          await authApi.resendVerification(email);
        },
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("AuthProvider missing");
  return ctx;
}
