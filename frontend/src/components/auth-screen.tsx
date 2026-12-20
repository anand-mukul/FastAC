"use client";

import { Suspense, useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { CheckCircle2, LoaderCircle, MailCheck } from "lucide-react";
import { BrandMark } from "./brand-mark";
import { useAuth } from "@/lib/auth-context";
import { ApiError, authApi, parseErrorMessage } from "@/lib/api";
import { resolveSafeReturnUrl } from "@/lib/utils";
import { PasswordInput } from "./ui/password-input";
import styles from "./auth-screen.module.css";

const screens = {
  login: ["Sign in", "Sign in"],
  register: ["Create your account", "Create account"],
  "forgot-password": ["Forgot your password?", "Send reset email"],
  "reset-password": ["Choose a new password", "Update password"],
  "verify-email": ["Verify your email", "Verify email"],
};
type Mode = keyof typeof screens;

export function AuthScreen({ mode }: { mode: Mode }) {
  return (
    <div className={styles.shell}>
      <header>
        <Link href="/" className={styles.brand}>
          <span className="grid size-8 place-items-center rounded-lg bg-primary text-primary-foreground">
            <BrandMark className="size-5" />
          </span>
          FastAC
        </Link>
        <Link href="/contact">Get help</Link>
      </header>
      <main>
        <Suspense fallback={<p role="status">Loading…</p>}>
          <Form mode={mode} />
        </Suspense>
      </main>
      <footer>
        <Link href="/privacy">Privacy</Link>
        <Link href="/terms">Terms</Link>
        <Link href="/contact">Contact</Link>
      </footer>
    </div>
  );
}

function Form({ mode }: { mode: Mode }) {
  const { login, register, user, isLoading, clearSession, resendVerification } =
    useAuth();
  const router = useRouter();
  const query = useSearchParams();
  const destination = resolveSafeReturnUrl(
    query.get("returnUrl") || query.get("redirect"),
  );
  const suffix =
    destination === "/dashboard"
      ? ""
      : "?returnUrl=" + encodeURIComponent(destination);
  const [step, setStep] = useState(mode);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [fromLink, setFromLink] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState(
    query.get("error") === "invalid_token"
      ? "That link expired or has already been used. Request another email below."
      : "",
  );
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [retry, setRetry] = useState(0);
  const [done, setDone] = useState(false);
  const [inbox, setInbox] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const verifying = step === "verify-email",
    resetting = step === "reset-password",
    signup = step === "register",
    signingIn = step === "login";
  const [title, action] = screens[step];

  useEffect(() => {
    if (mode !== "verify-email" && mode !== "reset-password") return;
    function takeToken() {
      const url = new URL(location.href);
      const secret =
        new URLSearchParams(url.hash.slice(1)).get("token") ||
        url.searchParams.get("token");
      if (!secret) return;
      url.searchParams.delete("token");
      history.replaceState(null, "", url.pathname + url.search);
      setCode(secret);
      setFromLink(true);
      setError("");
      setDone(false);
    }
    void Promise.resolve().then(takeToken);
    window.addEventListener("hashchange", takeToken);
    return () => window.removeEventListener("hashchange", takeToken);
  }, [mode]);
  useEffect(() => {
    if ((signingIn || signup) && user && !isLoading)
      router.replace(destination);
  }, [user, isLoading, signingIn, signup, router, destination]);
  useEffect(() => {
    if (!cooldown && !retry) return;
    const timer = setTimeout(() => {
      setCooldown((c) => Math.max(0, c - 1));
      setRetry((c) => Math.max(0, c - 1));
    }, 1000);
    return () => clearTimeout(timer);
  }, [cooldown, retry]);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, [step, done, inbox]);

  function startVerification(sent: boolean) {
    setPassword("");
    setCode("");
    setInbox(true);
    setStep("verify-email");
    setCooldown(sent ? 60 : 0);
    if (!sent)
      setMessage(
        "Verify your email before signing in. Use your latest email or request a new one.",
      );
  }
  function failure(err: unknown, resending = false) {
    if (err instanceof ApiError) {
      if (err.code === "EMAIL_NOT_VERIFIED" && signingIn) {
        startVerification(false);
        return;
      }
      if (err.status === 429) {
        const seconds = err.retryAfter || 60;
        if (resending) setCooldown(seconds);
        else setRetry(seconds);
        setError("Too many requests. Please wait before trying again.");
        return;
      }
      if (err.code === "EMAIL_DELIVERY_FAILED") {
        if (signup) startVerification(false);
        setMessage("");
        setError("Email delivery is unavailable. Please try again shortly.");
        return;
      }
      if (
        err.code === "INVALID_VERIFICATION_TOKEN" ||
        err.code === "INVALID_RESET_TOKEN"
      ) {
        setError(
          "That link expired or has already been used. Request a new email.",
        );
        setFromLink(false);
        setCode("");
        return;
      }
    }
    setError(
      err instanceof TypeError
        ? "Could not reach FastAC. Check your connection and try again."
        : parseErrorMessage(err, "Please try again."),
    );
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || retry) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (
        (signup || resetting) &&
        (!/[a-z]/.test(password) ||
          !/[A-Z]/.test(password) ||
          !/[0-9]/.test(password) ||
          password.length < 8)
      )
        throw new Error(
          "Use at least 8 characters with an uppercase letter, a lowercase letter and a number.",
        );
      if (signup) {
        if (!name.trim()) throw new Error("Enter your name.");
        await register(email.trim(), password, name.trim());
        startVerification(true);
      } else if (signingIn) {
        await login(email.trim(), password);
      } else if (verifying || resetting) {
        if (!code.trim()) throw new Error("Paste the code from your email.");
        if (resetting && password !== confirm)
          throw new Error("Passwords must match.");
        const result = resetting
          ? await authApi.resetPassword(code.trim(), password)
          : await authApi.verifyEmail(code.trim());
        if (!result.success)
          throw new Error("Request a new email and try again.");
        if (resetting) clearSession();
        setPassword("");
        setConfirm("");
        setCode("");
        setDone(true);
      } else {
        await authApi.forgotPassword(email.trim());
        setStep("reset-password");
        setMessage(
          "If your email matches an account, check your inbox for a reset link or code.",
        );
      }
    } catch (err) {
      failure(err);
    } finally {
      setBusy(false);
    }
  }
  async function resend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || cooldown) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await resendVerification(email.trim());
      setCooldown(60);
      setInbox(true);
      setCode("");
      setFromLink(false);
      setMessage(
        "If verification is pending, use the latest email. Earlier links will no longer work.",
      );
    } catch (err) {
      failure(err, true);
    } finally {
      setBusy(false);
    }
  }
  const emailField = (
    <div>
      <label htmlFor="email">Email address</label>
      <input
        id="email"
        name="email"
        type="email"
        autoComplete="email"
        required
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
    </div>
  );
  const codeField = (
    <div>
      <label htmlFor="code">
        {verifying ? "Verification code" : "Reset code"}
      </label>
      <input
        id="code"
        autoComplete="one-time-code"
        spellCheck={false}
        autoCapitalize="none"
        required
        value={code}
        onChange={(e) => setCode(e.target.value)}
      />
    </div>
  );
  const actionButton = (
    <button
      className={styles.primary}
      disabled={busy || retry > 0 || ((signup || signingIn) && isLoading)}
    >
      {busy && <LoaderCircle className="animate-spin" size={17} />}{" "}
      {retry ? "Try again in " + retry + "s" : action}
    </button>
  );

  if (done)
    return (
      <section className={styles.panel}>
        <CheckCircle2 size={30} className="text-primary" />
        <h1 tabIndex={-1} ref={heading}>
          {verifying ? "Email verified" : "Password updated"}
        </h1>
        <p>
          {verifying
            ? "Your email is confirmed. You can now sign in."
            : "Sign in with your new password. If your email is still pending, verify it first."}
        </p>
        <Link className={styles.primary} href={"/login" + suffix}>
          Sign in
        </Link>
      </section>
    );

  return (
    <section className={styles.panel}>
      {verifying && <MailCheck className="text-primary" size={30} />}
      <div>
        <h1 tabIndex={-1} ref={heading}>
          {verifying && inbox ? "Check your inbox" : title}
        </h1>
        {signingIn && (
          <p>
            New to FastAC?{" "}
            <Link href={"/register" + suffix}>Create an account</Link>
          </p>
        )}
        {signup && (
          <p>
            Already have an account?{" "}
            <Link href={"/login" + suffix}>Sign in</Link>
          </p>
        )}
        {step === "forgot-password" && (
          <p>Enter your account email to get a password reset link.</p>
        )}
        {verifying &&
          (fromLink ? (
            <p>
              Confirm this email address to finish setting up your FastAC
              account.
            </p>
          ) : inbox ? (
            <p>
              Check <strong>{email}</strong> for a verification link. If you
              don’t see it, check spam or request another email.
            </p>
          ) : (
            <p>
              Request a new email or enter the code from your latest message.
            </p>
          ))}
      </div>
      {signingIn && query.get("verified") === "true" && (
        <p role="status">Sign in to check your email verification status.</p>
      )}
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
      {verifying && !fromLink && (
        <form onSubmit={resend}>
          {!inbox && emailField}
          <button
            className={inbox ? styles.secondary : styles.primary}
            disabled={busy || cooldown > 0}
          >
            Resend email{cooldown ? " in " + cooldown + "s" : ""}
          </button>
          {inbox && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                if (mode === "register") setStep("register");
                setInbox(false);
                setMessage("");
                setError("");
                setCode("");
                setCooldown(0);
              }}
            >
              Change email address
            </button>
          )}
        </form>
      )}
      {verifying && !fromLink ? (
        <details>
          <summary>Enter a verification code</summary>
          <form onSubmit={submit}>
            {codeField}
            {actionButton}
          </form>
        </details>
      ) : (
        <form onSubmit={submit} aria-busy={busy}>
          {signup && (
            <div>
              <label htmlFor="name">Name</label>
              <input
                id="name"
                name="name"
                autoComplete="name"
                required
                maxLength={100}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
          )}
          {!verifying && !resetting && emailField}
          {resetting && !fromLink && codeField}
          {(signup || signingIn || resetting) && (
            <div>
              <div className={styles.row}>
                <label htmlFor="password">
                  {resetting ? "New password" : "Password"}
                </label>
                {signingIn && (
                  <Link href={"/forgot-password" + suffix}>
                    Forgot password?
                  </Link>
                )}
              </div>
              <PasswordInput
                id="password"
                name="password"
                required
                minLength={signingIn ? undefined : 8}
                maxLength={signingIn ? undefined : 128}
                aria-describedby={signingIn ? undefined : "requirements"}
                autoComplete={signingIn ? "current-password" : "new-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              {!signingIn && (
                <p id="requirements" className={styles.hint}>
                  Use 8–128 characters with uppercase and lowercase letters and
                  a number.
                </p>
              )}
            </div>
          )}
          {resetting && (
            <div>
              <label htmlFor="confirm">Confirm password</label>
              <PasswordInput
                id="confirm"
                required
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
              />
            </div>
          )}
          {actionButton}
        </form>
      )}
      {signup && (
        <p className={styles.hint}>
          We’ll send an email to verify your address before you sign in.
        </p>
      )}
      {signingIn && (
        <Link href={"/verify-email" + suffix}>Verify your email</Link>
      )}
      {resetting && (
        <button
          onClick={() => {
            setError("");
            setMessage("");
            setStep("forgot-password");
            setPassword("");
            setConfirm("");
            setCode("");
            setFromLink(false);
          }}
        >
          Request another reset email
        </button>
      )}
      {!signingIn && !signup && (
        <Link
          onClick={() => {
            setStep("login");
            setError("");
            setMessage("");
            setPassword("");
            setCode("");
            setInbox(false);
          }}
          href={"/login" + suffix}
        >
          Back to sign in
        </Link>
      )}
    </section>
  );
}
