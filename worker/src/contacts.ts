/** Email addresses and phone numbers as people type them. */

export type ContactKind = 'email' | 'phone';

export interface Contact {
  kind: ContactKind;
  /** Canonical form: lowercase email, or E.164 phone (+15551234567). */
  value: string;
  /** Masked for display: "s•••@gmail.com" or "•••• 4567". */
  hint: string;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Returns null if the text is neither a valid email nor a phone number. */
export function parseContact(text: unknown): Contact | null {
  if (typeof text !== 'string' || text.length > 254) {
    return null;
  }
  const trimmed = text.trim();
  if (trimmed.includes('@')) {
    const value = trimmed.toLowerCase();
    if (!EMAIL.test(value)) {
      return null;
    }
    const [local, domain] = value.split('@');
    return { kind: 'email', value, hint: `${local[0]}•••@${domain}` };
  }
  // Phones must include the country code: +1 555 123 4567.
  const digits = trimmed.replace(/[\s().-]/g, '');
  if (!/^\+[1-9]\d{7,14}$/.test(digits)) {
    return null;
  }
  return { kind: 'phone', value: digits, hint: `•••• ${digits.slice(-4)}` };
}
