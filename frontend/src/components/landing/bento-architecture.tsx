"use client";

import React, { useState } from "react";
import {
  Check,
  FileArchive,
  FolderTree,
  KeyRound,
  ShieldCheck,
} from "lucide-react";
import { cn } from "@/lib/utils";

const byokProviders = [
  { id: "managed", label: "FastAC Managed", detail: "Built-in daily pass quota" },
  { id: "openai", label: "OpenAI", detail: "GPT-4.1 / o-series" },
  { id: "anthropic", label: "Anthropic", detail: "Claude Sonnet / Opus" },
  { id: "gemini", label: "Gemini", detail: "Gemini 2.5 Pro / Flash" },
  { id: "deepseek", label: "DeepSeek", detail: "Reasoner & Chat V3" },
  { id: "openrouter", label: "OpenRouter", detail: "Custom endpoint routing" },
] as const;

export function BentoArchitecture() {
  const [selectedProvider, setSelectedProvider] = useState<string>("managed");
  const activeProvider =
    byokProviders.find((p) => p.id === selectedProvider) ?? byokProviders[0];

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      {/* Tile 1: Unopened Workspace File Discovery */}
      <div className="rounded-xl border border-zinc-800/90 bg-[#0d0d10] p-6 flex flex-col justify-between gap-6">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 text-xs font-mono text-zinc-400">
            <FolderTree className="w-3.5 h-3.5 text-zinc-300" />
            <span>Workspace traversal</span>
          </div>
          <h3 className="text-base font-semibold text-zinc-100">
            Opens only the files your solution actually touches
          </h3>
          <p className="text-xs text-zinc-400 leading-relaxed">
            In multi-file VS Code Web labs, FastAC expands collapsed directories, skips read-only starter modules, and opens only target files missing implementation.
          </p>
        </div>

        {/* Visual Micro-Mockup */}
        <div className="rounded-lg border border-zinc-800/90 bg-zinc-950/90 p-3.5 font-mono text-[11px] space-y-1.5">
          <div className="flex items-center justify-between text-zinc-500 px-2 py-1">
            <span>src/main/java/com/example/demo</span>
            <span className="text-[10px]">Scanned</span>
          </div>
          <div className="flex items-center justify-between px-2 py-1.5 rounded text-zinc-500">
            <span>DataLoader.java</span>
            <span className="text-[10px] border border-zinc-800 px-1.5 py-0.5 rounded text-zinc-500">
              Sibling preserved
            </span>
          </div>
          <div className="flex items-center justify-between px-2 py-1.5 rounded bg-zinc-900 border border-zinc-800 text-zinc-100">
            <span>AssetService.java</span>
            <span className="text-[10px] text-emerald-400">TODO resolved</span>
          </div>
          <div className="flex items-center justify-between px-2 py-1.5 rounded bg-zinc-900 border border-zinc-800 text-zinc-100">
            <span>AssetController.java</span>
            <span className="text-[10px] text-emerald-400">TODO resolved</span>
          </div>
        </div>
      </div>

      {/* Tile 2: Exact Entrypoint & Adapter Safety */}
      <div className="rounded-xl border border-zinc-800/90 bg-[#0d0d10] p-6 flex flex-col justify-between gap-6">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 text-xs font-mono text-zinc-400">
            <ShieldCheck className="w-3.5 h-3.5 text-zinc-300" />
            <span>Target-aligned output</span>
          </div>
          <h3 className="text-base font-semibold text-zinc-100">
            Zero dropped package headers or mismatched classes
          </h3>
          <p className="text-xs text-zinc-400 leading-relaxed">
            Raw chat snippets often place <code className="font-mono text-zinc-300">main()</code> in the wrong class or trip Monaco brace auto-closing. FastAC validates the expected class before writing via native editor APIs.
          </p>
        </div>

        {/* Visual Micro-Mockup */}
        <div className="grid grid-cols-2 gap-2.5 font-mono text-[11px]">
          <div className="rounded-lg border border-zinc-800 bg-zinc-950/80 p-3 space-y-2">
            <div className="text-[10px] text-zinc-500">Manual paste risk</div>
            <div className="text-zinc-500 line-through">
              public class Main &#123;
            </div>
            <div className="text-zinc-500 truncate">
              &#47;&#47; missing package header
            </div>
            <div className="text-red-400/80 text-[10px]">
              &times; Main class not found
            </div>
          </div>

          <div className="rounded-lg border border-zinc-700/80 bg-zinc-900/70 p-3 space-y-2">
            <div className="text-[10px] text-zinc-300">FastAC adapter</div>
            <div className="text-zinc-300 truncate">package com.example;</div>
            <div className="text-zinc-100 truncate">
              public class GenericsDemo
            </div>
            <div className="text-emerald-400 text-[10px] inline-flex items-center gap-1">
              <Check className="w-3 h-3" /> Compiled cleanly
            </div>
          </div>
        </div>
      </div>

      {/* Tile 3: Edited-Only ZIP & Viewport-Safe Clipboard */}
      <div className="rounded-xl border border-zinc-800/90 bg-[#0d0d10] p-6 flex flex-col justify-between gap-6">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 text-xs font-mono text-zinc-400">
            <FileArchive className="w-3.5 h-3.5 text-zinc-300" />
            <span>Export &amp; clipboard</span>
          </div>
          <h3 className="text-base font-semibold text-zinc-100">
            Edited-only ZIP export and full-buffer clipboard sync
          </h3>
          <p className="text-xs text-zinc-400 leading-relaxed">
            Multi-file downloads exclude unmodified boilerplate and flatten nested workspace paths into ready-to-submit code files. Clipboard reads full scrolled buffers past 100+ lines.
          </p>
        </div>

        {/* Visual Micro-Mockup */}
        <div className="rounded-lg border border-zinc-800/90 bg-zinc-950/90 p-3.5 font-mono text-[11px] flex items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-zinc-300">project-solution.zip</div>
            <div className="text-zinc-500">
              2 edited files &middot; 35 untouched omitted
            </div>
          </div>
          <div className="flex items-center gap-1.5 text-[10px] shrink-0">
            <span className="px-2 py-1 rounded border border-zinc-800 bg-zinc-900 text-zinc-300">
              AssetService.java
            </span>
            <span className="px-2 py-1 rounded border border-zinc-800 bg-zinc-900 text-zinc-300">
              AssetController.java
            </span>
          </div>
        </div>
      </div>

      {/* Tile 4: Managed Daily Passes + BYOK Routing */}
      <div className="rounded-xl border border-zinc-800/90 bg-[#0d0d10] p-6 flex flex-col justify-between gap-6">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 text-xs font-mono text-zinc-400">
            <KeyRound className="w-3.5 h-3.5 text-zinc-300" />
            <span>Compute &amp; BYOK</span>
          </div>
          <h3 className="text-base font-semibold text-zinc-100">
            Run on managed passes or route with your own keys
          </h3>
          <p className="text-xs text-zinc-400 leading-relaxed">
            Upgrade with fixed one-time INR passes when you need speed, or connect personal OpenAI, Claude, Gemini, DeepSeek, or OpenRouter keys in your dashboard.
          </p>
        </div>

        {/* Visual Micro-Mockup */}
        <div className="rounded-lg border border-zinc-800/90 bg-zinc-950/90 p-3.5 space-y-2.5">
          <div className="flex flex-wrap gap-1.5">
            {byokProviders.map((provider) => (
              <button
                key={provider.id}
                type="button"
                onClick={() => setSelectedProvider(provider.id)}
                className={cn(
                  "px-2.5 py-1 rounded text-[11px] font-medium border transition-colors cursor-pointer",
                  selectedProvider === provider.id
                    ? "bg-zinc-100 text-zinc-950 border-zinc-100"
                    : "bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-zinc-200"
                )}
              >
                {provider.label}
              </button>
            ))}
          </div>
          <div className="flex items-center justify-between text-[11px] font-mono pt-1 border-t border-zinc-800/80">
            <span className="text-zinc-500">Active route</span>
            <span className="text-zinc-200">{activeProvider.detail}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
