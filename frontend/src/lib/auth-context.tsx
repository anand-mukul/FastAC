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
import { useRouter } from "next/navigation";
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
  const router = useRouter();
  const [user, setUser] = useState<UserProfile | null>(null);
  const [isLoading, setLoading] = useState(true);
  const [verificationRequired, setRequired] = useState(false);
  const generation = useRef(0);
  const expectingSync = useRef(false);
  const pendingConnection = useRef<number | null>(null);
  const started = useRef(false);
  const sessionChannel = useRef<BroadcastChannel | null>(null);

  const apply = useCallback((profile: UserProfile | null, pending = false) => {
    generation.current++;
    pendingConnection.current = null;
    clearSessionRequests();
    expectingSync.current = false;
    setUser(profile?.email_verified === true ? profile : null);
    setRequired(pending || profile?.email_verified === false);
    setLoading(false);
  }, []);

  const clearSession = useCallback(() => {
    apply(null);
    notifyExtension("FASTAC_WEB_LOGOUT_SYNC");
    sessionChannel.current?.postMessage("logout");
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
        event.origin !== location.origin ||
        event.source !== window
      )
        return;
      if (
        event.data?.type === "FASTAC_WEB_AUTH_SYNC_RESULT" &&
        pendingConnection.current === generation.current
      ) {
        pendingConnection.current = null;
        if (event.data.success !== true) {
          toast.info(
            event.data.reason === "APPROVE"
              ? "Check your email to approve this browser, then connect the extension."
              : "Signed in here. The extension still needs to connect.",
            {
              duration: 9000,
              action: {
                label: "Connect",
                onClick: () => router.push("/login?connect=extension"),
              },
            },
          );
        }
        return;
      }
      if (!expectingSync.current) return;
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
    sessionChannel.current = channel;
    if (channel)
      channel.onmessage = (e) => {
        if (e.data === "logout") apply(null);
        if (e.data === "login") void refreshUser();

      };
    function resume(event: PageTransitionEvent) {
      if (event.persisted) {
        setLoading(true);
        void refreshUser();
      }
    }
    window.addEventListener("pageshow", resume);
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
      window.removeEventListener("pageshow", resume);
      sessionChannel.current = null;
      channel?.close();
      window.removeEventListener("fastac-session-ended", ended);
      window.removeEventListener("message", sync);
    };
  }, [apply, refreshUser, router]);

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
    // Send from the listening channel so only other tabs revalidate.
    sessionChannel.current?.postMessage("login");
    if (new URLSearchParams(location.search).get("connect") === "extension")
      return;
    if (document.documentElement.dataset.fastacExtension === "ready") {
      const version = generation.current;
      void authApi
        .createHandoffCode()
        .then(({ handoff_code }) => {
          if (generation.current === version) {
            pendingConnection.current = version;
            notifyExtension("FASTAC_WEB_AUTH_SYNC", handoff_code);
          }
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
