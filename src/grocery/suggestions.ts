import { normalizeName } from './core/reducer';
import type { GroceryList } from './core/types';

interface Candidate {
  name: string;
  count: number;
  last: number;
}

/**
 * Everything bought before, on any of the user's lists: how often, and
 * when last. Named as it was written most recently.
 */
export function purchaseCounts(lists: GroceryList[]): Map<string, Candidate> {
  const counts = new Map<string, Candidate>();
  for (const list of lists) {
    for (const record of list.history) {
      if (record.deleted) {
        continue;
      }
      for (const item of record.items) {
        if (item.deleted) {
          continue;
        }
        const key = normalizeName(item.name);
        const current = counts.get(key);
        if (!current) {
          counts.set(key, {
            name: item.name,
            count: 1,
            last: item.checkedOffAt,
          });
        } else {
          current.count++;
          if (item.checkedOffAt > current.last) {
            current.last = item.checkedOffAt;
            current.name = item.name;
          }
        }
      }
    }
  }
  return counts;
}

/**
 * Past items to offer while adding to `list`. With no `query`, the ones
 * bought most often ("buy again"); otherwise those with a word starting
 * with it, most often bought first. Items already waiting on the list are
 * left out.
 */
export function suggestItems(
  counts: Map<string, Candidate>,
  list: GroceryList | null,
  query: string,
  limit = 6,
): string[] {
  const waiting = new Set(
    (list?.items ?? [])
      .filter(item => !item.checkedOff)
      .map(item => normalizeName(item.name)),
  );
  const q = normalizeName(query);
  const matches: Candidate[] = [];
  for (const [key, candidate] of counts) {
    if (waiting.has(key) || key === q) {
      continue;
    }
    if (q && !key.split(' ').some(word => word.startsWith(q))) {
      continue;
    }
    matches.push(candidate);
  }
  return matches
    .sort((a, b) => b.count - a.count || b.last - a.last)
    .slice(0, limit)
    .map(candidate => candidate.name);
}

/**
 * The word being typed at the end of `text`, which a suggestion would
 * replace: "milk eg" -> "eg". Empty right after a space or comma.
 */
export function wordBeingTyped(text: string): string {
  return /[^\s,;]*$/.exec(text)?.[0] ?? '';
}
