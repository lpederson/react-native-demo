/** Small Web Crypto helpers for hashing and encrypting personal data. */

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toHex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)]
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('');
}

function toBase64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function fromBase64(base64: string): Uint8Array {
  return Uint8Array.from(atob(base64), char => char.charCodeAt(0));
}

const hmacKeys = new Map<string, Promise<CryptoKey>>();

/**
 * Keyed hash (HMAC-SHA256): the same input always gives the same hash, so
 * it can be looked up, but it cannot be reversed or guessed without the
 * secret pepper.
 */
export async function keyedHash(
  pepper: string,
  value: string,
): Promise<string> {
  let key = hmacKeys.get(pepper);
  if (!key) {
    key = crypto.subtle.importKey(
      'raw',
      encoder.encode(pepper),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign'],
    );
    hmacKeys.set(pepper, key);
  }
  return toHex(
    await crypto.subtle.sign('HMAC', await key, encoder.encode(value)),
  );
}

/** Plain SHA-256, for session tokens that are already random. */
export async function sha256(value: string): Promise<string> {
  return toHex(await crypto.subtle.digest('SHA-256', encoder.encode(value)));
}

export function randomToken(bytes = 32): string {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(bytes)));
}

export function randomCode(digits = 6): string {
  const [value] = crypto.getRandomValues(new Uint32Array(1));
  return String(value % 10 ** digits).padStart(digits, '0');
}

/** Constant-time string comparison. */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) {
    return false;
  }
  let difference = 0;
  for (let i = 0; i < a.length; i++) {
    difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return difference === 0;
}

const aesKeys = new Map<string, Promise<CryptoKey>>();

function aesKey(base64Key: string): Promise<CryptoKey> {
  let key = aesKeys.get(base64Key);
  if (!key) {
    const raw = fromBase64(base64Key);
    if (raw.length !== 32) {
      throw new Error('DATA_KEY must be base64 of exactly 32 bytes');
    }
    key = crypto.subtle.importKey('raw', raw, 'AES-GCM', false, [
      'encrypt',
      'decrypt',
    ]);
    aesKeys.set(base64Key, key);
  }
  return key;
}

/** AES-256-GCM; the result is "iv.ciphertext", both base64url. */
export async function encrypt(
  base64Key: string,
  plain: string,
): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    await aesKey(base64Key),
    encoder.encode(plain),
  );
  return `${toBase64Url(iv)}.${toBase64Url(new Uint8Array(cipher))}`;
}

export async function decrypt(
  base64Key: string,
  sealed: string,
): Promise<string> {
  const [iv, cipher] = sealed
    .split('.')
    .map(part => fromBase64(part.replace(/-/g, '+').replace(/_/g, '/')));
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv },
    await aesKey(base64Key),
    cipher,
  );
  return decoder.decode(plain);
}
