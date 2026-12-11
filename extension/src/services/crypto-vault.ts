/**
 * FastAC — Hardware-Bound Web Crypto AES-GCM-256 Vault (services/crypto-vault.ts)
 *
 * Uses a non-extractable 256-bit AES-GCM CryptoKey persisted inside extension-origin
 * IndexedDB (`fastac_keystore_v3`) so keys cannot be exported by JS yet survive
 * browser restarts cleanly across Sidepanel, Popup, and Background Service Worker.
 */

export interface EncryptedPayload {
  iv: string; // Base64
  ciphertext: string; // Base64
  salt: string; // Base64 (empty for v3 non-extractable IndexedDB keys)
  timestamp: number;
  v?: number; // Version: 1 = legacy static PBKDF2, 2 = deprecated session key, 3 = IndexedDB non-extractable AES-GCM CryptoKey
}

export class CryptoVault {
  // Legacy static salt — kept ONLY for migration of v1 encrypted data
  private static readonly LEGACY_SALT = 'fastac-production-vault-entropy-v1';
  private static readonly DB_NAME = 'fastac_keystore_v3';
  private static readonly STORE_NAME = 'vault_keys';
  private static readonly KEY_ID = 'primary_aes_key';

  private static inMemoryAesKey: CryptoKey | null = null;
  private static pendingKeyLoad: Promise<CryptoKey> | null = null;

  private static arrayBufferToBase64(buffer: ArrayBuffer | Uint8Array): string {
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    let binary = '';
    for (let i = 0; i < bytes.byteLength; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  }

  private static base64ToArrayBuffer(base64: string): Uint8Array {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }

  private static openKeystoreDB(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('IndexedDB unavailable in this runtime context'));
        return;
      }
      const req = indexedDB.open(this.DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(this.STORE_NAME)) {
          db.createObjectStore(this.STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('Failed opening keystore IndexedDB'));
    });
  }

  /**
   * Retrieves or creates a non-extractable AES-GCM-256 CryptoKey stored natively in extension IndexedDB.
   */
  private static async getOrCreatePersistentKey(): Promise<CryptoKey> {
    if (this.inMemoryAesKey) return this.inMemoryAesKey;
    if (this.pendingKeyLoad) return this.pendingKeyLoad;

    this.pendingKeyLoad = (async () => {
      const db = await this.openKeystoreDB();
      try {
        const existing = await new Promise<CryptoKey | undefined>((resolve, reject) => {
          const tx = db.transaction(this.STORE_NAME, 'readonly');
          const store = tx.objectStore(this.STORE_NAME);
          const getReq = store.get(this.KEY_ID);
          getReq.onsuccess = () => resolve(getReq.result as CryptoKey | undefined);
          getReq.onerror = () => reject(getReq.error);
        });
        if (existing) {
          this.inMemoryAesKey = existing;
          return existing;
        }

        const newKey = await crypto.subtle.generateKey(
          { name: 'AES-GCM', length: 256 },
          false, // Non-extractable: raw key material can never be read by JS
          ['encrypt', 'decrypt']
        );

        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(this.STORE_NAME, 'readwrite');
          const store = tx.objectStore(this.STORE_NAME);
          const putReq = store.put(newKey, this.KEY_ID);
          putReq.onsuccess = () => resolve();
          putReq.onerror = () => reject(putReq.error);
        });

        this.inMemoryAesKey = newKey;
        return newKey;
      } finally {
        db.close();
        this.pendingKeyLoad = null;
      }
    })();

    return this.pendingKeyLoad;
  }

  /**
   * Legacy v1 PBKDF2 derivation (migration only)
   */
  private static async deriveLegacyV1Key(salt: Uint8Array): Promise<CryptoKey> {
    const enc = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      enc.encode(this.LEGACY_SALT),
      { name: 'PBKDF2' },
      false,
      ['deriveKey']
    );

    return crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: salt as unknown as BufferSource,
        iterations: 100_000,
        hash: 'SHA-256',
      },
      keyMaterial,
      { name: 'AES-GCM', length: 256 },
      false,
      ['decrypt']
    );
  }

  /**
   * Encrypts plaintext using the persistent non-extractable AES-GCM-256 key (v3)
   */
  public static async encrypt(plaintext: string): Promise<EncryptedPayload> {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await this.getOrCreatePersistentKey();

    const encoded = new TextEncoder().encode(plaintext);
    const encryptedBuffer = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      key,
      encoded
    );

    return {
      iv: this.arrayBufferToBase64(iv),
      ciphertext: this.arrayBufferToBase64(encryptedBuffer),
      salt: '',
      timestamp: Date.now(),
      v: 3,
    };
  }

  /**
   * Decrypts an AES-GCM payload (supports v3 persistent IndexedDB key and v1 legacy migration).
   */
  public static async decrypt(payload: EncryptedPayload): Promise<string> {
    if (!payload || !payload.iv || !payload.ciphertext) {
      throw new Error('Malformed encrypted payload structure');
    }

    const iv = this.base64ToArrayBuffer(payload.iv);
    const ciphertext = this.base64ToArrayBuffer(payload.ciphertext);

    let key: CryptoKey;
    if (!payload.v || payload.v === 1) {
      if (!payload.salt) throw new Error('Missing salt for legacy v1 vault payload');
      key = await this.deriveLegacyV1Key(this.base64ToArrayBuffer(payload.salt));
    } else if (payload.v === 3) {
      key = await this.getOrCreatePersistentKey();
    } else {
      throw new Error('Unsupported volatile v2 vault key; re-save API keys once to persist with v3 vault.');
    }

    const decryptedBuffer = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as unknown as BufferSource },
      key,
      ciphertext as unknown as BufferSource
    );

    return new TextDecoder().decode(decryptedBuffer);
  }

  /**
   * Migrates a legacy v1 encrypted payload to v3 persistent encryption.
   */
  public static async migrateIfLegacy(payload: EncryptedPayload): Promise<EncryptedPayload | null> {
    if (payload.v === 3) return null;
    try {
      const plaintext = await this.decrypt(payload);
      return await this.encrypt(plaintext);
    } catch {
      return null;
    }
  }

  /**
   * Clears cached in-memory CryptoKey reference (call on logout / vault wipe)
   */
  public static clearSessionKey(): void {
    this.inMemoryAesKey = null;
    if (typeof chrome !== 'undefined' && chrome.storage?.session) {
      chrome.storage.session.remove(['fastac_vault_key_v2']).catch(() => {});
    }
  }
}
