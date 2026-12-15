import React from 'react';
import { AccessibilityInfo, Vibration } from 'react-native';
import ReactTestRenderer from 'react-test-renderer';

import type { GroceryItem, GroceryList } from '../../src/grocery/core/types';
import type { GroceryStore } from '../../src/grocery/useGroceryStore';
import { useListController } from '../../src/grocery/useListController';

const me = { id: 'me', name: 'Luke' };
const sam = { id: 'sam', name: 'Sam' };
const trip = { id: 't1', startedAt: 1000 };

const item = (id: string, by = sam, addedAt = 2000): GroceryItem => ({
  id,
  name: id,
  source: 'text',
  addedBy: by,
  addedAt,
});

function storeWith(items: GroceryItem[], shopping = true): GroceryStore {
  const list = {
    id: 'L',
    name: 'Groceries',
    ownerId: 'me',
    members: [me, sam],
    invites: [],
    items,
    history: [],
  } as GroceryList;
  return {
    client: { dispatch: jest.fn() },
    person: me,
    lists: [list],
    activeTrips: shopping ? { L: trip } : {},
    setActiveTrip: jest.fn(),
  } as unknown as GroceryStore;
}

let controller!: ReturnType<typeof useListController>;
function Probe({ store }: { store: GroceryStore }) {
  controller = useListController(store, 'L');
  return null;
}

const vibrate = jest.spyOn(Vibration, 'vibrate').mockImplementation(() => {});
const announce = jest
  .spyOn(AccessibilityInfo, 'announceForAccessibility')
  .mockImplementation(() => {});

beforeEach(() => {
  vibrate.mockClear();
  announce.mockClear();
});

const before = [
  item('milk', sam, 500), // on the list before the trip
  item('eggs', me), // added by the shopper
  item('bread'), // Sam added it mid-trip
];

test('marks items others added during the trip as new', async () => {
  let renderer!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(async () => {
    renderer = ReactTestRenderer.create(<Probe store={storeWith(before)} />);
  });
  expect([...controller.newItemIds]).toEqual(['bread']);
  // Already there when the screen opened: no buzz.
  expect(vibrate).not.toHaveBeenCalled();

  await ReactTestRenderer.act(async () => {
    renderer.update(
      <Probe store={storeWith([...before, item('chips'), item('dip')])} />,
    );
  });
  expect([...controller.newItemIds]).toEqual(['bread', 'chips', 'dip']);
  expect(vibrate).toHaveBeenCalledTimes(1);
  expect(announce).toHaveBeenCalledWith('Sam added chips, dip');

  // The same items again (e.g. another change arrives): no second buzz.
  await ReactTestRenderer.act(async () => {
    renderer.update(
      <Probe store={storeWith([...before, item('chips'), item('dip')])} />,
    );
  });
  expect(vibrate).toHaveBeenCalledTimes(1);
  await ReactTestRenderer.act(async () => renderer.unmount());
});

test('nothing is new when not shopping', async () => {
  let renderer!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(async () => {
    renderer = ReactTestRenderer.create(
      <Probe store={storeWith(before, false)} />,
    );
  });
  await ReactTestRenderer.act(async () => {
    renderer.update(
      <Probe store={storeWith([...before, item('chips')], false)} />,
    );
  });
  expect(controller.newItemIds.size).toBe(0);
  expect(vibrate).not.toHaveBeenCalled();
  await ReactTestRenderer.act(async () => renderer.unmount());
});
