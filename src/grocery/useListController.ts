import { useCallback, useMemo } from 'react';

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
      const names = parseItemNames(text);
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

  return {
    /** Null once the list has been deleted (possibly by someone else). */
    list,
    ...groups,
    shopping: activeTrip !== null,
    addItems,
    deleteItem,
    startShopping,
    finishShopping,
    checkOff,
    uncheck,
  };
}
