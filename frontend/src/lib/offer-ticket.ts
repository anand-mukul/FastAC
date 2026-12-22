// Persist only the short-lived proof of completing the interaction. The account's
// discount code and payment details are fetched afresh and never saved here.
const key = "fastac:unclaimed";

export function pendingTicket(uid?: string): string | undefined {
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const item = JSON.parse(raw);
      if (item.expires > Date.now() && typeof item.ticket === "string") {
        return !item.uid || item.uid === uid ? item.ticket : undefined;
      }
      localStorage.removeItem(key);
    }
  } catch { /* Some browsers disable persistent storage. */ }
  return sessionStorage.getItem("key-ready") || undefined;
}

export function keepTicket(ticket: string, expires: number, uid?: string) {
  try {
    localStorage.setItem(key, JSON.stringify({ticket, expires: expires * 1000, uid}));
  } catch {
    sessionStorage.setItem("key-ready", ticket);
  }
}

export function clearTicket(ticket: string, uid?: string) {
  if (pendingTicket(uid) !== ticket) return;
  try { localStorage.removeItem(key); } catch { /* Session-only mode. */ }
  sessionStorage.removeItem("key-ready");
}
