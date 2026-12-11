"use client";

import React, { useState, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Sparkles, AlertCircle, CheckCircle2, Loader2, ArrowLeft } from "lucide-react";
import {
  Card,
  CardContent,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { PasswordInput } from "@/components/ui/password-input";
import { authApi, parseErrorMessage } from "@/lib/api";
import { toast } from "sonner";

function ResetPasswordForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get("token") || "";

  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!token) {
      setErrorMsg("Reset token is missing from the URL. Please verify your recovery link.");
      return;
    }

    if (password.length < 8) {
      setErrorMsg("Password must be at least 8 characters long.");
      return;
    }

    if (password !== confirmPassword) {
      setErrorMsg("Passwords do not match.");
      return;
    }

    setLoading(true);

    try {
      await authApi.resetPassword(token, password);
      setSuccess(true);
      toast.success("Password updated successfully. Redirecting...");
      setTimeout(() => {
        router.push("/login");
      }, 1500);
    } catch (err) {
      const msg = parseErrorMessage(err, "Failed to reset password. Link may have expired.");
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="w-full max-w-[390px] mx-auto space-y-6 relative z-10">
      {/* Header */}
      <div className="text-center space-y-1.5 mb-2">
        <h1 className="text-2xl font-bold tracking-tight text-white">
          Set new password
        </h1>
        <p className="text-xs text-zinc-400">
          Create a new password for your account
        </p>
      </div>

      {/* Surface Card using Component Library */}
      <Card className="rounded-2xl bg-zinc-900/70 border border-zinc-800/80 p-0 shadow-2xl shadow-black/80 ring-1 ring-white/[0.04] backdrop-blur-xl overflow-hidden">
        <CardContent className="p-6 sm:p-7 space-y-4">
          {success ? (
            <div className="text-center py-3 space-y-3">
              <div className="w-10 h-10 rounded-full bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400 mx-auto">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-white">Password updated</h3>
                <p className="text-xs text-zinc-400">
                  Redirecting you to sign in...
                </p>
              </div>
            </div>
          ) : (
            <>
              {!token && (
                <div className="p-3 rounded-lg bg-amber-950/40 border border-amber-500/30 text-amber-300 text-xs flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
                  <span>
                    No reset token detected. Please make sure you clicked the full link sent to your email.
                  </span>
                </div>
              )}

              {errorMsg && (
                <div className="p-3 rounded-lg bg-red-950/40 border border-red-500/30 text-red-300 text-xs flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-400" />
                  <span className="leading-relaxed">{errorMsg}</span>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4 text-xs">
                <div className="space-y-1.5">
                  <label className="text-zinc-300 font-medium block">
                    New password
                  </label>
                  <PasswordInput
                    required
                    autoComplete="new-password"
                    placeholder="At least 8 characters"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    showStrength={true}
                    className="bg-zinc-950/80 border-zinc-800 text-zinc-100 placeholder-zinc-600 focus-visible:border-indigo-500 focus-visible:ring-indigo-500/20 text-xs"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-zinc-300 font-medium block">
                    Confirm new password
                  </label>
                  <PasswordInput
                    required
                    autoComplete="new-password"
                    placeholder="Re-enter password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="bg-zinc-950/80 border-zinc-800 text-zinc-100 placeholder-zinc-600 focus-visible:border-indigo-500 focus-visible:ring-indigo-500/20 text-xs"
                  />
                </div>

                <Button
                  type="submit"
                  disabled={loading || !token}
                  className="w-full h-10 rounded-xl bg-white hover:bg-zinc-200 text-zinc-950 font-semibold text-xs flex items-center justify-center gap-2 transition active:scale-[0.99] shadow-sm mt-2"
                >
                  {loading ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Updating password...</span>
                    </>
                  ) : (
                    <span>Update password &amp; sign in</span>
                  )}
                </Button>
              </form>
            </>
          )}
        </CardContent>
      </Card>

      {/* Helper Links */}
      <div className="text-center text-xs text-zinc-400">
        <Link href="/login" className="text-zinc-400 hover:text-white transition">
          Return to sign in
        </Link>
      </div>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <div className="min-h-screen bg-zinc-950 flex flex-col justify-between text-zinc-100 font-sans selection:bg-indigo-500/30 relative overflow-hidden">
      {/* Ambient Radial Bloom and Grid Pattern */}
      <div className="fixed inset-0 pointer-events-none z-0">
        <div className="absolute inset-0 bg-grid-pattern opacity-15 mask-radial-faded" />
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[540px] h-[540px] bg-indigo-600/10 rounded-full blur-[140px] pointer-events-none" />
      </div>

      {/* Top Bar: Brand on Left, Back to sign in on Right */}
      <header className="h-14 px-6 border-b border-zinc-800/40 flex items-center justify-between relative z-10">
        <Link href="/" className="flex items-center gap-2 group">
          <div className="w-7 h-7 rounded-lg bg-gradient-to-tr from-indigo-600 to-indigo-500 flex items-center justify-center text-white shadow-md shadow-indigo-500/20 group-hover:scale-105 transition">
            <Sparkles className="w-3.5 h-3.5" />
          </div>
          <span className="font-semibold text-sm tracking-tight text-white">FastAC</span>
        </Link>
        <Link
          href="/login"
          className="text-xs text-zinc-400 hover:text-white transition flex items-center gap-1.5 font-medium"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to sign in</span>
        </Link>
      </header>

      {/* Main Centered Content */}
      <main className="flex-1 flex items-center justify-center p-6 relative z-10">
        <Suspense fallback={<Loader2 className="size-6 animate-spin text-zinc-500" />}>
          <ResetPasswordForm />
        </Suspense>
      </main>

      {/* Symmetrical Bottom Footer */}
      <footer className="py-6 flex items-center justify-center gap-4 text-xs text-zinc-500 relative z-10">
        <Link href="/privacy" className="hover:text-zinc-400 transition">
          Privacy
        </Link>
        <span>•</span>
        <Link href="/terms" className="hover:text-zinc-400 transition">
          Terms
        </Link>
        <span>•</span>
        <Link href="/refund" className="hover:text-zinc-400 transition">
          Refunds
        </Link>
      </footer>
    </div>
  );
}
