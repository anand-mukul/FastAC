"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Sparkles, AlertCircle, CheckCircle2, Loader2, ArrowLeft } from "lucide-react";
import {
  Card,
  CardContent,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { authApi, parseErrorMessage } from "@/lib/api";
import { toast } from "sonner";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setLoading(true);

    try {
      await authApi.forgotPassword(email.trim());
      setSubmitted(true);
      toast.success("Reset link sent if account exists.");
    } catch (err) {
      const msg = parseErrorMessage(err, "Failed to send reset link.");
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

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
        <div className="w-full max-w-[390px] mx-auto space-y-6">
          {/* Header */}
          <div className="text-center space-y-1.5 mb-2">
            <h1 className="text-2xl font-bold tracking-tight text-white">
              Reset password
            </h1>
            <p className="text-xs text-zinc-400">
              Enter your email to receive recovery instructions
            </p>
          </div>

          {/* Surface Card using Component Library */}
          <Card className="rounded-2xl bg-zinc-900/70 border border-zinc-800/80 p-0 shadow-2xl shadow-black/80 ring-1 ring-white/[0.04] backdrop-blur-xl overflow-hidden">
            <CardContent className="p-6 sm:p-7 space-y-4">
              {submitted ? (
                <div className="text-center py-3 space-y-3">
                  <div className="w-10 h-10 rounded-full bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400 mx-auto">
                    <CheckCircle2 className="w-5 h-5" />
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-sm font-semibold text-white">Check your email</h3>
                    <p className="text-xs text-zinc-400 leading-relaxed">
                      If an account exists for <span className="text-zinc-200 font-mono">{email}</span>, we have sent a reset link.
                    </p>
                  </div>
                  <div className="pt-2">
                    <Link href="/login" className="block w-full">
                      <Button
                        variant="outline"
                        className="w-full h-10 rounded-xl"
                      >
                        Return to sign in
                      </Button>
                    </Link>
                  </div>
                </div>
              ) : (
                <>
                  {errorMsg && (
                    <div className="p-3 rounded-lg bg-red-950/40 border border-red-500/30 text-red-300 text-xs flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-400" />
                      <span className="leading-relaxed">{errorMsg}</span>
                    </div>
                  )}

                  <form onSubmit={handleSubmit} className="space-y-4 text-xs">
                    <div className="space-y-1.5">
                      <label className="text-zinc-300 font-medium block">
                        Email address
                      </label>
                      <Input
                        type="email"
                        required
                        autoComplete="email"
                        placeholder="you@example.com"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="h-10 rounded-xl bg-zinc-950/80 border-zinc-800 text-zinc-100 placeholder-zinc-600 focus-visible:border-indigo-500 focus-visible:ring-indigo-500/20 text-xs font-mono"
                      />
                    </div>

                    <Button
                      type="submit"
                      disabled={loading}
                      className="w-full h-10 rounded-xl bg-white hover:bg-zinc-200 text-zinc-950 font-semibold text-xs flex items-center justify-center gap-2 transition active:scale-[0.99] shadow-sm mt-2"
                    >
                      {loading ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Sending link...</span>
                        </>
                      ) : (
                        <span>Send recovery link</span>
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
              Remember your password? Sign in
            </Link>
          </div>
        </div>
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
