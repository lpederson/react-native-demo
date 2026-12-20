import { authorize } from '../../src/grocery/core/authorize';
import {
  applyAction,
  FORMER_MEMBER,
  SHOPPER_STALE_MS,
} from '../../src/grocery/core/reducer';
import { EMPTY_STATE } from '../../src/grocery/core/types';
import type {
  GroceryAction,
  GroceryList,
  GroceryState,
  InviteLink,
} from '../../src/grocery/core/types';
import { viewFor } from '../../src/grocery/core/view';
import {
  beforeIdAt,
  sinceLabel,
} from '../../src/grocery/components/GroceryListView';
import { qrRows } from '../../src/grocery/components/QrCode';
import { shoppingLabel } from '../../src/grocery/components/ListsOverview';
import { formatPrice, parsePrice } from '../../src/grocery/labels';
import { joinCodeFrom } from '../../src/grocery/pendingJoin';
import { searchLists } from '../../src/grocery/search';
import { TEMPLATES, templateFromList } from '../../src/grocery/templates';
import { activeShoppers, totalOf } from '../../src/grocery/useListController';

const alex = { id: 'p1', name: 'Alex' };
const sam = { id: 'p2', name: 'Sam' };
const kim = { id: 'p3', name: 'Kim' };

function run(actions: GroceryAction[], start = EMPTY_STATE): GroceryState {
  return actions.reduce(
    (state, action, index) => applyAction(state, action, 1000 * (index + 1)),
    start,
  );
}

/** A list 'L' owned by Alex, with Sam on it too. */
const shared: GroceryAction[] = [
  { type: 'createList', id: 'L', name: 'Groceries', by: alex },
  { type: 'addMember', listId: 'L', person: sam },
];
const list = (actions: GroceryAction[]): GroceryList =>
  run([...shared, ...actions]).lists[0];

const add = (by = alex, ...names: string[]): GroceryAction => ({
  type: 'addItems',
  listId: 'L',
  by,
  source: 'text',
  items: names.map(name => ({ id: name, name })),
});

describe('who is shopping', () => {
  const start = (tripId: string, by = sam, startedAt = 900): GroceryAction => ({
    type: 'startTrip',
    listId: 'L',
    trip: { id: tripId, startedAt },
    by,
  });

  test('starting a trip shows it; finishing it takes it away', () => {
    let state = run([...shared, start('t1'), start('t2', alex)]);
    expect(state.lists[0].shoppers).toEqual([
      { tripId: 't1', person: sam, startedAt: 900 },
      { tripId: 't2', person: alex, startedAt: 900 },
    ]);
    state = run(
      [
        {
          type: 'finishTrip',
          listId: 'L',
          trip: { id: 't1', startedAt: 900 },
          by: sam,
        },
      ],
      state,
    );
    expect(state.lists[0].shoppers?.map(s => s.tripId)).toEqual(['t2']);
  });

  test('a new trip replaces the same person’s old one, and resends are ignored', () => {
    const shoppers = list([start('t1'), start('t2'), start('t2')]).shoppers;
    expect(shoppers?.map(s => s.tripId)).toEqual(['t2']);
  });

  test('phones ignore entries left from long ago, and their own', () => {
    const now = 10 * SHOPPER_STALE_MS;
    const entries = [
      { tripId: 'old', person: sam, startedAt: now - SHOPPER_STALE_MS - 1 },
      { tripId: 'mine', person: alex, startedAt: now },
      { tripId: 'kim', person: kim, startedAt: now - 60_000 },
    ];
    expect(activeShoppers(entries, alex.id, now).map(s => s.tripId)).toEqual([
      'kim',
    ]);
    const l = { shoppers: entries } as GroceryList;
    expect(shoppingLabel(l, alex.id, now)).toBe('Kim is shopping');
    expect(
      shoppingLabel(
        {
          shoppers: [...entries, { ...entries[2], person: sam }],
        } as GroceryList,
        alex.id,
        now,
      ),
    ).toBe('Kim and Sam are shopping');
    expect(shoppingLabel({} as GroceryList, alex.id, now)).toBeNull();
  });

  test('says how long ago it started', () => {
    expect(sinceLabel(10_000)).toBe('started just now');
    expect(sinceLabel(5 * 60_000)).toBe('started 5 min ago');
    expect(sinceLabel(125 * 60_000)).toBe('started 2 h ago');
  });
});

describe('claiming items', () => {
  const claim = (by = sam): GroceryAction => ({
    type: 'claimItem',
    listId: 'L',
    id: 'wine',
    by,
  });
  const unclaim: GroceryAction = {
    type: 'unclaimItem',
    listId: 'L',
    id: 'wine',
  };

  test('one person at a time can say they will get an item', () => {
    let l = list([add(alex, 'wine'), claim(), claim(alex)]);
    expect(l.items[0].claimedBy).toEqual(sam);
    l = list([add(alex, 'wine'), claim(), unclaim, claim(alex)]);
    expect(l.items[0].claimedBy).toEqual(alex);
  });

  test('items already in a cart cannot be claimed', () => {
    const l = list([
      add(alex, 'wine'),
      { type: 'checkOff', listId: 'L', id: 'wine', tripId: 't', by: alex },
      claim(),
    ]);
    expect(l.items[0].claimedBy).toBeUndefined();
  });

  test('only whoever claimed it, or the owner, can free it up', () => {
    const state = run([...shared, add(alex, 'wine'), claim(sam)]);
    const withKim = run(
      [{ type: 'addMember', listId: 'L', person: kim }],
      state,
    );
    expect(authorize(withKim, sam, unclaim)).toEqual(unclaim);
    expect(authorize(withKim, alex, unclaim)).toEqual(unclaim);
    expect(authorize(withKim, kim, unclaim)).toBeNull();
    // The server says who claims, whatever the phone sent.
    expect(authorize(withKim, kim, claim(sam))).toEqual(claim(kim));
  });
});

describe('order within a list', () => {
  const move = (id: string, beforeId: string | null): GroceryAction => ({
    type: 'moveItemBefore',
    listId: 'L',
    id,
    beforeId,
  });
  const names = (l: GroceryList) => l.items.map(item => item.name);

  test('an item can go before another, or last', () => {
    const base = [add(alex, 'a', 'b', 'c', 'd')];
    expect(names(list([...base, move('d', 'b')]))).toEqual([
      'a',
      'd',
      'b',
      'c',
    ]);
    expect(names(list([...base, move('a', null)]))).toEqual([
      'b',
      'c',
      'd',
      'a',
    ]);
    expect(names(list([...base, move('a', 'c')]))).toEqual([
      'b',
      'a',
      'c',
      'd',
    ]);
  });

  test('unknown items, or no change, leave the list as it was', () => {
    const before = list([add(alex, 'a', 'b')]);
    for (const action of [
      move('x', 'a'),
      move('a', 'x'),
      move('a', 'b'),
      move('a', 'a'),
    ]) {
      expect(
        applyAction({ lists: [before], orders: {} }, action, 1).lists[0],
      ).toBe(before);
    }
  });

  test('a drop goes before the first row whose middle is below it', () => {
    const rows = [
      { id: 'b', y: 150, height: 50 },
      { id: 'a', y: 100, height: 50 },
    ];
    expect(beforeIdAt(rows, 110)).toBe('a');
    expect(beforeIdAt(rows, 130)).toBe('b');
    expect(beforeIdAt(rows, 190)).toBeNull();
    expect(beforeIdAt([], 10)).toBeNull();
  });
});

describe('staples', () => {
  const staple = (
    name: string,
    on = true,
    quantity?: string,
  ): GroceryAction => ({
    type: 'setStaple',
    listId: 'L',
    name,
    staple: on,
    ...(quantity && { quantity }),
  });

  test('are kept by name, once each, with a quantity', () => {
    const l = list([
      staple('Milk', true, '2'),
      staple(' milk '),
      staple('eggs'),
    ]);
    expect(l.staples).toEqual([{ name: 'milk' }, { name: 'eggs' }]);
    expect(list([staple('milk', true, '2')]).staples).toEqual([
      { name: 'milk', quantity: '2' },
    ]);
  });

  test('can be removed; blank names are ignored', () => {
    expect(list([staple('milk'), staple('MILK', false)]).staples).toEqual([]);
    expect(list([staple('   ')]).staples).toBeUndefined();
  });

  test('members may change them', () => {
    const state = run(shared);
    expect(authorize(state, sam, staple('milk'))).not.toBeNull();
    expect(authorize(state, kim, staple('milk'))).toBeNull();
  });
});

describe('prices', () => {
  const price = (value: unknown): GroceryAction =>
    ({
      type: 'renameItem',
      listId: 'L',
      id: 'wine',
      name: 'wine',
      price: value,
    } as GroceryAction);

  test('are rounded to cents, removed with null, and odd ones ignored', () => {
    expect(list([add(alex, 'wine'), price(12.345)]).items[0].price).toBe(12.35);
    expect(
      list([add(alex, 'wine'), price(4), price(null)]).items[0].price,
    ).toBeUndefined();
    for (const odd of [-1, 'free', Infinity, 5_000_000]) {
      expect(
        list([add(alex, 'wine'), price(4), price(odd)]).items[0].price,
      ).toBe(4);
    }
  });

  test('go into the history with the trip', () => {
    const l = list([
      add(alex, 'wine'),
      price(9.5),
      { type: 'checkOff', listId: 'L', id: 'wine', tripId: 't', by: sam },
      {
        type: 'finishTrip',
        listId: 'L',
        trip: { id: 't', startedAt: 1 },
        by: sam,
      },
    ]);
    expect(l.history[0].items[0].price).toBe(9.5);
  });

  test('add up, counting only items with a price', () => {
    const items = [{ price: 0.1 }, { price: 0.2 }, {}].map(
      (extra, i) => ({ id: `${i}`, name: 'x', ...extra } as never),
    );
    expect(totalOf(items)).toEqual({ sum: 0.3, count: 2 });
    expect(totalOf([])).toEqual({ sum: 0, count: 0 });
  });

  test('are read from what people type', () => {
    expect(parsePrice('')).toBeNull();
    expect(parsePrice('  ')).toBeNull();
    expect(parsePrice('4.5')).toBe(4.5);
    expect(parsePrice('$4.50')).toBe(4.5);
    expect(parsePrice('4,50')).toBe(4.5);
    expect(parsePrice('1,299.99')).toBe(1299.99);
    expect(parsePrice('€ 3')).toBe(3);
    expect(parsePrice('free')).toBeUndefined();
    expect(parsePrice('1.2.3')).toBeUndefined();
    expect(parsePrice('.')).toBeUndefined();
    expect(parsePrice('9999999')).toBeUndefined();
    expect(formatPrice(4.5)).toMatch(/^4[.,]50$/);
  });
});

describe('invite links', () => {
  const link: InviteLink = {
    id: 'k1',
    by: alex,
    at: 1,
    expiresAt: 99,
    codeHash: 'secret',
  };

  test('one at a time; the code’s hash never reaches phones', () => {
    const state = run([
      ...shared,
      { type: 'addInviteLink', listId: 'L', link },
      { type: 'addInviteLink', listId: 'L', link: { ...link, id: 'k2' } },
    ]);
    expect(state.lists[0].inviteLinks?.map(l => l.id)).toEqual(['k2']);
    expect(viewFor(state, sam.id).lists[0].inviteLinks).toEqual([
      { id: 'k2', by: alex, at: 1, expiresAt: 99 },
    ]);
  });

  test('members can turn it off; only the server adds links and members', () => {
    const state = run([
      ...shared,
      { type: 'addInviteLink', listId: 'L', link },
    ]);
    const revoke: GroceryAction = {
      type: 'revokeInviteLink',
      listId: 'L',
      linkId: 'k1',
    };
    expect(authorize(state, sam, revoke)).toEqual(revoke);
    expect(authorize(state, kim, revoke)).toBeNull();
    expect(run([revoke], state).lists[0].inviteLinks).toEqual([]);
    for (const action of [
      { type: 'addInviteLink', listId: 'L', link },
      { type: 'addMember', listId: 'L', person: kim },
      { type: 'forgetPerson', personId: sam.id },
    ] as GroceryAction[]) {
      expect(authorize(state, alex, action)).toBeNull();
    }
  });

  test('joining adds someone once', () => {
    const l = list([
      { type: 'addMember', listId: 'L', person: kim },
      { type: 'addMember', listId: 'L', person: kim },
    ]);
    expect(l.members).toEqual([alex, sam, kim]);
  });

  test('the app reads the code from either kind of link', () => {
    const code = 'AbCdEfGhIjKlMnOpQrSt_-';
    expect(joinCodeFrom(`shoplist://join/${code}`)).toBe(code);
    expect(joinCodeFrom(`https://lists.example.dev/join/${code}`)).toBe(code);
    expect(joinCodeFrom('shoplist://join/short')).toBeNull();
    expect(joinCodeFrom(`http://lists.example.dev/join/${code}`)).toBeNull();
    expect(joinCodeFrom('https://example.dev/other')).toBeNull();
    expect(joinCodeFrom(null)).toBeNull();
  });

  test('a QR code is drawn as square rows of runs', () => {
    const rows = qrRows(
      'https://lists.example.dev/join/AbCdEfGhIjKlMnOpQrSt_-',
    );
    const size = rows.length;
    expect(size).toBeGreaterThanOrEqual(21);
    for (const runs of rows) {
      expect(runs.reduce((sum, [, length]) => sum + length, 0)).toBe(size);
    }
    // Finder pattern: the top-left corner starts with 7 dark modules.
    expect(rows[0][0]).toEqual([true, 7]);
  });
});

describe('deleting an account', () => {
  test('removes the person everywhere, keeping what they did as a former member', () => {
    const state = run([
      ...shared,
      add(sam, 'wine'),
      { type: 'claimItem', listId: 'L', id: 'wine', by: sam },
      { type: 'checkOff', listId: 'L', id: 'wine', tripId: 't', by: sam },
      {
        type: 'finishTrip',
        listId: 'L',
        trip: { id: 't', startedAt: 1 },
        by: sam,
      },
      add(sam, 'beer'),
      { type: 'claimItem', listId: 'L', id: 'beer', by: sam },
      {
        type: 'startTrip',
        listId: 'L',
        trip: { id: 't2', startedAt: 1 },
        by: sam,
      },
      { type: 'forgetPerson', personId: sam.id },
    ]);
    const l = state.lists[0];
    const former = { id: sam.id, name: FORMER_MEMBER };
    expect(l.members).toEqual([alex]);
    expect(l.ownerId).toBe(alex.id);
    expect(l.items[0]).toMatchObject({ name: 'beer', addedBy: former });
    expect(l.items[0].claimedBy).toBeUndefined();
    expect(l.shoppers).toEqual([]);
    expect(l.history[0].shopper).toEqual(former);
    expect(l.history[0].items[0].checkedOffBy).toEqual(former);
    expect(JSON.stringify(state)).not.toContain('"Sam"');
  });

  test('their lists go to the next member, or are deleted if nobody is left', () => {
    const state = run([
      ...shared,
      { type: 'createList', id: 'M', name: 'Mine', by: alex },
      { type: 'reorderLists', listIds: ['M', 'L'], by: alex },
      { type: 'forgetPerson', personId: alex.id },
    ]);
    const [l, m] = state.lists;
    expect(l.ownerId).toBe(sam.id);
    expect(l.deleted).toBeUndefined();
    expect(m.deleted).toBeDefined();
    expect(state.orders[alex.id]).toBeUndefined();
  });

  test('lists without them are left alone', () => {
    const before = run([
      { type: 'createList', id: 'K', name: 'Kim’s', by: kim },
    ]);
    const after = run([{ type: 'forgetPerson', personId: sam.id }], before);
    expect(after.lists[0]).toBe(before.lists[0]);
  });
});

describe('templates and search', () => {
  test('every template has items and a known type', () => {
    for (const template of TEMPLATES) {
      expect(template.items.length).toBeGreaterThan(0);
      expect(template.items.every(item => item.name.trim() === item.name)).toBe(
        true,
      );
    }
  });

  test('a copy of a list takes what it is waiting for, and its staples', () => {
    const l = list([
      add(alex, 'milk', 'wine'),
      { type: 'checkOff', listId: 'L', id: 'wine', tripId: 't', by: alex },
      { type: 'setStaple', listId: 'L', name: 'bread', staple: true },
    ]);
    expect(templateFromList(l)).toMatchObject({
      name: 'Groceries (copy)',
      kind: 'grocery',
      items: [{ name: 'milk' }],
      staples: [{ name: 'bread' }],
    });
  });

  test('finds waiting items first, then when other things were last bought', () => {
    const state = run([
      ...shared,
      add(alex, 'oat milk', 'bread'),
      { type: 'createList', id: 'C', name: 'Costco', by: alex },
      {
        type: 'addItems',
        listId: 'C',
        by: alex,
        source: 'text',
        items: [{ id: 'm', name: 'Milk', note: 'crème' }],
      },
      { type: 'checkOff', listId: 'C', id: 'm', tripId: 't', by: alex },
      {
        type: 'finishTrip',
        listId: 'C',
        trip: { id: 't', startedAt: 1 },
        by: alex,
      },
    ]);
    const results = searchLists(state.lists, 'MILK');
    expect(results.map(r => [r.name, r.listName, r.status.waiting])).toEqual([
      ['oat milk', 'Groceries', true],
      ['Milk', 'Costco', false],
    ]);
    // Notes count, and accents do not matter.
    expect(searchLists(state.lists, 'creme').map(r => r.name)).toEqual([
      'Milk',
    ]);
    expect(searchLists(state.lists, '  ')).toEqual([]);
  });
});
