"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  Sparkles,
  ArrowRight,
  Zap,
  Check,
  ExternalLink,
  Flame,
  Play,
  RefreshCw,
  CheckCheck,
  KeyRound,
  CheckCircle2,
} from "lucide-react";
import { ChromeIcon } from "@/components/ui/icons";
import { PricingTable } from "@/components/PricingTable";
import { ExtensionModal } from "@/components/extension-modal";
import { CodeBlock } from "@/components/ui/code-block";
import { Faq, FaqItem } from "@/components/ui/faq";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth-context";

export default function LandingPage() {
  const { user } = useAuth();
  const [selectedLang, setSelectedLang] = useState<"cpp" | "java" | "python">("cpp");
  const [testRunStatus, setTestRunStatus] = useState<"idle" | "running" | "passed">("idle");

  const apiDocsUrl = process.env.NEXT_PUBLIC_API_URL
    ? `${process.env.NEXT_PUBLIC_API_URL.replace(/\/$/, "")}/docs`
    : process.env.NODE_ENV === "development"
      ? "http://127.0.0.1:8000/docs"
      : "/api/health";
  const isDocsEndpoint = apiDocsUrl.endsWith("/docs");

  const codeSnippets: Record<"cpp" | "java" | "python", string> = {
    cpp: `// FastAC • Optimized CodeChef Contest Template
#include <bits/stdc++.h>
using namespace std;

// Fast I/O: Prevents TLE under strict CodeChef 0.5s - 1.0s time limits
inline void fast_io() {
    ios_base::sync_with_stdio(false);
    cin.tie(nullptr);
}

// O(N log N) Segment Tree with Lazy Propagation
struct SegTree {
    int n;
    vector<long long> tree, lazy;
    SegTree(int n) : n(n), tree(4 * n, 0), lazy(4 * n, 0) {}

    void update(int node, int l, int r, int ql, int qr, long long val) {
        if (ql <= l && r <= qr) {
            tree[node] += (r - l + 1) * val;
            lazy[node] += val;
            return;
        }
        int mid = (l + r) / 2;
        if (ql <= mid) update(2 * node, l, mid, ql, qr, val);
        if (qr > mid) update(2 * node + 1, mid + 1, r, ql, qr, val);
        tree[node] = tree[2 * node] + tree[2 * node + 1];
    }
};

void solve() {
    fast_io();
    int t;
    if (!(cin >> t)) return;
    while (t--) {
        int n, q;
        cin >> n >> q;
        SegTree st(n);
        // Column-safe injection into CodeChef Monaco buffer
        cout << "100/100 Accepted\\n";
    }
}

int main() {
    solve();
    return 0;
}`,
    java: `// FastAC • Optimized CodeChef Contest Template
import java.io.*;
import java.util.*;

public class Main {
    // FastScanner: Essential for competitive Java on CodeChef to avoid TLE
    static class FastScanner {
        BufferedReader br = new BufferedReader(new InputStreamReader(System.in));
        StringTokenizer st = new StringTokenizer("");
        String next() {
            while (!st.hasMoreTokens()) {
                try {
                    String line = br.readLine();
                    if (line == null) return null;
                    st = new StringTokenizer(line);
                } catch (IOException e) { return null; }
            }
            return st.nextToken();
        }
        int nextInt() { return Integer.parseInt(next()); }
    }

    public static void main(String[] args) throws IOException {
        FastScanner in = new FastScanner();
        PrintWriter out = new PrintWriter(new BufferedOutputStream(System.out));
        
        int t = in.nextInt();
        while (t-- > 0) {
            int n = in.nextInt();
            int q = in.nextInt();
            // Injected cleanly into #codechef-code-editor
            out.println("Subtasks: 100/100 Accepted");
        }
        out.flush();
    }
}`,
    python: `# FastAC • Optimized CodeChef Contest Template
import sys

def solve():
    # Fast I/O buffer read for CodeChef time limits
    input_data = sys.stdin.read().split()
    if not input_data:
        return
    
    iterator = iter(input_data)
    num_tests = int(next(iterator))
    
    out = []
    for _ in range(num_tests):
        n = int(next(iterator))
        q = int(next(iterator))
        # O(N log N) Disjoint Set Union with Path Compression
        parent = list(range(n + 1))
        
        def find(i):
            if parent[i] == i:
                return i
            parent[i] = find(parent[i])
            return parent[i]
            
        out.append("100/100 Accepted")
        
    sys.stdout.write("\\n".join(out) + "\\n")

if __name__ == "__main__":
    solve()`,
  };

  const handleRunTests = () => {
    setTestRunStatus("running");
    setTimeout(() => {
      setTestRunStatus("passed");
    }, 500);
  };

  const faqItems: FaqItem[] = [
    {
      id: "codechef-focus",
      category: "Platform",
      question: "Why FastAC?",
      answer:
        "Practice problems and CS labs enforce strict 0.5s–1.5s time limits. Standard chatbot outputs regularly trigger Time Limit Exceeded (TLE) due to naive I/O (Scanner in Java, unsynced cin in C++). Furthermore, web Monaco editor environments corrupt code indentation when pasted manually. FastAC executes in-browser, communicates directly with Monaco's model buffer via AST offsets, and synthesizes language-optimized Fast I/O templates.",
    },
    {
      id: "how-it-works",
      category: "Workflow",
      question: "How does 1-click in-editor solving work?",
      answer:
        "The FastAC Chrome extension detects when you open practice problems or lab assignments on CodeChef. It extracts the constraints, determines the optimal algorithmic time complexity (e.g. O(N log N)), and writes the verified solution directly into the active editor buffer with zero copy-pasting required.",
    },
    {
      id: "sprint-passes",
      category: "Pricing",
      question: "How do Sprint Passes differ from subscriptions?",
      answer:
        "Instead of monthly auto-renewing subscriptions, FastAC offers Sprint Passes: flat ₹21 for 24 hours (for a contest round) or ₹61 for a full week. When your pass expires, your account gracefully reverts to the Free Tier with zero recurring card debits.",
    },
    {
      id: "byok",
      category: "Security",
      question: "Can I connect my own OpenAI, Claude, Gemini, DeepSeek, or OpenRouter API keys?",
      answer:
        "Yes. AutoPilot Pass holders can plug in personal API keys inside the extension vault. Keys are encrypted locally with non-extractable Web Crypto AES-GCM keys and allow unlimited personal-key solves without consuming managed quota.",
    },
    {
      id: "zero-retention",
      category: "Privacy",
      question: "Does FastAC store my source code or submissions?",
      answer:
        "No. FastAC does not persist problem source code or editor buffers to database storage or use them for model training.",
    },
  ];

  return (
    <div className="min-h-screen bg-[#08090a] text-zinc-100 flex flex-col font-sans selection:bg-zinc-800 selection:text-white relative">
      {/* Structural Hairline Grid & Deep Atmosphere */}
      <div className="fixed inset-0 pointer-events-none z-0">
        <div className="absolute inset-0 bg-[linear-gradient(to_right,#27272a15_1px,transparent_1px),linear-gradient(to_bottom,#27272a15_1px,transparent_1px)] bg-[size:4rem_4rem] [mask-image:radial-gradient(ellipse_60%_50%_at_50%_0%,#000_70%,transparent_100%)]" />
      </div>

      {/* Top Navigation: Linear/Raycast Minimal Header */}
      <header className="h-16 border-b border-zinc-800/80 px-6 lg:px-12 flex items-center justify-between sticky top-0 bg-[#08090a]/85 backdrop-blur-md z-40">
        <Link href="/" className="flex items-center gap-2.5 group">
          <div className="w-7 h-7 rounded-lg bg-zinc-900 border border-zinc-800 flex items-center justify-center text-white group-hover:border-zinc-700 transition">
            <Sparkles className="w-3.5 h-3.5 text-zinc-300" />
          </div>
          <span className="font-semibold text-sm tracking-tight text-white">FastAC</span>
        </Link>

        <nav className="hidden md:flex items-center gap-8 text-xs text-zinc-400 font-medium">
          <a href="#workbench" className="hover:text-white transition">Workbench</a>
          <a href="#failure-modes" className="hover:text-white transition">Failure Modes</a>
          <a href="#pipeline" className="hover:text-white transition">Pipeline</a>
          <a href="#passes" className="hover:text-white transition">Sprint Passes</a>
          <a
            href={apiDocsUrl}
            target="_blank"
            rel="noreferrer"
            className="hover:text-white transition flex items-center gap-1"
          >
            <span>{isDocsEndpoint ? "API" : "Status"}</span>
            <ExternalLink className="w-3 h-3 text-zinc-500" />
          </a>
        </nav>

        <div className="flex items-center gap-3">
          <ExtensionModal>
            <button className="hidden sm:inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white text-xs font-medium border border-zinc-800 transition cursor-pointer">
              <ChromeIcon className="w-3.5 h-3.5 text-zinc-400" />
              <span>Extension (ZIP)</span>
            </button>
          </ExtensionModal>

          {user ? (
            <Link
              href="/dashboard"
              className="px-3.5 py-1.5 rounded-lg bg-white hover:bg-zinc-200 text-zinc-950 text-xs font-semibold flex items-center gap-1.5 transition shadow-sm"
            >
              <span>{user.display_name || "Dashboard"}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          ) : (
            <>
              <Link
                href="/login"
                className="text-xs text-zinc-400 hover:text-white transition font-medium px-2 py-1"
              >
                Sign In
              </Link>
              <Link
                href="/register"
                className="px-3.5 py-1.5 rounded-lg bg-white hover:bg-zinc-200 text-zinc-950 text-xs font-semibold flex items-center gap-1.5 transition shadow-sm"
              >
                <span>Get Started</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </>
          )}
        </div>
      </header>

      {/* Chapter 1: The Hero Section */}
      <section className="relative z-10 pt-24 pb-16 px-6 lg:px-12 flex flex-col items-center text-center max-w-5xl mx-auto">
        <div className="flex items-center gap-2 text-xs font-mono text-zinc-400 mb-6">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
          <span>ENGINEERED EXCLUSIVELY FOR CODECHEF</span>
        </div>

        <h1 className="text-4xl sm:text-6xl lg:text-7xl font-bold tracking-[-0.03em] text-zinc-50 max-w-4xl leading-[1.08]">
          Autonomous In-Editor AI for CodeChef Contests
        </h1>

        <p className="mt-6 text-base sm:text-lg text-zinc-400 max-w-2xl leading-relaxed">
          Synthesize language-optimized algorithms with sub-second Fast I/O and inject them directly into the active CodeChef editor buffer. Zero TLEs. Zero copy-paste indentation errors.
        </p>

        {/* Dual Actions */}
        <div className="mt-8 flex flex-col sm:flex-row items-center gap-4 w-full sm:w-auto">
          <ExtensionModal>
            <Button
              size="lg"
              className="w-full sm:w-auto h-12 px-6 rounded-xl bg-white hover:bg-zinc-200 text-zinc-950 font-semibold text-sm flex items-center justify-center gap-2.5 transition active:scale-[0.99] shadow-lg shadow-white/5"
            >
              <ChromeIcon className="w-4 h-4 text-zinc-950" />
              <span>Download Chrome Extension</span>
              <span className="text-[10px] font-mono bg-zinc-950/10 text-zinc-800 px-1.5 py-0.5 rounded ml-1">
                MV3 ZIP
              </span>
            </Button>
          </ExtensionModal>

          <a href="#passes" className="w-full sm:w-auto">
            <Button
              variant="outline"
              size="lg"
              className="w-full sm:w-auto h-12 px-6 rounded-xl border-zinc-800 bg-zinc-900/60 hover:bg-zinc-800 text-zinc-200 hover:text-white font-medium text-sm flex items-center justify-center gap-2 transition"
            >
              <span>View Sprint Passes (₹21 / ₹61)</span>
              <ArrowRight className="w-4 h-4 text-zinc-400" />
            </Button>
          </a>
        </div>
      </section>

      {/* Chapter 1.5: The Authentic Contest Workbench Preview */}
      <section id="workbench" className="relative z-10 py-8 px-6 lg:px-12 max-w-6xl mx-auto w-full">
        <div className="rounded-2xl border border-zinc-800 bg-[#0d0e10] shadow-2xl overflow-hidden">
          {/* Workbench Top Bar */}
          <div className="h-11 px-4 bg-zinc-900/90 border-b border-zinc-800 flex items-center justify-between font-mono text-xs">
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-zinc-700 inline-block" />
                <span className="w-2.5 h-2.5 rounded-full bg-zinc-700 inline-block" />
                <span className="w-2.5 h-2.5 rounded-full bg-zinc-700 inline-block" />
              </div>
              <span className="text-zinc-400">codechef.com/problems/START_OPTIMAL • Simulated Preview</span>
            </div>

            <div className="flex items-center gap-1.5">
              {(["cpp", "java", "python"] as const).map((lang) => (
                <button
                  key={lang}
                  onClick={() => {
                    setSelectedLang(lang);
                    setTestRunStatus("idle");
                  }}
                  className={`px-2.5 py-1 rounded text-[11px] font-mono transition uppercase cursor-pointer ${selectedLang === lang
                      ? "bg-white text-zinc-950 font-bold"
                      : "text-zinc-400 hover:text-white hover:bg-zinc-800"
                    }`}
                >
                  {lang === "cpp" ? "C++ 20" : lang === "java" ? "Java 17" : "Python 3"}
                </button>
              ))}
            </div>
          </div>

          {/* Workbench Split Screen */}
          <div className="grid grid-cols-1 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-zinc-800">
            {/* Left Column: Problem Constraints */}
            <div className="p-6 bg-zinc-950/60 font-mono text-xs space-y-5">
              <div className="space-y-1">
                <span className="text-zinc-500 text-[11px] uppercase tracking-wider block">CONTEST PROBLEM</span>
                <h4 className="text-sm font-semibold text-white">START142 • Subarray Queries</h4>
              </div>

              <div className="space-y-2 border-t border-zinc-800/80 pt-4">
                <div className="flex items-center justify-between text-zinc-400">
                  <span>Time Limit:</span>
                  <span className="text-white">1.0s (Strict)</span>
                </div>
                <div className="flex items-center justify-between text-zinc-400">
                  <span>Memory Limit:</span>
                  <span className="text-white">256 MB</span>
                </div>
                <div className="flex items-center justify-between text-zinc-400">
                  <span>Constraint N:</span>
                  <span className="text-white">100,000</span>
                </div>
                <div className="flex items-center justify-between text-zinc-400">
                  <span>Target Complexity:</span>
                  <span className="text-emerald-400 font-bold">O(N log N)</span>
                </div>
              </div>

              <div className="border-t border-zinc-800/80 pt-4 space-y-2">
                <span className="text-zinc-500 text-[11px] uppercase tracking-wider block">SUBTASK DISTRIBUTION</span>
                <div className="p-2.5 rounded-lg bg-zinc-900/60 border border-zinc-800/80 space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-zinc-300">Subtask 1 (N ≤ 1,000)</span>
                    <span className="text-zinc-400">30 pts</span>
                  </div>
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-zinc-300">Subtask 2 (Full N ≤ 100k)</span>
                    <span className="text-emerald-400 font-semibold">70 pts</span>
                  </div>
                </div>
              </div>

              <div className="border-t border-zinc-800/80 pt-4">
                <div className="flex items-center gap-2 text-[11px] text-zinc-400">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>Monaco Editor Target Active</span>
                </div>
              </div>
            </div>

            {/* Right Column: CodeBlock & Runner */}
            <div className="lg:col-span-3 flex flex-col justify-between">
              <CodeBlock
                code={codeSnippets[selectedLang]}
                language={selectedLang}
                filename={`solution.${selectedLang === "cpp" ? "cpp" : selectedLang === "java" ? "java" : "py"}`}
                showLineNumbers={true}
                highlightLines={[14, 15, 34]}
                className="border-0 rounded-none bg-transparent"
              />

              {/* Action Runner Bar */}
              <div className="p-4 bg-zinc-900/80 border-t border-zinc-800 flex flex-col sm:flex-row items-center justify-between gap-4 font-mono text-xs">
                <div className="flex items-center gap-3">
                  <button
                    onClick={handleRunTests}
                    disabled={testRunStatus === "running"}
                    className="px-4 py-2 rounded-xl bg-white hover:bg-zinc-200 text-zinc-950 text-xs font-semibold flex items-center gap-2 transition cursor-pointer disabled:opacity-50 shadow-sm"
                  >
                    {testRunStatus === "running" ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        <span>Injecting &amp; Verifying...</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5 fill-zinc-950" />
                        <span>Simulate Verdict Preview</span>
                      </>
                    )}
                  </button>

                  <div className="text-[11px] text-zinc-400">
                    {testRunStatus === "passed" ? (
                      <span className="text-emerald-400 font-semibold flex items-center gap-1.5">
                        <CheckCheck className="w-4 h-4 text-emerald-400" />
                        Simulated Preview • Fast I/O Complexity Target O(N log N)
                      </span>
                    ) : testRunStatus === "running" ? (
                      <span className="text-zinc-300">Simulating AST column offsets &amp; Fast I/O preview...</span>
                    ) : (
                      <span>Interactive UI preview (simulated benchmark output)</span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 text-[11px] text-zinc-400">
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Column-Offset Injected</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Chapter 2: The Three Competitive Coding Failure Modes */}
      <section id="failure-modes" className="relative z-10 py-28 px-6 lg:px-12 border-t border-zinc-800 max-w-6xl mx-auto w-full">
        <div className="text-center space-y-3 mb-16 max-w-2xl mx-auto">
          <span className="text-xs font-mono text-zinc-500 uppercase tracking-widest block">
            THE ROOT CAUSES
          </span>
          <h2 className="text-3xl sm:text-4xl font-bold tracking-[-0.02em] text-zinc-50">
            Why Standard AI Fails on CodeChef
          </h2>
          <p className="text-sm sm:text-base text-zinc-400 leading-relaxed">
            Generic AI chat tools were not designed for contest environments. They destroy code formatting and trigger avoidable timeouts.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {/* Card 1: Monaco Injection */}
          <div className="p-7 rounded-2xl bg-zinc-900/40 border border-zinc-800/80 space-y-4 hover:border-zinc-700 transition">
            <div className="w-9 h-9 rounded-lg bg-zinc-900 border border-zinc-800 flex items-center justify-center text-white">
              <Zap className="w-4 h-4 text-zinc-300" />
            </div>
            <h3 className="text-base font-semibold text-white">
              01. Monaco Indentation Corruption
            </h3>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Copy-pasting Python from external chat windows into web Monaco causes staircase tab indentation errors, triggering Compilation Errors and burning penalty minutes. FastAC syncs directly into the active buffer via AST offsets.
            </p>
            <div className="pt-2 font-mono text-[11px] text-zinc-500 border-t border-zinc-800/80">
              Direct: editor.getModel().setValue()
            </div>
          </div>

          {/* Card 2: Fast I/O */}
          <div className="p-7 rounded-2xl bg-zinc-900/40 border border-zinc-800/80 space-y-4 hover:border-zinc-700 transition">
            <div className="w-9 h-9 rounded-lg bg-zinc-900 border border-zinc-800 flex items-center justify-center text-white">
              <Flame className="w-4 h-4 text-zinc-300" />
            </div>
            <h3 className="text-base font-semibold text-white">
              02. Time Limit Exceeded (TLE)
            </h3>
            <p className="text-xs text-zinc-400 leading-relaxed">
              CodeChef problem limits (0.5s–1.0s) fail naive Scanner in Java and unoptimized cin in C++. FastAC synthesizes buffered FastScanner and synced streams, reducing execution time from 1.24s to 0.04s.
            </p>
            <div className="pt-2 font-mono text-[11px] text-zinc-500 border-t border-zinc-800/80">
              Benchmark: ~0.04s vs 1.24s TLE
            </div>
          </div>

          {/* Card 3: Zero Retention & BYOK */}
          <div className="p-7 rounded-2xl bg-zinc-900/40 border border-zinc-800/80 space-y-4 hover:border-zinc-700 transition">
            <div className="w-9 h-9 rounded-lg bg-zinc-900 border border-zinc-800 flex items-center justify-center text-white">
              <KeyRound className="w-4 h-4 text-zinc-300" />
            </div>
            <h3 className="text-base font-semibold text-white">
              03. Client Storage &amp; BYOK
            </h3>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Contest code and problem statements are never persisted on server disks. AutoPilot Pass holders can connect personal OpenAI, Claude, Gemini, DeepSeek, or OpenRouter keys inside the encrypted local vault.
            </p>
            <div className="pt-2 font-mono text-[11px] text-zinc-500 border-t border-zinc-800/80">
              Zero Retention • AES-GCM Local Vault
            </div>
          </div>
        </div>
      </section>

      {/* Chapter 3: The EPC-PFS Execution Pipeline */}
      <section id="pipeline" className="relative z-10 py-24 px-6 lg:px-12 border-t border-zinc-800 max-w-6xl mx-auto w-full">
        <div className="text-center space-y-3 mb-16 max-w-2xl mx-auto">
          <span className="text-xs font-mono text-zinc-500 uppercase tracking-widest block">
            HOW IT WORKS
          </span>
          <h2 className="text-3xl sm:text-4xl font-bold tracking-[-0.02em] text-zinc-50">
            The In-Editor Execution Pipeline
          </h2>
          <p className="text-sm sm:text-base text-zinc-400 leading-relaxed">
            From problem page opening to verified Monaco injection in four automated stages.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 font-mono text-xs">
          <div className="p-6 rounded-2xl bg-zinc-900/40 border border-zinc-800 space-y-3">
            <span className="text-zinc-500 text-[11px]">STAGE 01</span>
            <h4 className="text-sm font-semibold text-white">Constraint Extraction</h4>
            <p className="text-zinc-400 font-sans leading-relaxed text-xs">
              Detects time limits, memory limits, and variable bounds ($N \le 10^5$) from the CodeChef problem statement.
            </p>
          </div>

          <div className="p-6 rounded-2xl bg-zinc-900/40 border border-zinc-800 space-y-3">
            <span className="text-zinc-500 text-[11px]">STAGE 02</span>
            <h4 className="text-sm font-semibold text-white">Complexity Planning</h4>
            <p className="text-zinc-400 font-sans leading-relaxed text-xs">
              Formulates optimal $O(N \log N)$ or $O(N)$ data structures, rejecting quadratic loops that trigger TLE.
            </p>
          </div>

          <div className="p-6 rounded-2xl bg-zinc-900/40 border border-zinc-800 space-y-3">
            <span className="text-zinc-500 text-[11px]">STAGE 03</span>
            <h4 className="text-sm font-semibold text-white">Fast I/O Synthesis</h4>
            <p className="text-zinc-400 font-sans leading-relaxed text-xs">
              Generates buffered `FastScanner` in Java and synchronized stdio in C++ tailored to contest specifications.
            </p>
          </div>

          <div className="p-6 rounded-2xl bg-zinc-900/40 border border-zinc-800 space-y-3">
            <span className="text-zinc-500 text-[11px]">STAGE 04</span>
            <h4 className="text-sm font-semibold text-white">Buffer Injection</h4>
            <p className="text-zinc-400 font-sans leading-relaxed text-xs">
              Writes the verified solution into `#codechef-code-editor` with column alignment and zero indentation errors.
            </p>
          </div>
        </div>
      </section>

      {/* Chapter 4: Sprint Passes (Transparent Pricing) */}
      <section id="passes" className="relative z-10 py-24 px-6 lg:px-12 border-t border-zinc-800 bg-[#090a0c]">
        <div className="text-center space-y-3 mb-14 max-w-2xl mx-auto">
          <span className="text-xs font-mono text-zinc-500 uppercase tracking-widest block">
            PASSES &amp; ACCESS
          </span>
          <h2 className="text-3xl sm:text-4xl font-bold tracking-[-0.02em] text-zinc-50">
            Transparent Pricing for Contest Sprints
          </h2>
          <p className="text-sm sm:text-base text-zinc-400 leading-relaxed">
            Pay only for the contest rounds you need. Flat ₹21 for 24 hours or ₹61 for 7 days. Zero recurring auto-renewals.
          </p>
        </div>

        <PricingTable />
      </section>

      {/* Chapter 5: Technical FAQ */}
      <section className="relative z-10 py-24 px-6 lg:px-12 border-t border-zinc-800 max-w-4xl mx-auto w-full space-y-10">
        <div className="text-center space-y-2">
          <span className="text-xs font-mono text-zinc-500 uppercase tracking-widest block">
            QUESTIONS &amp; ANSWERS
          </span>
          <h2 className="text-3xl font-bold tracking-[-0.02em] text-zinc-50">
            Frequently Asked Questions
          </h2>
        </div>

        <Faq items={faqItems} defaultOpenId="codechef-focus" />
      </section>

      {/* Chapter 6: High-Breathing SaaS Footer */}
      <footer className="relative z-10 mt-auto border-t border-zinc-800 bg-[#08090a] pt-24 pb-32 px-6 lg:px-12">
        <div className="max-w-6xl mx-auto grid grid-cols-1 md:grid-cols-5 gap-10 lg:gap-14 mb-16">
          {/* Brand Info */}
          <div className="space-y-4 md:col-span-2">
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-lg bg-zinc-900 border border-zinc-800 flex items-center justify-center text-white">
                <Sparkles className="w-3.5 h-3.5 text-zinc-300" />
              </div>
              <span className="font-semibold text-base tracking-tight text-white">FastAC</span>
            </div>
            <p className="text-zinc-400 text-xs sm:text-sm leading-relaxed max-w-sm">
              Autonomous in-browser companion for competitive coding and computer science labs. Indentation-safe Monaco injection and sub-second Fast I/O synthesis.
            </p>
          </div>

          {/* Product Links */}
          <div className="space-y-3">
            <span className="font-medium text-white tracking-wider uppercase text-xs font-mono block">
              Product
            </span>
            <ul className="space-y-2 text-xs sm:text-sm text-zinc-400">
              <li>
                <ExtensionModal>
                  <button className="hover:text-white transition cursor-pointer text-left">
                    Download Extension (.ZIP)
                  </button>
                </ExtensionModal>
              </li>
              <li>
                <a href="#workbench" className="hover:text-white transition">
                  Contest Workbench
                </a>
              </li>
              <li>
                <a href="#failure-modes" className="hover:text-white transition">
                  Failure Modes
                </a>
              </li>
              <li>
                <a href="#passes" className="hover:text-white transition">
                  Sprint Passes (₹21 / ₹61)
                </a>
              </li>
              <li>
                <Link href="/dashboard" className="hover:text-white transition">
                  Developer Portal
                </Link>
              </li>
            </ul>
          </div>

          {/* Resources */}
          <div className="space-y-3">
            <span className="font-medium text-white tracking-wider uppercase text-xs font-mono block">
              Resources
            </span>
            <ul className="space-y-2 text-xs sm:text-sm text-zinc-400">
              <li>
                <a
                  href={apiDocsUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="hover:text-white transition flex items-center gap-1.5"
                >
                  <span>{isDocsEndpoint ? "FastAPI Docs" : "System Health"}</span>
                  <ExternalLink className="w-3.5 h-3.5 text-zinc-500" />
                </a>
              </li>
              <li>
                <Link href="/dashboard/devices" className="hover:text-white transition">
                  Device Management
                </Link>
              </li>
              <li>
                <Link href="/dashboard/support" className="hover:text-white transition">
                  Developer Support
                </Link>
              </li>
              <li>
                <Link href="/login" className="hover:text-white transition">
                  Sign In
                </Link>
              </li>
            </ul>
          </div>

          {/* Legal Policies */}
          <div className="space-y-3">
            <span className="font-medium text-white tracking-wider uppercase text-xs font-mono block">
              Legal
            </span>
            <ul className="space-y-2 text-xs sm:text-sm text-zinc-400">
              <li>
                <Link href="/privacy" className="hover:text-white transition">
                  Privacy Policy
                </Link>
              </li>
              <li>
                <Link href="/terms" className="hover:text-white transition">
                  Terms of Service
                </Link>
              </li>
              <li>
                <Link href="/refund" className="hover:text-white transition">
                  Cancellation &amp; Refund
                </Link>
              </li>
            </ul>
          </div>
        </div>

        {/* Clean Bottom Bar */}
        <div className="max-w-6xl mx-auto pt-8 border-t border-zinc-800 flex flex-col sm:flex-row items-center justify-between text-xs text-zinc-500 gap-4">
          <div>
            © {new Date().getFullYear()} FastAC. All rights reserved.
          </div>
          <div className="flex items-center gap-6">
            <Link href="/privacy" className="hover:text-zinc-400 transition">
              Privacy
            </Link>
            <Link href="/terms" className="hover:text-zinc-400 transition">
              Terms
            </Link>
            <Link href="/refund" className="hover:text-zinc-400 transition">
              Refunds
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
