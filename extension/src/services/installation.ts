// Both the extension worker and extension pages use the same origin-scoped key.
const encode = (value: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(value)));
const bytes = new TextEncoder();

async function digest(value: string) {
  const data = await crypto.subtle.digest("SHA-256", bytes.encode(value));
  return Array.from(new Uint8Array(data), n => n.toString(16).padStart(2, "0")).join("");
}

let pending: Promise<CryptoKeyPair> | undefined;

function keys() {
  return pending ??= navigator.locks.request("fastac-installation-v1", async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open("fastac-installation-v1", 1);
      open.onupgradeneeded = () => open.result.createObjectStore("keys");
      open.onerror = () => reject(open.error);
      open.onsuccess = () => resolve(open.result);
    });
    try {
      const existing = await new Promise<CryptoKeyPair | undefined>((resolve, reject) => {
        const read = db.transaction("keys").objectStore("keys").get("signing");
        read.onerror = () => reject(read.error);
        read.onsuccess = () => resolve(read.result);
      });
      if (existing) return existing;
      const pair = await crypto.subtle.generateKey(
        { name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]);
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction("keys", "readwrite");
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
        tx.objectStore("keys").add(pair, "signing");
      });
      return pair;
    } finally {
      db.close();
    }
  }).then(pair => pair).catch(error => { pending = undefined; throw error; });
}

export async function installationFetch(url: string, init: RequestInit = {}) {
  // Extension authentication uses its own installation-bound bearer session.
  // Never attach portal credentials when both clients use the same API host.
  init = { ...init, credentials: "omit" };
  const path = new URL(url).pathname;
  if (init.method?.toUpperCase() !== "POST") return fetch(url, init);
  const headers = new Headers(init.headers);
  if (/^\/api\/auth\/(login|google|handoff\/exchange)$/.test(path)) {
    const pair = await keys();
    headers.set("X-Install-Key", encode(await crypto.subtle.exportKey("raw", pair.publicKey)));
  } else if (/^\/api\/(problem|solution|projects|tasks)\//.test(path) && typeof init.body === "string") {
    const stamp = String(Date.now());
    const message = [stamp, headers.get("X-Device-ID"), "POST", path,
      await digest(headers.get("Authorization") || ""), await digest(init.body)].join("\n");
    const signature = await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" }, (await keys()).privateKey, bytes.encode(message));
    headers.set("X-Install-Time", stamp);
    headers.set("X-Install-Proof", encode(signature));
  }
  return fetch(url, { ...init, headers });
}
