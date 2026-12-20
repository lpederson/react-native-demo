/**
 * Shared data model for the lists. Used by the app and by the sync server
 * (worker/), so keep this file free of React Native and Workers imports.
 */

export type InputSource = 'text' | 'voice';

export interface Person {
  id: string;
  name: string;
}

/** What an item is, as someone writes it: "2 lb" apples, "the ripe ones". */
export interface ItemDetails {
  name: string;
  /** How much to buy, as written: "2", "2 lb", "3 cans". */
  quantity?: string;
  /** Anything else the shopper should know. */
  note?: string;
  /**
   * The store section someone put it in (one of SECTIONS). Without it, the
   * section is guessed from the name.
   */
  section?: string;
}

export interface GroceryItem extends ItemDetails {
  id: string;
  source: InputSource;
  addedBy: Person;
  addedAt: number;
  /**
   * Set while the item has been tapped off during a shopping trip that has
   * not been finished yet. Items with a trip are hidden from the active list.
   */
  checkedOff?: {
    tripId: string;
    by: Person;
    at: number;
  };
}

export interface HistoryItem extends ItemDetails {
  id: string;
  addedBy: Person;
  addedAt: number;
  checkedOffBy: Person;
  checkedOffAt: number;
  /** Hidden from the history; kept on the server for audit. */
  deleted?: { by: Person; at: number };
}

/** One finished shopping trip: the audit record of what was checked off. */
export interface HistoryRecord {
  /** Same as the trip id, so finishing a trip twice records it once. */
  id: string;
  shopper: Person;
  startedAt: number;
  finishedAt: number;
  items: HistoryItem[];
  /** Hidden from the history; kept on the server for audit. */
  deleted?: { by: Person; at: number };
}

/**
 * Someone invited to a list by email or phone who has not signed in yet.
 * The server keeps only a keyed hash of the address (contactHash), and
 * leaves it out of what it sends to phones.
 */
export interface Invite {
  id: string;
  /** Masked address for display, e.g. "s•••@gmail.com" or "•••• 1234". */
  hint: string;
  by: Person;
  at: number;
  contactHash?: string;
}

export interface GroceryList {
  id: string;
  name: string;
  /** Who created the list; only they can delete it or remove members. */
  ownerId: string | null;
  /** Signed-in users who can see and change the list, owner included. */
  members: Person[];
  invites: Invite[];
  /** Items still to buy, or checked off in a trip not yet finished. */
  items: GroceryItem[];
  /** Finished shopping trips on this list. Newest first. */
  history: HistoryRecord[];
  /**
   * Set when the owner deletes the list. It is hidden from everyone, but its
   * items and history are kept for audit.
   */
  deleted?: { by: Person; at: number };
}

export interface GroceryState {
  /** In the order they were created, deleted lists included. */
  lists: GroceryList[];
  /** Each user's own order of their lists, by user id. */
  orders: Record<string, string[]>;
}

export const EMPTY_STATE: GroceryState = { lists: [], orders: {} };

/** The id given to the single list kept by versions before named lists. */
export const DEFAULT_LIST_ID = 'default';

export interface ActiveTrip {
  id: string;
  startedAt: number;
}

/** Changes to the items of one list. */
export type ListItemAction =
  | {
      type: 'addItems';
      listId: string;
      by: Person;
      source: InputSource;
      items: ({ id: string } & ItemDetails)[];
    }
  | { type: 'deleteItem'; listId: string; id: string }
  /** Puts an item in a store section; '' goes back to the guess. */
  | { type: 'setItemSection'; listId: string; id: string; section: string }
  /**
   * Changes an item's name, and its quantity and note when given ('' clears
   * them). Who added it and when stay as they were. (Named for when only
   * the name could change; servers from then ignore the other fields.)
   */
  | {
      type: 'renameItem';
      listId: string;
      id: string;
      name: string;
      quantity?: string;
      note?: string;
    }
  | { type: 'checkOff'; listId: string; id: string; tripId: string; by: Person }
  | { type: 'uncheck'; listId: string; id: string; tripId: string }
  | { type: 'finishTrip'; listId: string; trip: ActiveTrip; by: Person }
  /**
   * Hides a finished trip, or some of its items, from the history. The
   * server keeps them, marked with who deleted them and when.
   */
  | { type: 'deleteTrip'; listId: string; tripId: string; by: Person }
  | {
      type: 'deleteTripItems';
      listId: string;
      tripId: string;
      itemIds: string[];
      by: Person;
    };

/**
 * Every change to the lists. Actions are idempotent, because the app resends
 * any action the server has not confirmed when it reconnects. The server
 * checks the sender may make each change, and sets every `by` to the
 * signed-in user.
 */
export type GroceryAction =
  | ListItemAction
  | { type: 'createList'; id: string; name: string; by: Person }
  | { type: 'renameList'; listId: string; name: string }
  | { type: 'deleteList'; listId: string; by: Person }
  /**
   * Puts the named lists in this order for `by` only. Lists not named keep
   * their place after them.
   */
  | { type: 'reorderLists'; listIds: string[]; by: Person }
  /** The owner removes a member, or a member leaves (userId is their own). */
  | { type: 'removeMember'; listId: string; userId: string }
  | { type: 'revokeInvite'; listId: string; inviteId: string }
  /**
   * Moves items still to buy from one list to another, keeping who added
   * them and when. An item whose name is already waiting on the other list
   * just leaves this one.
   */
  | { type: 'moveItems'; listId: string; toListId: string; itemIds: string[] }
  // Only the server makes the actions below.
  | { type: 'addInvite'; listId: string; invite: Invite }
  /** An invited person signed in: they become a member. */
  | { type: 'acceptInvite'; listId: string; inviteId: string; person: Person }
  /**
   * Shows a person's new name on the lists. History keeps the name used at
   * the time, so the audit record is not rewritten.
   */
  | { type: 'renamePerson'; person: Person };

/** Actions only the server may make; it refuses them from phones. */
export const SERVER_ONLY_ACTIONS = new Set<GroceryAction['type']>([
  'addInvite',
  'acceptInvite',
  'renamePerson',
]);
