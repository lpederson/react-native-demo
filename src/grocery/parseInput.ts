import type { InputSource } from './core/types';

/**
 * Splits text into item names. Typed text has one item per word, comma,
 * semicolon or line: "milk eggs, bread" -> ["milk", "eggs", "bread"].
 * Spoken text (already comma-separated by transcriptToDraft) splits only on
 * those separators, so "ice cream" stays one item.
 */
export function parseItemNames(
  text: string,
  source: InputSource = 'text',
): string[] {
  return text
    .split(source === 'voice' ? /[,;\n]/ : /[\s,;]+/)
    .map(part =>
      part
        .trim()
        .replace(/\s+/g, ' ')
        .replace(/[.!?]+$/, ''),
    )
    .filter(part => part.length > 0);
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
  return parseItemNames(cleaned, 'voice').join(', ');
}
