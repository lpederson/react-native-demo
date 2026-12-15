import type { HistoryRecord } from './core/types';

export interface HistoryDay {
  /** Local calendar date, YYYY-MM-DD. */
  dateKey: string;
  /** Newest first. */
  records: HistoryRecord[];
  /**
   * True when the day has more than one trip; each trip is then labelled by
   * its time so they can be told apart.
   */
  showTimes: boolean;
}

/**
 * The history as people see it: without deleted trips or items, and
 * without trips whose items were all deleted. (The server keeps them.)
 */
export function visibleHistory(records: HistoryRecord[]): HistoryRecord[] {
  const visible: HistoryRecord[] = [];
  for (const record of records) {
    if (record.deleted) {
      continue;
    }
    const items = record.items.filter(item => !item.deleted);
    if (items.length === record.items.length) {
      visible.push(record);
    } else if (items.length > 0) {
      visible.push({ ...record, items });
    }
  }
  return visible;
}

export function localDateKey(timestamp: number): string {
  const date = new Date(timestamp);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/** Groups finished trips by the local date they were finished, newest first. */
export function groupHistoryByDay(records: HistoryRecord[]): HistoryDay[] {
  const sorted = [...records].sort((a, b) => b.finishedAt - a.finishedAt);
  const days: HistoryDay[] = [];
  for (const record of sorted) {
    const dateKey = localDateKey(record.finishedAt);
    const last = days[days.length - 1];
    if (last?.dateKey === dateKey) {
      last.records.push(record);
      last.showTimes = true;
    } else {
      days.push({ dateKey, records: [record], showTimes: false });
    }
  }
  return days;
}

export function formatDay(dateKey: string): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatTime(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });
}
