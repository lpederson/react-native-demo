import { SERVER_ONLY_ACTIONS } from './types';
import type { GroceryAction, GroceryState, Person } from './types';
import { isMember } from './view';

/**
 * Decides whether `user` may make `action`, server-side. Returns the action
 * with every `by` set to the signed-in user (so nobody can act as someone
 * else), or null to refuse it.
 *
 * - Anyone signed in can create a list; they own it.
 * - Members can change items, rename the list, change its type or
 *   grouping, invite and revoke invites,
 *   and move items to another list they are a member of.
 * - Only the owner can delete the list or remove other members; a member
 *   other than the owner can leave.
 * - Only the owner, or the trip's shopper, can delete from the history.
 * - Only whoever claimed an item, or the owner, can unclaim it.
 */
export function authorize(
  state: GroceryState,
  user: Person,
  action: GroceryAction,
): GroceryAction | null {
  if (SERVER_ONLY_ACTIONS.has(action.type)) {
    return null;
  }
  if (action.type === 'createList') {
    return state.lists.some(list => list.id === action.id)
      ? null
      : { ...action, by: user };
  }
  if (action.type === 'reorderLists') {
    const mine = new Set(
      state.lists.filter(list => isMember(list, user.id)).map(l => l.id),
    );
    return {
      ...action,
      listIds: action.listIds.filter(id => mine.has(id)),
      by: user,
    };
  }

  if (!('listId' in action)) {
    return null;
  }
  const list = state.lists.find(candidate => candidate.id === action.listId);
  if (!list || list.deleted || !isMember(list, user.id)) {
    return null;
  }
  const isOwner = list.ownerId === user.id;

  switch (action.type) {
    case 'deleteList':
      return isOwner ? { ...action, by: user } : null;
    case 'removeMember':
      if (action.userId === user.id) {
        // Leaving. The owner deletes the list instead.
        return isOwner ? null : action;
      }
      return isOwner ? action : null;
    case 'addItems':
    case 'checkOff':
    case 'finishTrip':
    case 'startTrip':
    case 'claimItem':
      return { ...action, by: user };
    case 'unclaimItem': {
      // Only whoever claimed it, or the list's owner, can let it go.
      const item = list.items.find(i => i.id === action.id);
      return item?.claimedBy?.id === user.id || isOwner ? action : null;
    }
    case 'deleteTrip':
    case 'deleteTripItems': {
      // The history is the audit record: only the list's owner, or whoever
      // did the shopping, may tidy it.
      const record = list.history.find(r => r.id === action.tripId);
      return record && (isOwner || record.shopper.id === user.id)
        ? { ...action, by: user }
        : null;
    }
    case 'moveItems': {
      // Both lists must be theirs.
      const to = state.lists.find(l => l.id === action.toListId);
      return to && !to.deleted && isMember(to, user.id) ? action : null;
    }
    case 'deleteItem':
    case 'setItemSection':
    case 'renameItem':
    case 'uncheck':
    case 'renameList':
    case 'setListKind':
    case 'setListGrouping':
    case 'moveItemBefore':
    case 'setStaple':
    case 'revokeInviteLink':
    case 'revokeInvite':
      return action;
    default:
      return null;
  }
}
