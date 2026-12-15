import { createAsyncStorage } from '@react-native-async-storage/async-storage';

import type { ServerConfig } from './config';
import type { ActiveTrip } from './core/types';

/**
 * The lists cached on the phone, kept per server and per signed-in user
 * (see userStoragePrefix), so one account never sees another's data and
 * switching servers never sends changes to the wrong one. The session
 * itself is in the Keychain (src/auth/sessionStore.ts), not here.
 */
const groceryStorage = createAsyncStorage('grocery');

/** Keys the sync client and shopping mode keep under each prefix. */
const CACHE_KEYS = ['serverState', 'pendingActions', 'activeTrips'];
const ACTIVE_TRIPS_KEY = 'activeTrips';

export function userStoragePrefix(server: ServerConfig, userId: string) {
  return `${server.storagePrefix}${userId}:`;
}

/** The grocery storage with every key prefixed, for one user's cache. */
export function prefixedStorage(prefix: string) {
  return {
    getItem: (key: string) => groceryStorage.getItem(prefix + key),
    setItem: (key: string, value: string) =>
      groceryStorage.setItem(prefix + key, value),
  };
}

/** Removes a user's cached lists and unsent changes, on sign-out. */
export async function clearUserCache(prefix: string): Promise<void> {
  await Promise.all(
    CACHE_KEYS.map(key => groceryStorage.removeItem(prefix + key)),
  );
}

/** Shopping trips in progress on this device, by list id. */
export type ActiveTrips = Record<string, ActiveTrip>;

/** Kept so that shopping mode survives the app being closed mid-trip. */
export async function loadActiveTrips(prefix: string): Promise<ActiveTrips> {
  const saved = await groceryStorage.getItem(prefix + ACTIVE_TRIPS_KEY);
  return saved ? JSON.parse(saved) : {};
}

export async function saveActiveTrips(
  prefix: string,
  trips: ActiveTrips,
): Promise<void> {
  await groceryStorage.setItem(
    prefix + ACTIVE_TRIPS_KEY,
    JSON.stringify(trips),
  );
}
