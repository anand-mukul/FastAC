"use client";

import { useState, type ReactNode } from "react";
import { Play } from "lucide-react";
import { ExtensionModal } from "@/components/extension-modal";
import { editorial } from "@/components/public/editorial";
import { ProductDemo } from "./product-demo";
import type { View } from "./bento-architecture";
import styles from "./studio.module.css";

export function ProductIntro({ children }: { children: ReactNode }) {
  const [view, setView] = useState<View>("multifile");
  const [playRequest, setPlayRequest] = useState(0);

  return (
    <>
      <section className={styles.stage} aria-labelledby="intro-heading">
        <div className={styles.hero}>
          <div className={styles.copy}>
            <h1 id="intro-heading">
              AI help for <em className={editorial.className}>CodeChef.</em>
            </h1>
            <p>
              The FastAC Chrome extension explains errors and suggests fixes
              right beside your code in Practice and Cloud Labs.
            </p>
            <div className={styles.actions}>
              <ExtensionModal>
                <button type="button">
                  <span className="hidden md:inline">Install for Chrome</span>
                  <span className="md:hidden">Desktop setup</span>
                </button>
              </ExtensionModal>
              <a
                href="#demo"
                onClick={event => {
                  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                  setView("multifile");
                  setPlayRequest(count => count + 1);
                }}
              >
                <Play size={14} fill="currentColor" aria-hidden />
                Watch demo
              </a>
            </div>
            <small>
              <a href="#passes">Free daily AI requests</a>. <span>Manual ZIP setup on desktop.</span>
            </small>
          </div>
          <div className={styles.art}>{children}</div>
        </div>
      </section>
      <section id="architecture" aria-labelledby="tour-title" className={styles.demo}>
        <ProductDemo
          active={view}
          playRequest={playRequest}
          select={tab => {
            setView(tab);
            setPlayRequest(0);
          }}
        />
      </section>
    </>
  );
}
