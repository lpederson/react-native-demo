import * as Keychain from 'react-native-keychain';

import type { Person } from '../grocery/core/types';
import type { ServerTarget } from '../grocery/config';

export interface Session {
  /** Bearer token for the server; kept only in the Keychain/Keystore. */
  token: string;
  user: Person;
  /** Masked address the user signed in with, e.g. "l•••@gmail.com". */
  contactHint: string;
}

/** One session per server, so switching servers in debug builds works. */
const service = (target: ServerTarget) => `lists-session-${target}`;

export async function loadSession(
  target: ServerTarget,
): Promise<Session | null> {
  const saved = await Keychain.getGenericPassword({ service: service(target) });
  if (!saved) {
    return null;
  }
  try {
    return JSON.parse(saved.password) as Session;
  } catch {
    return null;
  }
}

export async function saveSession(
  target: ServerTarget,
  session: Session,
): Promise<void> {
  await Keychain.setGenericPassword('session', JSON.stringify(session), {
    service: service(target),
    // Readable after the first unlock since boot, and never backed up or
    // moved to another device.
    accessible: Keychain.ACCESSIBLE.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
  });
}

export async function clearSession(target: ServerTarget): Promise<void> {
  await Keychain.resetGenericPassword({ service: service(target) });
}
