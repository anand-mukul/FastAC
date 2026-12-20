"use client";

import { useState } from "react";
import Image from "next/image";

type TabId = "multifile" | "clipboard" | "screenshots";

const tabs: { id: TabId; label: string }[] = [
  { id: "multifile", label: "Multi-file demo" },
  { id: "clipboard", label: "Smart Clipboard" },
  { id: "screenshots", label: "Screenshots" },
];

const screenshots = [
  {
    src: "/media/multifile-workspace-solving.webp",
    width: 1440,
    height: 636,
    title: "Multi-file workspace editing",
    caption:
      "Follow changes across React and Vite files without leaving the side panel.",
  },
  {
    src: "/media/cloud-labs-react-sidepanel.webp",
    width: 1440,
    height: 625,
    title: "Cloud Labs context detection",
    caption:
      "Automatically detects CodeChef Cloud Labs problem statements and Monaco IDE language mode.",
  },
  {
    src: "/media/smart-clipboard-editor.webp",
    width: 1440,
    height: 776,
    title: "Smart Clipboard preview",
    caption:
      "Inspect code before choosing At cursor or Replace all, with undo and redo right next to the action.",
  },
  {
    src: "/media/nodejs-mongodb-sidepanel.webp",
    width: 1440,
    height: 777,
    title: "Backend modeling labs",
    caption:
      "Works seamlessly on Node.js, Express, and MongoDB Mongoose assignments inside VS Code Web.",
  },
];

const compactPanels = [
  {
    src: "/media/panel-code-optimizer.webp",
    width: 462,
    height: 801,
    title: "Code Optimizer (Ace Editor)",
    caption:
      "Fetch existing code from CodeChef practice problems and optimize in place.",
  },
  {
    src: "/media/panel-smart-clipboard.webp",
    width: 463,
    height: 801,
    title: "Standalone Smart Clipboard",
    caption:
      "Paste, preview, wrap, and insert snippets into the editor with keyboard shortcuts.",
  },
];

export function ProductDemo() {
  const [active, setActive] = useState<TabId>("multifile");
  const [shotIndex, setShotIndex] = useState(0);
  const currentShot = screenshots[shotIndex];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-2">
          <h2 className="text-3xl font-semibold tracking-tight">
            Watch FastAC work
          </h2>
          <p className="text-muted-foreground">
            Recorded in CodeChef Practice and Cloud Labs.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Product demo views"
          className="flex max-w-full flex-wrap gap-x-5 gap-y-1"
        >
          {tabs.map((tab, index) => {
            const selected = active === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={"view-" + tab.id}
                aria-controls="product-preview"
                tabIndex={selected ? 0 : -1}
                aria-selected={selected}
                onKeyDown={(event) => {
                  const next = (
                    {
                      ArrowLeft: (index + tabs.length - 1) % tabs.length,
                      ArrowRight: (index + 1) % tabs.length,
                      Home: 0,
                      End: tabs.length - 1,
                    } as Record<string, number>
                  )[event.key];
                  if (next === undefined) return;
                  event.preventDefault();
                  setActive(tabs[next].id);
                  document.getElementById("view-" + tabs[next].id)?.focus();
                }}
                onClick={() => setActive(tab.id)}
                className={`border-b-2 py-2.5 text-sm font-medium transition-colors ${
                  selected
                    ? "border-primary text-primary"
                    : "border-transparent text-muted-foreground hover:text-foreground"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      <div
        id="product-preview"
        role="tabpanel"
        aria-labelledby={"view-" + active}
      >
        {active === "multifile" && (
          <figure className="overflow-hidden rounded-xl border bg-[#101418]">
            <video
              key="multifile"
              controls
              muted
              playsInline
              preload="none"
              poster="/media/multifile-demo-poster.webp"
              className="block w-full aspect-[1910/1078] bg-[#101418]"
            >
              <source src="/media/fastac-multifile-demo.mp4" type="video/mp4" />
              Your browser does not support embedded video.
            </video>
            <figcaption className="border-t bg-card px-4 py-3 text-sm text-muted-foreground">
              34 seconds at 2× speed · Review five React file changes, check the
              Vite preview and export the project.
            </figcaption>
          </figure>
        )}

        {active === "clipboard" && (
          <figure className="overflow-hidden rounded-xl border bg-[#101418]">
            <video
              key="clipboard"
              controls
              muted
              playsInline
              preload="none"
              poster="/media/clipboard-demo-poster.webp"
              className="block w-full aspect-[1918/1078] bg-[#101418]"
            >
              <source src="/media/fastac-clipboard-demo.mp4" type="video/mp4" />
              Your browser does not support embedded video.
            </video>
            <figcaption className="border-t bg-card px-4 py-3 text-sm text-muted-foreground">
              19 seconds at 1.5× speed · Review a snippet, confirm the
              replacement and undo the edit.
            </figcaption>
          </figure>
        )}

        {active === "screenshots" && (
          <div className="space-y-8">
            <figure className="overflow-hidden rounded-xl border bg-[#101418]">
              <Image
                unoptimized
                src={currentShot.src}
                width={currentShot.width}
                height={currentShot.height}
                loading="lazy"
                alt={currentShot.title}
                className="block w-full h-auto"
              />
              <figcaption className="flex flex-wrap items-center justify-between gap-4 border-t bg-card px-4 py-3">
                <div className="space-y-0.5">
                  <p className="text-sm font-medium text-foreground">
                    {currentShot.title}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {currentShot.caption}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {screenshots.map((shot, idx) => (
                    <button
                      key={shot.src}
                      type="button"
                      onClick={() => setShotIndex(idx)}
                      aria-label={`View screenshot ${idx + 1}: ${shot.title}`}
                      className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                        idx === shotIndex
                          ? "border-primary bg-primary text-primary-foreground"
                          : "bg-background text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {idx + 1}
                    </button>
                  ))}
                </div>
              </figcaption>
            </figure>

            <div className="grid gap-6 sm:grid-cols-2">
              {compactPanels.map((panel) => (
                <figure
                  key={panel.src}
                  className="overflow-hidden rounded-xl border bg-card"
                >
                  <div className="flex justify-center bg-[#101418] p-4">
                    <Image
                      unoptimized
                      src={panel.src}
                      width={panel.width}
                      height={panel.height}
                      loading="lazy"
                      alt={panel.title}
                      className="h-auto max-h-[480px] w-auto rounded-lg border border-white/10"
                    />
                  </div>
                  <figcaption className="space-y-1 border-t px-4 py-3">
                    <p className="text-sm font-medium text-foreground">
                      {panel.title}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {panel.caption}
                    </p>
                  </figcaption>
                </figure>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
