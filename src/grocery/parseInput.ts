import type { InputSource, ItemDetails } from './core/types';

const NUMBER_WORDS: Record<string, string> = {
  one: '1',
  two: '2',
  three: '3',
  four: '4',
  five: '5',
  six: '6',
  seven: '7',
  eight: '8',
  nine: '9',
  ten: '10',
  eleven: '11',
  twelve: '12',
  half: '1/2',
};

/** Words that can follow a number to say what it counts. */
const UNITS = new Set(
  (
    'lb lbs pound pounds kg g gram grams oz ounce ounces l liter liters ' +
    'litre litres ml gallon gallons quart quarts dozen pack packs packet ' +
    'packets bag bags box boxes can cans bottle bottles jar jars bunch ' +
    'bunches loaf loaves carton cartons head heads piece pieces tub tubs'
  ).split(' '),
);

const DIGITS = /^\d+(?:[.,]\d+)?$|^\d+\/\d+$/;
/** "2lb", "500g": a number with a short unit attached. */
const GLUED = /^(\d+(?:[.,]\d+)?)(lbs?|kg|g|oz|l|ml)$/i;
/** "2x": a count before a name. */
const TIMES_BEFORE = /^(\d+)[x×]$/i;
/** "x2": a count after a name. */
const TIMES_AFTER = /^[x×](\d+)$/i;

/** The number a word stands for, or null. "a" counts only before a unit. */
function numberOf(word: string, nextIsUnit: boolean): string | null {
  const lower = word.toLowerCase();
  if (DIGITS.test(lower)) {
    return lower;
  }
  if (NUMBER_WORDS[lower]) {
    return NUMBER_WORDS[lower];
  }
  if ((lower === 'a' || lower === 'an') && nextIsUnit) {
    return '1';
  }
  return null;
}

const isUnit = (word: string | undefined) =>
  word !== undefined && UNITS.has(word.toLowerCase());

function clean(part: string): string {
  return part
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/[.!?]+$/, '');
}

/**
 * Reads a quantity at the start of `words` ("2", "3 cans of", "a dozen",
 * "2lb"). Returns it and how many words it used, or null.
 */
function leadingQuantity(
  words: string[],
): { quantity: string; used: number } | null {
  const [first, second, third] = words;
  const glued = GLUED.exec(first ?? '');
  if (glued) {
    return { quantity: `${glued[1]} ${glued[2]}`, used: 1 };
  }
  const times = TIMES_BEFORE.exec(first ?? '');
  if (times) {
    return { quantity: times[1], used: 1 };
  }
  const number = first === undefined ? null : numberOf(first, isUnit(second));
  if (number === null) {
    return null;
  }
  if (isUnit(second)) {
    const ofWord = third?.toLowerCase() === 'of' ? 1 : 0;
    return { quantity: `${number} ${second.toLowerCase()}`, used: 2 + ofWord };
  }
  return { quantity: number, used: 1 };
}

/** "milk x2" or "eggs 12": a quantity after a name, for typed text. */
function trailingQuantity(word: string): string | null {
  return TIMES_AFTER.exec(word)?.[1] ?? (DIGITS.test(word) ? word : null);
}

/**
 * Splits text into items, each with its quantity if one was given.
 *
 * Typed text has one item per word, comma, semicolon or line; a number goes
 * with the word after it: "2 milk eggs, bread" -> milk (2), eggs, bread.
 * Spoken text (already comma-separated by transcriptToDraft) splits only on
 * those separators, so "ice cream" stays one item, and "3 cans of beans"
 * becomes beans (3 cans).
 */
export function parseItems(
  text: string,
  source: InputSource = 'text',
): ItemDetails[] {
  const items: ItemDetails[] = [];
  for (const segment of text.split(/[,;\n]/)) {
    const words = clean(segment).split(' ').filter(Boolean);
    if (source === 'voice') {
      const lead = leadingQuantity(words);
      const name = (lead ? words.slice(lead.used) : words).join(' ');
      const trailing = !lead && /^(.+?)\s*[x×]\s*(\d+)$/i.exec(name);
      if (trailing) {
        items.push({ name: trailing[1], quantity: trailing[2] });
      } else if (name) {
        items.push(lead ? { name, quantity: lead.quantity } : { name });
      }
      continue;
    }
    let i = 0;
    while (i < words.length) {
      const lead = TIMES_AFTER.test(words[i])
        ? null
        : leadingQuantity(words.slice(i));
      const nameAt = i + (lead?.used ?? 0);
      if (lead && nameAt < words.length) {
        items.push({ name: clean(words[nameAt]), quantity: lead.quantity });
        i = nameAt + 1;
        continue;
      }
      const last = items[items.length - 1];
      const after = trailingQuantity(words[i]);
      if (after !== null && last && !last.quantity) {
        // "eggs 12", "milk x2": the number belongs to the item before it.
        last.quantity = after;
      } else if (after === null) {
        const name = clean(words[i]);
        if (name) {
          items.push({ name });
        }
      }
      i++;
    }
  }
  return items;
}

/** Just the names from parseItems. */
export function parseItemNames(
  text: string,
  source: InputSource = 'text',
): string[] {
  return parseItems(text, source).map(item => item.name);
}

/**
 * Reads what someone typed into an item's name field: "2 lb apples" is
 * apples, 2 lb. Unlike parseItems, the whole text is one item.
 */
export function parseItemField(text: string): ItemDetails {
  const words = clean(text).split(' ').filter(Boolean);
  const lead = leadingQuantity(words);
  if (lead && lead.used < words.length) {
    return { name: words.slice(lead.used).join(' '), quantity: lead.quantity };
  }
  return { name: words.join(' ') };
}

/** How an item reads with its quantity: "2 lb apples", "milk". */
export function itemLabel(item: ItemDetails): string {
  return item.quantity ? `${item.quantity} ${item.name}` : item.name;
}

/**
 * Turns a spoken phrase into comma-separated items. Speech recognizers
 * rarely produce commas, so spoken joiners ("and", "then", "also") become
 * separators: "add milk eggs and bread" -> "milk eggs, bread". Names that
 * contain "and" ("mac and cheese") get split too; rename them afterwards.
 */
export function transcriptToDraft(transcript: string): string {
  const cleaned = transcript
    .trim()
    .replace(/^(please\s+)?(add|get|buy)\s+/i, '')
    .replace(/\s+(and|then|also|plus)\s+/gi, ', ')
    .replace(/[.!?]+$/, '');
  return parseItems(cleaned, 'voice').map(itemLabel).join(', ');
}
