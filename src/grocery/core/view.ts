import type { GroceryList, GroceryState } from './types';

export function isMember(list: GroceryList, userId: string): boolean {
  return list.members.some(member => member.id === userId);
}

/**
 * What one user may see: the lists they are a member of that are not
 * deleted, their own list order, and no invitee address or link code
 * hashes. The server sends each phone only this.
 */
export function viewFor(state: GroceryState, userId: string): GroceryState {
  const lists = state.lists
    .filter(list => !list.deleted && isMember(list, userId))
    .map(list => ({
      ...list,
      invites: list.invites.map(({ contactHash: _hash, ...invite }) => invite),
      ...(list.inviteLinks && {
        inviteLinks: list.inviteLinks.map(
          ({ codeHash: _hash, ...link }) => link,
        ),
      }),
    }));
  const order = state.orders[userId];
  return { lists, orders: order ? { [userId]: order } : {} };
}

/** Lists in the user's chosen order; lists they have not placed go last. */
export function inUserOrder(
  lists: GroceryList[],
  order: string[] | undefined,
): GroceryList[] {
  if (!order?.length) {
    return lists;
  }
  const position = new Map(order.map((id, index) => [id, index]));
  return lists
    .map((list, index) => ({ list, index }))
    .sort(
      (a, b) =>
        (position.get(a.list.id) ?? order.length + a.index) -
        (position.get(b.list.id) ?? order.length + b.index),
    )
    .map(({ list }) => list);
}
