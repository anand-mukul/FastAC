"use client";

import { useEffect, useState } from "react";
import { GoogleSignIn } from "./google-sign-in";
import { authApi, parseErrorMessage } from "@/lib/api";
import { Input } from "./ui/input";
import { Button } from "./ui/button";

export function LinkGoogle({ email }: { email: string }) {
  const [linked, setLinked] = useState<boolean>();
  const [busy, setBusy] = useState(false);
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    authApi.googleStatus().then(data => { if (live) setLinked(data.linked); })
      .catch(() => { if (live) setError("Could not load Google sign-in status. Reload to retry."); });
    return () => { live = false; };
  }, [email]);
  async function link(idToken: string) {
    if (!password || busy || !show) return;
    setBusy(true);
    setError("");
    try {
      await authApi.linkGoogle(password, idToken);
      setLinked(true);
    } catch (e) {
      setError(parseErrorMessage(e, "Could not link Google. Try again."));
    } finally {
      setPassword("");
      setShow(false);
      setBusy(false);
    }
  }
  return (
    <section className="space-y-4 rounded-xl border bg-card p-5 text-sm">
      <h2 className="font-semibold">Google sign-in</h2>
      {linked ? <p role="status">Google is linked to {email}. You can still use your password.</p> :
        linked === false && (show ? <>
          <p>Confirm your password, then choose {email} in Google to link this account.</p>
          <Input type="password" autoComplete="current-password" aria-label="Confirm FastAC password"
            value={password} onChange={e => setPassword(e.target.value)} disabled={busy} />
          <GoogleSignIn disabled={busy || !password} onCredential={link} />
          <Button variant="ghost" disabled={busy} onClick={() => { setPassword(""); setShow(false); }}>Cancel</Button>
        </> : <Button variant="outline" onClick={() => setShow(true)}>Link Google account</Button>)}
      {error && <p className="text-destructive" role="alert">{error}</p>}
    </section>
  );
}
