"use client";

import React, { useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  Check,
  ClipboardCopy,
  Download,
  FileCode2,
  FolderOpen,
  Lock,
  MessageSquareCode,
  Play,
  RotateCcw,
  Terminal,
} from "lucide-react";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export interface ShowcaseSnippets {
  cppSolvedHtml: string;
  cppStarterHtml: string;
  javaFilterHtml: string;
  javaSecurityHtml: string;
  sqlQueryHtml: string;
  sqlStarterHtml: string;
}

type ScenarioId = "cpp" | "java" | "sql";
type SidePanelTab = "practice" | "assistant" | "clipboard";
type JavaTargetFile = "JwtAuthFilter.java" | "SecurityConfig.java";

export function WorkspaceMockup({ snippets }: { snippets: ShowcaseSnippets }) {
  const [scenario, setScenario] = useState<ScenarioId>("cpp");
  const [panelTab, setPanelTab] = useState<SidePanelTab>("practice");
  const [javaFile, setJavaFile] = useState<JavaTargetFile>("JwtAuthFilter.java");
  const [cppInserted, setCppInserted] = useState<boolean>(true);
  const [sqlInserted, setSqlInserted] = useState<boolean>(true);
  const [justInjected, setJustInjected] = useState<boolean>(false);
  const [showZipPreview, setShowZipPreview] = useState<boolean>(false);
  const [clipboardCopied, setClipboardCopied] = useState<boolean>(false);

  const handleInject = () => {
    if (scenario === "cpp") setCppInserted(true);
    if (scenario === "sql") setSqlInserted(true);
    setJustInjected(true);
    setTimeout(() => setJustInjected(false), 1600);
  };

  const handleToggleStarter = () => {
    if (scenario === "cpp") setCppInserted((prev) => !prev);
    if (scenario === "sql") setSqlInserted((prev) => !prev);
  };

  const handleClipboardCopy = () => {
    setClipboardCopied(true);
    setTimeout(() => setClipboardCopied(false), 1600);
  };

  const activeUrl =
    scenario === "cpp"
      ? "codechef.com/practice/course/dsa/problems/ARRAYMIN"
      : scenario === "java"
        ? "codechef.com/learn/course/fullstack/CLPRB01?folder=/home/chef/workspace"
        : "codechef.com/learn/course/sql/problems/WWCASQL01";

  const activeFilename =
    scenario === "cpp"
      ? "solution.cpp"
      : scenario === "java"
        ? javaFile
        : "query.sql";

  const activeAdapter =
    scenario === "cpp"
      ? "Ace Editor"
      : scenario === "java"
        ? "VS Code Web"
        : "Monaco SQL";

  const activeHtml =
    scenario === "cpp"
      ? cppInserted
        ? snippets.cppSolvedHtml
        : snippets.cppStarterHtml
      : scenario === "java"
        ? javaFile === "JwtAuthFilter.java"
          ? snippets.javaFilterHtml
          : snippets.javaSecurityHtml
        : sqlInserted
          ? snippets.sqlQueryHtml
          : snippets.sqlStarterHtml;

  const isSyncedBuffer =
    scenario === "java" ||
    (scenario === "cpp" && cppInserted) ||
    (scenario === "sql" && sqlInserted);

  return (
    <div className="space-y-4">
      {/* Shiki gutter line numbers & transparent background reset */}
      <style>{`
        .fastac-shiki .shiki {
          background-color: transparent !important;
          margin: 0;
          padding: 0;
          font-family: var(--font-mono), ui-monospace, SFMono-Regular, Menlo, monospace;
          font-size: 12px;
          line-height: 1.65;
        }
        .fastac-shiki code {
          display: block;
          counter-reset: line;
        }
        .fastac-shiki .line {
          display: block;
          min-height: 1.3em;
          padding-right: 1rem;
        }
        .fastac-shiki .line::before {
          counter-increment: line;
          content: counter(line);
          display: inline-block;
          width: 1.5rem;
          margin-right: 1rem;
          text-align: right;
          color: #52525b;
          user-select: none;
          font-size: 11px;
        }
      `}</style>

      {/* Scenario Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <Tabs
          value={scenario}
          onValueChange={(val) => {
            setScenario(val as ScenarioId);
            setShowZipPreview(false);
          }}
        >
          <TabsList className="bg-zinc-900/90 border border-zinc-800/90 rounded-lg p-1 h-9">
            <TabsTrigger
              value="cpp"
              className="rounded-md px-3 py-1 text-xs font-medium text-zinc-400 data-active:bg-zinc-800 data-active:text-zinc-50"
            >
              Single-file C++
            </TabsTrigger>
            <TabsTrigger
              value="java"
              className="rounded-md px-3 py-1 text-xs font-medium text-zinc-400 data-active:bg-zinc-800 data-active:text-zinc-50"
            >
              Multi-file Cloud Lab
            </TabsTrigger>
            <TabsTrigger
              value="sql"
              className="rounded-md px-3 py-1 text-xs font-medium text-zinc-400 data-active:bg-zinc-800 data-active:text-zinc-50"
            >
              SQL Lab
            </TabsTrigger>
          </TabsList>
        </Tabs>

        <p className="text-xs text-zinc-500">
          Interactive preview of the FastAC Chrome side panel inside CodeChef
        </p>
      </div>

      {/* Main 3-Pane Chrome + Side-Panel Frame */}
      <div className="rounded-xl border border-zinc-800/90 bg-[#0b0b0e] overflow-hidden">
        {/* Top Browser Address Strip */}
        <div className="h-10 px-3.5 border-b border-zinc-800/80 bg-[#0f0f13] flex items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex h-5 items-center rounded border border-zinc-800 bg-zinc-900 px-2 text-[11px] font-medium text-zinc-300 shrink-0">
              CodeChef
            </span>
            <span className="truncate font-mono text-[11px] text-zinc-500">
              {activeUrl}
            </span>
          </div>

          <div className="hidden sm:flex items-center gap-2 text-[11px] text-zinc-400 shrink-0">
            <span className="font-mono text-zinc-500">{activeAdapter}</span>
            <span className="text-zinc-700">&middot;</span>
            <span className="inline-flex items-center gap-1.5 text-zinc-300">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              Side panel attached
            </span>
          </div>
        </div>

        {/* 3 Columns: Problem / Tree | Editor | Side Panel */}
        <div className="grid grid-cols-1 lg:grid-cols-12 min-h-[410px]">
          {/* Column 1: Problem Statement or Workspace Explorer */}
          <div className="lg:col-span-3 border-b lg:border-b-0 lg:border-r border-zinc-800/80 bg-[#0d0d11] p-4 flex flex-col justify-between gap-4">
            {scenario === "cpp" && (
              <div className="space-y-4">
                <div className="space-y-1">
                  <div className="text-[11px] font-mono text-zinc-500">
                    ARRAYMIN &middot; Medium
                  </div>
                  <h3 className="text-sm font-semibold text-zinc-100">
                    Minimize Array Range
                  </h3>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    Given an integer array A of size N for each test case, compute the minimum span covering all sorted values: max(A) - min(A).
                  </p>
                </div>

                <div className="space-y-2 text-[11px]">
                  <div className="text-zinc-500 font-medium">Constraints</div>
                  <div className="font-mono text-zinc-300 rounded border border-zinc-800/80 bg-zinc-950/60 p-2.5 space-y-1">
                    <div>1 &le; T &le; 1000</div>
                    <div>1 &le; N &le; 2 &times; 10^5</div>
                    <div>-10^9 &le; A[i] &le; 10^9</div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div className="rounded border border-zinc-800/80 bg-zinc-950/60 p-2 font-mono">
                    <div className="text-zinc-500 mb-1">Input</div>
                    <div className="text-zinc-300 leading-snug">
                      1
                      <br />3
                      <br />1 7 4
                    </div>
                  </div>
                  <div className="rounded border border-zinc-800/80 bg-zinc-950/60 p-2 font-mono">
                    <div className="text-zinc-500 mb-1">Output</div>
                    <div className="text-zinc-300 leading-snug">6</div>
                  </div>
                </div>
              </div>
            )}

            {scenario === "java" && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-200">
                    <FolderOpen className="w-3.5 h-3.5 text-zinc-400" />
                    <span>Workspace files</span>
                  </div>
                  <span className="text-[11px] font-mono text-zinc-500">
                    2 targets
                  </span>
                </div>

                <p className="text-[11px] text-zinc-400 leading-relaxed">
                  Unopened folders are scanned automatically. Sibling configuration files without TODO markers stay untouched.
                </p>

                <div className="space-y-1 font-mono text-[11px]">
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <div className="flex items-center justify-between px-2 py-1.5 rounded text-zinc-500 cursor-default">
                          <span className="truncate">pom.xml</span>
                          <span className="inline-flex items-center gap-1 text-[10px] text-zinc-600 shrink-0">
                            <Lock className="w-2.5 h-2.5" />
                            Unchanged
                          </span>
                        </div>
                      }
                    />
                    <TooltipContent className="bg-zinc-900 text-zinc-100 border border-zinc-800">
                      No implementation changes required; excluded from token generation and ZIP output.
                    </TooltipContent>
                  </Tooltip>

                  <div className="flex items-center justify-between px-2 py-1.5 rounded text-zinc-500">
                    <span className="truncate">Application.java</span>
                    <span className="text-[10px] text-zinc-600 shrink-0">
                      Protected
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => setJavaFile("JwtAuthFilter.java")}
                    className={cn(
                      "w-full flex items-center justify-between px-2 py-1.5 rounded text-left transition-colors cursor-pointer",
                      javaFile === "JwtAuthFilter.java"
                        ? "bg-zinc-800/80 text-zinc-100"
                        : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
                    )}
                  >
                    <span className="truncate">JwtAuthFilter.java</span>
                    <span className="text-[10px] text-emerald-400 shrink-0">
                      Edited
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setJavaFile("SecurityConfig.java")}
                    className={cn(
                      "w-full flex items-center justify-between px-2 py-1.5 rounded text-left transition-colors cursor-pointer",
                      javaFile === "SecurityConfig.java"
                        ? "bg-zinc-800/80 text-zinc-100"
                        : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
                    )}
                  >
                    <span className="truncate">SecurityConfig.java</span>
                    <span className="text-[10px] text-emerald-400 shrink-0">
                      Edited
                    </span>
                  </button>
                </div>
              </div>
            )}

            {scenario === "sql" && (
              <div className="space-y-3.5">
                <div className="space-y-1">
                  <div className="text-[11px] font-mono text-zinc-500">
                    WWCASQL01 &middot; PostgreSQL
                  </div>
                  <h3 className="text-sm font-semibold text-zinc-100">
                    Orders &amp; Customer Join
                  </h3>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    Fetch all order rows paired with customer names sorted deterministically by primary key.
                  </p>
                </div>

                <div className="space-y-2 text-[11px] font-mono">
                  <div className="rounded border border-zinc-800/80 bg-zinc-950/60 p-2.5 space-y-1">
                    <div className="text-zinc-200 font-medium">orders</div>
                    <div className="text-zinc-500">order_id (int, pk)</div>
                    <div className="text-zinc-500">customer_id (int, fk)</div>
                    <div className="text-zinc-500">amount (numeric)</div>
                  </div>
                  <div className="rounded border border-zinc-800/80 bg-zinc-950/60 p-2.5 space-y-1">
                    <div className="text-zinc-200 font-medium">customers</div>
                    <div className="text-zinc-500">customer_id (int, pk)</div>
                    <div className="text-zinc-500">customer_name (text)</div>
                  </div>
                </div>
              </div>
            )}

            <div className="pt-3 border-t border-zinc-800/70 text-[11px] text-zinc-500">
              {scenario === "java"
                ? "Click a target file above to inspect its diff"
                : "Captured directly from active page DOM"}
            </div>
          </div>

          {/* Column 2: Code Editor Buffer (Shiki vesper highlighted) */}
          <div className="lg:col-span-6 border-b lg:border-b-0 lg:border-r border-zinc-800/80 bg-[#101012] flex flex-col min-w-0">
            {/* Editor Tab Strip */}
            <div className="h-9 px-3 border-b border-zinc-800/80 bg-[#0d0d10] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-zinc-900 border border-zinc-800 text-xs font-mono text-zinc-200">
                  <FileCode2 className="w-3.5 h-3.5 text-zinc-400" />
                  <span className="truncate">{activeFilename}</span>
                </div>
                {isSyncedBuffer ? (
                  <span className="text-[11px] text-emerald-400 font-mono">
                    {justInjected ? "Synced now" : "FastAC output"}
                  </span>
                ) : (
                  <span className="text-[11px] text-zinc-500 font-mono">
                    Starter template
                  </span>
                )}
              </div>

              {(scenario === "cpp" || scenario === "sql") && (
                <button
                  type="button"
                  onClick={handleToggleStarter}
                  className="inline-flex items-center gap-1 text-[11px] text-zinc-400 hover:text-zinc-100 transition-colors cursor-pointer shrink-0"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>{isSyncedBuffer ? "Show starter" : "Show solution"}</span>
                </button>
              )}
            </div>

            {/* Code Canvas */}
            <div className="flex-1 p-4 overflow-x-auto fastac-shiki">
              <AnimatePresence mode="wait">
                <motion.div
                  key={`${scenario}-${activeFilename}-${isSyncedBuffer ? "solved" : "starter"}`}
                  initial={{ opacity: 0.4, y: 2 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0.4 }}
                  transition={{ duration: 0.16, ease: "easeOut" }}
                  dangerouslySetInnerHTML={{ __html: activeHtml }}
                />
              </AnimatePresence>
            </div>
          </div>

          {/* Column 3: FastAC Chrome Side Panel */}
          <div className="lg:col-span-3 bg-[#0d0d10] p-3.5 flex flex-col justify-between gap-4">
            <div className="space-y-3">
              {/* Side Panel Header */}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-5 w-5 items-center justify-center rounded border border-zinc-700 bg-zinc-900 font-mono text-[10px] text-zinc-200">
                    F
                  </span>
                  <span className="text-xs font-semibold text-zinc-100">
                    FastAC
                  </span>
                </div>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 text-[10px] font-medium text-emerald-400">
                  <Check className="w-2.5 h-2.5" />
                  Ready
                </span>
              </div>

              {/* Practice | Assistant | Clipboard Segmented Control */}
              <div className="grid grid-cols-3 rounded-lg border border-zinc-800 bg-zinc-950 p-0.5 text-[11px]">
                {(
                  [
                    { id: "practice", label: "Practice" },
                    { id: "assistant", label: "Assistant" },
                    { id: "clipboard", label: "Clipboard" },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setPanelTab(item.id)}
                    className={cn(
                      "py-1.5 rounded-md font-medium transition-colors cursor-pointer",
                      panelTab === item.id
                        ? "bg-zinc-800 text-zinc-100"
                        : "text-zinc-500 hover:text-zinc-300"
                    )}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              {/* Side Panel Tab Body */}
              {panelTab === "practice" && (
                <div className="space-y-3">
                  <div className="rounded-lg border border-zinc-800/90 bg-zinc-950/70 p-2.5 space-y-2">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-zinc-500">Target</span>
                      <span className="font-mono text-zinc-200 truncate max-w-[140px]">
                        {activeFilename}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-zinc-500">Complexity</span>
                      <span className="font-mono text-zinc-300">
                        {scenario === "cpp"
                          ? "O(N log N) · O(N)"
                          : scenario === "java"
                            ? "2 files · 0 errors"
                            : "Indexed join"}
                      </span>
                    </div>
                  </div>

                  <p className="text-[11px] text-zinc-400 leading-relaxed">
                    {scenario === "cpp"
                      ? "Fast I/O enabled and exact bounds preserved without breaking editor brackets."
                      : scenario === "java"
                        ? "Spring Security filter & config synthesized across unopened files. Untouched project modules skipped."
                        : "Ordered explicitly by primary key to match deterministic test evaluation."}
                  </p>

                  {scenario === "java" && (
                    <div className="space-y-2">
                      <button
                        type="button"
                        onClick={() => setShowZipPreview((prev) => !prev)}
                        className="w-full h-8 px-3 rounded-md border border-zinc-800 bg-zinc-900 hover:bg-zinc-800/80 text-zinc-200 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Download edited ZIP (2)
                      </button>

                      {showZipPreview && (
                        <div className="rounded-md border border-zinc-800 bg-zinc-950 p-2.5 text-[11px] space-y-1 font-mono">
                          <div className="text-zinc-400">
                            clprb01-edited.zip
                          </div>
                          <div className="text-zinc-200 pl-2">
                            &#x251C; JwtAuthFilter.java
                          </div>
                          <div className="text-zinc-200 pl-2">
                            &#x2514; SecurityConfig.java
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {panelTab === "assistant" && (
                <div className="space-y-2.5">
                  <div className="rounded-lg border border-zinc-800 bg-zinc-950/80 p-2.5 space-y-1.5 text-[11px]">
                    <div className="flex items-center gap-1.5 text-zinc-300 font-medium">
                      <MessageSquareCode className="w-3.5 h-3.5 text-zinc-400" />
                      Error diagnosis
                    </div>
                    <p className="text-zinc-400 leading-relaxed">
                      Test 4 expected HTTP 200 on DELETE, controller returned 204. Patch queued on target file only.
                    </p>
                  </div>
                  <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-2 text-[11px] text-zinc-400 flex items-center gap-2">
                    <Terminal className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                    <span>Ask Assistant to adjust status codes or edge cases</span>
                  </div>
                </div>
              )}

              {panelTab === "clipboard" && (
                <div className="space-y-2.5">
                  <p className="text-[11px] text-zinc-400 leading-relaxed">
                    Reads the complete scrolled editor model instead of truncating at visible DOM lines.
                  </p>
                  <button
                    type="button"
                    onClick={handleClipboardCopy}
                    className="w-full h-8 px-3 rounded-md border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 text-zinc-200 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    {clipboardCopied ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        Copied full buffer
                      </>
                    ) : (
                      <>
                        <ClipboardCopy className="w-3.5 h-3.5" />
                        Copy full editor buffer
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>

            {/* Bottom Action Bar */}
            <div className="pt-3 border-t border-zinc-800/80 space-y-2">
              <button
                type="button"
                onClick={handleInject}
                className="w-full h-9 px-3 rounded-md bg-zinc-50 hover:bg-white text-zinc-950 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                {justInjected ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    Inserted cleanly
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5" />
                    Replace in {activeFilename}
                  </>
                )}
              </button>
              <div className="flex items-center justify-between text-[10px] font-mono text-zinc-500">
                <span className="inline-flex items-center gap-1">
                  <Terminal className="w-3 h-3" />
                  Cloud connected
                </span>
                <span>Target matched</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
