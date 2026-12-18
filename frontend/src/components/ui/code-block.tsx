"use client";

import React, { useState } from "react";
import { Check, Copy } from "lucide-react";
import { cn } from "@/lib/utils";

export interface CodeBlockProps {
  code: string;
  language?: string;
  filename?: string;
  showLineNumbers?: boolean;
  highlightLines?: number[];
  className?: string;
}

const KEYWORD_REGEX =
  /\b(using|namespace|class|struct|template|typename|public|private|static|void|int|long|bool|auto|const|return|if|else|for|while|break|continue|new|import|from|export|async|await|def|lambda|SELECT|FROM|WHERE|JOIN|LEFT|ORDER|BY|GROUP|AS|ON)\b|#include\b|#pragma\b/g;
const STRING_OR_COMMENT_REGEX =
  /(\/\/.*$|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|--.*$)/gm;

function highlightLine(line: string): React.ReactNode {
  const segments: { text: string; type: "plain" | "comment" | "string" | "keyword" }[] = [];
  let cursor = 0;

  const commentOrStringMatches = Array.from(line.matchAll(STRING_OR_COMMENT_REGEX));
  for (const match of commentOrStringMatches) {
    const idx = match.index ?? 0;
    if (idx > cursor) {
      segments.push({ text: line.slice(cursor, idx), type: "plain" });
    }
    const token = match[0];
    const isComment =
      token.startsWith("//") || token.startsWith("/*") || token.startsWith("--");
    segments.push({ text: token, type: isComment ? "comment" : "string" });
    cursor = idx + token.length;
  }
  if (cursor < line.length) {
    segments.push({ text: line.slice(cursor), type: "plain" });
  }

  return segments.map((seg, i) => {
    if (seg.type === "comment") {
      return (
        <span key={i} className="text-zinc-500">
          {seg.text}
        </span>
      );
    }
    if (seg.type === "string") {
      return (
        <span key={i} className="text-zinc-300">
          {seg.text}
        </span>
      );
    }

    const parts: React.ReactNode[] = [];
    let kwCursor = 0;
    for (const kwMatch of seg.text.matchAll(KEYWORD_REGEX)) {
      const idx = kwMatch.index ?? 0;
      if (idx > kwCursor) {
        parts.push(seg.text.slice(kwCursor, idx));
      }
      parts.push(
        <span key={`${i}-${idx}`} className="text-zinc-100 font-medium">
          {kwMatch[0]}
        </span>
      );
      kwCursor = idx + kwMatch[0].length;
    }
    if (kwCursor < seg.text.length) {
      parts.push(seg.text.slice(kwCursor));
    }
    return <React.Fragment key={i}>{parts}</React.Fragment>;
  });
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

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures in restricted environments
    }
  };

  const lines = code.trimEnd().split("\n");

  return (
    <div
      className={cn(
        "rounded-lg border border-zinc-800 bg-[#0d0d10] overflow-hidden font-mono text-xs text-zinc-400",
        className
      )}
    >
      <div className="flex items-center justify-between px-3.5 py-2 border-b border-zinc-800/80 bg-zinc-900/50">
        <div className="flex items-center gap-2 text-[11px] text-zinc-400">
          <span className="text-zinc-300">{filename || `solution.${language}`}</span>
          <span className="text-zinc-600">&middot;</span>
          <span className="uppercase text-[10px] text-zinc-500">{language}</span>
        </div>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 text-[11px] text-zinc-400 hover:text-zinc-100 transition-colors px-1.5 py-0.5 rounded cursor-pointer"
          aria-label="Copy snippet"
        >
          {copied ? (
            <>
              <Check className="w-3 h-3 text-zinc-200" />
              <span className="text-zinc-200">Copied</span>
            </>
          ) : (
            <>
              <Copy className="w-3 h-3" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>

      <div className="p-3.5 overflow-x-auto text-[11.5px] leading-relaxed">
        <table className="w-full border-collapse">
          <tbody>
            {lines.map((line, idx) => {
              const lineNum = idx + 1;
              const isHighlighted = highlightLines.includes(lineNum);
              return (
                <tr
                  key={idx}
                  className={cn(
                    isHighlighted && "bg-zinc-800/50 border-l-2 border-zinc-400"
                  )}
                >
                  {showLineNumbers && (
                    <td className="w-7 pr-3.5 text-right text-[11px] text-zinc-600 select-none align-top tabular-nums">
                      {lineNum}
                    </td>
                  )}
                  <td className="whitespace-pre text-zinc-300">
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
