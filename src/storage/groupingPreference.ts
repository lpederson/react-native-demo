import { createAsyncStorage } from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

import { STORAGE_NAME } from './launchState';

const GROUPING_KEY = 'groupBySection';

/**
 * Whether grocery lists are grouped by store section on this phone. On by
 * default; when off, no list is grouped, whatever the list says.
 */
let groupBySection = true;
const listeners = new Set<() => void>();

function set(value: boolean) {
  groupBySection = value;
  listeners.forEach(listener => listener());
}

/** Reads the saved setting; call once at start-up. */
export async function loadGroupingPreference(): Promise<void> {
  const saved = await createAsyncStorage(STORAGE_NAME).getItem(GROUPING_KEY);
  set(saved !== 'false');
}

/** Changes the setting now, and saves it for next time. */
export async function saveGroupingPreference(value: boolean): Promise<void> {
  set(value);
  await createAsyncStorage(STORAGE_NAME).setItem(
    GROUPING_KEY,
    value ? 'true' : 'false',
  );
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The current setting, kept up to date. */
export function useGroupBySection(): boolean {
  return useSyncExternalStore(subscribe, () => groupBySection);
}
