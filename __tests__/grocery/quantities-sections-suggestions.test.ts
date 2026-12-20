import type { GroceryList, HistoryRecord } from '../../src/grocery/core/types';
import {
  itemLabel,
  parseItemField,
  parseItems,
  transcriptToDraft,
} from '../../src/grocery/parseInput';
import {
  groupBySection,
  learnedSections,
  sectionFor,
  sectionOf,
  sectionOrder,
  SECTIONS,
} from '../../src/grocery/core/sections';
import {
  purchaseCounts,
  suggestItems,
  wordBeingTyped,
} from '../../src/grocery/suggestions';

describe('quantities in what is typed', () => {
  test('a number goes with the word after it', () => {
    expect(parseItems('2 milk eggs, bread')).toEqual([
      { name: 'milk', quantity: '2' },
      { name: 'eggs' },
      { name: 'bread' },
    ]);
  });

  test('units, "of", glued units and 2x', () => {
    expect(
      parseItems('2lb apples 3 cans of beans 2x milk 1.5 kg rice'),
    ).toEqual([
      { name: 'apples', quantity: '2 lb' },
      { name: 'beans', quantity: '3 cans' },
      { name: 'milk', quantity: '2' },
      { name: 'rice', quantity: '1.5 kg' },
    ]);
  });

  test('x2, or a number at the end, goes with the item before it', () => {
    expect(parseItems('milk x2 eggs 12')).toEqual([
      { name: 'milk', quantity: '2' },
      { name: 'eggs', quantity: '12' },
    ]);
    // Only if it has none yet; a lone number is not an item.
    expect(parseItems('2 milk 3')).toEqual([{ name: 'milk', quantity: '2' }]);
    expect(parseItems('2')).toEqual([]);
  });
});

describe('quantities in what is said', () => {
  test('number words, units and "a"', () => {
    expect(
      parseItems(
        'two bags of rice, a dozen eggs, ice cream x2, an avocado, 3 limes',
        'voice',
      ),
    ).toEqual([
      { name: 'rice', quantity: '2 bags' },
      { name: 'eggs', quantity: '1 dozen' },
      { name: 'ice cream', quantity: '2' },
      { name: 'an avocado' },
      { name: 'limes', quantity: '3' },
    ]);
  });

  test('the draft shows them, and reads back the same', () => {
    const draft = transcriptToDraft('add two milk and 3 cans of beans');
    expect(draft).toBe('2 milk, 3 cans beans');
    expect(parseItems(draft, 'voice')).toEqual([
      { name: 'milk', quantity: '2' },
      { name: 'beans', quantity: '3 cans' },
    ]);
  });
});

test('the name field is one item; labels put the quantity first', () => {
  expect(parseItemField(' 2 lb  ground beef ')).toEqual({
    name: 'ground beef',
    quantity: '2 lb',
  });
  expect(parseItemField('7up')).toEqual({ name: '7up' });
  expect(parseItemField('12')).toEqual({ name: '12' });
  expect(itemLabel({ name: 'apples', quantity: '2 lb' })).toBe('2 lb apples');
  expect(itemLabel({ name: 'milk' })).toBe('milk');
});

describe('store sections', () => {
  test('guessed from the name', () => {
    expect(sectionOf('Bananas')).toBe('Produce');
    expect(sectionOf('chocolate milk')).toBe('Dairy & eggs');
    expect(sectionOf('ice cream')).toBe('Frozen');
    expect(sectionOf('frozen peas')).toBe('Frozen');
    expect(sectionOf('peanut butter')).toBe('Pantry');
    expect(sectionOf('cookies')).toBe('Snacks');
    expect(sectionOf('berries')).toBe('Produce');
    expect(sectionOf('tomatoes')).toBe('Produce');
    expect(sectionOf('paper towels')).toBe('Household');
    expect(sectionOf('widgets')).toBe('Other');
  });

  const trip = (id: string, names: string[]): HistoryRecord => ({
    id,
    shopper: { id: 'a', name: 'A' },
    startedAt: 0,
    finishedAt: 100,
    items: names.map((name, i) => ({
      id: `${id}-${name}`,
      name,
      addedBy: { id: 'a', name: 'A' },
      addedAt: 0,
      checkedOffBy: { id: 'a', name: 'A' },
      checkedOffAt: i,
    })),
  });

  test('ordered as past trips went through the store', () => {
    // Without history: the usual order, Other last.
    expect(sectionOrder([])).toEqual([...SECTIONS]);
    // This store has dairy first and produce last.
    const order = sectionOrder([
      trip('1', ['milk', 'bread', 'apples']),
      trip('2', ['cheese', 'apples']),
      {
        ...trip('3', ['apples', 'milk']),
        deleted: { by: { id: 'a', name: '' }, at: 1 },
      },
      trip('4', ['widgets']),
    ]);
    expect(order.indexOf('Dairy & eggs')).toBeLessThan(order.indexOf('Bakery'));
    expect(order.indexOf('Bakery')).toBeLessThan(order.indexOf('Produce'));
    expect(order[order.length - 1]).toBe('Other');
  });

  test('items are grouped in that order, empty sections left out', () => {
    const item = (name: string) => ({
      id: name,
      name,
      source: 'text' as const,
      addedBy: { id: 'a', name: 'A' },
      addedAt: 0,
    });
    const groups = groupBySection(
      [item('milk'), item('apples'), item('widgets'), item('cheese')],
      [...SECTIONS],
    );
    expect(groups.map(g => [g.section, g.items.map(i => i.name)])).toEqual([
      ['Produce', ['apples']],
      ['Dairy & eggs', ['milk', 'cheese']],
      ['Other', ['widgets']],
    ]);
  });
});

describe('suggestions', () => {
  const bought = (name: string, at: number, extra = {}) => ({
    id: `${name}${at}`,
    name,
    addedBy: { id: 'a', name: 'A' },
    addedAt: 0,
    checkedOffBy: { id: 'a', name: 'A' },
    checkedOffAt: at,
    ...extra,
  });
  const list: GroceryList = {
    id: 'L',
    name: 'Groceries',
    ownerId: 'a',
    members: [],
    invites: [],
    items: [
      {
        id: 'w',
        name: 'Bread',
        source: 'text',
        addedBy: { id: 'a', name: 'A' },
        addedAt: 0,
      },
    ],
    history: [
      {
        id: 't1',
        shopper: { id: 'a', name: 'A' },
        startedAt: 0,
        finishedAt: 0,
        items: [
          bought('milk', 1),
          bought('Milk', 5),
          bought('ice cream', 2),
          bought('bread', 3),
          bought('mints', 4),
          bought('secret', 6, {
            deleted: { by: { id: 'a', name: '' }, at: 7 },
          }),
        ],
      },
      {
        id: 't0',
        shopper: { id: 'a', name: 'A' },
        startedAt: 0,
        finishedAt: 0,
        items: [bought('caviar', 9)],
        deleted: { by: { id: 'a', name: '' }, at: 9 },
      },
    ],
  };
  const counts = purchaseCounts([list]);

  test('buy again: most often first, not on the list, nothing deleted', () => {
    // Milk twice (named as last bought); bread is already waiting.
    expect(suggestItems(counts, list, '')).toEqual([
      'Milk',
      'mints',
      'ice cream',
    ]);
    expect(suggestItems(counts, list, '', 1)).toEqual(['Milk']);
  });

  test('while typing: any word starting with it, but not the word itself', () => {
    expect(suggestItems(counts, list, 'mi')).toEqual(['Milk', 'mints']);
    expect(suggestItems(counts, list, 'cr')).toEqual(['ice cream']);
    expect(suggestItems(counts, list, 'milk')).toEqual([]);
    expect(suggestItems(counts, null, 'br')).toEqual(['bread']);
  });

  test('the word being typed', () => {
    expect(wordBeingTyped('milk eg')).toBe('eg');
    expect(wordBeingTyped('milk, ')).toBe('');
    expect(wordBeingTyped('')).toBe('');
  });
});

describe('sections people chose', () => {
  const person = { id: 'a', name: 'A' };
  const item = (name: string, section?: string) => ({
    id: name,
    name,
    source: 'text' as const,
    addedBy: person,
    addedAt: 0,
    ...(section && { section }),
  });
  const done = (name: string, section?: string) => ({
    id: `h-${name}`,
    name,
    addedBy: person,
    addedAt: 0,
    checkedOffBy: person,
    checkedOffAt: 0,
    ...(section && { section }),
  });

  test('win over the guess, and are remembered for the name', () => {
    const learned = learnedSections({
      items: [item('Milk', 'Drinks'), item('bread')],
      history: [
        // Newest first: the older trip's choice is replaced.
        {
          id: 't2',
          shopper: person,
          startedAt: 0,
          finishedAt: 0,
          items: [done('tea', 'Pantry')],
        },
        {
          id: 't1',
          shopper: person,
          startedAt: 0,
          finishedAt: 0,
          items: [done('tea', 'Snacks'), done('gum', 'Nonsense')],
        },
        {
          id: 't0',
          shopper: person,
          startedAt: 0,
          finishedAt: 0,
          items: [done('jam', 'Deli')],
          deleted: { by: person, at: 1 },
        },
      ],
    });
    expect(sectionFor(item('milk'), learned)).toBe('Drinks');
    expect(sectionFor(item('tea'), learned)).toBe('Pantry');
    // An item's own section comes first; unknown values are ignored.
    expect(sectionFor(item('tea', 'Snacks'), learned)).toBe('Snacks');
    expect(sectionFor(item('gum', 'Nonsense'), learned)).toBe('Snacks');
    // Deleted trips teach nothing.
    expect(sectionFor(item('jam'), learned)).toBe('Pantry');
    expect(sectionFor(item('bread'))).toBe('Bakery');

    const groups = groupBySection([item('milk')], [...SECTIONS], learned);
    expect(groups[0].section).toBe('Drinks');
  });
});
