/**
 * Upgrades data saved by earlier versions, so the server and phones can be
 * updated in any order:
 * - the single-list version kept { items, history } with no lists;
 * - lists from before sign-in have no owner or members. Nobody can see them
 *   until the admin claim route gives them an owner.
 */
import { DEFAULT_LIST_ID } from './types';
import type { GroceryAction, GroceryList, GroceryState } from './types';

const DEFAULT_LIST_NAME = 'Groceries';

const LIST_ITEM_ACTIONS = new Set([
  'addItems',
  'deleteItem',
  'checkOff',
  'uncheck',
  'finishTrip',
]);

function upgradeList(list: Partial<GroceryList>): GroceryList {
  return {
    ...list,
    ownerId: list.ownerId ?? null,
    members: list.members ?? [],
    invites: list.invites ?? [],
    items: list.items ?? [],
    history: list.history ?? [],
  } as GroceryList;
}

/** Turns saved state of any version into the current shape. */
export function migrateState(saved: unknown): GroceryState {
  const value = saved as {
    lists?: Partial<GroceryList>[];
    orders?: GroceryState['orders'];
    items?: unknown;
    history?: unknown;
  } | null;
  if (value && Array.isArray(value.lists)) {
    const upToDate =
      value.orders !== undefined &&
      value.lists.every(list => Array.isArray(list.members));
    return upToDate
      ? (value as GroceryState)
      : { lists: value.lists.map(upgradeList), orders: value.orders ?? {} };
  }
  if (value && Array.isArray(value.items)) {
    return {
      lists: [
        upgradeList({
          id: DEFAULT_LIST_ID,
          name: DEFAULT_LIST_NAME,
          items: value.items,
          history: Array.isArray(value.history) ? value.history : [],
        }),
      ],
      orders: {},
    };
  }
  return { lists: [], orders: {} };
}

/**
 * Item actions from before named lists have no list id; they were for the
 * single list, which became the default list.
 */
export function migrateAction(action: GroceryAction): GroceryAction {
  if (
    LIST_ITEM_ACTIONS.has(action.type) &&
    typeof (action as { listId?: unknown }).listId !== 'string'
  ) {
    return { ...action, listId: DEFAULT_LIST_ID } as GroceryAction;
  }
  return action;
}
