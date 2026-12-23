/**
 * The Lists screen end to end, with a fake signed-in user and store: the
 * real overview, list, sharing, history and trip views and the navigation
 * between them.
 */
import React from 'react';
import { ActivityIndicator, Alert, BackHandler } from 'react-native';
import ReactTestRenderer from 'react-test-renderer';

import { ApiError } from '../src/auth/api';
import { SERVERS } from '../src/grocery/config';
import type {
  GroceryItem,
  GroceryList,
  HistoryRecord,
  Person,
} from '../src/grocery/core/types';
import { setPendingJoin } from '../src/grocery/pendingJoin';
import { TEMPLATES } from '../src/grocery/templates';
import ListsScreen from '../src/screens/ListsScreen';
import { saveGroupingPreference } from '../src/storage/groupingPreference';

const me: Person = { id: 'me', name: 'Luke' };
const sam: Person = { id: 'sam', name: 'Sam' };
const alex: Person = { id: 'alex', name: 'Alex' };
const bo: Person = { id: 'bo', name: '' };

const item = (name: string, extra: Partial<GroceryItem> = {}): GroceryItem => ({
  id: name,
  name,
  source: 'text',
  addedBy: sam,
  addedAt: 1,
  ...extra,
});

const trip = (id: string, shopper: Person, names: string[]): HistoryRecord => ({
  id,
  shopper,
  startedAt: 1000,
  finishedAt: 2000,
  items: names.map(name => ({
    id: name,
    name,
    addedBy: sam,
    addedAt: 1,
    checkedOffBy: shopper,
    checkedOffAt: 1500,
  })),
});

const costco = (extra: Partial<GroceryList> = {}): GroceryList => ({
  id: 'costco',
  name: 'Costco',
  ownerId: me.id,
  members: [me, sam],
  invites: [{ id: 'i1', hint: 'a•••@example.com', by: me, at: 1 }],
  items: [
    item('milk'),
    item('eggs', { checkedOff: { tripId: 'other', by: sam, at: 5 } }),
  ],
  history: [trip('t1', me, ['bread', 'butter'])],
  ...extra,
});

const party = (): GroceryList => ({
  id: 'party',
  name: 'Party',
  ownerId: sam.id,
  members: [sam, me, alex, bo],
  invites: [],
  items: [],
  history: [trip('t2', sam, ['chips'])],
});

function makeStore(extra: Record<string, unknown> = {}) {
  const client = { dispatch: jest.fn() };
  return {
    client,
    // Sends at once here; holding changes back is tested with the store.
    dispatch: client.dispatch,
    defer: jest.fn((_label: string, actions: unknown[]) =>
      actions.forEach(action => client.dispatch(action)),
    ),
    undoable: null as null | { id: string; label: string; undo: () => void },
    server: SERVERS.local,
    person: me,
    loaded: true,
    connected: true,
    pendingCount: 0,
    lists: [costco(), party()],
    activeTrips: {} as Record<string, { id: string; startedAt: number }>,
    setActiveTrip: jest.fn(),
    createList: jest.fn((): string | null => 'costco'),
    setListKind: jest.fn(),
    renameList: jest.fn(),
    deleteList: jest.fn(),
    leaveList: jest.fn(),
    removeMember: jest.fn(),
    revokeInvite: jest.fn(),
    invite: jest.fn(async () => ({ joined: true })),
    createFromTemplate: jest.fn((): string | null => 'party'),
    createLink: jest.fn(async () => ({
      url: 'https://lists.example.dev/join/AbCdEfGhIjKlMnOpQrSt_-',
      expiresAt: 5_000_000_000_000,
    })),
    revokeLink: jest.fn(),
    joinWithCode: jest.fn(async () => ({ listId: 'joined', name: 'Joined' })),
    deleteTrip: jest.fn(),
    deleteTripItems: jest.fn(),
    moveList: jest.fn(),
    sortListsByName: jest.fn(),
    ...extra,
  };
}

let mockStore = makeStore();
const signedIn = {
  token: 'token',
  user: me,
  contactHint: 'l•••@example.com',
};
let mockAuth: Record<string, unknown> = {};

jest.mock('../src/auth/AuthContext', () => ({
  useAuth: () => mockAuth,
}));
jest.mock('../src/grocery/useGroceryStore', () => ({
  useGroceryStore: () => mockStore,
}));

// Hardware Back: the handler added last runs first, as on Android.
type BackPress = Parameters<typeof BackHandler.addEventListener>[1];
const backHandlers: BackPress[] = [];
jest
  .spyOn(BackHandler, 'addEventListener')
  .mockImplementation((_event, handler) => {
    backHandlers.push(handler);
    return {
      remove: () => {
        backHandlers.splice(backHandlers.indexOf(handler), 1);
      },
    };
  });
// Confirms every dialog.
const alert = jest
  .spyOn(Alert, 'alert')
  .mockImplementation((_title, _message, buttons) =>
    buttons?.find(button => button.style === 'destructive')?.onPress?.(),
  );

type Renderer = ReactTestRenderer.ReactTestRenderer;
type Node = ReactTestRenderer.ReactTestInstance;
const act = (run: () => unknown) =>
  ReactTestRenderer.act(async () => {
    await run();
  });

const textOf = (node: Node) => {
  const { children } = node.props;
  return Array.isArray(children) ? children.join('') : children;
};
const hasText = (app: Renderer, text: string | RegExp) =>
  app.root.findAll(node => {
    const value = textOf(node);
    return (
      typeof value === 'string' &&
      (typeof text === 'string' ? value === text : text.test(value))
    );
  }).length > 0;
/** The pressable showing `text`. */
const button = (app: Renderer, text: string) =>
  app.root.find(
    node =>
      typeof node.props.onPress === 'function' &&
      node.findAll(child => textOf(child) === text).length > 0,
  );
const byLabel = (app: Renderer, label: string | RegExp) =>
  app.root.find(
    node =>
      (typeof label === 'string'
        ? node.props.accessibilityLabel === label
        : label.test(node.props.accessibilityLabel ?? '')) &&
      (node.props.onPress || node.props.onChangeText),
  );
const field = (app: Renderer, label: string) =>
  app.root.find(
    node => node.props.accessibilityLabel === label && node.props.onChangeText,
  );
const title = (app: Renderer) => {
  const input = app.root.findAll(
    node =>
      node.props.accessibilityLabel === 'List name' && node.props.onChangeText,
  );
  return input.length ? input[0].props.value : null;
};
async function type(app: Renderer, label: string, text: string) {
  const input = field(app, label);
  await act(() => input.props.onChangeText(text));
  await act(() => field(app, label).props.onEndEditing?.());
}
const press = (app: Renderer, text: string) =>
  act(() => button(app, text).props.onPress());
const longPress = (app: Renderer, text: string) =>
  act(() =>
    app.root
      .find(
        node =>
          typeof node.props.onLongPress === 'function' &&
          node.findAll(child => textOf(child) === text).length > 0,
      )
      .props.onLongPress(),
  );
/** Presses Android's back button; returns whether the app handled it. */
const pressBack = async () => {
  let handled = false;
  await act(() => {
    for (const handler of [...backHandlers].reverse()) {
      if ((handler as () => boolean | null | undefined)()) {
        handled = true;
        return;
      }
    }
  });
  return handled;
};

async function render() {
  const onOpenProfile = jest.fn();
  let app!: Renderer;
  await act(() => {
    app = ReactTestRenderer.create(
      <ListsScreen onOpenProfile={onOpenProfile} />,
    );
  });
  const rerender = () =>
    act(() => app.update(<ListsScreen onOpenProfile={onOpenProfile} />));
  return { app, onOpenProfile, rerender };
}

beforeEach(() => {
  mockStore = makeStore();
  mockAuth = {
    server: SERVERS.local,
    loading: false,
    session: signedIn,
    setName: jest.fn(),
    sessionEnded: jest.fn(),
  };
  alert.mockClear();
});

test('asks for a sign-in and then a name before showing lists', async () => {
  mockAuth = { ...mockAuth, loading: true, session: null };
  const { app, onOpenProfile, rerender } = await render();
  expect(app.root.findAllByType(ActivityIndicator)).toHaveLength(1);

  mockAuth = { ...mockAuth, loading: false };
  await rerender();
  expect(hasText(app, 'Sign in')).toBe(true);

  mockAuth = {
    ...mockAuth,
    session: { ...signedIn, user: { id: 'me', name: '' } },
  };
  await rerender();
  expect(field(app, 'Your name')).toBeTruthy();

  // The profile is reachable before signing in (appearance, server).
  await press(app, 'Profile');
  expect(onOpenProfile).toHaveBeenCalled();
  // Android's back button leaves the app.
  expect(await pressBack()).toBe(false);
  await act(() => app.unmount());
});

test('the overview shows each list, who it is shared with and the connection', async () => {
  mockStore = makeStore({ activeTrips: { costco: { id: 'x', startedAt: 1 } } });
  const { app, rerender } = await render();
  expect(hasText(app, '1 to buy · You are shopping')).toBe(true);
  expect(hasText(app, 'Nothing to buy')).toBe(true);
  expect(hasText(app, 'Shared with Sam')).toBe(true);
  expect(hasText(app, 'Shared with Sam, Alex and 1 more')).toBe(true);
  expect(hasText(app, /· Live$/)).toBe(true);

  mockStore = makeStore({ connected: false, pendingCount: 2 });
  await rerender();
  expect(hasText(app, /Offline · 2 changes waiting$/)).toBe(true);
  mockStore = makeStore({ connected: false, pendingCount: 1 });
  await rerender();
  expect(hasText(app, /Offline · 1 change waiting$/)).toBe(true);
  mockStore = makeStore({ connected: false });
  await rerender();
  expect(hasText(app, /· Offline$/)).toBe(true);

  mockStore = makeStore({ loaded: false });
  await rerender();
  expect(app.root.findAllByType(ActivityIndicator)).toHaveLength(1);

  mockStore = makeStore({ lists: [] });
  await rerender();
  expect(hasText(app, 'No lists yet. Name one below to get started.')).toBe(
    true,
  );
  // Nothing to edit, and no history.
  expect(hasText(app, 'Edit')).toBe(false);
  expect(hasText(app, 'History')).toBe(false);
  await act(() => app.unmount());
});

test('creating a list opens it', async () => {
  const { app } = await render();
  // A blank name does nothing.
  await act(() => field(app, 'New list name').props.onSubmitEditing());
  expect(mockStore.createList).not.toHaveBeenCalled();

  await act(() => field(app, 'New list name').props.onChangeText('Costco'));
  await press(app, 'Create');
  expect(mockStore.createList).toHaveBeenCalledWith('Costco', 'grocery');
  expect(title(app)).toBe('Costco');
  await act(() => app.unmount());
});

/** Presses the option `label` in an open type chooser. */
const choose = (app: Renderer, label: string) =>
  act(() =>
    app.root
      .find(
        node =>
          node.props.accessibilityRole === 'radio' &&
          node.findAll(child => String(textOf(child) ?? '').endsWith(label))
            .length > 0,
      )
      .props.onPress(),
  );

test('a new list can be another type; grocery is the default', async () => {
  const { app } = await render();
  const kindButton = () => byLabel(app, /^New list type: /);
  expect(kindButton().props.accessibilityLabel).toBe('New list type: Grocery');
  await act(() => kindButton().props.onPress());
  await choose(app, 'Hardware');
  expect(kindButton().props.accessibilityLabel).toBe('New list type: Hardware');

  await act(() => field(app, 'New list name').props.onChangeText('Shed'));
  await press(app, 'Create');
  expect(mockStore.createList).toHaveBeenCalledWith('Shed', 'hardware');
  await act(() => app.unmount());
});

test('a list’s type can be changed in edit mode', async () => {
  const { app } = await render();
  await press(app, 'Edit');
  await act(() => byLabel(app, 'Type of Costco: Grocery').props.onPress());
  expect(hasText(app, 'Type of Costco')).toBe(true);
  await choose(app, 'Pharmacy');
  expect(mockStore.setListKind).toHaveBeenCalledWith('costco', 'pharmacy');
  await act(() => app.unmount());
});

test('only grocery lists are grouped by section', async () => {
  mockStore = makeStore({ lists: [costco({ kind: 'hardware' }), party()] });
  const { app } = await render();
  await press(app, 'Costco');
  expect(hasText(app, 'DAIRY & EGGS')).toBe(false);
  expect(hasText(app, 'milk')).toBe(true);
  expect(
    app.root.findAll(
      node =>
        node.props.placeholder === 'Add items, e.g. screws, tape, lightbulbs',
    ).length,
  ).toBeGreaterThan(0);
  await act(() => app.unmount());
});

test('a list that cannot be created stays on the overview', async () => {
  mockStore = makeStore({ createList: jest.fn(() => null) });
  const { app } = await render();
  await act(() => field(app, 'New list name').props.onChangeText('x'));
  await press(app, 'Create');
  expect(title(app)).toBeNull();
  await act(() => app.unmount());
});

test('edit mode renames, reorders, deletes and leaves lists', async () => {
  const { app, onOpenProfile } = await render();
  await press(app, 'Edit');
  // History is hidden while editing.
  expect(hasText(app, 'History')).toBe(false);

  await type(app, 'Name of Costco', 'Costco run');
  expect(mockStore.renameList).toHaveBeenCalledWith('costco', 'Costco run');
  await act(() => byLabel(app, 'Move Costco down').props.onPress());
  expect(mockStore.moveList).toHaveBeenCalledWith('costco', 1);
  await act(() => byLabel(app, 'Move Party up').props.onPress());
  expect(mockStore.moveList).toHaveBeenCalledWith('party', -1);
  await press(app, 'Sort A–Z');
  expect(mockStore.sortListsByName).toHaveBeenCalled();

  // The owner deletes; anyone else leaves. Both ask first.
  await act(() => byLabel(app, 'Delete Costco').props.onPress());
  expect(mockStore.deleteList).toHaveBeenCalledWith('costco');
  await act(() => byLabel(app, 'Leave Party').props.onPress());
  expect(mockStore.leaveList).toHaveBeenCalledWith('party');
  expect(alert).toHaveBeenCalledTimes(2);

  // Back leaves edit mode first, then the app.
  expect(await pressBack()).toBe(true);
  expect(hasText(app, 'Edit')).toBe(true);
  await press(app, 'Edit');
  await press(app, 'Done');
  expect(hasText(app, 'Edit')).toBe(true);
  expect(await pressBack()).toBe(false);
  await press(app, 'Profile');
  expect(onOpenProfile).toHaveBeenCalled();
  await act(() => app.unmount());
});

test('a list: rename it, add, rename and delete items, and go shopping', async () => {
  const { app, rerender } = await render();
  await press(app, 'Costco');
  expect(title(app)).toBe('Costco');
  await type(app, 'List name', 'Costco run');
  expect(mockStore.renameList).toHaveBeenCalledWith('costco', 'Costco run');

  const addBox = app.root.find(
    node =>
      node.props.placeholder === 'Add items, e.g. milk, eggs, bread' &&
      node.props.onChangeText,
  );
  await act(() => addBox.props.onChangeText('bananas, apples'));
  await press(app, 'Add');
  expect(mockStore.client.dispatch).toHaveBeenLastCalledWith(
    expect.objectContaining({
      type: 'addItems',
      listId: 'costco',
      items: [
        expect.objectContaining({ name: 'bananas' }),
        expect.objectContaining({ name: 'apples' }),
      ],
    }),
  );

  await press(app, 'milk');
  await act(() => field(app, 'Name').props.onChangeText('oat milk'));
  await act(() => field(app, 'Quantity').props.onChangeText('2'));
  await press(app, 'Save');
  expect(mockStore.client.dispatch).toHaveBeenLastCalledWith({
    type: 'renameItem',
    listId: 'costco',
    id: 'milk',
    name: 'oat milk',
    quantity: '2',
    note: '',
  });

  await longPress(app, 'milk');
  await press(app, 'Delete');
  expect(mockStore.defer).toHaveBeenLastCalledWith('1 item deleted', [
    { type: 'deleteItem', listId: 'costco', id: 'milk' },
  ]);

  // Move to another list.
  await longPress(app, 'milk');
  await press(app, 'Move');
  await press(app, 'Party');
  expect(mockStore.defer).toHaveBeenLastCalledWith('1 item moved to Party', [
    {
      type: 'moveItems',
      listId: 'costco',
      toListId: 'party',
      itemIds: ['milk'],
    },
  ]);

  await press(app, 'Start shopping');
  expect(mockStore.setActiveTrip).toHaveBeenCalledWith('costco', {
    id: expect.any(String),
    startedAt: expect.any(Number),
  });
  // Everyone on the list sees who is shopping.
  expect(mockStore.client.dispatch).toHaveBeenLastCalledWith({
    type: 'startTrip',
    listId: 'costco',
    trip: mockStore.setActiveTrip.mock.calls[0][1],
    by: me,
  });

  // Shopping: eggs are in this trip's cart.
  const shopTrip = { id: 'other', startedAt: 1 };
  mockStore = makeStore({ activeTrips: { costco: shopTrip } });
  await rerender();
  await press(app, 'milk');
  expect(mockStore.client.dispatch).toHaveBeenLastCalledWith({
    type: 'checkOff',
    listId: 'costco',
    id: 'milk',
    tripId: 'other',
    by: me,
  });
  await press(app, 'eggs');
  expect(mockStore.client.dispatch).toHaveBeenLastCalledWith({
    type: 'uncheck',
    listId: 'costco',
    id: 'eggs',
    tripId: 'other',
  });
  await press(app, 'Done shopping');
  expect(mockStore.client.dispatch).toHaveBeenLastCalledWith({
    type: 'finishTrip',
    listId: 'costco',
    trip: shopTrip,
    by: me,
  });
  expect(mockStore.setActiveTrip).toHaveBeenCalledWith('costco', null);

  await pressBack();
  expect(title(app)).toBeNull();
  expect(hasText(app, 'Nothing to buy')).toBe(true);
  await act(() => app.unmount());
});

test('sharing: invite, cancel an invite, remove someone', async () => {
  const { app, rerender } = await render();
  await press(app, 'Costco');
  await press(app, 'Share');
  expect(hasText(app, 'Sharing')).toBe(true);
  expect(hasText(app, 'Luke (you)')).toBe(true);
  expect(hasText(app, 'Owner')).toBe(true);
  // Only someone who is not the owner can leave.
  expect(hasText(app, 'Leave list')).toBe(false);

  await act(() => byLabel(app, 'Remove Sam').props.onPress());
  expect(mockStore.removeMember).toHaveBeenCalledWith('costco', 'sam');
  await act(() =>
    byLabel(app, 'Cancel invite for a•••@example.com').props.onPress(),
  );
  expect(mockStore.revokeInvite).toHaveBeenCalledWith('costco', 'i1');

  const invite = async (contact: string) => {
    await act(() =>
      field(app, 'Email address to invite').props.onChangeText(contact),
    );
    await press(app, 'Invite');
  };
  await invite(' sam@example.com ');
  expect(mockStore.invite).toHaveBeenCalledWith('costco', 'sam@example.com');
  expect(hasText(app, 'Added. They can see the list now.')).toBe(true);

  mockStore.invite.mockResolvedValueOnce({ joined: false });
  await invite('new@example.com');
  expect(hasText(app, /^Invited\. The list appears/)).toBe(true);

  mockStore.invite.mockRejectedValueOnce(new ApiError(400, 'Not an address'));
  await invite('nope');
  expect(hasText(app, 'Not an address')).toBe(true);

  mockStore.invite.mockRejectedValueOnce(new Error('network'));
  await invite('x@example.com');
  expect(hasText(app, 'Could not send invite.')).toBe(true);
  // Submitting a blank address does nothing.
  await act(() =>
    field(app, 'Email address to invite').props.onChangeText(' '),
  );
  await act(() =>
    field(app, 'Email address to invite').props.onSubmitEditing(),
  );
  expect(mockStore.invite).toHaveBeenCalledTimes(4);

  mockStore = makeStore({ connected: false });
  await rerender();
  expect(hasText(app, 'Inviting needs a connection.')).toBe(true);

  await press(app, '‹ Costco');
  expect(title(app)).toBe('Costco');
  await act(() => app.unmount());
});

test('someone else’s list can be left from its sharing page', async () => {
  const { app } = await render();
  await press(app, 'Party');
  await press(app, 'Share');
  expect(hasText(app, 'Remove')).toBe(false);
  expect(hasText(app, 'Invited by Luke · not signed in yet')).toBe(false);
  await press(app, 'Leave list');
  expect(mockStore.leaveList).toHaveBeenCalledWith('party');
  await act(() => app.unmount());
});

test('a list’s history opens trips, which the owner can delete', async () => {
  const { app, rerender } = await render();
  await press(app, 'Costco');
  await press(app, 'History');
  expect(hasText(app, 'History')).toBe(true);

  const card = app.root.find(
    node =>
      node.props.accessibilityHint === 'Shows every item from this trip' &&
      node.props.onPress,
  );
  await act(() => card.props.onPress());
  expect(hasText(app, 'Trip')).toBe(true);

  await longPress(app, 'bread');
  await press(app, 'Delete');
  expect(mockStore.deleteTripItems).toHaveBeenCalledWith('costco', 't1', [
    'bread',
  ]);
  await press(app, 'Delete trip');
  expect(mockStore.deleteTrip).toHaveBeenCalledWith('costco', 't1');

  // Once the trip is gone, back to the history...
  mockStore = makeStore({
    lists: [costco({ history: [] }), party()],
  });
  await rerender();
  expect(hasText(app, 'History')).toBe(true);
  expect(hasText(app, 'Trip')).toBe(false);

  // ...and once the list is gone, back to the overview.
  mockStore = makeStore({ lists: [party()] });
  await rerender();
  expect(hasText(app, 'Party')).toBe(true);
  expect(title(app)).toBeNull();
  await act(() => app.unmount());
});

test('Back walks from a trip to the history, the list and the overview', async () => {
  const { app } = await render();
  await press(app, 'Costco');
  await press(app, 'History');
  await act(() =>
    app.root
      .find(
        node =>
          node.props.accessibilityHint === 'Shows every item from this trip' &&
          node.props.onPress,
      )
      .props.onPress(),
  );
  await pressBack();
  expect(hasText(app, 'Trip')).toBe(false);
  expect(hasText(app, 'History')).toBe(true);
  await pressBack();
  expect(title(app)).toBe('Costco');
  await pressBack();
  expect(title(app)).toBeNull();
  await act(() => app.unmount());
});

test('every list’s history, from the overview', async () => {
  const { app, rerender } = await render();
  await press(app, 'History');
  const cards = () =>
    app.root.findAll(
      node =>
        node.props.accessibilityHint === 'Shows every item from this trip' &&
        node.props.onPress,
    );
  expect(cards()).toHaveLength(2);

  // Sam's trip on Sam's list: Luke can look but not delete.
  const openSamsTrip = () =>
    act(() =>
      cards()
        .find(card =>
          String(card.props.accessibilityLabel).startsWith('Party'),
        )!
        .props.onPress(),
    );
  await openSamsTrip();
  expect(hasText(app, 'Trip')).toBe(true);
  expect(hasText(app, 'Delete trip')).toBe(false);
  await pressBack();
  expect(cards()).toHaveLength(2);

  // A trip deleted while open goes back to every list's history.
  await openSamsTrip();
  mockStore = makeStore({
    lists: [costco(), { ...party(), history: [] }],
  });
  await rerender();
  expect(cards()).toHaveLength(1);

  await pressBack();
  expect(hasText(app, 'Edit')).toBe(true);
  await act(() => app.unmount());
});

test('the undo bar shows what was done and undoes it', async () => {
  const undo = jest.fn();
  mockStore = makeStore({
    undoable: { id: 'u1', label: '2 items deleted', undo },
  });
  const { app } = await render();
  expect(hasText(app, '2 items deleted')).toBe(true);
  await press(app, 'Undo');
  expect(undo).toHaveBeenCalled();
  await act(() => app.unmount());
});

test('adding says which names the list already has', async () => {
  const { app } = await render();
  await press(app, 'Costco');
  const addBox = app.root.find(
    node =>
      node.props.placeholder === 'Add items, e.g. milk, eggs, bread' &&
      node.props.onChangeText,
  );
  await act(() => addBox.props.onChangeText('2 milk, jam'));
  await press(app, 'Add');
  expect(hasText(app, 'milk is already on the list.')).toBe(true);
  expect(mockStore.client.dispatch).toHaveBeenLastCalledWith(
    expect.objectContaining({
      type: 'addItems',
      items: [{ id: expect.any(String), name: 'jam' }],
    }),
  );
  await act(() => app.unmount());
});

test('items are grouped by section, and can be put in another', async () => {
  const { app } = await render();
  await press(app, 'Costco');
  expect(hasText(app, 'DAIRY & EGGS')).toBe(true);
  await press(app, 'milk');
  await act(() =>
    app.root
      .find(
        node =>
          node.props.accessibilityRole === 'radio' &&
          node.findAll(child => textOf(child) === 'Drinks').length > 0,
      )
      .props.onPress(),
  );
  await press(app, 'Save');
  expect(mockStore.client.dispatch).toHaveBeenLastCalledWith({
    type: 'setItemSection',
    listId: 'costco',
    id: 'milk',
    section: 'Drinks',
  });
  await act(() => app.unmount());
});

describe('turning grouping off', () => {
  const groupingSwitch = (app: Renderer) =>
    app.root.findAll(
      node =>
        node.props.accessibilityLabel === 'Group by section' &&
        node.props.onValueChange,
    )[0];

  test('a list’s switch changes it for everyone on the list', async () => {
    const { app } = await render();
    await press(app, 'Costco');
    expect(groupingSwitch(app).props.value).toBe(true);
    await act(() => groupingSwitch(app).props.onValueChange(false));
    expect(mockStore.client.dispatch).toHaveBeenLastCalledWith({
      type: 'setListGrouping',
      listId: 'costco',
      grouped: false,
    });
    await act(() => app.unmount());
  });

  test('a list with grouping off is a plain list', async () => {
    mockStore = makeStore({ lists: [costco({ grouped: false }), party()] });
    const { app } = await render();
    await press(app, 'Costco');
    expect(hasText(app, 'DAIRY & EGGS')).toBe(false);
    expect(groupingSwitch(app).props.value).toBe(false);
    await act(() => app.unmount());
  });

  test('off for the app: no list is grouped, and lists offer no switch', async () => {
    await saveGroupingPreference(false);
    const { app } = await render();
    await press(app, 'Costco');
    expect(hasText(app, 'DAIRY & EGGS')).toBe(false);
    expect(groupingSwitch(app)).toBeUndefined();
    await act(() => app.unmount());
    await saveGroupingPreference(true);
  });

  test('other types of list offer no switch', async () => {
    mockStore = makeStore({ lists: [costco({ kind: 'gifts' }), party()] });
    const { app } = await render();
    await press(app, 'Costco');
    expect(groupingSwitch(app)).toBeUndefined();
    await act(() => app.unmount());
  });
});

describe('more ways to use the lists', () => {
  test('the overview says who else is shopping', async () => {
    mockStore = makeStore({
      lists: [
        costco({
          shoppers: [{ tripId: 't', person: sam, startedAt: Date.now() }],
        }),
      ],
    });
    const { app } = await render();
    expect(hasText(app, '🛒 Sam is shopping')).toBe(true);
    await act(() => app.unmount());
  });

  test('search finds items on every list, and opens the list', async () => {
    const { app } = await render();
    await press(app, 'Search');
    await act(() => field(app, 'Search all lists').props.onChangeText('MIL'));
    expect(hasText(app, 'To buy on Costco')).toBe(true);
    await act(() => field(app, 'Search all lists').props.onChangeText('chip'));
    expect(hasText(app, /^Bought .* · Party$/)).toBe(true);
    await act(() => field(app, 'Search all lists').props.onChangeText('zzz'));
    expect(hasText(app, /^Nothing on your lists/)).toBe(true);
    await act(() => field(app, 'Search all lists').props.onChangeText('milk'));
    await press(app, 'milk');
    expect(title(app)).toBe('Costco');
    await act(() => app.unmount());
  });

  test('a list can start from a template, or a copy of a list', async () => {
    const { app } = await render();
    await press(app, 'Start from a template');
    expect(hasText(app, 'COPY ONE OF YOUR LISTS')).toBe(true);
    await act(() => byLabel(app, /^Party, \d+ items$/).props.onPress());
    expect(mockStore.createFromTemplate).toHaveBeenCalledWith(
      TEMPLATES.find(template => template.id === 'party'),
    );
    expect(title(app)).toBe('Party');
    await act(() => app.unmount());
  });

  test('an invite link shows as a QR code until it is turned off', async () => {
    const { app, rerender } = await render();
    await press(app, 'Costco');
    await press(app, 'Share');
    await press(app, 'Make an invite link');
    expect(mockStore.createLink).toHaveBeenCalledWith('costco');
    const qr = () =>
      app.root.findAll(
        node => node.props.accessibilityLabel === 'QR code that joins Costco',
      ).length > 0;
    expect(qr()).toBe(true);
    expect(
      hasText(app, 'https://lists.example.dev/join/AbCdEfGhIjKlMnOpQrSt_-'),
    ).toBe(true);

    // The list arrives with the link: still shown, and it can be turned off.
    const link = { id: 'k', by: me, at: 1, expiresAt: 5_000_000_000_000 };
    mockStore = { ...mockStore, lists: [costco({ inviteLinks: [link] })] };
    await rerender();
    expect(qr()).toBe(true);
    await press(app, 'Turn off link');
    expect(mockStore.revokeLink).toHaveBeenCalledWith('costco', 'k');
    expect(qr()).toBe(false);

    // A link made elsewhere: on, but its address is not known here.
    mockStore = {
      ...mockStore,
      lists: [costco({ inviteLinks: [{ ...link, by: sam }] })],
    };
    await rerender();
    expect(qr()).toBe(false);
    expect(hasText(app, /^A link made by Sam is on\./)).toBe(true);
    expect(hasText(app, 'Make a new link')).toBe(true);
    await act(() => app.unmount());
  });

  test('opening an invite link joins the list, then opens it', async () => {
    setPendingJoin('AbCdEfGhIjKlMnOpQrSt_-');
    const { app, rerender } = await render();
    expect(mockStore.joinWithCode).toHaveBeenCalledWith(
      'AbCdEfGhIjKlMnOpQrSt_-',
    );
    // Opened once the list arrives.
    expect(title(app)).toBeNull();
    mockStore = {
      ...mockStore,
      lists: [...mockStore.lists, { ...party(), id: 'joined', name: 'Joined' }],
    };
    await rerender();
    expect(title(app)).toBe('Joined');
    await act(() => app.unmount());
  });

  test('a link that does not work says why', async () => {
    mockStore = makeStore({
      joinWithCode: jest.fn(async () => {
        throw new ApiError(404, 'That invite link has expired or was replaced');
      }),
    });
    alert.mockClear();
    setPendingJoin('AbCdEfGhIjKlMnOpQrSt_-');
    const { app } = await render();
    expect(alert).toHaveBeenCalledWith(
      'Could not join the list',
      'That invite link has expired or was replaced',
    );
    await act(() => app.unmount());
  });
});
