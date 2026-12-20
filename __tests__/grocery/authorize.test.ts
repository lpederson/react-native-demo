import { authorize } from '../../src/grocery/core/authorize';
import { applyAction } from '../../src/grocery/core/reducer';
import { EMPTY_STATE } from '../../src/grocery/core/types';
import type { GroceryAction, GroceryState } from '../../src/grocery/core/types';
import { inUserOrder, viewFor } from '../../src/grocery/core/view';

const owner = { id: 'owner', name: 'Olivia' };
const member = { id: 'member', name: 'Max' };
const stranger = { id: 'stranger', name: 'Sid' };

/** A list owned by Olivia and shared with Max, plus one only Sid is on. */
function setup(): GroceryState {
  const actions: GroceryAction[] = [
    { type: 'createList', id: 'L', name: 'Groceries', by: owner },
    {
      type: 'addInvite',
      listId: 'L',
      invite: { id: 'i1', hint: 'm•••', by: owner, at: 1, contactHash: 'h' },
    },
    { type: 'acceptInvite', listId: 'L', inviteId: 'i1', person: member },
    {
      type: 'addInvite',
      listId: 'L',
      invite: { id: 'i2', hint: 'x•••', by: owner, at: 1, contactHash: 'h2' },
    },
    { type: 'createList', id: 'S', name: 'Secret', by: stranger },
  ];
  return actions.reduce((state, a) => applyAction(state, a, 1), EMPTY_STATE);
}

const add = (by = owner): GroceryAction => ({
  type: 'addItems',
  listId: 'L',
  by,
  source: 'text',
  items: [{ id: 'milk', name: 'milk' }],
});

describe('authorize', () => {
  const state = setup();

  test('members can change items; everyone else is refused', () => {
    expect(authorize(state, member, add(member))).not.toBeNull();
    expect(authorize(state, stranger, add(stranger))).toBeNull();
    expect(
      authorize(state, stranger, { type: 'deleteItem', listId: 'L', id: 'x' }),
    ).toBeNull();
    expect(
      authorize(state, member, { type: 'renameList', listId: 'S', name: 'x' }),
    ).toBeNull();
  });

  test('members can rename items; others cannot', () => {
    const rename: GroceryAction = {
      type: 'renameItem',
      listId: 'L',
      id: 'milk',
      name: 'oat milk',
    };
    expect(authorize(state, member, rename)).toEqual(rename);
    expect(authorize(state, stranger, rename)).toBeNull();
  });

  test('nobody can act as someone else', () => {
    expect(authorize(state, member, add(owner))).toMatchObject({ by: member });
    expect(
      authorize(state, member, {
        type: 'createList',
        id: 'new',
        name: 'Mine',
        by: owner,
      }),
    ).toMatchObject({ by: member });
  });

  test('only a new list id can be created', () => {
    expect(
      authorize(state, member, {
        type: 'createList',
        id: 'S',
        name: 'Take over',
        by: member,
      }),
    ).toBeNull();
  });

  test('only the owner can delete a list or remove someone', () => {
    const remove: GroceryAction = {
      type: 'removeMember',
      listId: 'L',
      userId: 'member',
    };
    const del: GroceryAction = { type: 'deleteList', listId: 'L', by: owner };
    expect(authorize(state, member, del)).toBeNull();
    expect(authorize(state, owner, del)).toMatchObject({ by: owner });
    expect(authorize(state, owner, remove)).toEqual(remove);
    expect(authorize(state, member, { ...remove, userId: 'owner' })).toBeNull();
  });

  test('a member can leave, but the owner cannot', () => {
    expect(
      authorize(state, member, {
        type: 'removeMember',
        listId: 'L',
        userId: 'member',
      }),
    ).not.toBeNull();
    expect(
      authorize(state, owner, {
        type: 'removeMember',
        listId: 'L',
        userId: 'owner',
      }),
    ).toBeNull();
  });

  test('server-only actions are refused from phones', () => {
    expect(
      authorize(state, member, {
        type: 'acceptInvite',
        listId: 'S',
        inviteId: 'i',
        person: member,
      }),
    ).toBeNull();
    expect(
      authorize(state, member, { type: 'renamePerson', person: owner }),
    ).toBeNull();
  });

  test('a reorder only keeps the user’s own lists', () => {
    expect(
      authorize(state, member, {
        type: 'reorderLists',
        listIds: ['S', 'L'],
        by: owner,
      }),
    ).toEqual({ type: 'reorderLists', listIds: ['L'], by: member });
  });

  test('only the owner or the shopper can delete from the history', () => {
    const shopped = [
      add(member),
      {
        type: 'checkOff',
        listId: 'L',
        id: 'milk',
        tripId: 't1',
        by: member,
      },
      {
        type: 'finishTrip',
        listId: 'L',
        trip: { id: 't1', startedAt: 1 },
        by: member,
      },
    ] as GroceryAction[];
    const withTrip = shopped.reduce((s, a) => applyAction(s, a, 2), state);
    const third = { id: 'third', name: 'Tia' };
    const withThird = applyAction(
      withTrip,
      {
        type: 'acceptInvite',
        listId: 'L',
        inviteId: 'i2',
        person: third,
      },
      3,
    );
    const del: GroceryAction = {
      type: 'deleteTrip',
      listId: 'L',
      tripId: 't1',
      by: owner,
    };
    expect(authorize(withThird, member, del)).toMatchObject({ by: member });
    expect(authorize(withThird, owner, del)).toMatchObject({ by: owner });
    expect(authorize(withThird, third, del)).toBeNull();
    expect(authorize(withThird, stranger, del)).toBeNull();
    expect(
      authorize(withThird, owner, { ...del, tripId: 'missing' }),
    ).toBeNull();
  });

  test('a deleted list takes no more changes', () => {
    const deleted = applyAction(
      state,
      { type: 'deleteList', listId: 'L', by: owner },
      2,
    );
    expect(authorize(deleted, owner, add())).toBeNull();
  });
});

describe('viewFor', () => {
  test('each user sees only their lists, without address hashes', () => {
    const state = applyAction(
      setup(),
      { type: 'reorderLists', listIds: ['L'], by: owner },
      2,
    );
    const view = viewFor(state, 'member');
    expect(view.lists.map(list => list.id)).toEqual(['L']);
    expect(view.lists[0].invites).toEqual([
      { id: 'i2', hint: 'x•••', by: owner, at: 1 },
    ]);
    expect(view.orders).toEqual({});
    expect(viewFor(state, 'owner').orders).toEqual({ owner: ['L'] });
    expect(viewFor(state, 'nobody').lists).toEqual([]);
  });

  test('deleted lists are hidden', () => {
    const state = applyAction(
      setup(),
      { type: 'deleteList', listId: 'L', by: owner },
      2,
    );
    expect(viewFor(state, 'owner').lists).toEqual([]);
  });
});

test('inUserOrder puts unplaced lists last, in their original order', () => {
  const lists = ['a', 'b', 'c', 'd'].map(id => ({ id })) as never[];
  const ids = (order?: string[]) =>
    inUserOrder(lists, order).map((list: { id: string }) => list.id);
  expect(ids(['c', 'a'])).toEqual(['c', 'a', 'b', 'd']);
  expect(ids(undefined)).toEqual(['a', 'b', 'c', 'd']);
});

describe('moving items', () => {
  const state = [
    { type: 'createList', id: 'M', name: 'Mine too', by: member },
  ].reduce(
    (current, action) => applyAction(current, action as GroceryAction, 1),
    setup(),
  );
  const move = (toListId: string): GroceryAction => ({
    type: 'moveItems',
    listId: 'L',
    toListId,
    itemIds: ['milk'],
  });

  test('needs both lists to be the user’s', () => {
    expect(authorize(state, member, move('M'))).toEqual(move('M'));
    // Olivia is not on Max's list; nobody else is on Secret.
    expect(authorize(state, owner, move('M'))).toBeNull();
    expect(authorize(state, member, move('S'))).toBeNull();
    expect(authorize(state, member, move('missing'))).toBeNull();
    expect(authorize(state, stranger, move('S'))).toBeNull();
  });
});

test('members can put items in a section; others cannot', () => {
  const state = setup();
  const put: GroceryAction = {
    type: 'setItemSection',
    listId: 'L',
    id: 'milk',
    section: 'Drinks',
  };
  expect(authorize(state, member, put)).toEqual(put);
  expect(authorize(state, stranger, put)).toBeNull();
});

test('members can change a list’s type; others cannot', () => {
  const state = setup();
  const change: GroceryAction = {
    type: 'setListKind',
    listId: 'L',
    kind: 'hardware',
  };
  expect(authorize(state, member, change)).toEqual(change);
  expect(authorize(state, stranger, change)).toBeNull();
});

test('members can turn a list’s grouping off; others cannot', () => {
  const state = setup();
  const change: GroceryAction = {
    type: 'setListGrouping',
    listId: 'L',
    grouped: false,
  };
  expect(authorize(state, member, change)).toEqual(change);
  expect(authorize(state, stranger, change)).toBeNull();
});
