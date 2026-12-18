"use client";

import React, { useState } from "react";
import { Download, Copy, Check, ArrowDownToLine } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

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

  const handleCopyExtensionsUrl = () => {
    navigator.clipboard.writeText("chrome://extensions");
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 2000);
  };

  return (
    <Dialog>
      <DialogTrigger
        render={
          children ? (
            (children as React.ReactElement)
          ) : (
            <Button variant={triggerVariant} className={triggerClassName}>
              <Download className="w-4 h-4 mr-2" />
              Get Extension
            </Button>
          )
        }
      />
      <DialogContent className="sm:max-w-lg bg-[#0d0d10] border-zinc-800 text-zinc-100 shadow-none">
        <DialogHeader className="pb-3 border-b border-zinc-800/80 text-left">
          <div className="text-xs font-mono text-zinc-500">
            Manifest V3 &middot; v1.0.0
          </div>
          <DialogTitle className="text-lg font-semibold text-zinc-50 mt-1">
            Install the FastAC Chrome Extension
          </DialogTitle>
          <DialogDescription className="text-zinc-400 text-xs mt-1">
            Works in Google Chrome, Brave, Edge, and Arc for CodeChef Practice and Cloud Labs.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 pt-3">
          {/* Primary Download Row */}
          <div className="p-3.5 rounded-lg border border-zinc-800 bg-zinc-900/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="text-xs font-medium text-zinc-100 font-mono">
                fastac-extension.zip
              </div>
              <p className="text-[11px] text-zinc-400">
                Pre-built Chromium extension bundle ready for unpacked loading.
              </p>
            </div>
            <a
              href="/downloads/fastac-extension.zip"
              download="fastac-extension.zip"
              className="h-9 px-3.5 rounded-md bg-zinc-50 hover:bg-white text-zinc-950 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors shrink-0"
            >
              <ArrowDownToLine className="w-3.5 h-3.5" />
              Download ZIP
            </a>
          </div>

          {/* Setup Steps */}
          <div className="space-y-2.5">
            <p className="text-xs font-medium text-zinc-400">
              Setup instructions
            </p>

            <div className="divide-y divide-zinc-800/80 rounded-lg border border-zinc-800 bg-zinc-950/60 text-xs">
              <div className="p-3 flex items-start gap-3">
                <span className="font-mono text-[11px] text-zinc-500 tabular-nums pt-0.5">
                  01
                </span>
                <div>
                  <div className="font-medium text-zinc-200">Extract the archive</div>
                  <p className="text-[11px] text-zinc-400 mt-0.5">
                    Unzip <code className="font-mono text-zinc-200">fastac-extension.zip</code> to a permanent folder on your computer.
                  </p>
                </div>
              </div>

              <div className="p-3 flex items-start gap-3">
                <span className="font-mono text-[11px] text-zinc-500 tabular-nums pt-0.5">
                  02
                </span>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-zinc-200">
                      Enable Developer mode
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyExtensionsUrl}
                      className="inline-flex items-center gap-1 text-[11px] font-mono text-zinc-300 hover:text-white bg-zinc-900 border border-zinc-800 px-2 py-0.5 rounded transition-colors cursor-pointer"
                    >
                      {copiedUrl ? (
                        <>
                          <Check className="w-3 h-3" /> Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" /> chrome://extensions
                        </>
                      )}
                    </button>
                  </div>
                  <p className="text-[11px] text-zinc-400 mt-0.5">
                    Open <code className="font-mono text-zinc-200">chrome://extensions</code> in your browser and toggle <strong className="font-medium text-zinc-200">Developer mode</strong> on.
                  </p>
                </div>
              </div>

              <div className="p-3 flex items-start gap-3">
                <span className="font-mono text-[11px] text-zinc-500 tabular-nums pt-0.5">
                  03
                </span>
                <div>
                  <div className="font-medium text-zinc-200">Load unpacked folder</div>
                  <p className="text-[11px] text-zinc-400 mt-0.5">
                    Click <strong className="font-medium text-zinc-200">Load unpacked</strong>, select the extracted folder, and open any CodeChef problem page.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
