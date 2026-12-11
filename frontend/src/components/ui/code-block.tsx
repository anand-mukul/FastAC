"use client";

import React, { useState } from "react";
import { Check, Copy, Terminal } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { cn } from "@/lib/utils";

export interface CodeBlockProps {
  code: string;
  language?: string;
  filename?: string;
  showLineNumbers?: boolean;
  highlightLines?: number[];
  className?: string;
}

export function CodeBlock({
  code,
  language = "cpp",
  filename,
  showLineNumbers = true,
  highlightLines = [],
  className,
}: CodeBlockProps) {
  const [copied, setCopied] = useState(false);

  const lines = code.trim().split("\n");

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback
    }
  };

  // Syntax highlighting helper for competitive programming tokens
  const highlightLine = (line: string) => {
    // Comments
    if (line.trim().startsWith("//") || line.trim().startsWith("#")) {
      return <span className="text-zinc-500 italic">{line}</span>;
    }

    // Replace keywords, types, strings with colored tokens
    const parts = line.split(/(\b(?:struct|class|public|static|void|int|long|double|bool|if|else|while|for|return|import|include|def|import|from|in)\b|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b\d+\b)/g);

    return parts.map((part, i) => {
      if (/^(struct|class|public|static|void|int|long|double|bool|if|else|while|for|return|import|include|def|from|in)$/.test(part)) {
        return (
          <span key={i} className="text-indigo-400 font-semibold">
            {part}
          </span>
        );
      }
      if (/^"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'$/.test(part)) {
        return (
          <span key={i} className="text-emerald-400">
            {part}
          </span>
        );
      }
      if (/^\d+$/.test(part)) {
        return (
          <span key={i} className="text-amber-400">
            {part}
          </span>
        );
      }
      if (part.includes("cout") || part.includes("cin") || part.includes("System.out") || part.includes("sys.stdout") || part.includes("print")) {
        return (
          <span key={i} className="text-sky-300">
            {part}
          </span>
        );
      }
      return <span key={i}>{part}</span>;
    });
  };

  return (
    <div
      className={cn(
        "rounded-2xl border border-zinc-800/80 bg-zinc-950 shadow-2xl overflow-hidden font-mono text-xs text-zinc-300",
        className
      )}
    >
      {/* Header bar */}
      <div className="h-10 px-4 bg-zinc-900/70 border-b border-zinc-800/80 flex items-center justify-between backdrop-blur-md">
        <div className="flex items-center gap-2.5">
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-zinc-700/80 inline-block" />
            <span className="w-2.5 h-2.5 rounded-full bg-zinc-700/80 inline-block" />
            <span className="w-2.5 h-2.5 rounded-full bg-zinc-700/80 inline-block" />
          </div>
          {filename && (
            <div className="flex items-center gap-1.5 pl-2 text-zinc-400 text-[11px] font-medium">
              <Terminal className="w-3 h-3 text-indigo-400" />
              <span>{filename}</span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-3">
          <span className="text-[10px] uppercase font-mono px-2 py-0.5 rounded bg-zinc-800/80 text-zinc-400 border border-zinc-700/50">
            {language}
          </span>
          <button
            onClick={handleCopy}
            className="flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] text-zinc-400 hover:text-white hover:bg-zinc-800 transition cursor-pointer"
            aria-label="Copy code"
          >
            <AnimatePresence mode="wait" initial={false}>
              {copied ? (
                <motion.div
                  key="check"
                  initial={{ scale: 0.8, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.8, opacity: 0 }}
                  className="flex items-center gap-1 text-emerald-400"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span className="text-[10px]">Copied</span>
                </motion.div>
              ) : (
                <motion.div
                  key="copy"
                  initial={{ scale: 0.8, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.8, opacity: 0 }}
                  className="flex items-center gap-1"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span className="text-[10px]">Copy</span>
                </motion.div>
              )}
            </AnimatePresence>
          </button>
        </div>
      </div>

      {/* Code body */}
      <div className="p-4 overflow-x-auto text-xs leading-relaxed selection:bg-indigo-500/30 selection:text-white">
        <table className="w-full border-collapse">
          <tbody>
            {lines.map((line, idx) => {
              const lineNum = idx + 1;
              const isHighlighted = highlightLines.includes(lineNum);
              return (
                <tr
                  key={idx}
                  className={cn(
                    "hover:bg-white/[0.02] transition-colors",
                    isHighlighted && "bg-indigo-500/10 border-l-2 border-indigo-500"
                  )}
                >
                  {showLineNumbers && (
                    <td className="w-8 pr-4 text-right text-[11px] text-zinc-600 select-none font-mono align-top">
                      {lineNum}
                    </td>
                  )}
                  <td className="whitespace-pre font-mono text-[11px] text-zinc-300">
                    {highlightLine(line)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

