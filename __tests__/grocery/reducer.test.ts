import { kindOf } from '../../src/grocery/core/listKinds';
import { migrateAction, migrateState } from '../../src/grocery/core/migrate';
import { applyAction } from '../../src/grocery/core/reducer';
import { visibleHistory } from '../../src/grocery/historyGroups';
import { EMPTY_STATE } from '../../src/grocery/core/types';
import type {
  GroceryAction,
  GroceryList,
  GroceryState,
} from '../../src/grocery/core/types';

const alex = { id: 'p1', name: 'Alex' };
const sam = { id: 'p2', name: 'Sam' };

function run(actions: GroceryAction[], start = EMPTY_STATE): GroceryState {
  return actions.reduce(
    (state, action, index) => applyAction(state, action, 1000 * (index + 1)),
    start,
  );
}

/** Runs item actions against a fresh list with id 'L'. */
function runOnList(actions: GroceryAction[]): GroceryList {
  return run([
    { type: 'createList', id: 'L', name: 'Groceries', by: alex },
    ...actions,
  ]).lists[0];
}

const add = (...names: string[]): GroceryAction => ({
  type: 'addItems',
  listId: 'L',
  by: alex,
  source: 'text',
  items: names.map(name => ({ id: name, name })),
});
const checkOff = (id: string, tripId: string, by = sam): GroceryAction => ({
  type: 'checkOff',
  listId: 'L',
  id,
  tripId,
  by,
});
const finish = (tripId: string, by = sam): GroceryAction => ({
  type: 'finishTrip',
  listId: 'L',
  trip: { id: tripId, startedAt: 500 },
  by,
});

describe('items', () => {
  test('adds items and skips names already waiting on the list', () => {
    const list = runOnList([add('milk', 'eggs'), add('Milk ', 'bread')]);
    expect(list.items.map(i => i.name)).toEqual(['milk', 'eggs', 'bread']);
    expect(list.items[0]).toMatchObject({ addedBy: alex, addedAt: 2000 });
  });

  test('a resent add does not bring back an item already shopped for', () => {
    const list = runOnList([
      add('milk'),
      checkOff('milk', 't1'),
      finish('t1'),
      add('milk'),
    ]);
    expect(list.items).toEqual([]);
  });

  test('checked-off items stay on the list until the trip is finished', () => {
    const list = runOnList([
      add('milk', 'eggs', 'bread'),
      checkOff('milk', 't1'),
      checkOff('eggs', 't1'),
      { type: 'uncheck', listId: 'L', id: 'eggs', tripId: 't1' },
    ]);
    expect(list.items.find(i => i.id === 'milk')?.checkedOff).toEqual({
      tripId: 't1',
      by: sam,
      at: 3000,
    });
    expect(list.items.find(i => i.id === 'eggs')?.checkedOff).toBeUndefined();
    expect(list.history).toEqual([]);
  });

  test('an item in one shopper’s cart cannot be taken by another trip', () => {
    const list = runOnList([
      add('milk'),
      checkOff('milk', 't1'),
      checkOff('milk', 't2', alex),
      { type: 'uncheck', listId: 'L', id: 'milk', tripId: 't2' },
    ]);
    expect(list.items[0].checkedOff?.tripId).toBe('t1');
  });

  test('finishing a trip moves its items into one history record', () => {
    const list = runOnList([
      add('milk', 'eggs', 'bread'),
      checkOff('milk', 't1'),
      checkOff('bread', 't2', alex),
      finish('t1'),
      finish('t1'),
    ]);
    expect(list.items.map(i => i.id)).toEqual(['eggs', 'bread']);
    expect(list.history).toEqual([
      {
        id: 't1',
        shopper: sam,
        startedAt: 500,
        finishedAt: 5000,
        items: [
          {
            id: 'milk',
            name: 'milk',
            addedBy: alex,
            addedAt: 2000,
            checkedOffBy: sam,
            checkedOffAt: 3000,
          },
        ],
      },
    ]);
  });

  test('renames an item, tidied, but not to a blank name', () => {
    const list = runOnList([
      add('milk', 'eggs'),
      { type: 'renameItem', listId: 'L', id: 'milk', name: '  oat   milk ' },
      { type: 'renameItem', listId: 'L', id: 'eggs', name: '  ' },
    ]);
    expect(list.items.map(i => i.name)).toEqual(['oat milk', 'eggs']);
    // Who added it and when are kept.
    expect(list.items[0]).toMatchObject({ addedBy: alex, addedAt: 2000 });
  });

  test('deleting from the history hides it but keeps it for audit', () => {
    const list = runOnList([
      add('milk', 'eggs', 'bread'),
      checkOff('milk', 't1'),
      checkOff('eggs', 't1'),
      finish('t1'),
      checkOff('bread', 't2'),
      finish('t2'),
      {
        type: 'deleteTripItems',
        listId: 'L',
        tripId: 't1',
        itemIds: ['eggs', 'missing'],
        by: sam,
      },
      { type: 'deleteTrip', listId: 'L', tripId: 't2', by: alex },
    ]);
    const [t2, t1] = list.history;
    expect(t1.deleted).toBeUndefined();
    expect(t1.items.map(i => [i.id, i.deleted])).toEqual([
      ['milk', undefined],
      ['eggs', { by: sam, at: 8000 }],
    ]);
    expect(t2.deleted).toEqual({ by: alex, at: 9000 });
    expect(t2.items).toHaveLength(1);
    expect(visibleHistory(list.history)).toEqual([
      { ...t1, items: [t1.items[0]] },
    ]);
  });

  test('a trip with nothing checked off leaves no history', () => {
    expect(runOnList([add('milk'), finish('t1')]).history).toEqual([]);
  });

  test('item actions only touch their own list', () => {
    const state = run([
      { type: 'createList', id: 'L', name: 'Groceries', by: alex },
      { type: 'createList', id: 'H', name: 'Hardware', by: alex },
      add('nails'),
    ]);
    expect(state.lists.map(list => list.items.length)).toEqual([1, 0]);
  });
});

describe('lists', () => {
  const three: GroceryAction[] = [
    { type: 'createList', id: 'a', name: 'Costco', by: alex },
    { type: 'createList', id: 'b', name: '  hardware   store ', by: alex },
    { type: 'createList', id: 'c', name: 'Bakery', by: alex },
  ];
  const names = (state: GroceryState) => state.lists.map(list => list.name);

  test('creates lists with tidied names, once each', () => {
    const state = run([
      ...three,
      { type: 'createList', id: 'a', name: 'Again', by: sam },
      { type: 'createList', id: 'd', name: '   ', by: alex },
    ]);
    expect(names(state)).toEqual(['Costco', 'hardware store', 'Bakery']);
  });

  test('the creator owns the list and is its first member', () => {
    const [list] = run([three[0]]).lists;
    expect(list).toMatchObject({ ownerId: 'p1', members: [alex], invites: [] });
  });

  test('renames a list but not to a blank name', () => {
    const state = run([
      ...three,
      { type: 'renameList', listId: 'a', name: 'Warehouse' },
      { type: 'renameList', listId: 'b', name: ' ' },
    ]);
    expect(names(state)).toEqual(['Warehouse', 'hardware store', 'Bakery']);
  });

  test('a deleted list keeps its items and history but takes no changes', () => {
    const state = run([
      { type: 'createList', id: 'L', name: 'Groceries', by: alex },
      add('milk', 'eggs'),
      checkOff('milk', 't1'),
      finish('t1'),
      { type: 'deleteList', listId: 'L', by: alex },
      add('bread'),
      { type: 'renameList', listId: 'L', name: 'Renamed' },
    ]);
    const [list] = state.lists;
    expect(list.deleted).toEqual({ by: alex, at: 5000 });
    expect(list.name).toBe('Groceries');
    expect(list.items.map(i => i.name)).toEqual(['eggs']);
    expect(list.history).toHaveLength(1);
  });

  test('each person keeps their own order of lists', () => {
    const state = run([
      ...three,
      { type: 'reorderLists', listIds: ['c', 'missing', 'a', 'c'], by: alex },
      { type: 'reorderLists', listIds: ['b', 'a'], by: sam },
    ]);
    expect(state.orders).toEqual({ p1: ['c', 'a'], p2: ['b', 'a'] });
    // The shared lists themselves stay in creation order.
    expect(state.lists.map(list => list.id)).toEqual(['a', 'b', 'c']);
    const same = applyAction(
      state,
      { type: 'reorderLists', listIds: ['c', 'a'], by: alex },
      0,
    );
    expect(same).toBe(state);
  });
});

describe('sharing', () => {
  const invite = {
    id: 'i1',
    hint: 's•••@example.com',
    by: alex,
    at: 1,
    contactHash: 'h1',
  };
  const shared = (): GroceryState =>
    run([
      { type: 'createList', id: 'L', name: 'Groceries', by: alex },
      { type: 'addInvite', listId: 'L', invite },
    ]);

  test('an invite is added once per address', () => {
    const state = applyAction(
      shared(),
      { type: 'addInvite', listId: 'L', invite: { ...invite, id: 'i2' } },
      0,
    );
    expect(state.lists[0].invites).toEqual([invite]);
  });

  test('accepting an invite makes the person a member, once', () => {
    const accept: GroceryAction = {
      type: 'acceptInvite',
      listId: 'L',
      inviteId: 'i1',
      person: sam,
    };
    const state = run([accept, accept], shared());
    expect(state.lists[0].members).toEqual([alex, sam]);
    expect(state.lists[0].invites).toEqual([]);
  });

  test('a revoked invite cannot be accepted', () => {
    const state = run(
      [
        { type: 'revokeInvite', listId: 'L', inviteId: 'i1' },
        { type: 'acceptInvite', listId: 'L', inviteId: 'i1', person: sam },
      ],
      shared(),
    );
    expect(state.lists[0]).toMatchObject({ members: [alex], invites: [] });
  });

  test('removing a member', () => {
    const state = run(
      [
        { type: 'acceptInvite', listId: 'L', inviteId: 'i1', person: sam },
        { type: 'removeMember', listId: 'L', userId: 'p2' },
      ],
      shared(),
    );
    expect(state.lists[0].members).toEqual([alex]);
  });
});

test('renaming updates every list but leaves the history as it was', () => {
  const renamed = { ...sam, name: 'Samantha' };
  const state = run([
    { type: 'createList', id: 'L', name: 'Groceries', by: alex },
    { type: 'createList', id: 'H', name: 'Hardware', by: alex },
    add('milk', 'eggs'),
    checkOff('milk', 't1'),
    finish('t1'),
    {
      type: 'addItems',
      listId: 'H',
      by: sam,
      source: 'voice',
      items: [{ id: 'nails', name: 'nails' }],
    },
    checkOff('eggs', 't2'),
    { type: 'renamePerson', person: renamed },
  ]);
  const [groceries, hardware] = state.lists;
  expect(hardware.items[0].addedBy).toEqual(renamed);
  expect(groceries.members).toEqual([alex]);
  expect(groceries.items[0].checkedOff?.by).toEqual(renamed);
  expect(groceries.items[0].addedBy).toEqual(alex);
  expect(groceries.history[0].shopper).toEqual(sam);
  expect(groceries.history[0].items[0].checkedOffBy).toEqual(sam);

  // Renaming again to the same name changes nothing.
  expect(applyAction(state, { type: 'renamePerson', person: renamed }, 0)).toBe(
    state,
  );
});

describe('migration from earlier versions', () => {
  const unowned = { ownerId: null, members: [], invites: [] };

  test('the single list becomes an unowned list named Groceries', () => {
    const items = [
      { id: 'milk', name: 'milk', source: 'text', addedBy: alex, addedAt: 1 },
    ];
    expect(migrateState({ items, history: [] })).toEqual({
      lists: [
        { id: 'default', name: 'Groceries', items, history: [], ...unowned },
      ],
      orders: {},
    });
    expect(migrateState(null)).toEqual(EMPTY_STATE);
    const current = { lists: [], orders: {} };
    expect(migrateState(current)).toBe(current);
  });

  test('lists from before sign-in have no owner or members', () => {
    const old = { lists: [{ id: 'a', name: 'A', items: [], history: [] }] };
    expect(migrateState(old)).toEqual({
      lists: [{ id: 'a', name: 'A', items: [], history: [], ...unowned }],
      orders: {},
    });
  });

  test('old item actions are for the default list', () => {
    const old = { type: 'deleteItem', id: 'milk' } as unknown as GroceryAction;
    expect(migrateAction(old)).toEqual({
      type: 'deleteItem',
      id: 'milk',
      listId: 'default',
    });
    const current: GroceryAction = {
      type: 'createList',
      id: 'x',
      name: 'X',
      by: alex,
    };
    expect(migrateAction(current)).toBe(current);
  });
});

describe('quantities and notes', () => {
  const addWith = (
    items: { id: string; name: string; quantity?: string; note?: string }[],
  ): GroceryAction => ({
    type: 'addItems',
    listId: 'L',
    by: alex,
    source: 'text',
    items,
  });
  const edit = (fields: {
    name?: string;
    quantity?: string;
    note?: string;
  }): GroceryAction => ({
    type: 'renameItem',
    listId: 'L',
    id: 'a',
    name: 'apples',
    ...fields,
  });

  test('are kept when adding, tidied, and left out when blank', () => {
    const list = runOnList([
      addWith([
        { id: 'a', name: 'apples', quantity: ' 2  lb ', note: 'ripe ' },
        { id: 'b', name: 'bread', quantity: '  ', note: '' },
      ]),
    ]);
    expect(list.items[0]).toMatchObject({ quantity: '2 lb', note: 'ripe' });
    expect(list.items[1]).not.toHaveProperty('quantity');
    expect(list.items[1]).not.toHaveProperty('note');
  });

  test('are cut to length, and odd values from a phone are dropped', () => {
    const list = runOnList([
      addWith([
        {
          id: 'a',
          name: 'apples',
          quantity: '9'.repeat(50),
          note: 'x'.repeat(300),
        },
        { id: 'b', name: 'bread', quantity: 7 as unknown as string },
      ]),
    ]);
    expect(list.items[0].quantity).toHaveLength(30);
    expect(list.items[0].note).toHaveLength(200);
    expect(list.items[1]).not.toHaveProperty('quantity');
  });

  test('editing sets them, keeps what is not given, and clears with blank', () => {
    const start = [addWith([{ id: 'a', name: 'apples', quantity: '2' }])];
    let list = runOnList([...start, edit({ note: 'green' })]);
    expect(list.items[0]).toMatchObject({ quantity: '2', note: 'green' });

    list = runOnList([...start, edit({ name: 'red apples', quantity: '' })]);
    expect(list.items[0].name).toBe('red apples');
    expect(list.items[0]).not.toHaveProperty('quantity');

    // No change at all keeps the same object.
    const before = run([
      { type: 'createList', id: 'L', name: 'Groceries', by: alex },
      ...start,
    ]);
    expect(applyAction(before, edit({ quantity: '2' }), 1)).toBe(before);
  });

  test('go into the history with the trip', () => {
    const list = runOnList([
      addWith([{ id: 'a', name: 'apples', quantity: '2', note: 'ripe' }]),
      add('bread'),
      checkOff('a', 't'),
      checkOff('bread', 't'),
      finish('t'),
    ]);
    expect(list.history[0].items[0]).toMatchObject({
      name: 'apples',
      quantity: '2',
      note: 'ripe',
    });
    expect(list.history[0].items[1]).not.toHaveProperty('quantity');
  });
});

describe('moving items between lists', () => {
  const setup = (actions: GroceryAction[] = []) =>
    run([
      { type: 'createList', id: 'L', name: 'Groceries', by: alex },
      { type: 'createList', id: 'M', name: 'Hardware', by: alex },
      add('milk', 'nails', 'glue'),
      ...actions,
    ]);
  const move = (itemIds: string[], toListId = 'M'): GroceryAction => ({
    type: 'moveItems',
    listId: 'L',
    toListId,
    itemIds,
  });
  const names = (state: GroceryState, id: string) =>
    state.lists.find(l => l.id === id)!.items.map(i => i.name);

  test('keeps who added them and when', () => {
    const state = setup([move(['nails', 'glue'])]);
    expect(names(state, 'L')).toEqual(['milk']);
    expect(names(state, 'M')).toEqual(['nails', 'glue']);
    expect(state.lists[1].items[0]).toMatchObject({
      addedBy: alex,
      addedAt: 3000,
    });
  });

  test('a name already waiting there just leaves this list', () => {
    const state = setup([
      {
        type: 'addItems',
        listId: 'M',
        by: sam,
        source: 'text',
        items: [{ id: 'n2', name: 'Nails' }],
      },
      move(['nails']),
    ]);
    expect(names(state, 'L')).toEqual(['milk', 'glue']);
    expect(names(state, 'M')).toEqual(['Nails']);
  });

  test('items in a cart stay; nothing happens without a real target', () => {
    const start = setup([checkOff('nails', 't')]);
    const after = applyAction(start, move(['nails']), 1);
    expect(after).toBe(start);
    expect(applyAction(start, move(['milk'], 'L'), 1)).toBe(start);
    expect(applyAction(start, move(['milk'], 'nope'), 1)).toBe(start);
    const deleted = applyAction(
      start,
      { type: 'deleteList', listId: 'M', by: alex },
      1,
    );
    expect(applyAction(deleted, move(['milk']), 1)).toBe(deleted);
  });
});

describe('item sections', () => {
  const put = (id: string, section: string): GroceryAction => ({
    type: 'setItemSection',
    listId: 'L',
    id,
    section,
  });

  test('can be set to a known section, cleared, and go into the history', () => {
    let list = runOnList([add('milk', 'nails'), put('milk', 'Drinks')]);
    expect(list.items[0].section).toBe('Drinks');
    expect(list.items[1]).not.toHaveProperty('section');

    list = runOnList([add('milk'), put('milk', 'Drinks'), put('milk', '')]);
    expect(list.items[0]).not.toHaveProperty('section');

    list = runOnList([
      add('milk'),
      put('milk', 'Drinks'),
      checkOff('milk', 't'),
      finish('t'),
    ]);
    expect(list.history[0].items[0].section).toBe('Drinks');
  });

  test('an unknown section, or no change, leaves the list as it was', () => {
    const start = run([
      { type: 'createList', id: 'L', name: 'Groceries', by: alex },
      add('milk'),
      put('milk', 'Drinks'),
    ]);
    expect(applyAction(start, put('milk', 'Spaceships'), 1)).toBe(start);
    expect(applyAction(start, put('milk', 'Drinks'), 1)).toBe(start);
  });
});

describe('list types', () => {
  test('a list keeps its type; unknown types are not stored', () => {
    const state = run([
      { type: 'createList', id: 'A', name: 'Shed', by: alex, kind: 'hardware' },
      { type: 'createList', id: 'B', name: 'Food', by: alex },
      { type: 'createList', id: 'C', name: 'Odd', by: alex, kind: 'rockets' },
    ]);
    expect(state.lists[0].kind).toBe('hardware');
    expect(state.lists[1]).not.toHaveProperty('kind');
    expect(state.lists[2]).not.toHaveProperty('kind');
    expect(state.lists.map(kindOf)).toEqual(['hardware', 'grocery', 'grocery']);
  });

  test('can be changed, but only to a known type', () => {
    const start = run([
      { type: 'createList', id: 'A', name: 'Shed', by: alex },
    ]);
    const changed = applyAction(
      start,
      { type: 'setListKind', listId: 'A', kind: 'gifts' },
      1,
    );
    expect(changed.lists[0].kind).toBe('gifts');
    expect(
      applyAction(
        changed,
        { type: 'setListKind', listId: 'A', kind: 'gifts' },
        1,
      ),
    ).toBe(changed);
    expect(
      applyAction(start, { type: 'setListKind', listId: 'A', kind: 'x' }, 1),
    ).toBe(start);
  });

  test('a type from a newer version reads as other', () => {
    expect(kindOf({ kind: 'boats' })).toBe('other');
    expect(kindOf({})).toBe('grocery');
  });
});

test('grouping can be turned off for a list, and back on', () => {
  const start = run([{ type: 'createList', id: 'A', name: 'Food', by: alex }]);
  const set = (grouped: boolean): GroceryAction => ({
    type: 'setListGrouping',
    listId: 'A',
    grouped,
  });
  const off = applyAction(start, set(false), 1);
  expect(off.lists[0].grouped).toBe(false);
  const on = applyAction(off, set(true), 1);
  expect(on.lists[0]).not.toHaveProperty('grouped');
  // No change, or a value that is not true or false, leaves it alone.
  expect(applyAction(start, set(true), 1)).toBe(start);
  expect(applyAction(off, set(false), 1)).toBe(off);
  expect(
    applyAction(
      start,
      {
        type: 'setListGrouping',
        listId: 'A',
        grouped: 'no' as unknown as boolean,
      },
      1,
    ),
  ).toBe(start);
});
