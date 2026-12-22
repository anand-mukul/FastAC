"use client";

import { useRef, useState } from "react";
import {
  Check,
  Copy,
  Download,
  FileCode2,
  Code2,
  Undo2,
  FilePenLine,
} from "lucide-react";
import { BrandMark } from "@/components/brand-mark";

interface ShowcaseSnippets {
  cppSolvedHtml: string;
  cppStarterHtml: string;
  javaCartHtml: string;
  javaItemHtml: string;
  sqlQueryHtml: string;
  sqlStarterHtml: string;
}

type Scenario = "cpp" | "java" | "sql";
type Stage = "starter" | "solved" | "applied";

const examples: Record<
  Scenario,
  {
    name: string;
    context: string;
    problem: string;
    summary: string;
    files: string[];
  }
> = {
  cpp: {
    name: "C++",
    context: "CodeChef · Ace Editor",
    problem: "Find the difference between the largest and smallest array values.",
    summary: "O(n) time · O(1) space. Avoids overflow by casting to long long.",
    files: ["solution.cpp"],
  },
  java: {
    name: "Java",
    context: "Cloud Labs · Monaco IDE",
    problem: "Calculate the total cost of items in a shopping cart.",
    summary: "Splits cart and line-item pricing across two files in paise.",
    files: ["Cart.java", "Item.java"],
  },
  sql: {
    name: "SQL",
    context: "CodeChef · Monaco IDE",
    problem:
      "List every order with the customer name, including unmatched rows.",
    summary: "LEFT JOIN preserves orders without a matching customer.",
    files: ["query.sql"],
  },
};

export function WorkspaceMockup({ snippets }: { snippets: ShowcaseSnippets }) {
  const [scenario, setScenario] = useState<Scenario>("cpp");
  const [fileIndex, setFileIndex] = useState(0);
  const [stage, setStage] = useState<Stage>("starter");
  const [showZip, setShowZip] = useState(false);
  const [copied, setCopied] = useState(false);
  const codeRef = useRef<HTMLDivElement>(null);

  const example = examples[scenario];
  const isMultiFile = example.files.length > 1;
  const activeFile = example.files[fileIndex] ?? example.files[0];
  const showingStarter = !isMultiFile && stage === "starter";
  const isApplied = !isMultiFile && stage === "applied";

  const codeHtml =
    scenario === "cpp"
      ? showingStarter
        ? snippets.cppStarterHtml
        : snippets.cppSolvedHtml
      : scenario === "java"
        ? fileIndex === 1
          ? snippets.javaItemHtml
          : snippets.javaCartHtml
        : showingStarter
          ? snippets.sqlStarterHtml
          : snippets.sqlQueryHtml;

  function selectScenario(next: Scenario) {
    setScenario(next);
    setFileIndex(0);
    setStage(next === "java" ? "solved" : "starter");
    setShowZip(false);
    setCopied(false);
  }

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(codeRef.current?.textContent ?? "");
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }

  const footerNote = isMultiFile && showZip
    ? `cart.zip · ${example.files.join(", ")}`
    : showingStarter
      ? `Starter code loaded from ${activeFile}.`
      : isApplied
        ? `Updated ${activeFile} in this example.`
        : example.summary;

  return (
    <section
      aria-label="FastAC side panel preview"
      className="min-w-0 overflow-hidden rounded-xl border border-white/12 bg-[#11191c] text-[#f0f5f4]"
    >
      <div className="flex h-12 items-center justify-between gap-3 border-b border-white/10 bg-[#162023] px-4">
        <div className="flex items-center gap-2">
          <BrandMark className="h-4 w-4 shrink-0 text-[#70dccb]" />
          <span className="text-sm font-semibold tracking-tight text-[#f0f5f4]">
            FastAC
          </span>
        </div>

        <div
          role="group"
          aria-label="Example language"
          className="flex items-center gap-1"
        >
          {(Object.keys(examples) as Scenario[]).map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={key === scenario}
              onClick={() => selectScenario(key)}
              className="min-h-9 rounded-md px-2.5 py-1 text-xs font-medium text-[#9fb2b2] transition-colors hover:text-[#f0f5f4] aria-pressed:bg-[#70dccb]/16 aria-pressed:text-[#95ffce] cursor-pointer"
            >
              {examples[key].name}
            </button>
          ))}
        </div>
      </div>

      <div className="flex min-h-[5.25rem] py-3 flex-col justify-center gap-1 border-b border-white/10 px-4 sm:px-5">
        <span className="text-[11px] font-medium text-[#70dccb]">
          {example.context}
        </span>
        <p className="text-sm leading-snug text-[#d8e5e4]">
          {example.problem}
        </p>
      </div>

      <div className="flex h-10 items-center justify-between gap-2 border-b border-white/8 bg-[#0d1416] px-4 sm:px-5">
        <div className="flex min-w-0 items-center gap-3 font-mono text-xs">
          {isMultiFile ? (
            example.files.map((name, idx) => (
              <button
                key={name}
                type="button"
                aria-pressed={fileIndex === idx}
                onClick={() => {
                  setFileIndex(idx);
                  setCopied(false);
                }}
                className="relative py-2.5 text-[#8ea3a3] transition-colors hover:text-[#f0f5f4] aria-pressed:text-[#95ffce] cursor-pointer after:absolute after:inset-x-0 after:bottom-0 after:h-[1.5px] after:bg-transparent aria-pressed:after:bg-[#70dccb]"
              >
                {name}
              </button>
            ))
          ) : (
            <span className="inline-flex items-center gap-1.5 text-[#d8e5e4]">
              <FileCode2 className="h-3.5 w-3.5 text-[#70dccb]" />
              {activeFile}
              <span className="hidden sm:inline font-sans text-[11px] text-[#a1b9b8]">
                · {showingStarter ? "starter" : isApplied ? "applied" : "solution"}
              </span>
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-3 text-xs">
          {!isMultiFile && !showingStarter && (
            <button
              type="button"
              onClick={() => {
                setStage("starter");
                setCopied(false);
              }}
              className="min-h-9 font-medium text-[#9fb2b2] transition-colors hover:text-[#f0f5f4] cursor-pointer"
            >
              Starter
            </button>
          )}
          <button
            type="button"
            onClick={copyCode}
            className="inline-flex min-h-9 items-center gap-1.5 font-medium text-[#9fb2b2] transition-colors hover:text-[#f0f5f4] cursor-pointer"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-[#70dccb]" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
          </button>
        </div>
      </div>

      <div
        key={activeFile + (showingStarter ? "-starter" : "-solution")}
        className={`example-code h-[264px] overflow-auto border-l-2 bg-[#0d1416] px-4 py-4 transition-colors sm:px-5 ${
          isApplied ? "border-l-[#70dccb]" : "border-l-transparent"
        }`}
        data-wrap="true"
        tabIndex={0}
        role="region"
        aria-label={`${activeFile} code`}
      >
        {/* Shiki highlights only static code constants from the server. */}
        <div ref={codeRef} dangerouslySetInnerHTML={{ __html: codeHtml }} />
      </div>

      <div className="flex min-h-16 flex-wrap items-center justify-between gap-3 py-3 border-t border-white/10 bg-[#162023] px-4 sm:px-5">
        <p
          className={`min-w-0 flex-auto basis-48 text-xs leading-relaxed text-[#b7c6c6] ${isMultiFile && showZip ? "font-mono text-[#d8e5e4]" : ""}`}
          aria-live="polite"
          title={footerNote}
        >
          {footerNote}
        </p>

        {isMultiFile ? (
          <button
            type="button"
            aria-expanded={showZip}
            onClick={() => setShowZip((v) => !v)}
            className="box-border inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-[#70dccb]/30 bg-[#70dccb]/12 px-3 text-xs font-medium text-[#95ffce] transition-colors hover:bg-[#70dccb]/20 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{showZip ? "Hide ZIP" : "Preview ZIP"}</span>
          </button>
        ) : stage === "starter" ? (
          <button
            type="button"
            onClick={() => {setCopied(false);setStage("solved");}}
            className="box-border inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-transparent bg-[#00675f] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#00574f] cursor-pointer"
          >
            <Code2 className="h-3.5 w-3.5" />
            <span>Show solution</span>
          </button>
        ) : stage === "solved" ? (
          <button
            type="button"
            onClick={() => setStage("applied")}
            className="box-border inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-transparent bg-[#00675f] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#00574f] cursor-pointer"
          >
            <FilePenLine className="h-3.5 w-3.5" />
            <span>Apply to example</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {setCopied(false);setStage("starter");}}
            className="box-border inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-white/15 bg-white/8 px-3 text-xs font-medium text-[#f0f5f4] transition-colors hover:bg-white/14 cursor-pointer"
          >
            <Undo2 className="h-3.5 w-3.5 text-[#70dccb]" />
            <span>Undo</span>
          </button>
        )}
      </div>
    </section>
  );
}
