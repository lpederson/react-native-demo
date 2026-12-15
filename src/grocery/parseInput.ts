/**
 * Splits typed text into item names: one item per comma, semicolon or line.
 * "milk, eggs\nbread" -> ["milk", "eggs", "bread"].
 */
export function parseItemNames(text: string): string[] {
  return text
    .split(/[,;\n]/)
    .map(part =>
      part
        .trim()
        .replace(/\s+/g, ' ')
        .replace(/[.!?]+$/, ''),
    )
    .filter(part => part.length > 0);
}

/**
 * Turns a spoken phrase into the comma-separated text shown in the input box
 * for review before adding. Speech recognizers rarely produce commas, so
 * spoken joiners ("and", "then", "also") become separators:
 * "add milk eggs and bread" -> "milk eggs, bread". Names that contain "and"
 * ("mac and cheese") get split too, which is why the result is reviewed
 * rather than added straight away.
 */
export function transcriptToDraft(transcript: string): string {
  const cleaned = transcript
    .trim()
    .replace(/^(please\s+)?(add|get|buy)\s+/i, '')
    .replace(/\s+(and|then|also|plus)\s+/gi, ', ')
    .replace(/[.!?]+$/, '');
  return parseItemNames(cleaned).join(', ');
}
