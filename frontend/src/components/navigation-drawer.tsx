"use client";

import { Dialog } from "@base-ui/react/dialog";
import { X } from "lucide-react";
import { useEffect, type ReactNode } from "react";

export function NavigationDrawer({
  open,
  close,
  children,
  desktop = 768,
}: {
  open?: boolean;
  close?: () => void;
  children: ReactNode;
  desktop?: number;
}) {
  useEffect(() => {
    if (!open) return;
    const media = matchMedia(`(min-width: ${desktop}px)`);
    const resize = () => {
      if (media.matches) close?.();
    };
    media.addEventListener("change", resize);
    return () => media.removeEventListener("change", resize);
  }, [open, close, desktop]);

  return (
    <Dialog.Root
      open={!!open}
      onOpenChange={(next) => {
        if (!next) close?.();
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/45" />
        <Dialog.Popup className="fixed inset-y-0 left-0 z-50 w-80 max-w-[92vw] overflow-y-auto overscroll-contain bg-card text-foreground shadow-xl outline-none">
          <Dialog.Title className="sr-only">Navigation</Dialog.Title>
          {children}
          <Dialog.Close
            aria-label="Close menu"
            className="absolute right-3 top-3 grid size-11 place-items-center rounded-lg hover:bg-muted"
          >
            <X size={18} />
          </Dialog.Close>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
