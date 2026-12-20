/** "1 item deleted", "3 items moved to Costco". */
export function countLabel(count: number, what: string): string {
  return `${count} item${count === 1 ? '' : 's'} ${what}`;
}

/** A price as the phone writes numbers, always with cents: "4.50", "1,299.00". */
export function formatPrice(value: number): string {
  try {
    return new Intl.NumberFormat(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return value.toFixed(2);
  }
}

/**
 * A typed price: "4.50", "$4.50", "4,50". Empty means none (null); anything
 * else that is not a price is undefined.
 */
export function parsePrice(text: string): number | null | undefined {
  let cleaned = text.replace(/[^\d.,]/g, '');
  if (!text.trim()) {
    return null;
  }
  if (!cleaned) {
    return undefined;
  }
  // A lone comma with two digits after it is a decimal comma: "4,50".
  cleaned = /^\d+,\d{1,2}$/.test(cleaned)
    ? cleaned.replace(',', '.')
    : cleaned.replace(/,/g, '');
  if (!/^\d*\.?\d*$/.test(cleaned) || cleaned === '.') {
    return undefined;
  }
  const value = Math.round(Number(cleaned) * 100) / 100;
  return value < 1_000_000 ? value : undefined;
}
