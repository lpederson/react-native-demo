import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { createAsyncStorage } from '@react-native-async-storage/async-storage';

import type { Session } from '../../src/auth/sessionStore';
import { SERVERS } from '../../src/grocery/config';
import type { GroceryList } from '../../src/grocery/core/types';
import {
  type GroceryStore,
  UNDO_MS,
  useGroceryStore,
} from '../../src/grocery/useGroceryStore';

const storage = createAsyncStorage('grocery');
const local = SERVERS.local;

/** A socket that never connects, so every change stays queued. */
class OfflineSocket {
  static lastOptions: unknown;
  static last: OfflineSocket | null = null;
  readyState = 0;
  onopen = null;
  onmessage = null;
  onclose: ((event: { code?: number }) => void) | null = null;
  onerror = null;
  constructor(_url: string, _protocols: unknown, options: unknown) {
    OfflineSocket.lastOptions = options;
    OfflineSocket.last = this;
  }
  send() {}
  close() {}
}

const luke = { id: 'u1', name: 'Luke' };
const session: Session = { token: 'secret', user: luke, contactHint: 'l•••' };

let store!: GroceryStore;
const sessionEnded = jest.fn();
function Probe({ server = local }: { server?: typeof local }) {
  store = useGroceryStore({ server, session, onSessionEnded: sessionEnded });
  return null;
}

async function pendingActions(prefix: string) {
  const saved = await storage.getItem(prefix + 'pendingActions');
  return saved
    ? JSON.parse(saved).map((entry: { action: unknown }) => entry.action)
    : [];
}

async function settle() {
  await ReactTestRenderer.act(async () => {
    await new Promise<void>(resolve => setTimeout(() => resolve(), 0));
  });
}

async function open(server = local) {
  let renderer!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(async () => {
    renderer = ReactTestRenderer.create(<Probe server={server} />);
  });
  await settle();
  return renderer;
}

const list = (id: string, name: string): GroceryList => ({
  id,
  name,
  ownerId: luke.id,
  members: [luke],
  invites: [],
  items: [],
  history: [],
});

beforeAll(() => {
  (globalThis as { WebSocket: unknown }).WebSocket = OfflineSocket;
});

beforeEach(async () => {
  await storage.clear();
});

test('connects with the session token', async () => {
  const done = await open();
  await ReactTestRenderer.act(async () => done.unmount());
  expect(OfflineSocket.lastOptions).toEqual({
    headers: { Authorization: 'Bearer secret' },
  });
});

test('changes are made as the signed-in user, in their own cache', async () => {
  const renderer = await open();
  let listId: string | null = null;
  await ReactTestRenderer.act(async () => {
    listId = store.createList('Costco');
  });
  await settle();
  await ReactTestRenderer.act(async () => renderer.unmount());

  expect(await pendingActions('local:u1:')).toEqual([
    {
      type: 'createList',
      id: listId,
      name: 'Costco',
      kind: 'grocery',
      by: luke,
    },
  ]);
  expect(await pendingActions('live:u1:')).toEqual([]);
});

test('a template makes a list with its items and staples', async () => {
  const renderer = await open();
  let listId: string | null = null;
  await ReactTestRenderer.act(async () => {
    listId = store.createFromTemplate({
      id: 't',
      name: 'Camping',
      icon: '🏕️',
      kind: 'other',
      items: [{ name: 'tent' }, { name: 'matches', quantity: '2' }],
      staples: [{ name: 'water' }],
    });
  });
  await settle();
  expect(store.lists.find(l => l.id === listId)).toMatchObject({
    name: 'Camping',
    kind: 'other',
    items: [{ name: 'tent' }, { name: 'matches', quantity: '2' }],
    staples: [{ name: 'water' }],
  });
  await ReactTestRenderer.act(async () => renderer.unmount());
  expect(
    (await pendingActions('local:u1:')).map((a: { type: string }) => a.type),
  ).toEqual(['createList', 'addItems', 'setStaple']);
});

test('each server has its own cache for the same user', async () => {
  const renderer = await open(SERVERS.live);
  await ReactTestRenderer.act(async () => {
    store.createList('Hardware');
  });
  await settle();
  await ReactTestRenderer.act(async () => renderer.unmount());
  expect(await pendingActions('live:u1:')).toHaveLength(1);
  expect(await pendingActions('local:u1:')).toEqual([]);
});

test('shows the user’s lists in their order, without lists they left', async () => {
  const other = { ...list('x', 'Not mine'), ownerId: 'u2', members: [] };
  await storage.setItem(
    'local:u1:serverState',
    JSON.stringify({
      lists: [list('a', 'Costco'), list('b', 'Bakery'), other],
      orders: { u1: ['b', 'a'] },
    }),
  );
  const renderer = await open();
  expect(store.lists.map(l => l.name)).toEqual(['Bakery', 'Costco']);

  await ReactTestRenderer.act(async () => {
    store.sortListsByName();
  });
  await settle();
  await ReactTestRenderer.act(async () => renderer.unmount());
  // Already A–Z: Bakery, Costco.
  expect(await pendingActions('local:u1:')).toEqual([
    { type: 'reorderLists', listIds: ['b', 'a'], by: luke },
  ]);
});

const act = (run: () => unknown) =>
  ReactTestRenderer.act(async () => {
    await run();
  });

test('every change is queued in order, as the signed-in user', async () => {
  await storage.setItem(
    'local:u1:serverState',
    JSON.stringify({
      lists: [list('a', 'Costco'), list('b', 'Bakery')],
      orders: {},
    }),
  );
  const renderer = await open();
  expect(store.createList('   ')).toBeNull();
  // Out of range: no change.
  await act(() => store.moveList('a', -1));
  await act(() => store.moveList('missing', 1));
  await act(() => store.moveList('a', 1));
  await act(() => store.renameList('a', 'Costco run'));
  await act(() => store.removeMember('a', 'u2'));
  await act(() => store.revokeInvite('a', 'i1'));
  await act(() => store.deleteTrip('a', 't1'));
  await act(() => store.deleteTripItems('a', 't1', ['x']));

  // Shopping mode is remembered, and ends when the list goes.
  await act(() => store.setActiveTrip('a', { id: 'trip', startedAt: 1 }));
  await act(() => store.setActiveTrip('b', { id: 'trip2', startedAt: 1 }));
  expect(Object.keys(store.activeTrips)).toEqual(['a', 'b']);
  await act(() => store.deleteList('b'));
  await act(() => store.leaveList('a'));
  expect(store.activeTrips).toEqual({});
  await settle();
  expect(await storage.getItem('local:u1:activeTrips')).toBe('{}');
  await act(() => renderer.unmount());

  expect((await pendingActions('local:u1:')).map((a: any) => a.type)).toEqual([
    'reorderLists',
    'renameList',
    'removeMember',
    'revokeInvite',
    'deleteTrip',
    'deleteTripItems',
    'deleteList',
    'removeMember',
  ]);
});

test('inviting goes straight to the server with the session token', async () => {
  const fetchMock = jest.fn(() =>
    Promise.resolve({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ invited: 's•••', joined: true }),
    }),
  );
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  const renderer = await open();
  await expect(store.invite('a b', 'sam@example.com')).resolves.toEqual({
    invited: 's•••',
    joined: true,
  });
  expect(fetchMock).toHaveBeenCalledWith(
    expect.stringMatching(/\/lists\/a%20b\/invites$/),
    expect.objectContaining({
      headers: expect.objectContaining({ Authorization: 'Bearer secret' }),
    }),
  );
  await act(() => renderer.unmount());
});

test('a refused connection checks whether the session still works', async () => {
  const fetchMock = jest.fn(() =>
    Promise.resolve({
      ok: false,
      status: 401,
      json: () => Promise.resolve({ error: 'Signed out' }),
    }),
  );
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  sessionEnded.mockClear();
  const renderer = await open();
  await act(() => OfflineSocket.last!.onclose!({ code: 1006 }));
  await settle();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(sessionEnded).toHaveBeenCalledTimes(1);
  await act(() => renderer.unmount());
});

test('the server ending the session ends it here', async () => {
  sessionEnded.mockClear();
  const renderer = await open();
  await act(() => OfflineSocket.last!.onclose!({ code: 4001 }));
  expect(sessionEnded).toHaveBeenCalledTimes(1);
  await act(() => renderer.unmount());
});

describe('changes that can be undone', () => {
  const withItems = async () => {
    await storage.setItem(
      'local:u1:serverState',
      JSON.stringify({
        lists: [
          {
            ...list('a', 'Costco'),
            items: ['milk', 'eggs'].map(name => ({
              id: name,
              name,
              source: 'text',
              addedBy: luke,
              addedAt: 1,
            })),
          },
        ],
        orders: {},
      }),
    );
  };
  const del = (id: string) => ({
    type: 'deleteItem' as const,
    listId: 'a',
    id,
  });
  const names = () => store.lists[0].items.map(i => i.name);

  test('show at once, and are sent when the time is up', async () => {
    await withItems();
    const renderer = await open();
    jest.useFakeTimers();
    await act(() => store.defer('1 item deleted', [del('milk')]));
    expect(names()).toEqual(['eggs']);
    expect(store.undoable?.label).toBe('1 item deleted');
    expect(await pendingActions('local:u1:')).toEqual([]);

    await act(() => jest.advanceTimersByTime(UNDO_MS));
    jest.useRealTimers();
    await settle();
    expect(store.undoable).toBeNull();
    expect(names()).toEqual(['eggs']);
    expect(await pendingActions('local:u1:')).toEqual([del('milk')]);
    await act(() => renderer.unmount());
  });

  test('undo brings it back and sends nothing', async () => {
    await withItems();
    const renderer = await open();
    await act(() => store.defer('1 item deleted', [del('milk')]));
    await act(() => store.undoable!.undo());
    expect(names()).toEqual(['milk', 'eggs']);
    expect(store.undoable).toBeNull();
    await act(() => renderer.unmount());
    await settle();
    expect(await pendingActions('local:u1:')).toEqual([]);
  });

  test('any other change, or leaving, sends it first', async () => {
    await withItems();
    const renderer = await open();
    await act(() => store.defer('1 item deleted', [del('milk')]));
    await act(() => store.renameList('a', 'Costco run'));
    expect(store.undoable).toBeNull();
    await act(() => store.defer('1 item deleted', [del('eggs')]));
    await act(() => renderer.unmount());
    await settle();
    expect(
      (await pendingActions('local:u1:')).map((a: { type: string }) => a.type),
    ).toEqual(['deleteItem', 'renameList', 'deleteItem']);
  });
});
