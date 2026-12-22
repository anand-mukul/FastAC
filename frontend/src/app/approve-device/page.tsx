"use client";

import Link from "next/link";
import { useState } from "react";
import { authApi, parseErrorMessage } from "@/lib/api";
import { Button } from "@/components/ui/button";

export default function ApproveDevice() {
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function approve() {
    setBusy(true);
    try {
      await authApi.approveDevice(location.hash.slice(1));
      history.replaceState(null, "", location.pathname);
      setDone(true);
    } catch (err) {
      setError(parseErrorMessage(err, "Try signing in to the extension again."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="mx-auto max-w-lg px-6 py-24">
      <Link href="/" className="font-semibold text-primary">FastAC</Link>
      <h1 className="mt-6 text-4xl font-semibold tracking-tight">{done ? "Installation approved" : "Approve this installation?"}</h1>
      {done ? <div className="mt-5 space-y-5">
        <p>Return to the approved browser. Sign in again in the extension or connect it from your FastAC account.</p>
        <Link className="inline-flex rounded-lg bg-primary px-4 py-3 font-medium text-primary-foreground" href="/login?connect=extension">Connect extension</Link>
      </div> :
        <>
          <p className="my-6">Only approve if you just tried to sign in to the FastAC extension yourself. Otherwise close this page and change your password.</p>
          <Button disabled={busy} onClick={approve}>Approve installation</Button>
          {error && <p role="alert" className="mt-4 text-destructive">{error}</p>}
        </>}
    </main>
  );
}
