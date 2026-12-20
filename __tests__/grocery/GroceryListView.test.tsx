import React from 'react';
import ReactTestRenderer from 'react-test-renderer';

import GroceryListView, {
  sectionAt,
} from '../../src/grocery/components/GroceryListView';
import { SECTIONS } from '../../src/grocery/core/sections';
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

test('items are grouped by store section, shopping or not', async () => {
  const { app } = setup(true, {
    sections: [
      { section: 'Produce', items: [item('apples')] },
      { section: 'Dairy & eggs' as const, items: [item('milk'), item('eggs')] },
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

describe('dragging items between sections', () => {
  const groups = {
    sections: [
      { section: 'Dairy & eggs' as const, items: [item('milk'), item('eggs')] },
      { section: 'Bakery' as const, items: [item('bread')] },
    ],
    sectionOrder: [...SECTIONS],
  };
  // Where each section's box is on screen, by its testID.
  const boxes: Record<string, [number, number]> = {
    'section-Dairy & eggs': [100, 200],
    'section-Bakery': [300, 100],
    'section-Frozen': [500, 60],
    // Rows, for dropping within a section.
    'row-milk': [130, 50],
    'row-eggs': [180, 50],
    'row-bread': [330, 50],
  };
  function render(extra: Record<string, unknown> = {}) {
    const props = {
      toBuy: items,
      inMyCart: [],
      inOtherCarts: 0,
      shopping: false,
      newItemIds: new Set<string>(),
      onAdd: jest.fn(() => ({ found: 0, alreadyOnList: [] })),
      onDeleteItems: jest.fn(),
      onEdit: jest.fn(),
      onStartShopping: jest.fn(),
      onFinishShopping: jest.fn(),
      onCheckOff: jest.fn(),
      onUncheck: jest.fn(),
      onSetSection: jest.fn(),
      ...groups,
      ...extra,
    };
    let app!: Renderer;
    ReactTestRenderer.act(() => {
      app = ReactTestRenderer.create(<GroceryListView {...props} />);
    });
    return { app, props };
  }
  /**
   * Gives each section's box a place on screen, by its testID. (Jest's
   * stand-in View never answers measureInWindow by itself.)
   */
  function place(app: Renderer) {
    for (const node of app.root.findAll(
      n => typeof n.props.testID === 'string' && n.instance,
    )) {
      // Sections not listed are off screen.
      const [y, height] = boxes[node.props.testID] ?? [-1000, 0];
      node.instance.measureInWindow = (
        done: (x: number, y: number, w: number, h: number) => void,
      ) => done(0, y, 300, height);
    }
  }
  /** The drag controls of an item's row; undefined if it has none. */
  const dragOf = (app: Renderer, id: string) =>
    app.root.find(node => node.props.item?.id === id && 'drag' in node.props)
      .props.drag;

  test('drop on another section moves the item there', async () => {
    const { app, props } = render();
    expect(hasText(app, 'Frozen')).toBe(false);
    await act(() => dragOf(app, 'milk').onStart());
    place(app);
    // Empty sections are offered as drop places while dragging.
    expect(hasText(app, 'Frozen')).toBe(true);
    expect(dragOf(app, 'milk').active).toBe(true);

    let moved = false;
    await act(async () => {
      moved = await dragOf(app, 'milk').onDrop(350);
    });
    expect(moved).toBe(true);
    expect(props.onSetSection).toHaveBeenCalledWith(items[0], 'Bakery');
    expect(hasText(app, 'Frozen')).toBe(false);

    await act(() => dragOf(app, 'eggs').onStart());
    place(app);
    await act(() => dragOf(app, 'eggs').onDrop(520));
    expect(props.onSetSection).toHaveBeenLastCalledWith(items[1], 'Frozen');
    await act(() => app.unmount());
  });

  test('dropping on its own section, or nowhere, changes nothing', async () => {
    const { app, props } = render();
    await act(() => dragOf(app, 'milk').onStart());
    place(app);
    await act(async () => {
      expect(await dragOf(app, 'milk').onDrop(150)).toBe(false);
    });
    await act(() => dragOf(app, 'milk').onStart());
    place(app);
    await act(async () => {
      expect(await dragOf(app, 'milk').onDrop(5)).toBe(false);
    });
    await act(() => dragOf(app, 'milk').onStart());
    await act(() => dragOf(app, 'milk').onCancel());
    expect(hasText(app, 'Frozen')).toBe(false);
    expect(props.onSetSection).not.toHaveBeenCalled();
    await act(() => app.unmount());
  });

  test('no dragging while selecting, or without onSetSection', async () => {
    const { app } = render();
    await act(() => row(app, 'milk').props.onLongPress());
    expect(dragOf(app, 'milk')).toBeUndefined();
    await act(() => app.unmount());
    const plain = render({ onSetSection: undefined });
    expect(dragOf(plain.app, 'milk')).toBeUndefined();
    await act(() => plain.app.unmount());
  });

  test('the editor can change the section too', async () => {
    const { app, props } = render();
    await act(() => row(app, 'bread').props.onPress());
    const chip = (name: string) =>
      app.root.find(
        node =>
          node.props.accessibilityRole === 'radio' &&
          node.findAll(child => child.props.children === name).length > 0,
      );
    expect(chip('Bakery').props.accessibilityState).toEqual({ checked: true });
    await act(() => chip('Pantry').props.onPress());
    await act(() => button(app, 'Save').props.onPress());
    expect(props.onEdit).toHaveBeenCalled();
    expect(props.onSetSection).toHaveBeenCalledWith(items[2], 'Pantry');

    // Saving without changing it sets nothing.
    await act(() => row(app, 'milk').props.onPress());
    await act(() => button(app, 'Save').props.onPress());
    expect(props.onSetSection).toHaveBeenCalledTimes(1);
    await act(() => app.unmount());
  });

  test('with onMoveBefore, a drop also puts the item in its place', async () => {
    const onMoveBefore = jest.fn();
    const { app, props } = render({ onMoveBefore });
    const drop = async (id: string, y: number) => {
      await act(() => dragOf(app, id).onStart());
      place(app);
      let moved = false;
      await act(async () => {
        moved = await dragOf(app, id).onDrop(y);
      });
      return moved;
    };
    // Above milk, in the same section.
    expect(await drop('eggs', 140)).toBe(true);
    expect(onMoveBefore).toHaveBeenLastCalledWith(items[1], 'milk');
    expect(props.onSetSection).not.toHaveBeenCalled();
    // Where it already is: nothing.
    expect(await drop('milk', 140)).toBe(false);
    expect(onMoveBefore).toHaveBeenCalledTimes(1);
    // Into Bakery, after bread.
    expect(await drop('milk', 370)).toBe(true);
    expect(props.onSetSection).toHaveBeenCalledWith(items[0], 'Bakery');
    expect(onMoveBefore).toHaveBeenLastCalledWith(items[0], null);
    await act(() => app.unmount());
  });

  test('without sections, dragging reorders the whole list', async () => {
    const onMoveBefore = jest.fn();
    const { app } = render({
      sections: null,
      onSetSection: undefined,
      onMoveBefore,
    });
    await act(() => dragOf(app, 'bread').onStart());
    place(app);
    // Below milk's middle, above eggs'.
    await act(() => dragOf(app, 'bread').onDrop(170));
    expect(onMoveBefore).toHaveBeenCalledWith(items[2], 'eggs');
    await act(() => app.unmount());
  });

  test('sectionAt finds the box a point is in', () => {
    const list = [
      { section: 'Produce' as const, y: 0, height: 50 },
      { section: 'Frozen' as const, y: 50, height: 50 },
    ];
    expect(sectionAt(list, 0)).toBe('Produce');
    expect(sectionAt(list, 50)).toBe('Frozen');
    expect(sectionAt(list, 100)).toBeNull();
  });
});

describe('sharing a list while shopping', () => {
  const priced = [
    { ...item('wine'), price: 12.5, claimedBy: sam },
    { ...item('cheese'), price: 4.25 },
    { ...item('bread'), claimedBy: { id: 'me', name: 'Me' } },
  ];
  const claims = () => ({
    myId: 'me',
    isOwner: false,
    onClaim: jest.fn(),
    onRelease: jest.fn(),
  });

  test('shows who else is shopping, and who is getting what', async () => {
    const { app } = setup(false, {
      toBuy: priced,
      claims: claims(),
      otherShoppers: [
        { tripId: 't', person: sam, startedAt: Date.now() - 3 * 60_000 },
      ],
    });
    expect(hasText(app, '🛒 Sam is shopping · started 3 min ago')).toBe(true);
    expect(hasText(app, '🙋 Sam is getting it')).toBe(true);
    expect(hasText(app, '🙋 You’re getting it')).toBe(true);
    await act(() => app.unmount());
  });

  test('prices show on rows, with the total to buy', async () => {
    const { app } = setup(false, {
      toBuy: priced,
      totals: {
        toBuy: { sum: 16.75, count: 2 },
        inMyCart: { sum: 0, count: 0 },
      },
    });
    expect(hasText(app, '12.50')).toBe(true);
    expect(hasText(app, 'Total to buy: 16.75 (2 of 3 priced)')).toBe(true);
    await act(() => app.unmount());
  });

  test('the editor claims an item, or frees it up', async () => {
    const control = claims();
    const { app } = setup(false, { toBuy: priced, claims: control });
    await act(() => row(app, 'cheese').props.onPress());
    await act(() => button(app, '🙋 I’ll get it').props.onPress());
    expect(control.onClaim).toHaveBeenCalledWith(priced[1]);
    expect(editorOpen(app)).toBe(false);

    // Someone else's: only they (or the owner) can free it up.
    await act(() => row(app, 'wine').props.onPress());
    expect(hasText(app, '🙋 Sam is getting it')).toBe(true);
    expect(hasText(app, 'Free it up')).toBe(false);
    await act(() => button(app, 'Cancel').props.onPress());

    await act(() => row(app, 'bread').props.onPress());
    await act(() => button(app, 'Let someone else get it').props.onPress());
    expect(control.onRelease).toHaveBeenCalledWith(priced[2]);
    await act(() => app.unmount());
  });

  test('the editor sets a price, and refuses one that is not', async () => {
    const { app, props } = setup(false, { toBuy: priced });
    await act(() => row(app, 'wine').props.onPress());
    expect(field(app, 'Price').props.value).toBe('12.50');
    await act(() => field(app, 'Price').props.onChangeText('lots'));
    expect(hasText(app, 'Type a price like 4.50, or leave it empty.')).toBe(
      true,
    );
    expect(button(app, 'Save').props.disabled).toBe(true);
    await act(() => field(app, 'Price').props.onChangeText('$9,99'));
    await act(() => button(app, 'Save').props.onPress());
    expect(props.onEdit).toHaveBeenLastCalledWith(
      priced[0],
      expect.objectContaining({ price: 9.99 }),
    );
    // Emptied: removed.
    await act(() => row(app, 'cheese').props.onPress());
    await act(() => field(app, 'Price').props.onChangeText(''));
    await act(() => button(app, 'Save').props.onPress());
    expect(props.onEdit).toHaveBeenLastCalledWith(
      priced[1],
      expect.objectContaining({ price: null }),
    );
    await act(() => app.unmount());
  });

  test('staples: marked in the editor, and added back with one tap', async () => {
    const onSetStaple = jest.fn();
    const onAdd = jest.fn(() => ({ found: 2, alreadyOnList: [] }));
    const { app } = setup(false, {
      isStaple: (name: string) => name === 'milk',
      onSetStaple,
      staples: { missing: 2, onAdd },
    });
    // Only milk is marked as a staple.
    expect(
      app.root.findAll(
        node =>
          typeof node.type === 'string' &&
          Array.isArray(node.props.children) &&
          node.props.children.join('') === '🔁 Sam',
      ).length,
    ).toBe(1);
    await act(() =>
      app.root
        .find(node => node.props.accessibilityLabel === 'Add 2 staples')
        .props.onPress(),
    );
    expect(onAdd).toHaveBeenCalled();

    await act(() => row(app, 'eggs').props.onPress());
    const toggle = app.root.find(
      node =>
        node.props.accessibilityLabel === 'Staple on this list' &&
        node.props.onValueChange,
    );
    expect(toggle.props.value).toBe(false);
    await act(() => toggle.props.onValueChange(true));
    await act(() => button(app, 'Save').props.onPress());
    expect(onSetStaple).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'eggs' }),
      true,
    );

    // Renaming a staple keeps it one, under the new name.
    await act(() => row(app, 'milk').props.onPress());
    await act(() => field(app, 'Name').props.onChangeText('oat milk'));
    await act(() => button(app, 'Save').props.onPress());
    expect(onSetStaple).toHaveBeenCalledWith(items[0], false);
    expect(onSetStaple).toHaveBeenLastCalledWith(
      expect.objectContaining({ name: 'oat milk' }),
      true,
    );
    await act(() => app.unmount());
  });
});
