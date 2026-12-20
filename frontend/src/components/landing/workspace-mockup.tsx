"use client";

import { useRef, useState } from "react";
import { Copy, FileArchive, FileCode2, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";

interface ShowcaseSnippets {
  cppSolvedHtml: string;
  cppStarterHtml: string;
  javaCartHtml: string;
  javaItemHtml: string;
  sqlQueryHtml: string;
  sqlStarterHtml: string;
}

const examples = {
  cpp: {
    name: "C++",
    problem: "Find the difference between the largest and smallest array values.",
    explanation: "A single pass finds both values. Sorting the array would take longer.",
    files: ["solution.cpp"],
  },
  java: {
    name: "Java",
    problem: "Calculate the total cost of items in a shopping cart.",
    explanation: "The cart sums each line total in paise. Choose a file to review its changes.",
    files: ["Cart.java", "Item.java"],
  },
  sql: {
    name: "SQL",
    problem: "List every order with the customer name, including orders without a matching customer.",
    explanation: "A left join keeps unmatched orders and leaves the customer name empty.",
    files: ["query.sql"],
  },
};

type Scenario = keyof typeof examples;

export function WorkspaceMockup({ snippets }: { snippets: ShowcaseSnippets }) {
  const [scenario, setScenario] = useState<Scenario>("cpp");
  const [file, setFile] = useState(0);
  const [starter, setStarter] = useState(false);
  const [archive, setArchive] = useState(false);
  const [copied, setCopied] = useState("");
  const code = useRef<HTMLDivElement>(null);
  const example = examples[scenario];
  const solutions = {
    cpp: starter ? snippets.cppStarterHtml : snippets.cppSolvedHtml,
    java: file ? snippets.javaItemHtml : snippets.javaCartHtml,
    sql: starter ? snippets.sqlStarterHtml : snippets.sqlQueryHtml,
  };

  async function copyExample() {
    try {
      await navigator.clipboard.writeText(code.current?.textContent ?? "");
      setCopied("Copied");
    } catch {
      setCopied("Select the code to copy");
    }
  }

  return (
    <section id="workspace" aria-label="Interactive code example" className="min-w-0 overflow-hidden rounded-xl border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-5">
        <span className="text-sm font-semibold">Try an example</span>
        <div className="flex gap-1 max-sm:grow">
          {(Object.keys(examples) as Scenario[]).map(key => (
            <button type="button" key={key} aria-pressed={key === scenario}
              onClick={() => {
                setScenario(key);
                setStarter(false);
                setFile(0);
                setArchive(false);
                setCopied("");
              }}
              className="grow whitespace-nowrap rounded-md px-2 py-2.5 text-sm font-medium text-muted-foreground hover:bg-muted aria-pressed:bg-accent aria-pressed:text-accent-foreground sm:px-3"
            >{examples[key].name}</button>
          ))}
        </div>
      </div>
      <p className="border-t px-4 py-4 text-sm leading-relaxed sm:px-5 sm:min-h-[5rem]">{example.problem}</p>
      <div className="bg-[#132125] text-[#f0f5f4]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/15 px-4 py-2">
          <div className="flex gap-2 font-mono text-xs">
            {example.files.map((name, index) => (
              example.files.length === 1 ?
                <span key={name} className="inline-flex items-center gap-2"><FileCode2 size={15}/>{name}</span> :
                <button key={name} type="button" aria-pressed={file === index} onClick={() => {setFile(index); setCopied("");}}
                  className="py-1.5 text-slate-300 aria-pressed:text-teal-200 aria-pressed:underline underline-offset-4">{name}</button>
            ))}
          </div>
          <button type="button" onClick={copyExample} className="inline-flex items-center gap-2 text-xs text-slate-200 hover:text-white py-1.5">
            <Copy size={14}/><span aria-live="polite">{copied || "Copy"}</span>
          </button>
        </div>
        <div className="example-code h-56 overflow-auto px-4 py-4 sm:px-5" tabIndex={0} role="region" aria-label="Code">
          {/* Shiki highlights only source constants supplied by the server. */}
          <div ref={code} dangerouslySetInnerHTML={{__html:solutions[scenario]}}/>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-4 p-4 text-sm sm:p-5">
        <p className="flex-1 basis-48 text-muted-foreground leading-relaxed" aria-live="polite">
          {starter ? "Compare the starting code with a suggested solution." : example.explanation}
        </p>
        {scenario === "java" ? (
          <Button variant="outline" aria-expanded={archive} onClick={() => setArchive(!archive)}>
            <FileArchive />{archive ? "Hide files" : "Preview ZIP"}
          </Button>
        ) : (
          <Button variant="outline" onClick={() => {setStarter(!starter); setCopied("");}}>
            {!starter && <RotateCcw/>}{starter ? "Show solution" : "Show starter"}
          </Button>
        )}
        {archive && <p className="basis-full font-mono text-xs">cart.zip · {example.files.join(", ")}</p>}
      </div>
    </section>
  );
}
