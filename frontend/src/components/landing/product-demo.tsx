"use client";

import { useState } from "react";
import Image from "next/image";
import { DemoPlayer } from "./demo-player";
import { editorial } from "@/components/public/editorial";
import styles from "./demo.module.css";
import { ProductFeatures, type View } from "./bento-architecture";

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
      "Inspect a Node.js project with Express and Mongoose in VS Code Web.",
  },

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

export function ProductDemo({ active, playRequest, select }: {
  active: View;
  playRequest: number;
  select: (view: View) => void;
}) {
  const [shotIndex, setShotIndex] = useState(0);
  const currentShot = screenshots[shotIndex];

  return (
    <div className={styles.studio} id="demo">
      <div className={styles.heading}>
        <h2 id="tour-title">FastAC <em className={editorial.className}>in action.</em></h2>
        <ProductFeatures active={active} select={select} />
        <a className="text-link" href="#workspace">Try an example</a>
      </div>
      <div
        id="product-preview"
        role="tabpanel"
        aria-labelledby={"view-" + active}
      >
        {active !== "screenshots" && <DemoPlayer key={active} clip={active} playRequest={playRequest} />}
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
                className="block aspect-video w-full h-auto object-contain"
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
                <div className="flex flex-wrap gap-1">
                  {screenshots.map((shot, idx) => (
                    <button
                      key={shot.src}
                      type="button"
                      onClick={() => setShotIndex(idx)}
                      aria-pressed={idx === shotIndex}
                      aria-label={`View screenshot ${idx + 1}: ${shot.title}`}
                      className={`size-9 rounded-md border text-sm font-medium transition-colors ${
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
          </div>
        )}
      </div>
    </div>
  );
}
