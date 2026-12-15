import type { GroceryAction, GroceryState } from './types';

/** Messages from the app to the sync server. */
export type ClientMessage =
  | { type: 'hello' }
  | { type: 'action'; actionId: string; action: GroceryAction };

/**
 * Messages from the sync server. `acked` lists the sender's action ids that
 * this state already includes; other clients receive the same state without
 * them.
 */
export type ServerMessage = {
  type: 'state';
  state: GroceryState;
  acked?: string[];
};
