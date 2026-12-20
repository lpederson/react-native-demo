/**
 * Pure state transitions for the shared lists, used by the app (to show
 * changes before the server confirms them) and the sync server (which is the
 * source of truth). Who may make each change is checked by the server, not
 * here.
 */
import { isSection } from './sections';
import type {
  GroceryAction,
  GroceryItem,
  GroceryList,
  GroceryState,
  HistoryRecord,
  ItemDetails,
  ListItemAction,
  Person,
} from './types';

export function normalizeName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

function cleanName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

/** Longest quantity and note kept, so one item cannot bloat the lists. */
const MAX_QUANTITY = 30;
const MAX_NOTE = 200;

/**
 * Sets `item`'s quantity and note from `details`: undefined keeps what is
 * there, and a blank value removes it.
 */
function withExtras<T extends ItemDetails>(
  item: T,
  details: { quantity?: unknown; note?: unknown },
): T {
  const next = { ...item };
  for (const [key, max] of [
    ['quantity', MAX_QUANTITY],
    ['note', MAX_NOTE],
  ] as const) {
    const value = details[key];
    if (value === undefined) {
      continue;
    }
    const cleaned = typeof value === 'string' ? cleanName(value) : '';
    if (cleaned) {
      next[key] = cleaned.slice(0, max);
    } else {
      delete next[key];
    }
  }
  return next;
}

/** Whether `a` and `b` have the same quantity and note. */
function sameExtras(a: ItemDetails, b: ItemDetails): boolean {
  return a.quantity === b.quantity && a.note === b.note;
}

/**
 * Applies one action. `now` is the time to record; the server passes its own
 * clock so that audit timestamps do not depend on each phone's clock.
 */
export function applyAction(
  state: GroceryState,
  action: GroceryAction,
  now: number,
): GroceryState {
  switch (action.type) {
    case 'createList': {
      const name = cleanName(action.name);
      if (!name || state.lists.some(list => list.id === action.id)) {
        return state;
      }
      const list: GroceryList = {
        id: action.id,
        name,
        ownerId: action.by.id,
        members: [action.by],
        invites: [],
        items: [],
        history: [],
      };
      return { ...state, lists: [...state.lists, list] };
    }

    case 'renameList': {
      const name = cleanName(action.name);
      if (!name) {
        return state;
      }
      return updateList(state, action.listId, list =>
        list.name === name ? list : { ...list, name },
      );
    }

    case 'deleteList':
      return updateList(state, action.listId, list => ({
        ...list,
        deleted: { by: action.by, at: now },
      }));

    case 'reorderLists': {
      const known = new Set(state.lists.map(list => list.id));
      const order = [...new Set(action.listIds)].filter(id => known.has(id));
      const current = state.orders[action.by.id] ?? [];
      if (
        order.length === current.length &&
        order.every((id, i) => id === current[i])
      ) {
        return state;
      }
      return { ...state, orders: { ...state.orders, [action.by.id]: order } };
    }

    case 'removeMember':
      return updateList(state, action.listId, list => {
        const members = list.members.filter(m => m.id !== action.userId);
        return members.length === list.members.length
          ? list
          : { ...list, members };
      });

    case 'addInvite':
      return updateList(state, action.listId, list => {
        const { invite } = action;
        const duplicate = list.invites.some(
          existing =>
            existing.id === invite.id ||
            (invite.contactHash && existing.contactHash === invite.contactHash),
        );
        return duplicate
          ? list
          : { ...list, invites: [...list.invites, invite] };
      });

    case 'revokeInvite':
      return updateList(state, action.listId, list => {
        const invites = list.invites.filter(i => i.id !== action.inviteId);
        return invites.length === list.invites.length
          ? list
          : { ...list, invites };
      });

    case 'acceptInvite':
      return updateList(state, action.listId, list => {
        const invites = list.invites.filter(i => i.id !== action.inviteId);
        if (invites.length === list.invites.length) {
          return list;
        }
        const isMember = list.members.some(m => m.id === action.person.id);
        return {
          ...list,
          invites,
          members: isMember ? list.members : [...list.members, action.person],
        };
      });

    case 'moveItems': {
      const from = state.lists.find(list => list.id === action.listId);
      const to = state.lists.find(list => list.id === action.toListId);
      if (!from || !to || from.deleted || to.deleted || from === to) {
        return state;
      }
      const ids = new Set(action.itemIds);
      // Only items still to buy: one already in a cart stays with its trip.
      const moving = from.items.filter(
        item => ids.has(item.id) && !item.checkedOff,
      );
      if (moving.length === 0) {
        return state;
      }
      const knownIds = new Set(to.items.map(item => item.id));
      const waiting = new Set(
        to.items
          .filter(item => !item.checkedOff)
          .map(item => normalizeName(item.name)),
      );
      const arriving: GroceryItem[] = [];
      for (const item of moving) {
        const key = normalizeName(item.name);
        if (!knownIds.has(item.id) && !waiting.has(key)) {
          waiting.add(key);
          arriving.push(item);
        }
      }
      const moved = new Set(moving.map(item => item.id));
      const lists = state.lists.map(list => {
        if (list === from) {
          return { ...list, items: list.items.filter(i => !moved.has(i.id)) };
        }
        if (list === to && arriving.length) {
          return { ...list, items: [...list.items, ...arriving] };
        }
        return list;
      });
      return { ...state, lists };
    }

    case 'renamePerson': {
      let changed = false;
      const lists = state.lists.map(list => {
        const next = renamePerson(list, action.person);
        changed = changed || next !== list;
        return next;
      });
      return changed ? { ...state, lists } : state;
    }

    case 'addItems':
    case 'deleteItem':
    case 'setItemSection':
    case 'renameItem':
    case 'checkOff':
    case 'uncheck':
    case 'finishTrip':
    case 'deleteTrip':
    case 'deleteTripItems':
      return updateList(state, action.listId, list =>
        applyItemAction(list, action, now),
      );

    default:
      // An action from a newer app version than this server: ignore it
      // rather than lose the lists.
      return state;
  }
}

/** Updates one list that exists and is not deleted. */
function updateList(
  state: GroceryState,
  listId: string,
  update: (list: GroceryList) => GroceryList,
): GroceryState {
  const index = state.lists.findIndex(list => list.id === listId);
  const list = state.lists[index];
  if (!list || list.deleted) {
    return state;
  }
  const next = update(list);
  if (next === list) {
    return state;
  }
  const lists = [...state.lists];
  lists[index] = next;
  return { ...state, lists };
}

function applyItemAction(
  list: GroceryList,
  action: ListItemAction,
  now: number,
): GroceryList {
  switch (action.type) {
    case 'addItems': {
      // An add the server applied but never confirmed is resent after a
      // reconnect; by then the item may already be on the list or, if
      // someone shopped for it meanwhile, in the history.
      const knownIds = new Set(list.items.map(item => item.id));
      for (const record of list.history) {
        for (const item of record.items) {
          knownIds.add(item.id);
        }
      }
      // Skip names already waiting on the list, so two people adding "milk"
      // at once do not produce two rows.
      const activeNames = new Set(
        list.items
          .filter(item => !item.checkedOff)
          .map(item => normalizeName(item.name)),
      );
      const added: GroceryItem[] = [];
      for (const details of action.items) {
        const trimmed = cleanName(details.name);
        const key = normalizeName(trimmed);
        if (!trimmed || knownIds.has(details.id) || activeNames.has(key)) {
          continue;
        }
        activeNames.add(key);
        added.push(
          withExtras(
            {
              id: details.id,
              name: trimmed,
              source: action.source,
              addedBy: action.by,
              addedAt: now,
            },
            details,
          ),
        );
      }
      return added.length
        ? { ...list, items: [...list.items, ...added] }
        : list;
    }

    case 'deleteItem': {
      const items = list.items.filter(item => item.id !== action.id);
      return items.length === list.items.length ? list : { ...list, items };
    }

    case 'setItemSection': {
      const { section } = action;
      if (section !== '' && !isSection(section)) {
        return list;
      }
      return updateItems(list, item => {
        if (item.id !== action.id || (item.section ?? '') === section) {
          return item;
        }
        const next = { ...item };
        if (section) {
          next.section = section;
        } else {
          delete next.section;
        }
        return next;
      });
    }

    case 'renameItem': {
      const name = cleanName(action.name);
      if (!name) {
        return list;
      }
      return updateItems(list, item => {
        if (item.id !== action.id) {
          return item;
        }
        const next = withExtras({ ...item, name }, action);
        return next.name === item.name && sameExtras(next, item) ? item : next;
      });
    }

    case 'checkOff':
      return updateItems(list, item =>
        item.id !== action.id || item.checkedOff
          ? item
          : {
              ...item,
              checkedOff: { tripId: action.tripId, by: action.by, at: now },
            },
      );

    case 'uncheck':
      return updateItems(list, item => {
        if (
          item.id !== action.id ||
          item.checkedOff?.tripId !== action.tripId
        ) {
          return item;
        }
        const rest = { ...item };
        delete rest.checkedOff;
        return rest;
      });

    case 'finishTrip': {
      const { trip } = action;
      if (list.history.some(record => record.id === trip.id)) {
        return list;
      }
      const inTrip = list.items.filter(
        item => item.checkedOff?.tripId === trip.id,
      );
      if (inTrip.length === 0) {
        // Nothing was checked off, so there is nothing to audit.
        return list;
      }
      const record: HistoryRecord = {
        id: trip.id,
        shopper: action.by,
        startedAt: trip.startedAt,
        finishedAt: now,
        items: inTrip.map(item => ({
          id: item.id,
          name: item.name,
          ...(item.quantity && { quantity: item.quantity }),
          ...(item.note && { note: item.note }),
          ...(item.section && { section: item.section }),
          addedBy: item.addedBy,
          addedAt: item.addedAt,
          checkedOffBy: item.checkedOff!.by,
          checkedOffAt: item.checkedOff!.at,
        })),
      };
      return {
        ...list,
        items: list.items.filter(item => item.checkedOff?.tripId !== trip.id),
        history: [record, ...list.history],
      };
    }

    case 'deleteTrip':
      return updateRecord(list, action.tripId, record => ({
        ...record,
        deleted: { by: action.by, at: now },
      }));

    case 'deleteTripItems': {
      const ids = new Set(action.itemIds);
      return updateRecord(list, action.tripId, record => {
        let changed = false;
        const items = record.items.map(item => {
          if (!ids.has(item.id) || item.deleted) {
            return item;
          }
          changed = true;
          return { ...item, deleted: { by: action.by, at: now } };
        });
        return changed ? { ...record, items } : record;
      });
    }
  }
}

/** Applies `update` to one history record; `list` itself if unchanged. */
function updateRecord(
  list: GroceryList,
  tripId: string,
  update: (record: HistoryRecord) => HistoryRecord,
): GroceryList {
  const index = list.history.findIndex(record => record.id === tripId);
  const record = list.history[index];
  if (!record || record.deleted) {
    return list;
  }
  const next = update(record);
  if (next === record) {
    return list;
  }
  const history = [...list.history];
  history[index] = next;
  return { ...list, history };
}

function renamePerson(list: GroceryList, person: Person): GroceryList {
  const isStale = (who: Person) =>
    who.id === person.id && who.name !== person.name;
  let renamed = list;
  if (list.members.some(isStale)) {
    renamed = {
      ...list,
      members: list.members.map(m => (isStale(m) ? person : m)),
    };
  }
  return updateItems(renamed, item => {
    const addedByStale = isStale(item.addedBy);
    const checkedOffStale = item.checkedOff && isStale(item.checkedOff.by);
    if (!addedByStale && !checkedOffStale) {
      return item;
    }
    return {
      ...item,
      addedBy: addedByStale ? person : item.addedBy,
      ...(checkedOffStale && {
        checkedOff: { ...item.checkedOff!, by: person },
      }),
    };
  });
}

/** Applies `update` to every item; returns `list` itself if none changed. */
function updateItems(
  list: GroceryList,
  update: (item: GroceryItem) => GroceryItem,
): GroceryList {
  let changed = false;
  const items = list.items.map(item => {
    const next = update(item);
    changed = changed || next !== item;
    return next;
  });
  return changed ? { ...list, items } : list;
}
