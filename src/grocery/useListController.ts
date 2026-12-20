import { useCallback, useEffect, useMemo, useRef } from 'react';
import { AccessibilityInfo, Vibration } from 'react-native';

import { kindInfo, kindOf } from './core/listKinds';
import { normalizeName, SHOPPER_STALE_MS } from './core/reducer';
import type {
  GroceryAction,
  GroceryItem,
  InputSource,
  ItemDetails,
  Shopper,
} from './core/types';
import { createId } from './ids';
import { useGroupBySection } from '../storage/groupingPreference';
import { parseItems } from './parseInput';
import {
  groupBySection,
  learnedSections,
  type Section,
  sectionOrder,
} from './core/sections';
import { purchaseCounts, suggestItems } from './suggestions';
import { countLabel } from './labels';
import type { GroceryStore } from './useGroceryStore';

/** What adding found: how many items, and which were already waiting. */
export interface AddResult {
  found: number;
  /** Names skipped because the list already has them. */
  alreadyOnList: string[];
}

/** Where selected items go: a list, or a new one with this name. */
export type MoveTarget = { listId: string } | { newListName: string };

/** What one list shows, and the changes that can be made to it. */
export function useListController(store: GroceryStore, listId: string) {
  const { dispatch, defer, person, setActiveTrip } = store;
  const list = store.lists.find(candidate => candidate.id === listId) ?? null;
  const activeTrip = store.activeTrips[listId] ?? null;
  const items = list?.items;
  const kind = kindOf(list ?? {});

  /** Adds the items, except names the list already has (said in result). */
  const addDetails = useCallback(
    (found: ItemDetails[], source: InputSource): AddResult => {
      const waiting = new Set(
        (items ?? [])
          .filter(item => !item.checkedOff)
          .map(item => normalizeName(item.name)),
      );
      const alreadyOnList: string[] = [];
      const adding: ItemDetails[] = [];
      for (const details of found) {
        const key = normalizeName(details.name);
        if (waiting.has(key)) {
          alreadyOnList.push(details.name);
        } else {
          // Said twice in one go: added once, without a warning.
          waiting.add(key);
          adding.push(details);
        }
      }
      if (adding.length) {
        dispatch({
          type: 'addItems',
          listId,
          by: person,
          source,
          items: adding.map(details => ({ id: createId(), ...details })),
        });
      }
      return { found: found.length, alreadyOnList };
    },
    [dispatch, items, listId, person],
  );

  /** Adds every item in the text ("2 milk eggs"). */
  const addItems = useCallback(
    (text: string, source: InputSource) =>
      addDetails(parseItems(text, source), source),
    [addDetails],
  );

  /** Adds items by their exact names, such as a tapped suggestion. */
  const addNames = useCallback(
    (names: string[]) =>
      addDetails(
        names.map(name => ({ name })),
        'text',
      ),
    [addDetails],
  );

  const deleteItem = useCallback(
    (item: GroceryItem) =>
      dispatch({ type: 'deleteItem', listId, id: item.id }),
    [dispatch, listId],
  );

  /**
   * One delete per item, so each is confirmed (and resent) on its own.
   * Can be undone for a few seconds.
   */
  const deleteItems = useCallback(
    (ids: string[]) =>
      defer(
        countLabel(ids.length, 'deleted'),
        ids.map(id => ({ type: 'deleteItem', listId, id })),
      ),
    [defer, listId],
  );

  /** Changes an item's name, quantity, note and price (null removes it). */
  const editItem = useCallback(
    (item: GroceryItem, details: ItemDetails & { price?: number | null }) =>
      dispatch({
        type: 'renameItem',
        listId,
        id: item.id,
        name: details.name,
        quantity: details.quantity ?? '',
        note: details.note ?? '',
        ...(details.price !== undefined && { price: details.price }),
      }),
    [dispatch, listId],
  );

  /** "I'll get it": the item is the user's to buy, for everyone to see. */
  const claimItem = useCallback(
    (item: GroceryItem) =>
      dispatch({ type: 'claimItem', listId, id: item.id, by: person }),
    [dispatch, listId, person],
  );

  const unclaimItem = useCallback(
    (item: GroceryItem) =>
      dispatch({ type: 'unclaimItem', listId, id: item.id }),
    [dispatch, listId],
  );

  /** Puts an item just before another (or last, with null). */
  const moveItemBefore = useCallback(
    (item: GroceryItem, beforeId: string | null) =>
      dispatch({ type: 'moveItemBefore', listId, id: item.id, beforeId }),
    [dispatch, listId],
  );

  // Staples: what the list always needs, added again with one tap.
  const staples = list?.staples;
  const stapleKeys = useMemo(
    () => new Set((staples ?? []).map(staple => normalizeName(staple.name))),
    [staples],
  );
  const isStaple = useCallback(
    (name: string) => stapleKeys.has(normalizeName(name)),
    [stapleKeys],
  );
  const setStaple = useCallback(
    (details: ItemDetails, staple: boolean) =>
      dispatch({
        type: 'setStaple',
        listId,
        name: details.name,
        quantity: details.quantity ?? '',
        staple,
      }),
    [dispatch, listId],
  );
  /** Staples not waiting on the list now. */
  const missingStaples = useMemo(() => {
    const waiting = new Set(
      (items ?? [])
        .filter(item => !item.checkedOff)
        .map(item => normalizeName(item.name)),
    );
    return (staples ?? []).filter(
      staple => !waiting.has(normalizeName(staple.name)),
    );
  }, [items, staples]);
  const addStaples = useCallback(
    () => addDetails(missingStaples, 'staple'),
    [addDetails, missingStaples],
  );

  /** Changes just the name. */
  const renameItem = useCallback(
    (item: GroceryItem, name: string) =>
      dispatch({ type: 'renameItem', listId, id: item.id, name }),
    [dispatch, listId],
  );

  /**
   * Moves items to another list, or to a new one. Can be undone for a few
   * seconds, new list included.
   */
  const moveItems = useCallback(
    (ids: string[], target: MoveTarget) => {
      const actions: GroceryAction[] = [];
      let toListId: string;
      let toName: string;
      if ('newListName' in target) {
        toName = target.newListName.trim().replace(/\s+/g, ' ');
        if (!toName) {
          return;
        }
        toListId = createId();
        actions.push({
          type: 'createList',
          id: toListId,
          name: toName,
          by: person,
        });
      } else {
        toListId = target.listId;
        toName = store.lists.find(l => l.id === toListId)?.name ?? 'list';
      }
      actions.push({ type: 'moveItems', listId, toListId, itemIds: ids });
      defer(countLabel(ids.length, `moved to ${toName}`), actions);
    },
    [defer, listId, person, store.lists],
  );

  /** Starts shopping mode, and tells everyone on the list. */
  const startShopping = useCallback(() => {
    const trip = { id: createId(), startedAt: Date.now() };
    setActiveTrip(listId, trip);
    dispatch({ type: 'startTrip', listId, trip, by: person });
  }, [dispatch, listId, person, setActiveTrip]);

  /** Ends shopping mode and records what was checked off in the history. */
  const finishShopping = useCallback(() => {
    if (!activeTrip || !person) {
      return;
    }
    dispatch({
      type: 'finishTrip',
      listId,
      trip: activeTrip,
      by: person,
    });
    setActiveTrip(listId, null);
  }, [activeTrip, dispatch, listId, person, setActiveTrip]);

  const checkOff = useCallback(
    (item: GroceryItem) => {
      if (activeTrip && person) {
        dispatch({
          type: 'checkOff',
          listId,
          id: item.id,
          tripId: activeTrip.id,
          by: person,
        });
      }
    },
    [activeTrip, dispatch, listId, person],
  );

  const uncheck = useCallback(
    (item: GroceryItem) => {
      if (activeTrip) {
        dispatch({
          type: 'uncheck',
          listId,
          id: item.id,
          tripId: activeTrip.id,
        });
      }
    },
    [activeTrip, dispatch, listId],
  );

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

  // Running totals of the items that have a price.
  const totals = useMemo(
    () => ({
      toBuy: totalOf(groups.toBuy),
      inMyCart: totalOf(groups.inMyCart),
    }),
    [groups],
  );

  // Others shopping from this list now (not the user, and not long ago).
  const shoppers = list?.shoppers;
  const otherShoppers = useMemo(
    () => activeShoppers(shoppers, person.id, Date.now()),
    [shoppers, person.id],
  );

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

  // Items by store section, in the order this list's past trips went
  // through the store. Where people dragged items before is remembered.
  const history = list?.history;
  const learned = useMemo(
    () => learnedSections({ items: items ?? [], history: history ?? [] }),
    [items, history],
  );
  const order = useMemo(
    () => sectionOrder(history ?? [], learned),
    [history, learned],
  );
  // Only grocery lists are sorted into store sections, and only when this
  // phone and the list both have it on.
  const groupingAllowed = useGroupBySection() && kind === 'grocery';
  const grouped = groupingAllowed && list?.grouped !== false;
  const sections = useMemo(
    () => (grouped ? groupBySection(groups.toBuy, order, learned) : null),
    [grouped, groups.toBuy, order, learned],
  );

  /** Turns grouping on or off for this list, for everyone on it. */
  const setGrouped = useCallback(
    (on: boolean) => dispatch({ type: 'setListGrouping', listId, grouped: on }),
    [dispatch, listId],
  );

  /** Puts an item in a section, for everyone on the list. */
  const setSection = useCallback(
    (item: GroceryItem, section: Section) =>
      dispatch({ type: 'setItemSection', listId, id: item.id, section }),
    [dispatch, listId],
  );

  // Things bought before, on lists of the same type, to offer while adding.
  const counts = useMemo(
    () => purchaseCounts(store.lists.filter(other => kindOf(other) === kind)),
    [store.lists, kind],
  );
  const suggest = useCallback(
    (query: string) => suggestItems(counts, list, query),
    [counts, list],
  );

  /** The user's other lists, to move items to. */
  const otherLists = useMemo(
    () =>
      store.lists
        .filter(other => other.id !== listId)
        .map(other => ({ id: other.id, name: other.name })),
    [store.lists, listId],
  );

  return {
    /** Null once the list has been deleted (possibly by someone else). */
    list,
    ...groups,
    shopping: activeTrip !== null,
    /** Others shopping from the list now. */
    otherShoppers,
    /** What the priced items cost; count is how many have a price. */
    totals,
    /** Staples not on the list now, to add with one tap. */
    missingStaples,
    addStaples,
    isStaple,
    setStaple,
    claimItem,
    unclaimItem,
    moveItemBefore,
    /** Waiting items others added during this trip, to point them out. */
    newItemIds,
    /** What the list is for. */
    kind,
    /** An example for the add box, to suit the type. */
    addExample: kindInfo(kind).example,
    /** Items to buy by store section; null when the list is not grouped. */
    sections,
    /**
     * The list's grouping switch: offered on grocery lists while grouping
     * is on for the app. Null otherwise.
     */
    grouping: groupingAllowed ? { on: grouped, onChange: setGrouped } : null,
    /** Every section, in this list's order: where items can be dropped. */
    sectionOrder: order,
    setSection,
    suggest,
    otherLists,
    addItems,
    addNames,
    deleteItem,
    deleteItems,
    editItem,
    renameItem,
    moveItems,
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

/** The sum of the items' prices, and how many have one. */
export function totalOf(items: GroceryItem[]): { sum: number; count: number } {
  let cents = 0;
  let count = 0;
  for (const item of items) {
    if (item.price !== undefined) {
      cents += Math.round(item.price * 100);
      count++;
    }
  }
  return { sum: cents / 100, count };
}

/** Who else is shopping from a list now, ignoring entries left from long ago. */
export function activeShoppers(
  shoppers: Shopper[] | undefined,
  myId: string,
  now: number,
): Shopper[] {
  return (shoppers ?? []).filter(
    shopper =>
      shopper.person.id !== myId && now - shopper.startedAt < SHOPPER_STALE_MS,
  );
}
