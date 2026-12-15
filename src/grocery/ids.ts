/**
 * A random id for items, trips and actions. Collisions only need to be
 * unlikely across one household's devices, so Math.random is enough.
 */
export function createId(): string {
  return (
    Date.now().toString(36) +
    '-' +
    Math.random().toString(36).slice(2, 10) +
    Math.random().toString(36).slice(2, 10)
  );
}
