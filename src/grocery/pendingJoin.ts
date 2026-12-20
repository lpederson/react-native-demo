import { useSyncExternalStore } from 'react';

/**
 * The code of an invite link the app was opened with: shoplist://join/CODE,
 * or the web page's https://…/join/CODE. Null if the URL is not one.
 */
export function joinCodeFrom(url: string | null | undefined): string | null {
  const match = url?.match(
    /^(?:shoplist:\/\/join\/|https:\/\/[^/]+\/join\/)([\w-]{16,64})\/?$/,
  );
  return match ? match[1] : null;
}

// Kept until the user is signed in and the lists can join it.
let pending: string | null = null;
const listeners = new Set<() => void>();

export function setPendingJoin(code: string | null): void {
  pending = code;
  listeners.forEach(listener => listener());
}

/** The invite link code waiting to be joined, if any. */
export function usePendingJoin(): string | null {
  return useSyncExternalStore(
    listener => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => pending,
  );
}
