import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import { AppState } from 'react-native';

import {
  ApiError,
  createInviteLink,
  fetchMe,
  inviteToList,
  joinByLink,
} from '../auth/api';
import type { Session } from '../auth/sessionStore';
import type { ServerConfig } from './config';
import { DEFAULT_KIND, type ListKind } from './core/listKinds';
import { applyAction } from './core/reducer';
import type { ActiveTrip, GroceryAction, GroceryList } from './core/types';
import { inUserOrder, isMember } from './core/view';
import { createId } from './ids';
import { countLabel } from './labels';
import {
  type ActiveTrips,
  loadActiveTrips,
  prefixedStorage,
  saveActiveTrips,
  userStoragePrefix,
} from './localState';
import { GroceryClient } from './sync/GroceryClient';
import type { ListTemplate } from './templates';

interface Options {
  server: ServerConfig;
  session: Session;
  /** Called when the server no longer accepts the session. */
  onSessionEnded: () => void;
}

/** How often a failing connection may trigger a session check. */
const SESSION_CHECK_INTERVAL = 30_000;

/** How long a change can be undone before it is sent. */
export const UNDO_MS = 5_000;

/** A change held back so it can be undone, and what to call it. */
interface Deferred {
  id: string;
  label: string;
  actions: GroceryAction[];
  at: number;
}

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

  // An undoable change: shown at once, sent once the time to undo is up
  // (or sooner, when anything else is changed or the app is left).
  const [deferred, setDeferred] = useState<Deferred | null>(null);
  const deferredRef = useRef<Deferred | null>(null);
  const commit = useCallback(() => {
    const held = deferredRef.current;
    if (!held) {
      return;
    }
    deferredRef.current = null;
    setDeferred(null);
    held.actions.forEach(action => client.dispatch(action));
  }, [client]);

  /** Sends a change, after anything still waiting to be undone. */
  const dispatch = useCallback(
    (action: GroceryAction) => {
      commit();
      client.dispatch(action);
    },
    [client, commit],
  );

  /** Shows a change now, with `label` and Undo, and sends it later. */
  const defer = useCallback(
    (label: string, actions: GroceryAction[]) => {
      commit();
      const held = { id: createId(), label, actions, at: Date.now() };
      deferredRef.current = held;
      setDeferred(held);
    },
    [commit],
  );

  const undo = useCallback(() => {
    deferredRef.current = null;
    setDeferred(null);
  }, []);

  useEffect(() => {
    if (!deferred) {
      return;
    }
    const timer = setTimeout(commit, UNDO_MS);
    return () => clearTimeout(timer);
  }, [deferred, commit]);

  // Leaving the app, or this screen, sends it straight away.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', next => {
      if (next !== 'active') {
        commit();
      }
    });
    return () => {
      subscription.remove();
      commit();
    };
  }, [commit]);

  const shown = useMemo(
    () =>
      deferred
        ? deferred.actions.reduce(
            (state, action) => applyAction(state, action, deferred.at),
            snapshot.state,
          )
        : snapshot.state,
    [deferred, snapshot.state],
  );
  const { lists: allLists, orders } = shown;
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
    (name: string, kind: ListKind = DEFAULT_KIND): string | null => {
      if (!name.trim()) {
        return null;
      }
      const id = createId();
      dispatch({ type: 'createList', id, name, kind, by: person });
      return id;
    },
    [dispatch, person],
  );

  /** A new list with the template's items and staples; returns its id. */
  const createFromTemplate = useCallback(
    (template: ListTemplate, name = template.name): string | null => {
      const id = createList(name, template.kind);
      if (!id) {
        return null;
      }
      if (template.items.length) {
        dispatch({
          type: 'addItems',
          listId: id,
          by: person,
          source: 'text',
          items: template.items.map(details => ({
            id: createId(),
            ...details,
          })),
        });
      }
      for (const staple of template.staples ?? []) {
        dispatch({
          type: 'setStaple',
          listId: id,
          name: staple.name,
          quantity: staple.quantity ?? '',
          staple: true,
        });
      }
      return id;
    },
    [createList, dispatch, person],
  );

  const setListKind = useCallback(
    (listId: string, kind: ListKind) =>
      dispatch({ type: 'setListKind', listId, kind }),
    [dispatch],
  );

  const renameList = useCallback(
    (listId: string, name: string) =>
      dispatch({ type: 'renameList', listId, name }),
    [dispatch],
  );

  /** Owner only: hides the list from everyone (kept for audit). */
  const deleteList = useCallback(
    (listId: string) => {
      dispatch({ type: 'deleteList', listId, by: person });
      setActiveTrip(listId, null);
    },
    [dispatch, person, setActiveTrip],
  );

  /** A member who is not the owner stops seeing the list. */
  const leaveList = useCallback(
    (listId: string) => {
      dispatch({ type: 'removeMember', listId, userId: person.id });
      setActiveTrip(listId, null);
    },
    [dispatch, person, setActiveTrip],
  );

  /** Owner only. */
  const removeMember = useCallback(
    (listId: string, userId: string) =>
      dispatch({ type: 'removeMember', listId, userId }),
    [dispatch],
  );

  const revokeInvite = useCallback(
    (listId: string, inviteId: string) =>
      dispatch({ type: 'revokeInvite', listId, inviteId }),
    [dispatch],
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

  /** A link anyone signed in can join the list with. Needs a connection. */
  const createLink = useCallback(
    (listId: string) => createInviteLink(server, token, listId),
    [server, token],
  );

  const revokeLink = useCallback(
    (listId: string, linkId: string) =>
      dispatch({ type: 'revokeInviteLink', listId, linkId }),
    [dispatch],
  );

  /** Joins a list with an invite link's code; returns the list's id. */
  const joinWithCode = useCallback(
    (code: string) => joinByLink(server, token, code),
    [server, token],
  );

  /** The owner or the trip's shopper only (checked by the server). */
  const deleteTrip = useCallback(
    (listId: string, tripId: string) =>
      defer('Trip deleted', [
        { type: 'deleteTrip', listId, tripId, by: person },
      ]),
    [defer, person],
  );

  const deleteTripItems = useCallback(
    (listId: string, tripId: string, itemIds: string[]) =>
      defer(countLabel(itemIds.length, 'deleted'), [
        { type: 'deleteTripItems', listId, tripId, itemIds, by: person },
      ]),
    [defer, person],
  );

  const reorder = useCallback(
    (ordered: GroceryList[]) =>
      dispatch({
        type: 'reorderLists',
        listIds: ordered.map(list => list.id),
        by: person,
      }),
    [dispatch, person],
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
    /** Sends a change. Use this rather than client.dispatch. */
    dispatch,
    /** Makes changes that can be undone for a few seconds. */
    defer,
    /** The change that can still be undone, if any. */
    undoable: deferred && { id: deferred.id, label: deferred.label, undo },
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
    createFromTemplate,
    setListKind,
    renameList,
    deleteList,
    leaveList,
    removeMember,
    revokeInvite,
    invite,
    createLink,
    revokeLink,
    joinWithCode,
    deleteTrip,
    deleteTripItems,
    moveList,
    sortListsByName,
  };
}

export type GroceryStore = ReturnType<typeof useGroceryStore>;
