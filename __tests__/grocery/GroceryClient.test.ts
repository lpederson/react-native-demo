import type { ClientMessage } from '../../src/grocery/core/protocol';
import type { GroceryState } from '../../src/grocery/core/types';
import {
  type ClientOptions,
  GroceryClient,
  SESSION_ENDED,
  type SocketLike,
} from '../../src/grocery/sync/GroceryClient';

const alex = { id: 'p1', name: 'Alex' };

class FakeSocket implements SocketLike {
  readyState = 0;
  sent: ClientMessage[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event?: { code?: number }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close() {
    this.readyState = 3;
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  drop(code?: number) {
    this.readyState = 3;
    this.onclose?.({ code });
  }
  receive(state: GroceryState, acked?: string[]) {
    this.onmessage?.({ data: JSON.stringify({ type: 'state', state, acked }) });
  }
}

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: async (key: string) => data.get(key) ?? null,
    setItem: async (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

function setup(storage = memoryStorage(), options: ClientOptions = {}) {
  const sockets: FakeSocket[] = [];
  const client = new GroceryClient('ws://test', storage, {
    ...options,
    createSocket: () => {
      const socket = new FakeSocket();
      sockets.push(socket);
      return socket;
    },
  });
  return { client, sockets, storage };
}

const createList = {
  type: 'createList' as const,
  id: 'L',
  name: 'Groceries',
  by: alex,
};
const noLists: GroceryState = { lists: [], orders: {} };
const listNames = (client: GroceryClient) =>
  client.getSnapshot().state.lists.map(list => list.name);

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

test('shows a change at once and keeps it queued until the server confirms', async () => {
  const { client, sockets } = setup();
  await client.start();
  const socket = sockets[0];

  client.dispatch(createList);
  expect(listNames(client)).toEqual(['Groceries']);
  expect(client.getSnapshot().pendingCount).toBe(1);
  expect(socket.sent).toEqual([]); // not connected yet

  socket.open();
  expect(socket.sent.map(m => m.type)).toEqual(['hello', 'action']);
  const sent = socket.sent[1] as Extract<ClientMessage, { type: 'action' }>;

  // Someone else's state arrives first; the local change still shows.
  socket.receive(noLists);
  expect(listNames(client)).toEqual(['Groceries']);
  expect(client.getSnapshot().connected).toBe(true);

  const serverList = {
    id: 'L',
    name: 'Groceries',
    ownerId: 'p1',
    members: [alex],
    invites: [],
    items: [],
    history: [],
  };
  socket.receive({ lists: [serverList], orders: {} }, [sent.actionId]);
  expect(client.getSnapshot().pendingCount).toBe(0);
  expect(client.getSnapshot().state.lists).toEqual([serverList]);
});

test('resends unconfirmed changes after reconnecting and after a restart', async () => {
  const first = setup();
  await first.client.start();
  first.sockets[0].open();
  first.client.dispatch(createList);
  first.sockets[0].drop();
  expect(first.client.getSnapshot().connected).toBe(false);

  jest.advanceTimersByTime(1000);
  expect(first.sockets).toHaveLength(2);
  first.sockets[1].open();
  expect(first.sockets[1].sent.map(m => m.type)).toEqual(['hello', 'action']);
  first.client.stop();
  await Promise.resolve();

  // A new app session reads the queue back from storage.
  const second = setup(first.storage);
  await second.client.start();
  expect(listNames(second.client)).toEqual(['Groceries']);
  second.sockets[0].open();
  expect(second.sockets[0].sent.map(m => m.type)).toEqual(['hello', 'action']);
  second.client.stop();
});

test('upgrades a list and queue saved by the single-list version', async () => {
  const storage = memoryStorage();
  const milk = {
    id: 'milk',
    name: 'milk',
    source: 'text',
    addedBy: alex,
    addedAt: 1,
  };
  storage.data.set(
    'serverState',
    JSON.stringify({ items: [milk], history: [] }),
  );
  storage.data.set(
    'pendingActions',
    JSON.stringify([
      { actionId: 'old', at: 2, action: { type: 'deleteItem', id: 'milk' } },
    ]),
  );

  const { client, sockets } = setup(storage);
  await client.start();
  // The queued delete applies to the upgraded list.
  expect(client.getSnapshot().state.lists).toEqual([
    {
      id: 'default',
      name: 'Groceries',
      ownerId: null,
      members: [],
      invites: [],
      items: [],
      history: [],
    },
  ]);
  sockets[0].open();
  expect(sockets[0].sent[1]).toEqual({
    type: 'action',
    actionId: 'old',
    action: { type: 'deleteItem', id: 'milk', listId: 'default' },
  });
  client.stop();
});

test('stops and reports it when the server ends the session', async () => {
  const onSessionEnded = jest.fn();
  const { client, sockets } = setup(memoryStorage(), { onSessionEnded });
  await client.start();
  sockets[0].open();
  sockets[0].drop(SESSION_ENDED);
  expect(onSessionEnded).toHaveBeenCalledTimes(1);
  jest.advanceTimersByTime(60_000);
  expect(sockets).toHaveLength(1); // no reconnect
});

test('reports a connection refused before it opened', async () => {
  const onConnectFailed = jest.fn();
  const { client, sockets } = setup(memoryStorage(), { onConnectFailed });
  await client.start();
  sockets[0].drop(1006);
  expect(onConnectFailed).toHaveBeenCalledTimes(1);

  // A drop after a good connection is just the network.
  jest.advanceTimersByTime(1000);
  sockets[1].open();
  sockets[1].drop(1006);
  expect(onConnectFailed).toHaveBeenCalledTimes(1);
  client.stop();
});
