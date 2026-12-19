/** "1 item deleted", "3 items moved to Costco". */
export function countLabel(count: number, what: string): string {
  return `${count} item${count === 1 ? '' : 's'} ${what}`;
}
