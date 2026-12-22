"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { interactionApi } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { keepTicket, pendingTicket } from "@/lib/offer-ticket";
import { toast } from "sonner";
import styles from "./studio.module.css";

const TRAVEL_REST = 0;
const TRAVEL_PRELOAD = 3.5;
const TRAVEL_BUMP = 14;
const TRAVEL_ACTUATE = 18;
const TRAVEL_BOTTOM = 34;

export function HeroKey({ children }: { children: ReactNode }) {
  const {user, isLoading} = useAuth();
  const userIdRef = useRef<string | undefined>(user?.id);
  const authLoadingRef = useRef(isLoading);
  const readyTicketRef = useRef<{ ticket: string; expires: number } | null>(null);
  const link = useRef<HTMLButtonElement>(null);
  const queue = useRef(Promise.resolve());
  const clicks = useRef(0);
  const runRef = useRef(0);

  useEffect(() => {
    userIdRef.current = user?.id;
    authLoadingRef.current = isLoading;
    if (!isLoading && readyTicketRef.current) {
      const saved = readyTicketRef.current;
      readyTicketRef.current = null;
      keepTicket(saved.ticket, saved.expires, user?.id);
      toast.dismiss("switch-save");
      window.dispatchEvent(new Event("fastac:offer"));
    }
  }, [user?.id, isLoading]);

  function activate() {
    if (readyTicketRef.current || pendingTicket(userIdRef.current)) {
      window.dispatchEvent(new Event("fastac:offer"));
      return;
    }
    if (!clicks.current) clicks.current = Number(sessionStorage.getItem("key-count")) || 0;
    const run = runRef.current;
    if (++clicks.current === 50) {
      link.current?.classList.add(styles.spectrum);
      toast.loading("Saving your surprise… Keep this tab open.", {id:"switch-save"});
    }
    queue.current = queue.current.then(async () => {
      if (run !== runRef.current || clicks.current < 1 || readyTicketRef.current || pendingTicket(userIdRef.current)) return;
      const result = await interactionApi.press(sessionStorage.getItem("key-progress") || "");
      if (run !== runRef.current) return;
      sessionStorage.setItem("key-progress", result.ticket);
      sessionStorage.setItem("key-count", String(Number(sessionStorage.getItem("key-count")) + 1));
      if (result.ready) {
        clicks.current = 0;
        sessionStorage.removeItem("key-count");
        sessionStorage.removeItem("key-progress");
        const expires = result.expires ?? Date.now() / 1000 + 7200;
        if (authLoadingRef.current) {
          readyTicketRef.current = { ticket: result.ticket, expires };
          return;
        }
        keepTicket(result.ticket, expires, userIdRef.current);
        toast.dismiss("switch-save");
        window.dispatchEvent(new Event("fastac:offer"));
      }
    }).catch(() => {
      if (run !== runRef.current) return;
      runRef.current += 1;
      if (clicks.current >= 50) toast.error("Couldn’t save the surprise. Please try again.", {id:"switch-save"});
      sessionStorage.removeItem("key-progress");
      sessionStorage.removeItem("key-count");
      clicks.current = 0;
    });
  }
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
        const art = el.querySelector<SVGSVGElement>("[data-mechanism]")!;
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
        const boardFlow = el.querySelector<SVGGElement>("[data-board-flow]");
        const options = { signal: events.signal };
        const travel = "--fastac-travel";
        let hovering = false;
        let focused = false;
        let down = false;
        let compressing = false;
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

        if (boardFlow) {
          // Advance each layer the same distance in board units, so the bright
          // tip stays aligned with its tail through corners and short branches.
          const start = 0.24;
          const duration = 0.84;
          const distance = 760;
          cascade.set(boardFlow, { opacity: 1 }, start);
          for (const layer of boardFlow.querySelectorAll("use")) {
            const length = parseFloat(layer.getAttribute("stroke-dasharray")!);
            cascade.fromTo(
              layer,
              { attr: { "stroke-dashoffset": length } },
              { attr: { "stroke-dashoffset": length - distance }, duration, ease: "none" },
              start,
            );
          }
          cascade.to(boardFlow, { opacity: 0, duration: 0.3, ease: "power1.in" }, start + duration - 0.3);
        }

        const settle = () => {
          // A tap or keyup can arrive before the first animation frame. Let the
          // switch finish closing its contacts before releasing the spring.
          if (compressing || down) return;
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
          compressing = true;
          actuated = false;
          stroke?.kill();
          stroke = gsap
            .timeline({
              onUpdate: checkActuation,
              onComplete: () => {
                compressing = false;
                settle();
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
          settle();
        };

        gsap.set(art, { [travel]: TRAVEL_REST });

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
            if ((e.key === "Enter" || e.key === " ") && !e.repeat) press();
          },
          options,
        );
        window.addEventListener(
          "keyup",
          (e) => {
            if ((e.key === "Enter" || e.key === " ")) release();
          },
          options,
        );
        for (const type of ["pointerup", "pointercancel", "blur"])
          window.addEventListener(type, release, options);

        return () => {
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
    <button
      type="button"
      ref={link}
      onClick={activate}
      onAnimationEnd={() => link.current?.classList.remove(styles.spectrum)}
      className={styles.key}
      aria-label="Press the switch"
    >
      {children}
    </button>
  );
}
