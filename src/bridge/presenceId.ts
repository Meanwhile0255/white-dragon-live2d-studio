export const PRESENCE_ID_KEY = 'live2d-studio-presence-id';
export const PRESENCE_ID_PATTERN = /^[a-zA-Z0-9-]{8,64}$/;

export interface PresenceCryptoLike {
  randomUUID?: () => string;
  getRandomValues?: <T extends ArrayBufferView>(array: T) => T;
}

export interface PresenceStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function formatUuidV4(bytes: Uint8Array): string {
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Generates a session token accepted by `/api/presence` (`/^[a-zA-Z0-9-]{8,64}$/`).
 * Works in non-secure HTTP contexts (e.g. LAN IPs) where `crypto.randomUUID` is unavailable.
 */
export function createPresenceId(
  cryptoObj: PresenceCryptoLike | null | undefined =
    typeof globalThis !== 'undefined' ? globalThis.crypto : undefined
): string {
  if (typeof cryptoObj?.randomUUID === 'function') {
    try {
      const id = cryptoObj.randomUUID();
      if (PRESENCE_ID_PATTERN.test(id)) return id;
    } catch {
      // Fall through to getRandomValues / Math.random fallback.
    }
  }

  const bytes = new Uint8Array(16);
  if (typeof cryptoObj?.getRandomValues === 'function') {
    try {
      cryptoObj.getRandomValues(bytes);
      return formatUuidV4(bytes);
    } catch {
      // Fall through to Math.random fallback.
    }
  }

  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = Math.floor(Math.random() * 256);
  }
  return formatUuidV4(bytes);
}

export function getOrCreatePresenceId(
  storage?: PresenceStorageLike | null,
  cryptoObj?: PresenceCryptoLike | null
): string {
  let resolvedStorage: PresenceStorageLike | null = null;
  if (storage !== undefined) {
    resolvedStorage = storage;
  } else if (typeof window !== 'undefined') {
    try {
      resolvedStorage = window.sessionStorage;
    } catch {
      resolvedStorage = null;
    }
  }

  if (resolvedStorage) {
    try {
      const existing = resolvedStorage.getItem(PRESENCE_ID_KEY) ?? '';
      if (PRESENCE_ID_PATTERN.test(existing)) {
        return existing;
      }
    } catch {
      // Ignore storage read errors (private browsing / SecurityError).
    }
  }

  const created = createPresenceId(cryptoObj);
  if (resolvedStorage) {
    try {
      resolvedStorage.setItem(PRESENCE_ID_KEY, created);
    } catch {
      // Ignore storage write errors (private browsing / QuotaExceededError).
    }
  }
  return created;
}
