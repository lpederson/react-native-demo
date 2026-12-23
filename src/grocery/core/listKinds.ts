import type { GroceryList } from './types';

/**
 * What a list is for. Only grocery lists are grouped by store section;
 * the others are plain lists. Each has an example for its add box.
 */
export const LIST_KINDS = [
  { id: 'grocery', label: 'Grocery', icon: '🛒', example: 'milk, eggs, bread' },
  {
    id: 'hardware',
    label: 'Hardware',
    icon: '🔨',
    example: 'screws, tape, lightbulbs',
  },
  {
    id: 'pharmacy',
    label: 'Pharmacy',
    icon: '💊',
    example: 'vitamins, toothpaste, plasters',
  },
  { id: 'clothing', label: 'Clothing', icon: '👕', example: 'socks, jeans' },
  { id: 'gifts', label: 'Gifts', icon: '🎁', example: 'card, wrapping, ribbon' },
  { id: 'other', label: 'Other', icon: '📝', example: 'batteries, stamps' },
] as const;

export type ListKind = (typeof LIST_KINDS)[number]['id'];

/** New lists, and lists from before types, are grocery lists. */
export const DEFAULT_KIND: ListKind = 'grocery';

export function isListKind(value: unknown): value is ListKind {
  return LIST_KINDS.some(kind => kind.id === value);
}

/**
 * A list's type: grocery if it has none (made before types), other if it
 * has one this version does not know.
 */
export function kindOf(list: Pick<GroceryList, 'kind'>): ListKind {
  if (list.kind === undefined) {
    return DEFAULT_KIND;
  }
  return isListKind(list.kind) ? list.kind : 'other';
}

export function kindInfo(kind: ListKind) {
  return LIST_KINDS.find(info => info.id === kind)!;
}
