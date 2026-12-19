import React from 'react';
import ReactTestRenderer from 'react-test-renderer';

import GroceryListView from '../../src/grocery/components/GroceryListView';
import type { GroceryItem } from '../../src/grocery/core/types';

const sam = { id: 'sam', name: 'Sam' };
const item = (name: string): GroceryItem => ({
  id: name,
  name,
  source: 'text',
  addedBy: sam,
  addedAt: 1,
});
const items = ['milk', 'eggs', 'bread'].map(item);

type Renderer = ReactTestRenderer.ReactTestRenderer;
const act = (run: () => unknown) =>
  ReactTestRenderer.act(async () => {
    await run();
  });

function setup(shopping = false, extra: Record<string, unknown> = {}) {
  const props = {
    toBuy: items,
    inMyCart: [],
    inOtherCarts: 0,
    shopping,
    newItemIds: new Set<string>(),
    onAdd: jest.fn(() => ({ found: 0, alreadyOnList: [] })),
    onDeleteItems: jest.fn(),
    onEdit: jest.fn(),
    onStartShopping: jest.fn(),
    onFinishShopping: jest.fn(),
    onCheckOff: jest.fn(),
    onUncheck: jest.fn(),
    ...extra,
  };
  let app!: Renderer;
  ReactTestRenderer.act(() => {
    app = ReactTestRenderer.create(<GroceryListView {...props} />);
  });
  return { app, props };
}

/** The pressable row whose own text is `name`. */
const row = (app: Renderer, name: string) =>
  app.root.find(
    node =>
      typeof node.props.onPress === 'function' &&
      node.props.accessibilityHint !== undefined &&
      node.findAll(child => child.props.children === name).length > 0,
  );

const button = (app: Renderer, text: string) =>
  app.root.find(
    node =>
      typeof node.props.onPress === 'function' &&
      node.findAll(child => child.props.children === text).length > 0,
  );

/** Matches text split into pieces too, like {count} selected. */
const hasText = (app: Renderer, text: string) =>
  app.root.findAll(node => {
    const { children } = node.props;
    return Array.isArray(children)
      ? children.join('') === text
      : children === text;
  }).length > 0;

const field = (app: Renderer, label: string) =>
  app.root.find(
    node => node.props.accessibilityLabel === label && node.props.onChangeText,
  );
const editorOpen = (app: Renderer) => hasText(app, 'Edit item');

// The first test to open the editor pays for loading it, which took over
// Jest's 5 seconds once on CI with coverage on (130 ms locally).
test('tapping an item edits its name, quantity and note', async () => {
  const { app, props } = setup();
  await act(() => row(app, 'milk').props.onPress());
  expect(editorOpen(app)).toBe(true);
  expect(field(app, 'Name').props.value).toBe('milk');
  await act(() => field(app, 'Name').props.onChangeText(' oat milk '));
  await act(() => field(app, 'Quantity').props.onChangeText('2'));
  await act(() => field(app, 'Note').props.onChangeText('barista one'));
  await act(() => button(app, 'Save').props.onPress());
  expect(props.onEdit).toHaveBeenCalledWith(items[0], {
    name: 'oat milk',
    quantity: '2',
    note: 'barista one',
  });
  expect(editorOpen(app)).toBe(false);

  // A blank name is not saved; Cancel closes without saving.
  await act(() => row(app, 'eggs').props.onPress());
  await act(() => field(app, 'Name').props.onChangeText('  '));
  await act(() => field(app, 'Name').props.onSubmitEditing());
  expect(props.onEdit).toHaveBeenCalledTimes(1);
  await act(() => button(app, 'Cancel').props.onPress());
  expect(editorOpen(app)).toBe(false);
  expect(props.onEdit).toHaveBeenCalledTimes(1);
  await act(() => app.unmount());
}, 20_000);

test('long-press selects items to delete together', async () => {
  const { app, props } = setup();
  await act(() => row(app, 'milk').props.onLongPress());
  expect(hasText(app, '1 selected')).toBe(true);
  // The add bar and Start shopping make way for the selection bar.
  expect(hasText(app, 'Start shopping')).toBe(false);

  await act(() => row(app, 'bread').props.onPress());
  expect(hasText(app, '2 selected')).toBe(true);
  await act(() => row(app, 'milk').props.onPress());
  expect(hasText(app, '1 selected')).toBe(true);
  await act(() => button(app, 'Select all').props.onPress());
  expect(hasText(app, '3 selected')).toBe(true);
  expect(props.onEdit).not.toHaveBeenCalled();

  // Deletes straight away, without asking.
  await act(() => button(app, 'Delete').props.onPress());
  expect(props.onDeleteItems).toHaveBeenCalledWith(['milk', 'eggs', 'bread']);
  expect(hasText(app, 'Start shopping')).toBe(true);
  await act(() => app.unmount());
});

test('cancel leaves selection mode without deleting', async () => {
  const { app, props } = setup();
  await act(() => row(app, 'eggs').props.onLongPress());
  await act(() => button(app, 'Cancel').props.onPress());
  expect(hasText(app, 'Start shopping')).toBe(true);
  expect(props.onDeleteItems).not.toHaveBeenCalled();
  await act(() => app.unmount());
});

test('Done ends shopping straight away', async () => {
  const { app, props } = setup(true);
  await act(() => button(app, 'Done shopping').props.onPress());
  expect(props.onFinishShopping).toHaveBeenCalledTimes(1);
  await act(() => app.unmount());
});

test('in shopping mode a tap checks off and long-press does nothing', async () => {
  const { app, props } = setup(true);
  expect(row(app, 'milk').props.onLongPress).toBeUndefined();
  await act(() => row(app, 'milk').props.onPress());
  expect(props.onCheckOff).toHaveBeenCalledWith(items[0]);
  expect(props.onEdit).not.toHaveBeenCalled();
  await act(() => app.unmount());
});

test('shows each item’s quantity and note', async () => {
  const { app } = setup(false, {
    toBuy: [{ ...item('apples'), quantity: '2 lb', note: 'the ripe ones' }],
  });
  expect(hasText(app, '2 lb')).toBe(true);
  expect(hasText(app, 'apples')).toBe(true);
  expect(hasText(app, 'the ripe ones')).toBe(true);
  await act(() => app.unmount());
});

test('while shopping, items are grouped by store section', async () => {
  const { app } = setup(true, {
    sections: [
      { section: 'Produce', items: [item('apples')] },
      { section: 'Dairy & eggs', items: [item('milk'), item('eggs')] },
    ],
  });
  expect(hasText(app, 'PRODUCE')).toBe(true);
  expect(hasText(app, 'DAIRY & EGGS')).toBe(true);
  expect(hasText(app, 'apples')).toBe(true);
  // Only the grouped rows are shown, not toBuy a second time.
  expect(hasText(app, 'bread')).toBe(false);
  await act(() => app.unmount());
});

test('selected items move to another list, or a new one', async () => {
  const onMoveItems = jest.fn();
  const { app } = setup(false, {
    onMoveItems,
    otherLists: [{ id: 'party', name: 'Party' }],
  });
  await act(() => row(app, 'milk').props.onLongPress());
  await act(() => row(app, 'eggs').props.onPress());
  await act(() => button(app, 'Move').props.onPress());
  expect(hasText(app, 'Move 2 items to')).toBe(true);
  await act(() => button(app, 'Party').props.onPress());
  expect(onMoveItems).toHaveBeenCalledWith(['milk', 'eggs'], {
    listId: 'party',
  });
  // Done: out of selection mode.
  expect(hasText(app, 'Start shopping')).toBe(true);

  await act(() => row(app, 'bread').props.onLongPress());
  await act(() => button(app, 'Move').props.onPress());
  expect(hasText(app, 'Move 1 item to')).toBe(true);
  await act(() => field(app, 'Or a new list').props.onSubmitEditing());
  expect(onMoveItems).toHaveBeenCalledTimes(1);
  await act(() => field(app, 'Or a new list').props.onChangeText('Hardware'));
  await act(() => button(app, 'Create and move').props.onPress());
  expect(onMoveItems).toHaveBeenLastCalledWith(['bread'], {
    newListName: 'Hardware',
  });
  await act(() => app.unmount());
});

test('without somewhere to move to, there is no Move button', async () => {
  const { app } = setup();
  await act(() => row(app, 'milk').props.onLongPress());
  expect(hasText(app, 'Move')).toBe(false);
  await act(() => app.unmount());
});
