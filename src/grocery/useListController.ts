import { useCallback, useEffect, useMemo, useRef } from 'react';
import { AccessibilityInfo, Vibration } from 'react-native';

import type { GroceryItem, InputSource } from './core/types';
import { createId } from './ids';
import { parseItemNames } from './parseInput';
import type { GroceryStore } from './useGroceryStore';

/** What one list shows, and the changes that can be made to it. */
export function useListController(store: GroceryStore, listId: string) {
  const { client, person, setActiveTrip } = store;
  const list = store.lists.find(candidate => candidate.id === listId) ?? null;
  const activeTrip = store.activeTrips[listId] ?? null;

  /** Adds every item in the text; returns how many names were found. */
  const addItems = useCallback(
    (text: string, source: InputSource): number => {
      const names = parseItemNames(text, source);
      if (person && names.length) {
        client.dispatch({
          type: 'addItems',
          listId,
          by: person,
          source,
          items: names.map(name => ({ id: createId(), name })),
        });
      }
      return names.length;
    },
    [client, listId, person],
  );

  const deleteItem = useCallback(
    (item: GroceryItem) =>
      client.dispatch({ type: 'deleteItem', listId, id: item.id }),
    [client, listId],
  );

  /** One delete per item, so each is confirmed (and resent) on its own. */
  const deleteItems = useCallback(
    (ids: Iterable<string>) => {
      for (const id of ids) {
        client.dispatch({ type: 'deleteItem', listId, id });
      }
    },
    [client, listId],
  );

  const renameItem = useCallback(
    (item: GroceryItem, name: string) =>
      client.dispatch({ type: 'renameItem', listId, id: item.id, name }),
    [client, listId],
  );

  const startShopping = useCallback(
    () => setActiveTrip(listId, { id: createId(), startedAt: Date.now() }),
    [listId, setActiveTrip],
  );

  /** Ends shopping mode and records what was checked off in the history. */
  const finishShopping = useCallback(() => {
    if (!activeTrip || !person) {
      return;
    }
    client.dispatch({
      type: 'finishTrip',
      listId,
      trip: activeTrip,
      by: person,
    });
    setActiveTrip(listId, null);
  }, [activeTrip, client, listId, person, setActiveTrip]);

  const checkOff = useCallback(
    (item: GroceryItem) => {
      if (activeTrip && person) {
        client.dispatch({
          type: 'checkOff',
          listId,
          id: item.id,
          tripId: activeTrip.id,
          by: person,
        });
      }
    },
    [activeTrip, client, listId, person],
  );

  const uncheck = useCallback(
    (item: GroceryItem) => {
      if (activeTrip) {
        client.dispatch({
          type: 'uncheck',
          listId,
          id: item.id,
          tripId: activeTrip.id,
        });
      }
    },
    [activeTrip, client, listId],
  );

  const items = list?.items;
  const groups = useMemo(() => {
    const toBuy: GroceryItem[] = [];
    const inMyCart: GroceryItem[] = [];
    let inOtherCarts = 0;
    for (const item of items ?? []) {
      if (!item.checkedOff) {
        toBuy.push(item);
      } else if (item.checkedOff.tripId === activeTrip?.id) {
        inMyCart.push(item);
      } else {
        inOtherCarts++;
      }
    }
    return { toBuy, inMyCart, inOtherCarts };
  }, [items, activeTrip]);

  // Items someone else added since this trip started. (addedAt is the
  // server's clock and startedAt this phone's; they are close enough.)
  const personId = person.id;
  const newItems = useMemo(
    () =>
      activeTrip
        ? groups.toBuy.filter(
            item =>
              item.addedBy.id !== personId &&
              item.addedAt > activeTrip.startedAt,
          )
        : [],
    [groups.toBuy, activeTrip, personId],
  );
  useNewItemAlerts(newItems, activeTrip?.id ?? null);
  const newItemIds = useMemo(
    () => new Set(newItems.map(item => item.id)),
    [newItems],
  );

  return {
    /** Null once the list has been deleted (possibly by someone else). */
    list,
    ...groups,
    shopping: activeTrip !== null,
    /** Waiting items others added during this trip, to point them out. */
    newItemIds,
    addItems,
    deleteItem,
    deleteItems,
    renameItem,
    startShopping,
    finishShopping,
    checkOff,
    uncheck,
  };
}

/**
 * Buzzes, and tells a screen reader, when someone adds an item mid-trip.
 * Items already there when the screen opened (or the trip started) are
 * not announced, so reopening the app mid-trip stays quiet.
 */
function useNewItemAlerts(newItems: GroceryItem[], tripId: string | null) {
  const seen = useRef<{ tripId: string | null; ids: Set<string> } | null>(null);
  useEffect(() => {
    if (!seen.current || seen.current.tripId !== tripId) {
      seen.current = { tripId, ids: new Set(newItems.map(item => item.id)) };
      return;
    }
    const arrived = newItems.filter(item => !seen.current!.ids.has(item.id));
    if (arrived.length === 0) {
      return;
    }
    arrived.forEach(item => seen.current!.ids.add(item.id));
    Vibration.vibrate(300);
    const names = arrived.map(item => item.name).join(', ');
    AccessibilityInfo.announceForAccessibility(
      `${arrived[0].addedBy.name || 'Someone'} added ${names}`,
    );
  }, [newItems, tripId]);
}
