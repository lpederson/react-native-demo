import type {
  GroceryItem,
  GroceryList,
  HistoryRecord,
  ItemDetails,
} from './types';

/** Store sections, in the order a typical store is walked. */
export const SECTIONS = [
  'Produce',
  'Bakery',
  'Meat & seafood',
  'Deli',
  'Dairy & eggs',
  'Frozen',
  'Pantry',
  'Snacks',
  'Drinks',
  'Household',
  'Personal care',
  'Baby',
  'Pets',
  'Other',
] as const;

export type Section = (typeof SECTIONS)[number];

export function isSection(value: unknown): value is Section {
  return SECTIONS.includes(value as Section);
}

const KEYWORDS: Record<Exclude<Section, 'Other'>, string> = {
  Produce:
    'apple banana orange lemon lime grape berry strawberry blueberry ' +
    'raspberry blackberry cherry peach pear plum mango pineapple melon ' +
    'watermelon kiwi avocado tomato potato onion garlic ginger carrot ' +
    'celery cucumber lettuce spinach kale cabbage broccoli cauliflower ' +
    'pepper zucchini squash mushroom corn bean pea herb basil cilantro ' +
    'parsley mint scallion leek beet radish asparagus arugula salad fruit ' +
    'vegetable veggie produce sweet_potato green_bean',
  Bakery:
    'bread bagel bun roll baguette croissant muffin tortilla pita cake ' +
    'pie donut doughnut loaf brioche sourdough',
  'Meat & seafood':
    'chicken beef pork steak bacon sausage ham turkey lamb mince ' +
    'meatball fish salmon tuna_steak shrimp prawn cod tilapia crab ' +
    'lobster seafood meat ground_beef hot_dog',
  Deli: 'salami prosciutto pepperoni deli hummus olive',
  'Dairy & eggs':
    'milk cheese butter yogurt yoghurt cream egg sour_cream ' +
    'cottage_cheese cream_cheese margarine kefir',
  Frozen: 'frozen ice_cream popsicle frozen_pizza ice',
  Pantry:
    'rice pasta spaghetti noodle flour sugar salt oil vinegar sauce ' +
    'ketchup mustard mayo mayonnaise soup broth stock cereal oat oatmeal ' +
    'honey jam jelly peanut_butter spice cinnamon can tuna bean_can lentil ' +
    'quinoa syrup baking_soda baking_powder yeast vanilla',
  Snacks:
    'chip crisp cracker cookie candy chocolate popcorn pretzel nut almond ' +
    'cashew granola bar snack gum',
  Drinks:
    'water juice soda coke pop coffee tea beer wine lemonade kombucha ' +
    'seltzer sparkling_water drink',
  Household:
    'paper_towel toilet_paper tissue napkin detergent soap dish_soap ' +
    'sponge bleach trash_bag foil plastic_wrap battery bulb cleaner',
  'Personal care':
    'shampoo conditioner toothpaste toothbrush deodorant razor lotion ' +
    'sunscreen floss vitamin medicine',
  Baby: 'diaper wipe formula baby',
  Pets: 'dog_food cat_food litter pet treat',
};

/** Every keyword (phrases with spaces) and the section it belongs to. */
const KEYWORD_SECTION = new Map<string, Section>();
for (const [section, words] of Object.entries(KEYWORDS)) {
  for (const word of words.split(/\s+/)) {
    KEYWORD_SECTION.set(word.replace(/_/g, ' '), section as Section);
  }
}

/** "berries" -> "berry", "tomatoes" -> "tomato", "eggs" -> "egg". */
function singular(word: string): string {
  if (/ies$/.test(word)) {
    return word.slice(0, -3) + 'y';
  }
  if (/(oes|ches|shes|xes)$/.test(word)) {
    return word.slice(0, -2);
  }
  if (/[^s]s$/.test(word)) {
    return word.slice(0, -1);
  }
  return word;
}

/** Tries the phrase as written, then its last word made singular. */
function lookup(phrase: string): Section | undefined {
  return (
    KEYWORD_SECTION.get(phrase) ??
    KEYWORD_SECTION.get(singular(phrase)) ??
    // "cookies" -> "cookie", which singular() makes "cooky".
    KEYWORD_SECTION.get(phrase.replace(/s$/, ''))
  );
}

/**
 * The store section an item is probably in, from its name. Two-word
 * phrases are checked first ("ice cream", "peanut butter"), then single
 * words from the last, which usually names the thing ("chocolate milk").
 */
export function sectionOf(name: string): Section {
  const words = name
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  if (words.includes('frozen')) {
    return 'Frozen';
  }
  for (let i = words.length - 2; i >= 0; i--) {
    const section = lookup(`${words[i]} ${words[i + 1]}`);
    if (section) {
      return section;
    }
  }
  for (let i = words.length - 1; i >= 0; i--) {
    const section = lookup(words[i]);
    if (section) {
      return section;
    }
  }
  return 'Other';
}

const nameKey = (name: string) =>
  name.trim().replace(/\s+/g, ' ').toLowerCase();

/** Where people have put each item name on a list, the latest choice. */
export type LearnedSections = Map<string, Section>;

/**
 * The sections people chose for items on this list (by dragging them),
 * so an item added again goes where it went before. History first, oldest
 * to newest, then the items on the list now.
 */
export function learnedSections(
  list: Pick<GroceryList, 'items' | 'history'>,
): LearnedSections {
  const learned: LearnedSections = new Map();
  const note = (item: ItemDetails) => {
    if (isSection(item.section)) {
      learned.set(nameKey(item.name), item.section);
    }
  };
  for (const record of [...list.history].reverse()) {
    if (!record.deleted) {
      record.items.filter(item => !item.deleted).forEach(note);
    }
  }
  list.items.forEach(note);
  return learned;
}

/**
 * The section an item is in: the one someone put it in, else where this
 * name went before, else a guess from the name.
 */
export function sectionFor(
  item: ItemDetails,
  learned: LearnedSections = new Map(),
): Section {
  if (isSection(item.section)) {
    return item.section;
  }
  return learned.get(nameKey(item.name)) ?? sectionOf(item.name);
}

/**
 * The order to show sections in, learned from past trips on this list:
 * where in each trip a section's items went into the cart, on average.
 * Sections never seen keep their usual place. 'Other' is always last.
 */
export function sectionOrder(
  history: HistoryRecord[],
  learned: LearnedSections = new Map(),
): Section[] {
  const totals = new Map<Section, { sum: number; count: number }>();
  for (const record of history) {
    if (record.deleted) {
      continue;
    }
    const items = record.items
      .filter(item => !item.deleted)
      .sort((a, b) => a.checkedOffAt - b.checkedOffAt);
    if (items.length < 2) {
      continue;
    }
    items.forEach((item, index) => {
      const section = sectionFor(item, learned);
      const total = totals.get(section) ?? { sum: 0, count: 0 };
      total.sum += index / (items.length - 1);
      total.count++;
      totals.set(section, total);
    });
  }
  const last = SECTIONS.length - 2;
  const place = (section: Section, index: number) => {
    if (section === 'Other') {
      return Infinity;
    }
    const total = totals.get(section);
    return total ? total.sum / total.count : index / last;
  };
  return SECTIONS.map((section, index) => ({
    section,
    at: place(section, index),
    index,
  }))
    .sort((a, b) => a.at - b.at || a.index - b.index)
    .map(({ section }) => section);
}

/** Items grouped by section, in `order`; empty sections left out. */
export function groupBySection(
  items: GroceryItem[],
  order: Section[],
  learned: LearnedSections = new Map(),
): { section: Section; items: GroceryItem[] }[] {
  const groups = new Map<Section, GroceryItem[]>();
  for (const item of items) {
    const section = sectionFor(item, learned);
    groups.set(section, [...(groups.get(section) ?? []), item]);
  }
  return order
    .filter(section => groups.has(section))
    .map(section => ({ section, items: groups.get(section)! }));
}
