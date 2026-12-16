import { createAsyncStorage } from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

import { STORAGE_NAME } from '../storage/launchState';

/**
 * The sync servers the app can use. Debug builds can switch between them on
 * the Profile screen; release builds always use the live one.
 */
export type ServerTarget = 'live' | 'local';

export interface ServerConfig {
  target: ServerTarget;
  label: string;
  /** Shown next to the connection status in debug builds. */
  shortLabel: string;
  /** Base for the sign-in and account requests. */
  httpUrl: string;
  /** The live lists connection. */
  syncUrl: string;
  /**
   * Prefix for this server's cached lists and queued changes on the phone,
   * so switching servers never sends one server's changes to the other.
   */
  storagePrefix: string;
}

const LIVE_HOST = 'lists-sync.pedersonlukeb.workers.dev';

/**
 * The Worker running on this computer: `cd worker && npm run dev`. It prints
 * sign-in codes instead of sending them. The Android emulator reaches the
 * computer at 10.0.2.2. For a physical phone, use the computer's LAN address.
 */
const LOCAL_HOST =
  Platform.OS === 'android' ? '10.0.2.2:8787' : 'localhost:8787';

export const SERVERS: Record<ServerTarget, ServerConfig> = {
  live: {
    target: 'live',
    label: 'Live (Cloudflare)',
    shortLabel: 'Cloudflare',
    httpUrl: `https://${LIVE_HOST}`,
    syncUrl: `wss://${LIVE_HOST}/sync`,
    storagePrefix: 'live:',
  },
  local: {
    target: 'local',
    label: 'Local (this computer)',
    shortLabel: 'Local',
    httpUrl: `http://${LOCAL_HOST}`,
    syncUrl: `ws://${LOCAL_HOST}/sync`,
    storagePrefix: 'local:',
  },
};

/**
 * Sign-in and invites by phone number. Off until the server's Twilio setup
 * is done: keep it in step with PHONE_SIGN_IN in worker/wrangler.jsonc.
 */
export const PHONE_SIGN_IN = false;

/** Whether this build may use a server other than the live one. */
export const CAN_SWITCH_SERVER = __DEV__;
const DEFAULT_TARGET: ServerTarget = __DEV__ ? 'local' : 'live';

const settings = createAsyncStorage(STORAGE_NAME);
const TARGET_KEY = 'syncServer';
let current: ServerTarget = DEFAULT_TARGET;

/** Reads the saved choice; call once at startup, before any list connects. */
export async function loadServerTarget(): Promise<ServerTarget> {
  if (CAN_SWITCH_SERVER) {
    const saved = await settings.getItem(TARGET_KEY);
    if (saved === 'live' || saved === 'local') {
      current = saved;
    }
  }
  return current;
}

export function currentServer(): ServerConfig {
  return SERVERS[current];
}

/** Takes effect the next time the lists are opened. */
export async function setServerTarget(target: ServerTarget): Promise<void> {
  if (!CAN_SWITCH_SERVER) {
    return;
  }
  current = target;
  await settings.setItem(TARGET_KEY, target);
}
