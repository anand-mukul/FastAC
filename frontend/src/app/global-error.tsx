"use client";

import { useEffect } from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[FastAC Global Error]", error);
  }, [error]);

  return (
    <html lang="en">
      <body className="min-h-screen bg-card text-foreground flex flex-col items-center justify-center p-6 text-center antialiased font-sans">
        <div className="w-16 h-16 rounded-xl bg-rose-500/10 border border-rose-500/20 text-destructive flex items-center justify-center mb-6">
          <AlertTriangle className="w-8 h-8" />
        </div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground mb-2">Unable to load this page</h1>
        <p className="text-sm text-muted-foreground max-w-md mb-8">
          Please try again. If the issue continues, contact FastAC support.
        </p>
        <button
          onClick={() => reset()}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground transition-colors cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Try again</span>
        </button>
      </body>
    </html>
  );
}

