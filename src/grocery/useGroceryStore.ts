import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import { ApiError, fetchMe, inviteToList } from '../auth/api';
import type { Session } from '../auth/sessionStore';
import type { ServerConfig } from './config';
import type { ActiveTrip, GroceryList } from './core/types';
import { inUserOrder, isMember } from './core/view';
import { createId } from './ids';
import {
  type ActiveTrips,
  loadActiveTrips,
  prefixedStorage,
  saveActiveTrips,
  userStoragePrefix,
} from './localState';
import { GroceryClient } from './sync/GroceryClient';

interface Options {
  server: ServerConfig;
  session: Session;
  /** Called when the server no longer accepts the session. */
  onSessionEnded: () => void;
}

/** How often a failing connection may trigger a session check. */
const SESSION_CHECK_INTERVAL = 30_000;

/**
 * The signed-in user's lists, live from the sync server. One per screen;
 * each list is driven by useListController.
 */
export function useGroceryStore({ server, session, onSessionEnded }: Options) {
  const person = session.user;
  const { token } = session;
  const prefix = userStoragePrefix(server, person.id);

  const sessionEndedRef = useRef(onSessionEnded);
  sessionEndedRef.current = onSessionEnded;
  const lastCheck = useRef(0);

  const client = useMemo(
    () =>
      new GroceryClient(server.syncUrl, prefixedStorage(prefix), {
        token,
        onSessionEnded: () => sessionEndedRef.current(),
        // A refused connection looks like a network error, so ask the
        // server whether the session is still good.
        onConnectFailed: () => {
          if (Date.now() - lastCheck.current < SESSION_CHECK_INTERVAL) {
            return;
          }
          lastCheck.current = Date.now();
          fetchMe(server, token).catch(error => {
            if (error instanceof ApiError && error.status === 401) {
              sessionEndedRef.current();
            }
          });
        },
      }),
    [server, prefix, token],
  );
  useEffect(() => {
    client.start();
    return () => client.stop();
  }, [client]);
  const snapshot = useSyncExternalStore(client.subscribe, client.getSnapshot);

  const [activeTrips, setActiveTrips] = useState<ActiveTrips>({});
  const [tripsLoaded, setTripsLoaded] = useState(false);
  useEffect(() => {
    loadActiveTrips(prefix)
      .then(setActiveTrips)
      .catch(error => console.warn('Could not read shopping trips', error))
      .finally(() => setTripsLoaded(true));
  }, [prefix]);

  const setActiveTrip = useCallback(
    (listId: string, trip: ActiveTrip | null) => {
      setActiveTrips(current => {
        const next = { ...current };
        if (trip) {
          next[listId] = trip;
        } else {
          delete next[listId];
        }
        saveActiveTrips(prefix, next).catch(error =>
          console.warn('Could not save shopping trip', error),
        );
        return next;
      });
    },
    [prefix],
  );

  const { lists: allLists, orders } = snapshot.state;
  const lists = useMemo(
    () =>
      inUserOrder(
        allLists.filter(list => !list.deleted && isMember(list, person.id)),
        orders?.[person.id],
      ),
    [allLists, orders, person.id],
  );

  /** Returns the new list's id, or null if the name is blank. */
  const createList = useCallback(
    (name: string): string | null => {
      if (!name.trim()) {
        return null;
      }
      const id = createId();
      client.dispatch({ type: 'createList', id, name, by: person });
      return id;
    },
    [client, person],
  );

  const renameList = useCallback(
    (listId: string, name: string) =>
      client.dispatch({ type: 'renameList', listId, name }),
    [client],
  );

  /** Owner only: hides the list from everyone (kept for audit). */
  const deleteList = useCallback(
    (listId: string) => {
      client.dispatch({ type: 'deleteList', listId, by: person });
      setActiveTrip(listId, null);
    },
    [client, person, setActiveTrip],
  );

  /** A member who is not the owner stops seeing the list. */
  const leaveList = useCallback(
    (listId: string) => {
      client.dispatch({ type: 'removeMember', listId, userId: person.id });
      setActiveTrip(listId, null);
    },
    [client, person, setActiveTrip],
  );

  /** Owner only. */
  const removeMember = useCallback(
    (listId: string, userId: string) =>
      client.dispatch({ type: 'removeMember', listId, userId }),
    [client],
  );

  const revokeInvite = useCallback(
    (listId: string, inviteId: string) =>
      client.dispatch({ type: 'revokeInvite', listId, inviteId }),
    [client],
  );

  /**
   * Invites an email or phone number. Needs a connection: the address goes
   * straight to the server and is never queued on the phone.
   */
  const invite = useCallback(
    (listId: string, contact: string) =>
      inviteToList(server, token, listId, contact),
    [server, token],
  );

  /** The owner or the trip's shopper only (checked by the server). */
  const deleteTrip = useCallback(
    (listId: string, tripId: string) =>
      client.dispatch({ type: 'deleteTrip', listId, tripId, by: person }),
    [client, person],
  );

  const deleteTripItems = useCallback(
    (listId: string, tripId: string, itemIds: string[]) =>
      client.dispatch({
        type: 'deleteTripItems',
        listId,
        tripId,
        itemIds,
        by: person,
      }),
    [client, person],
  );

  const reorder = useCallback(
    (ordered: GroceryList[]) =>
      client.dispatch({
        type: 'reorderLists',
        listIds: ordered.map(list => list.id),
        by: person,
      }),
    [client, person],
  );

  /** Moves a list one place up (-1) or down (+1). */
  const moveList = useCallback(
    (listId: string, direction: -1 | 1) => {
      const index = lists.findIndex(list => list.id === listId);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= lists.length) {
        return;
      }
      const ordered = [...lists];
      [ordered[index], ordered[target]] = [ordered[target], ordered[index]];
      reorder(ordered);
    },
    [lists, reorder],
  );

  const sortListsByName = useCallback(
    () =>
      reorder(
        [...lists].sort((a, b) =>
          a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
        ),
      ),
    [lists, reorder],
  );

  return {
    client,
    server,
    person,
    loaded: snapshot.loaded && tripsLoaded,
    connected: snapshot.connected,
    pendingCount: snapshot.pendingCount,
    /** The user's lists, in their order. */
    lists,
    activeTrips,
    setActiveTrip,
    createList,
    renameList,
    deleteList,
    leaveList,
    removeMember,
    revokeInvite,
    invite,
    deleteTrip,
    deleteTripItems,
    moveList,
    sortListsByName,
  };
}

export type GroceryStore = ReturnType<typeof useGroceryStore>;
