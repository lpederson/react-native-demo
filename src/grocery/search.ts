import { normalizeName } from './core/reducer';
import type { GroceryList } from './core/types';
import { visibleHistory } from './historyGroups';

/** Something found by a search: an item waiting on a list, or bought before. */
export interface SearchResult {
  key: string;
  listId: string;
  listName: string;
  name: string;
  quantity?: string;
  note?: string;
  /** Waiting on the list, or when it was last bought there. */
  status: { waiting: true } | { waiting: false; boughtAt: number };
}

/**
 * Items on every list whose name or note contains the query: those still
 * to buy first, then the last time each other name was bought, newest
 * first. Case and accents are ignored.
 */
export function searchLists(
  lists: GroceryList[],
  query: string,
  limit = 50,
): SearchResult[] {
  const needle = fold(query);
  if (!needle) {
    return [];
  }
  const matches = (name: string, note?: string) =>
    fold(name).includes(needle) || (!!note && fold(note).includes(needle));

  const waiting: SearchResult[] = [];
  const bought = new Map<string, SearchResult>();
  for (const list of lists) {
    const waitingHere = new Set<string>();
    for (const item of list.items) {
      if (!item.checkedOff && matches(item.name, item.note)) {
        waitingHere.add(normalizeName(item.name));
        waiting.push({
          key: `${list.id}:${item.id}`,
          listId: list.id,
          listName: list.name,
          name: item.name,
          quantity: item.quantity,
          note: item.note,
          status: { waiting: true },
        });
      }
    }
    for (const record of visibleHistory(list.history)) {
      for (const item of record.items) {
        const name = normalizeName(item.name);
        const key = `${list.id}:${name}`;
        const seen = bought.get(key);
        if (
          waitingHere.has(name) ||
          !matches(item.name, item.note) ||
          (seen &&
            !seen.status.waiting &&
            seen.status.boughtAt >= record.finishedAt)
        ) {
          continue;
        }
        bought.set(key, {
          key: `bought:${key}`,
          listId: list.id,
          listName: list.name,
          name: item.name,
          quantity: item.quantity,
          status: { waiting: false, boughtAt: record.finishedAt },
        });
      }
    }
  }
  const history = [...bought.values()].sort(
    (a, b) => boughtAt(b) - boughtAt(a),
  );
  return [...waiting, ...history].slice(0, limit);
}

const boughtAt = (result: SearchResult) =>
  result.status.waiting ? 0 : result.status.boughtAt;

/** Lower case without accents: "Crème" matches "creme". */
function fold(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}
