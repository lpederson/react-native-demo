import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { createAsyncStorage } from '@react-native-async-storage/async-storage';

import type { Session } from '../../src/auth/sessionStore';
import { SERVERS } from '../../src/grocery/config';
import type { GroceryList } from '../../src/grocery/core/types';
import {
  type GroceryStore,
  useGroceryStore,
} from '../../src/grocery/useGroceryStore';

const storage = createAsyncStorage('grocery');
const local = SERVERS.local;

/** A socket that never connects, so every change stays queued. */
class OfflineSocket {
  static lastOptions: unknown;
  readyState = 0;
  onopen = null;
  onmessage = null;
  onclose = null;
  onerror = null;
  constructor(_url: string, _protocols: unknown, options: unknown) {
    OfflineSocket.lastOptions = options;
  }
  send() {}
  close() {}
}

const luke = { id: 'u1', name: 'Luke' };
const session: Session = { token: 'secret', user: luke, contactHint: 'l•••' };

let store!: GroceryStore;
function Probe({ server = local }: { server?: typeof local }) {
  store = useGroceryStore({ server, session, onSessionEnded: () => {} });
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
    { type: 'createList', id: listId, name: 'Costco', by: luke },
  ]);
  expect(await pendingActions('live:u1:')).toEqual([]);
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
