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

function setup(shopping = false) {
  const props = {
    toBuy: items,
    inMyCart: [],
    inOtherCarts: 0,
    shopping,
    newItemIds: new Set<string>(),
    onAdd: jest.fn(() => 0),
    onDeleteItems: jest.fn(),
    onRename: jest.fn(),
    onStartShopping: jest.fn(),
    onFinishShopping: jest.fn(),
    onCheckOff: jest.fn(),
    onUncheck: jest.fn(),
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

test('tapping an item lets you rename it', async () => {
  const { app, props } = setup();
  await act(() => row(app, 'milk').props.onPress());
  const input = app.root.find(
    node =>
      node.props.accessibilityLabel === 'Name of milk' &&
      node.props.onChangeText,
  );
  await act(() => input.props.onChangeText('oat milk'));
  await act(() => input.props.onEndEditing());
  expect(props.onRename).toHaveBeenCalledWith(items[0], 'oat milk');
  // Back to a normal row.
  expect(
    app.root.findAll(node => node.props.accessibilityLabel === 'Name of milk'),
  ).toHaveLength(0);
  await act(() => app.unmount());
});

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
  expect(props.onRename).not.toHaveBeenCalled();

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
  expect(props.onRename).not.toHaveBeenCalled();
  await act(() => app.unmount());
});
