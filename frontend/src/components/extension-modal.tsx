"use client";

import { useState, type ReactElement } from "react";
import { Download, Copy } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button, buttonVariants } from "@/components/ui/button";

export function ExtensionModal({ children }: { children?: ReactElement }) {
  const [copyStatus, setCopyStatus] = useState("");

  async function copyAddress() {
    try {
      await navigator.clipboard.writeText("chrome://extensions");
      setCopyStatus("Address copied");
    } catch {
      setCopyStatus("Select the address and copy it manually.");
    }
  }

  return (
    <Dialog onOpenChange={() => setCopyStatus("")}>
      <DialogTrigger render={children ?? <Button className="h-11 gap-2 px-5"><Download size={18}/>Install for Chrome</Button>} />
      <DialogContent className="sm:max-w-lg">
        <DialogHeader className="text-left">
          <DialogTitle className="text-xl font-semibold">Install FastAC in Chrome</DialogTitle>
          <DialogDescription>Use desktop Chrome and a FastAC account. You’ll need Developer mode and email approval for this installation.</DialogDescription>
        </DialogHeader>
        <p className="text-sm leading-relaxed text-muted-foreground">
          FastAC requests access to CodeChef and FastAC sites, your active tab, the side
          panel and local storage. Smart Clipboard can read and write your clipboard.{" "}
          <a className="text-primary underline underline-offset-4" href="/privacy">Privacy policy</a>
        </p>
        <ol className="list-decimal space-y-4 pl-5 text-sm leading-relaxed marker:text-muted-foreground">
          <li className="pl-1">
            Unzip the download and keep the extracted folder on your computer.
            <div className="mt-3">
              <a href="/downloads/fastac-extension.zip" download="fastac-extension.zip" className={buttonVariants()}>
                <Download size={16}/>Download ZIP
              </a>
            </div>
          </li>
          <li className="pl-1">
            In a new tab, open the address below and turn on <strong>Developer mode</strong>.
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted px-3 py-1">
              <code>chrome://extensions</code>
              <Button type="button" variant="ghost" size="sm" onClick={copyAddress}><Copy size={16}/>Copy</Button>
            </div>
            <span role="status" className="text-muted-foreground">{copyStatus}</span>
          </li>
          <li className="pl-1">Choose <strong>Load unpacked</strong> and select the folder containing <code>manifest.json</code>.</li>
          <li className="pl-1">Open a CodeChef practice problem, sign in from the FastAC side panel and check your email to approve the installation.</li>
        </ol>
      </DialogContent>
    </Dialog>
  );
}
