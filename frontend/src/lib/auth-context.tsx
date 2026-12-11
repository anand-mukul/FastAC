"use client";

import React, { createContext, useContext, useEffect, useState, useCallback } from "react";
import { authApi, UserProfile } from "./api";

interface AuthContextType {
    user: UserProfile | null;
    token: string | null;
    isLoading: boolean;
    isAdmin: boolean;
    isSupport: boolean;
    login: (email: string, password: string) => Promise<void>;
    register: (email: string, password: string, displayName: string) => Promise<void>;
    logout: () => Promise<void>;
    resendVerification: (email?: string) => Promise<void>;
    refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
    const [user, setUser] = useState<UserProfile | null>(null);
    const [token, setToken] = useState<string | null>(null);
    const [isLoading, setIsLoading] = useState(true);

    const refreshUser = useCallback(async () => {
        const savedToken = typeof window !== "undefined"
            ? localStorage.getItem("fastac_web_token")
            : null;
        if (!savedToken) {
            setUser(null);
            setToken(null);
            setIsLoading(false);
            return;
        }

        setToken(savedToken);
        try {
            const profile = await authApi.getMe();
            setUser(profile);
        } catch {
            // Attempt silent refresh
            const refreshedToken = await authApi.refreshToken();
            if (refreshedToken) {
                setToken(refreshedToken);
                try {
                    const profile = await authApi.getMe();
                    setUser(profile);
                    return;
                } catch {
                    // fall through
                }
            }
            // Invalid or expired token
            if (typeof window !== "undefined") {
                localStorage.removeItem("fastac_web_token");
                localStorage.removeItem("fastac_refresh_token");
                localStorage.removeItem("fastac_user_role");
            }
            setUser(null);
            setToken(null);
        } finally {
            setIsLoading(false);
        }
    }, []);

    useEffect(() => {
        if (typeof window === "undefined") return;

        const url = new URL(window.location.href);
        const handoffCode = url.searchParams.get("handoff_code");

        // Scrub any handoff codes or legacy token parameters from the URL immediately
        if (handoffCode || url.searchParams.has("session_token") || url.searchParams.has("refresh_token")) {
            url.searchParams.delete("handoff_code");
            url.searchParams.delete("session_token");
            url.searchParams.delete("refresh_token");
            window.history.replaceState({}, document.title, url.pathname + (url.search ? url.search : ""));
        }

        // Handle single-use handoff code BEFORE calling refreshUser() so parallel runs don't race
        if (handoffCode) {
            authApi
                .exchangeHandoffCode(handoffCode)
                .then((res) => {
                    setToken(res.access_token);
                    setUser(res.user);
                    refreshUser();
                })
                .catch((err) => {
                    console.error("[FastAC Auth] Single-use handoff code exchange failed:", err);
                    refreshUser();
                });
        } else {
            void Promise.resolve().then(() => refreshUser());
        }

        // Listen for bi-directional auth sync event with strict origin & payload schema validation
        const handleSyncMessage = (event: MessageEvent) => {
            if (event.origin !== window.location.origin || event.source !== window) {
                return;
            }

            if (
                event.data &&
                typeof event.data === "object" &&
                event.data.type === "FASTAC_EXT_AUTH_SYNC" &&
                event.data.tokens &&
                typeof event.data.tokens.access_token === "string"
            ) {
                const { access_token, refresh_token: rToken, user: extUser } = event.data.tokens;
                const currentToken = localStorage.getItem("fastac_web_token");
                if (currentToken !== access_token) {
                    localStorage.setItem("fastac_web_token", access_token);
                    if (rToken) localStorage.setItem("fastac_refresh_token", rToken);
                    setToken(access_token);
                    if (extUser) setUser(extUser);
                    refreshUser();
                }
            }
        };

        window.addEventListener("message", handleSyncMessage);
        window.postMessage({ type: "FASTAC_REQUEST_AUTH_SYNC" }, window.location.origin);

        return () => {
            window.removeEventListener("message", handleSyncMessage);
        };
    }, [refreshUser]);

    const login = async (email: string, password: string) => {
        const resp = await authApi.login(email, password);
        setToken(resp.access_token);
        setUser(resp.user);

        // Broadcast auth sync to extension with explicit targetOrigin (never wildcard '*')
        if (typeof window !== "undefined") {
            window.postMessage(
                {
                    type: "FASTAC_WEB_AUTH_SYNC",
                    tokens: {
                        access_token: resp.access_token,
                        refresh_token: resp.refresh_token,
                        user: resp.user,
                    },
                },
                window.location.origin
            );
        }
    };

    const register = async (email: string, password: string, displayName: string) => {
        await authApi.register(email, password, displayName);
        await login(email, password);
    };

    const logout = async () => {
        await authApi.logout();
        setUser(null);
        setToken(null);

        // Broadcast logout sync to extension with explicit targetOrigin
        if (typeof window !== "undefined") {
            window.postMessage({ type: "FASTAC_WEB_LOGOUT_SYNC" }, window.location.origin);
        }
    };

    const resendVerification = async (targetEmail?: string) => {
        const emailToSend = targetEmail || user?.email;
        if (!emailToSend) throw new Error("No email available to send verification");
        await authApi.resendVerification(emailToSend);
    };

    const role = user?.role?.toUpperCase() || "";
    const isAdmin = role === "ADMIN";
    const isSupport = isAdmin;

    return (
        <AuthContext.Provider
            value={{
                user,
                token,
                isLoading,
                isAdmin,
                isSupport,
                login,
                register,
                logout,
                resendVerification,
                refreshUser,
            }}
        >
            {children}
        </AuthContext.Provider>
    );
}

export function useAuth() {
    const context = useContext(AuthContext);
    if (!context) {
        throw new Error("useAuth must be used within an AuthProvider");
    }
    return context;
}

