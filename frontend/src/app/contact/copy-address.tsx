"use client";

import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

export function CopyAddress({ address }: { address: string }) {
  const [status, setStatus] = useState("");
  useEffect(() => {
    if (!status) return;
    const timer = window.setTimeout(() => setStatus(""), 2600);
    return () => window.clearTimeout(timer);
  }, [status]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(address);
      setStatus("Copied");
    } catch {
      setStatus("Select the email address to copy it.");
    }
  }

  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <button type="button" aria-label="Copy email address" onClick={copy}>
            {status === "Copied" ? <Check size={17} /> : <Copy size={17} />}
          </button>
        </TooltipTrigger>
        <TooltipContent role="tooltip">Copy email address</TooltipContent>
      </Tooltip>
      <span role="status">{status}</span>
    </>
  );
}
