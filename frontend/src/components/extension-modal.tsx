"use client";

import React, { useState } from "react";
import {
  Download,
  Check,
  Copy,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { ChromeIcon } from "@/components/ui/icons";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";

interface ExtensionModalProps {
  children?: React.ReactNode;
  triggerClassName?: string;
  triggerVariant?: "default" | "outline" | "secondary" | "ghost";
}

export function ExtensionModal({
  children,
  triggerClassName,
  triggerVariant = "default",
}: ExtensionModalProps) {
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [isOpen, setIsOpen] = useState(false);

  const handleCopyChromeUrl = () => {
    navigator.clipboard.writeText("chrome://extensions");
    setCopiedUrl(true);
    toast.success("Copied 'chrome://extensions' to clipboard!");
    setTimeout(() => setCopiedUrl(false), 2500);
  };

  const handleDownload = () => {
    toast.success("Downloading FastAC Extension (Production Build)...");
  };

  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DialogTrigger asChild>
        {children ? (
          children
        ) : (
          <Button
            variant={triggerVariant}
            className={triggerClassName || "gap-2 font-medium shadow-md"}
          >
            <ChromeIcon className="w-4 h-4 text-amber-400" />
            <span>Download Extension</span>
          </Button>
        )}
      </DialogTrigger>

      <DialogContent className="max-w-xl bg-zinc-950/95 border border-zinc-800 text-zinc-100 backdrop-blur-xl p-0 overflow-hidden sm:rounded-2xl">
        {/* Header Ribbon */}
        <div className="bg-zinc-900/80 px-6 pt-6 pb-5 border-b border-zinc-800/80">
          <div className="flex items-center gap-2 mb-2 font-mono text-[11px] text-zinc-400">
            <span className="uppercase tracking-wider text-indigo-400">
              MANIFEST V3
            </span>
            <span className="text-zinc-600">•</span>
            <span className="text-emerald-400">
              CODECHEF IN-EDITOR COMPANION
            </span>
          </div>

          <DialogTitle className="text-xl sm:text-2xl font-bold tracking-tight text-white flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-indigo-600 flex items-center justify-center text-white shadow-md shadow-indigo-600/30">
              <ChromeIcon className="w-5 h-5 text-white" />
            </div>
            <span>Install FastAC Extension</span>
          </DialogTitle>

          <DialogDescription className="text-xs text-zinc-400 mt-1 leading-relaxed">
            Autonomous 1-click in-editor solving engineered for CodeChef practice problems and CS labs.
          </DialogDescription>
        </div>

        {/* Content Body */}
        <div className="p-6 space-y-5">
          {/* Direct Download Box */}
          <div className="p-4 rounded-xl bg-zinc-900/60 border border-zinc-800 flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="space-y-0.5 text-center sm:text-left">
              <div className="text-xs font-semibold text-white flex items-center justify-center sm:justify-start gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
                <span>Ready-to-Load Chrome Extension</span>
              </div>
              <p className="text-[11px] text-zinc-400">
                Direct unpacked MV3 bundle • Zero dependencies required
              </p>
            </div>

            <a
              href="/downloads/fastac-extension.zip"
              download="fastac-extension.zip"
              onClick={handleDownload}
              className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center justify-center gap-2 transition active:scale-95 shadow-md shadow-indigo-600/30 shrink-0"
            >
              <Download className="w-4 h-4" />
              <span>Download Extension (.ZIP)</span>
            </a>
          </div>

          {/* 3 Step Installation Flow */}
          <div className="space-y-3 pt-1">
            <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400 font-semibold block">
              3-Step Installation Guide (Under 30 Seconds)
            </span>

            <div className="space-y-2.5 text-xs">
              {/* Step 1 */}
              <div className="flex items-start gap-3 p-3 rounded-xl bg-zinc-900/60 border border-zinc-800/80">
                <div className="w-6 h-6 rounded-md bg-indigo-500/10 border border-indigo-500/20 text-indigo-400 flex items-center justify-center font-mono text-[11px] font-bold shrink-0 mt-0.5">
                  1
                </div>
                <div className="space-y-0.5">
                  <span className="font-semibold text-white">Extract the downloaded ZIP</span>
                  <p className="text-[11px] text-zinc-400">
                    Unzip <code className="text-indigo-300 font-mono">fastac-extension.zip</code> anywhere on your computer (e.g. your Documents or Dev folder).
                  </p>
                </div>
              </div>

              {/* Step 2 */}
              <div className="flex items-start gap-3 p-3 rounded-xl bg-zinc-900/60 border border-zinc-800/80">
                <div className="w-6 h-6 rounded-md bg-indigo-500/10 border border-indigo-500/20 text-indigo-400 flex items-center justify-center font-mono text-[11px] font-bold shrink-0 mt-0.5">
                  2
                </div>
                <div className="space-y-1.5 flex-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-white">Open Chrome Extensions</span>
                    <button
                      onClick={handleCopyChromeUrl}
                      className="inline-flex items-center gap-1 text-[10px] font-mono text-indigo-400 hover:text-indigo-300 bg-indigo-500/10 px-2 py-0.5 rounded border border-indigo-500/20 transition cursor-pointer"
                    >
                      {copiedUrl ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-400" />
                          <span>Copied!</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>Copy chrome://extensions</span>
                        </>
                      )}
                    </button>
                  </div>
                  <p className="text-[11px] text-zinc-400">
                    Paste <code className="text-indigo-300 font-mono">chrome://extensions</code> in your address bar and toggle on <strong className="text-zinc-200">Developer mode</strong> in the top-right corner.
                  </p>
                </div>
              </div>

              {/* Step 3 */}
              <div className="flex items-start gap-3 p-3 rounded-xl bg-zinc-900/60 border border-zinc-800/80">
                <div className="w-6 h-6 rounded-md bg-indigo-500/10 border border-indigo-500/20 text-indigo-400 flex items-center justify-center font-mono text-[11px] font-bold shrink-0 mt-0.5">
                  3
                </div>
                <div className="space-y-0.5">
                  <span className="font-semibold text-white">Click &quot;Load unpacked&quot;</span>
                  <p className="text-[11px] text-zinc-400">
                    Click the <strong className="text-zinc-200">Load unpacked</strong> button on the top-left and select the unzipped FastAC folder. FastAC is now live on <code className="text-indigo-300 font-mono">codechef.com</code> &amp; <code className="text-indigo-300 font-mono">leetcode.com</code>!
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Pairing & Security Note */}
          <div className="pt-2 border-t border-zinc-800/80 flex items-center justify-between text-[11px] text-zinc-400">
            <div className="flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              <span>Manifest V3 verified • CodeChef &amp; LeetCode</span>
            </div>
            <span className="text-zinc-500 font-mono">Chrome • Brave • Edge</span>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
