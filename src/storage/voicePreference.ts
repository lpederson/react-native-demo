import { createAsyncStorage } from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

import { STORAGE_NAME } from './launchState';

const VOICE_DELAY_KEY = 'voiceAddDelay';

/**
 * When voice input adds what was said: after this long without speech (in
 * ms), or only when the mic is stopped (null). 0 is as soon as the phone's
 * recognizer hears a pause, which iPhones do not do by themselves, so
 * there it is the same as tapping stop.
 */
export type VoiceAddDelay = number | null;

export const DEFAULT_VOICE_DELAY: VoiceAddDelay = 0;

/** The choices offered in Profile, for this platform. */
export function voiceDelayOptions(): { value: string; label: string }[] {
  const waits = [1000, 2000, 3000, 5000].map(ms => ({
    value: String(ms),
    label: `After ${ms / 1000} second${ms === 1000 ? '' : 's'} of quiet`,
  }));
  return Platform.OS === 'android'
    ? [
        { value: '0', label: 'As soon as you pause' },
        ...waits,
        { value: 'stop', label: 'Only when you tap stop' },
      ]
    : // On iPhone, 0 already means "when you tap stop".
      [...waits, { value: '0', label: 'Only when you tap stop' }];
}

export const voiceDelayToString = (delay: VoiceAddDelay) =>
  delay === null ? 'stop' : String(delay);

/** A saved or chosen value; anything unknown is the default. */
export function voiceDelayFrom(value: string | null): VoiceAddDelay {
  if (value === 'stop') {
    return null;
  }
  const ms = Number(value);
  return value !== null && Number.isInteger(ms) && ms >= 0 && ms <= 10_000
    ? ms
    : DEFAULT_VOICE_DELAY;
}

let voiceDelay: VoiceAddDelay = DEFAULT_VOICE_DELAY;
const listeners = new Set<() => void>();

function set(value: VoiceAddDelay) {
  voiceDelay = value;
  listeners.forEach(listener => listener());
}

/** Reads the saved setting; call once at start-up. */
export async function loadVoicePreference(): Promise<void> {
  set(
    voiceDelayFrom(
      await createAsyncStorage(STORAGE_NAME).getItem(VOICE_DELAY_KEY),
    ),
  );
}

/** Changes the setting now, and saves it for next time. */
export async function saveVoicePreference(value: VoiceAddDelay): Promise<void> {
  set(value);
  await createAsyncStorage(STORAGE_NAME).setItem(
    VOICE_DELAY_KEY,
    voiceDelayToString(value),
  );
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The current setting, kept up to date. */
export function useVoiceAddDelay(): VoiceAddDelay {
  return useSyncExternalStore(subscribe, () => voiceDelay);
}
