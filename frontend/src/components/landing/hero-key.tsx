"use client";

import { useEffect, useRef, type ReactNode } from "react";
import styles from "./studio.module.css";

const TRAVEL_REST = 0;
const TRAVEL_PRELOAD = 3.5;
const TRAVEL_BUMP = 14;
const TRAVEL_ACTUATE = 18;
const TRAVEL_BOTTOM = 34;

export function HeroKey({ children }: { children: ReactNode }) {
  const link = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    const el = link.current;
    if (!el) return;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    let cancelled = false;
    let cleanup: (() => void) | undefined;
    async function start() {
      if (media.matches) {
        cleanup?.();
        cleanup = undefined;
        return;
      }
      const { gsap } = await import("gsap");
      if (cancelled || media.matches || !el || cleanup) return;
      const events = new AbortController();
      const context = gsap.context(() => {
        const art = el.querySelector<SVGSVGElement>("svg")!;
        const capFlash = art.querySelector<SVGPathElement>("[data-cap-flash]");
        const capEdges = art.querySelectorAll("[data-cap-edge]");
        const housingTopBloom = art.querySelectorAll("[data-housing-top-bloom]");
        const housingTop = art.querySelectorAll("[data-housing-top]");
        const housingBloom = art.querySelectorAll("[data-housing-bloom]");
        const housingFlow = art.querySelectorAll("[data-housing-flow]");
        const traceBloom = art.querySelectorAll("[data-pulse-bloom]");
        const traceCore = art.querySelectorAll("[data-pulse]");
        const bus = art.querySelectorAll("[data-bus]");
        const vias = art.querySelectorAll("[data-via]");
        const gridFill = art.querySelector<SVGPathElement>("[data-grid-fill]");
        const gridFillWave = art.querySelector<SVGEllipseElement>(
          "[data-grid-fill-wave]",
        );
        const gridLit = art.querySelector<SVGGElement>("[data-grid-lit]");
        const gridWave = art.querySelector<SVGEllipseElement>("[data-grid-wave]");
        const options = { signal: events.signal };
        const travel = "--fastac-travel";
        let hovering = false;
        let focused = false;
        let down = false;
        let actuated = false;
        let stroke: gsap.core.Timeline | gsap.core.Tween | undefined;

        // immediateRender: false prevents any glow at rest.
        const cascade = gsap.timeline({
          paused: true,
          defaults: { immediateRender: false },
        });

        if (capFlash) {
          cascade.fromTo(
            capFlash,
            { opacity: 0.85 },
            { opacity: 0, duration: 0.2, ease: "power2.out" },
            0,
          );
        }
        cascade.fromTo(
          capEdges,
          { attr: { "stroke-dashoffset": 0.5 }, opacity: 1 },
          {
            attr: { "stroke-dashoffset": -1.1 },
            opacity: 0,
            duration: 0.24,
            ease: "power2.inOut",
          },
          0,
        );

        // Separate tweens so repeat clicks always reset opacity to 1.
        const housingTopAll = [...housingTopBloom, ...housingTop];
        cascade.fromTo(
          housingTopAll,
          { attr: { "stroke-dashoffset": 0.6 } },
          {
            attr: { "stroke-dashoffset": -1.05 },
            duration: 0.3,
            ease: "power1.inOut",
          },
          0.04,
        );
        cascade.fromTo(
          housingTopAll,
          { opacity: 1 },
          { opacity: 0, duration: 0.3, ease: "power4.in" },
          0.04,
        );

        const housingSideAll = [...housingBloom, ...housingFlow];
        cascade.fromTo(
          housingSideAll,
          { attr: { "stroke-dashoffset": 0.6 } },
          {
            attr: { "stroke-dashoffset": -1.05 },
            duration: 0.42,
            ease: "power1.inOut",
          },
          0.12,
        );
        cascade.fromTo(
          housingSideAll,
          { opacity: 1 },
          { opacity: 0, duration: 0.42, ease: "power4.in" },
          0.12,
        );

        cascade.fromTo(
          traceBloom,
          { attr: { "stroke-dashoffset": 0.5 }, opacity: 1 },
          {
            attr: { "stroke-dashoffset": -1.12 },
            opacity: 0,
            duration: 0.4,
            ease: "power1.out",
            stagger: 0.008,
          },
          0.12,
        );
        cascade.fromTo(
          traceCore,
          { attr: { "stroke-dashoffset": 0.5 }, opacity: 1 },
          {
            attr: { "stroke-dashoffset": -1.12 },
            opacity: 0,
            duration: 0.38,
            ease: "power1.out",
            stagger: 0.008,
          },
          0.12,
        );
        cascade.fromTo(
          bus,
          { attr: { "stroke-dashoffset": 0.5 }, opacity: 1 },
          {
            attr: { "stroke-dashoffset": -1.1 },
            opacity: 0,
            duration: 0.36,
            ease: "power1.out",
            stagger: 0.02,
          },
          0.14,
        );

        cascade.fromTo(
          vias,
          { opacity: 1, scale: 0.65, transformOrigin: "center" },
          {
            opacity: 0,
            scale: 1.75,
            duration: 0.32,
            ease: "power2.out",
            stagger: 0.006,
          },
          0.22,
        );

        if (gridFill && gridFillWave) {
          cascade.fromTo(
            gridFillWave,
            { attr: { rx: 120, ry: 69 } },
            {
              attr: { rx: 1080, ry: 617 },
              duration: 0.92,
              ease: "power2.out",
            },
            0.2,
          );
          cascade.fromTo(
            gridFill,
            { opacity: 0.65 },
            {
              opacity: 0,
              duration: 1.05,
              ease: "power2.in",
            },
            0.2,
          );
        }
        if (gridLit && gridWave) {
          cascade.fromTo(
            gridWave,
            { attr: { rx: 120, ry: 69 } },
            {
              attr: { rx: 1020, ry: 583 },
              duration: 0.92,
              ease: "power2.out",
            },
            0.2,
          );
          cascade.fromTo(
            gridLit,
            { opacity: 1 },
            {
              opacity: 0,
              duration: 0.98,
              ease: "power2.in",
            },
            0.2,
          );
        }

        const settle = () => {
          stroke?.kill();
          const target = hovering || focused ? TRAVEL_PRELOAD : TRAVEL_REST;
          stroke = gsap.to(art, {
            [travel]: target,
            duration: 0.16,
            ease: "power3.out",
          });
        };

        const checkActuation = () => {
          const current = Number(gsap.getProperty(art, travel));
          if (!actuated && current >= TRAVEL_ACTUATE) {
            actuated = true;
            cascade.restart();
          } else if (actuated && current < TRAVEL_BUMP) {
            actuated = false;
          }
        };

        const press = () => {
          if (down) return;
          down = true;
          actuated = false;
          stroke?.kill();
          if (typeof navigator !== "undefined" && navigator.vibrate) {
            try {
              navigator.vibrate(8);
            } catch {}
          }
          stroke = gsap
            .timeline({
              onUpdate: checkActuation,
              onComplete: () => {
                if (!down) settle();
              },
            })
            .to(art, {
              [travel]: TRAVEL_BUMP,
              duration: 0.042,
              ease: "power1.in",
            })
            .to(art, {
              [travel]: TRAVEL_BOTTOM,
              duration: 0.052,
              ease: "power3.in",
            });
        };

        const release = () => {
          if (!down) return;
          down = false;
          if (!stroke?.isActive()) settle();
        };

        gsap.set(art, { [travel]: 24 });
        settle();

        // Pointer clicks press the keycap; Enter navigates to #workspace.
        el.addEventListener(
          "click",
          (e) => {
            if (e.detail === 0) return;
            const target = e.target as Element | null;
            if (target?.closest("svg") && !target.closest("span")) {
              e.preventDefault();
            }
          },
          options,
        );
        el.addEventListener(
          "pointerenter",
          (e) => {
            if (e.pointerType === "mouse") {
              hovering = true;
              if (!down) settle();
            }
          },
          options,
        );
        el.addEventListener(
          "pointerleave",
          () => {
            hovering = false;
            if (down) release();
            else settle();
          },
          options,
        );
        el.addEventListener(
          "pointerdown",
          (e) => {
            if (e.isPrimary && e.button === 0) press();
          },
          options,
        );
        el.addEventListener(
          "focus",
          () => {
            focused = el.matches(":focus-visible");
            if (focused && !down) settle();
          },
          options,
        );
        el.addEventListener(
          "blur",
          () => {
            focused = false;
            if (down) release();
            else settle();
          },
          options,
        );
        el.addEventListener(
          "keydown",
          (e) => {
            if (e.key === "Enter" && !e.repeat) press();
          },
          options,
        );
        window.addEventListener(
          "keyup",
          (e) => {
            if (e.key === "Enter") release();
          },
          options,
        );
        for (const type of ["pointerup", "pointercancel", "blur"])
          window.addEventListener(type, release, options);

        const observer = new IntersectionObserver((entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            observer.unobserve(entry.target);
            gsap.from(entry.target, {
              y: 26,
              opacity: 0.5,
              duration: 0.72,
              ease: "power3.out",
              clearProps: "transform,opacity",
            });
          }
        });
        for (const item of document.querySelectorAll("[data-enter]")) {
          if (item.getBoundingClientRect().top > innerHeight)
            observer.observe(item);
        }
        return () => {
          observer.disconnect();
          stroke?.kill();
          cascade.kill();
          art.style.removeProperty(travel);
        };
      }, el);
      cleanup = () => {
        events.abort();
        context.revert();
      };
    }
    void start();
    media.addEventListener("change", start);
    return () => {
      cancelled = true;
      cleanup?.();
      media.removeEventListener("change", start);
    };
  }, []);
  return (
    <a
      ref={link}
      href="#workspace"
      className={styles.key}
      aria-label="Try an example"
    >
      {children}
    </a>
  );
}
