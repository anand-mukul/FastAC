"use client";

import Script from "next/script";
import { useEffect, useRef, useState } from "react";
import { authApi } from "@/lib/api";
import styles from "./auth-screen.module.css";

type GoogleConfig = { client_id: string; nonce: string };
type Identity = {
  initialize(
    options: GoogleConfig & {
      callback: (response: { credential: string }) => void;
      auto_select: boolean;
    },
  ): void;
  renderButton(
    host: HTMLElement,
    options: Record<string, string | number>,
  ): void;
};
function identity() {
  return (window as Window & { google?: { accounts?: { id?: Identity } } })
    .google?.accounts?.id;
}

export function GoogleSignIn({
  disabled,
  onCredential,
}: {
  disabled: boolean;
  onCredential: (credential: string) => void;
}) {
  const [config, setConfig] = useState<GoogleConfig | null>();
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const receive = useRef(onCredential);
  useEffect(() => {
    receive.current = onCredential;
  }, [onCredential]);

  useEffect(() => {
    let active = true;
    authApi
      .googleConfig()
      .then(({ client_id, nonce }) => {
        if (active) setConfig(client_id && nonce ? { client_id, nonce } : null);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const node = host.current;
    if (!loaded || !node || !config) return;
    const api = identity();
    let active = true;
    let width = 0;
    function draw() {
      if (!node || !active) return;
      try {
        if (!api) throw new Error();
        const next = Math.min(400, Math.floor(node.clientWidth));
        if (!next || next === width) return;
        width = next;
        node.replaceChildren();
        api.renderButton(node, {
          theme: "outline",
          size: "large",
          text: "continue_with",
          shape: "rectangular",
          width,
        });
      } catch {
        setFailed(true);
      }
    }
    const observer = new ResizeObserver(draw);
    try {
      if (!api) throw new Error();
      api.initialize({
        ...config,
        auto_select: false,
        callback: ({ credential }) => {
          if (active && credential) receive.current(credential);
        },
      });
      observer.observe(node);
    } catch {
      queueMicrotask(() => {
        if (active) setFailed(true);
      });
    }
    return () => {
      active = false;
      observer.disconnect();
      node.replaceChildren();
    };
  }, [loaded, config]);

  if (failed)
    return (
      <p className={styles.hint}>
        Google sign-in couldn’t load. Try reloading or use email below.
      </p>
    );
  if (config === null) return null;
  return (
    <div className={styles.google}>
      {config && (
        <Script
          src="https://accounts.google.com/gsi/client"
          strategy="afterInteractive"
          referrerPolicy="strict-origin-when-cross-origin"
          onReady={() => setLoaded(true)}
          onError={() => setFailed(true)}
        />
      )}
      <div className={styles.googleHost} ref={host} inert={disabled} />
      <span>or use email</span>
    </div>
  );
}
