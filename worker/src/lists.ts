/**
 * Every list, in one Durable Object. Each connection belongs to a signed-in
 * user (checked by the Worker before it gets here), receives only the lists
 * that user is a member of, and can only make changes authorize() allows.
 * The stored data is encrypted with DATA_KEY.
 */
import { DurableObject } from 'cloudflare:workers';

import { authorize } from '../../src/grocery/core/authorize';
import { migrateAction, migrateState } from '../../src/grocery/core/migrate';
import type { ClientMessage } from '../../src/grocery/core/protocol';
import { applyAction } from '../../src/grocery/core/reducer';
import type {
  GroceryAction,
  GroceryState,
  Invite,
  InviteLink,
  Person,
} from '../../src/grocery/core/types';
import { isMember, viewFor } from '../../src/grocery/core/view';
import { decrypt, encrypt } from './crypto';
import type { Env } from './env';

/** Close code telling the app its session is no longer valid. */
export const SESSION_ENDED = 4001;

/**
 * Header the Worker uses to tell this object who is connecting. The Worker
 * always overwrites it, so a phone cannot set it, and this object is only
 * reachable through the Worker.
 */
export const SESSION_HEADER = 'X-Lists-Session';

/** Who a connection belongs to; passed in by the Worker. */
export interface ConnectionInfo {
  user: Person;
  contactHashes: string[];
  tokenHash: string;
  expiresAt: number;
}

interface Attachment {
  user: Person;
  tokenHash: string;
  expiresAt: number;
}

interface Saved {
  state: unknown;
  appliedIds: string[];
}

const STORAGE_KEY = 'data';
/** How many applied action ids to remember for ignoring resends. */
const REMEMBERED_ACTIONS = 5000;

export class ListsServer extends DurableObject<Env> {
  private state: GroceryState = { lists: [], orders: {} };
  private appliedIds: string[] = [];

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Runs again each time the object wakes from hibernation.
    ctx.blockConcurrencyWhile(async () => {
      const stored = await ctx.storage.get<string | Saved>(STORAGE_KEY);
      // Data saved before encryption was a plain object.
      const saved: Saved | undefined =
        typeof stored === 'string'
          ? JSON.parse(await decrypt(env.DATA_KEY, stored))
          : stored;
      this.state = migrateState(saved?.state);
      this.appliedIds = saved?.appliedIds ?? [];
    });
  }

  /** A WebSocket from a signed-in user (the Worker has checked). */
  async fetch(request: Request): Promise<Response> {
    const header = request.headers.get(SESSION_HEADER);
    if (!header || request.headers.get('Upgrade') !== 'websocket') {
      return new Response('Not found', { status: 404 });
    }
    const info = JSON.parse(header) as ConnectionInfo;
    const [client, server] = Object.values(new WebSocketPair());
    // Tagged with the user id, so that user's sockets can be found again.
    this.ctx.acceptWebSocket(server, [info.user.id]);
    server.serializeAttachment({
      user: info.user,
      tokenHash: info.tokenHash,
      expiresAt: info.expiresAt,
    } satisfies Attachment);
    await this.acceptInvites(info.user, info.contactHashes);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    const session = ws.deserializeAttachment() as Attachment;
    if (session.expiresAt < Date.now()) {
      ws.close(SESSION_ENDED, 'Session expired');
      return;
    }
    let message: ClientMessage;
    try {
      message = JSON.parse(
        typeof raw === 'string' ? raw : new TextDecoder().decode(raw),
      );
    } catch {
      return;
    }
    if (message.type === 'hello') {
      this.sendView(ws, session.user.id);
      return;
    }
    if (message.type !== 'action' || typeof message.actionId !== 'string') {
      return;
    }
    if (!this.appliedIds.includes(message.actionId)) {
      this.rememberApplied(message.actionId);
      let allowed: GroceryAction | null = null;
      try {
        allowed = authorize(
          this.state,
          session.user,
          migrateAction(message.action),
        );
      } catch (error) {
        console.warn('Ignoring a bad action', error);
      }
      // A refused action is still acknowledged, so the phone drops it from
      // its queue; the state it receives undoes it on screen.
      if (allowed) {
        await this.apply([allowed]);
      } else {
        await this.save();
      }
    }
    this.sendView(ws, session.user.id, message.actionId);
  }

  /**
   * Invites an address to a list on behalf of a member. If someone already
   * signed in with that address, they become a member at once.
   */
  async invite(
    by: Person,
    listId: string,
    invite: Invite,
    existingUser: Person | null,
  ): Promise<'ok' | 'forbidden'> {
    const list = this.state.lists.find(candidate => candidate.id === listId);
    if (!list || list.deleted || !isMember(list, by.id)) {
      return 'forbidden';
    }
    const actions: GroceryAction[] = [{ type: 'addInvite', listId, invite }];
    if (existingUser) {
      actions.push({
        type: 'acceptInvite',
        listId,
        inviteId: invite.id,
        person: existingUser,
      });
    }
    await this.apply(actions);
    return 'ok';
  }

  /** Turns invites for this user's addresses into memberships. */
  private async acceptInvites(user: Person, contactHashes: string[]) {
    const hashes = new Set(contactHashes);
    const actions: GroceryAction[] = [];
    for (const list of this.state.lists) {
      for (const invite of list.invites) {
        if (invite.contactHash && hashes.has(invite.contactHash)) {
          actions.push({
            type: 'acceptInvite',
            listId: list.id,
            inviteId: invite.id,
            person: user,
          });
        }
      }
    }
    if (actions.length) {
      await this.apply(actions);
    }
  }

  /** A user changed their name: update the lists and their connections. */
  async renameUser(person: Person): Promise<void> {
    for (const socket of this.ctx.getWebSockets(person.id)) {
      const session = socket.deserializeAttachment() as Attachment;
      socket.serializeAttachment({ ...session, user: person });
    }
    await this.apply([{ type: 'renamePerson', person }]);
  }

  /**
   * A user deleted their account: they leave every list and their name is
   * removed (see forgetPerson), and their connections are closed.
   */
  async forgetUser(userId: string): Promise<void> {
    await this.apply([{ type: 'forgetPerson', personId: userId }]);
    for (const socket of this.ctx.getWebSockets(userId)) {
      socket.close(SESSION_ENDED, 'Account deleted');
    }
  }

  /** Makes `link` the list's invite link, if `by` is a member. */
  async setInviteLink(
    by: Person,
    listId: string,
    link: InviteLink,
  ): Promise<'ok' | 'forbidden'> {
    const list = this.state.lists.find(candidate => candidate.id === listId);
    if (!list || list.deleted || !isMember(list, by.id)) {
      return 'forbidden';
    }
    await this.apply([{ type: 'addInviteLink', listId, link }]);
    return 'ok';
  }

  /**
   * Adds `user` to the list whose current, unexpired link has this code
   * hash. Returns the list, or null if no link matches.
   */
  async joinByLink(
    user: Person,
    codeHash: string,
  ): Promise<{ listId: string; name: string } | null> {
    const now = Date.now();
    const list = this.state.lists.find(
      candidate =>
        !candidate.deleted &&
        (candidate.inviteLinks ?? []).some(
          link => link.codeHash === codeHash && link.expiresAt > now,
        ),
    );
    if (!list) {
      return null;
    }
    await this.apply([{ type: 'addMember', listId: list.id, person: user }]);
    return { listId: list.id, name: list.name };
  }

  /** Signing out closes that session's open connections. */
  closeSession(tokenHash: string): void {
    for (const socket of this.ctx.getWebSockets()) {
      const session = socket.deserializeAttachment() as Attachment;
      if (session.tokenHash === tokenHash) {
        socket.close(SESSION_ENDED, 'Signed out');
      }
    }
  }

  // --- Admin (the Worker checks ADMIN_TOKEN) ---

  exportData(): Saved {
    return { state: this.state, appliedIds: this.appliedIds };
  }

  async importData(saved: Saved): Promise<number> {
    this.state = migrateState(saved.state);
    this.appliedIds = Array.isArray(saved.appliedIds) ? saved.appliedIds : [];
    await this.save();
    this.broadcast();
    return this.state.lists.length;
  }

  /** Gives every list without an owner (from before sign-in) to `owner`. */
  async claimUnowned(owner: Person): Promise<number> {
    let claimed = 0;
    this.state = {
      ...this.state,
      lists: this.state.lists.map(list => {
        if (list.ownerId !== null) {
          return list;
        }
        claimed++;
        return { ...list, ownerId: owner.id, members: [owner] };
      }),
    };
    await this.save();
    this.broadcast();
    return claimed;
  }

  // --- Internals ---

  private async apply(actions: GroceryAction[]): Promise<void> {
    const now = Date.now();
    for (const action of actions) {
      this.state = applyAction(this.state, action, now);
    }
    await this.save();
    this.broadcast();
  }

  private rememberApplied(actionId: string) {
    this.appliedIds.push(actionId);
    if (this.appliedIds.length > REMEMBERED_ACTIONS) {
      this.appliedIds.shift();
    }
  }

  private async save(): Promise<void> {
    const plain = JSON.stringify({
      state: this.state,
      appliedIds: this.appliedIds,
    } satisfies Saved);
    await this.ctx.storage.put(
      STORAGE_KEY,
      await encrypt(this.env.DATA_KEY, plain),
    );
  }

  /** Sends every connection its own view of the lists. */
  private broadcast(): void {
    const views = new Map<string, string>();
    for (const socket of this.ctx.getWebSockets()) {
      const { user } = socket.deserializeAttachment() as Attachment;
      let message = views.get(user.id);
      if (!message) {
        message = JSON.stringify({
          type: 'state',
          state: viewFor(this.state, user.id),
        });
        views.set(user.id, message);
      }
      try {
        socket.send(message);
      } catch {
        // Closing; it gets the full state when it reconnects.
      }
    }
  }

  private sendView(ws: WebSocket, userId: string, ackedId?: string): void {
    ws.send(
      JSON.stringify({
        type: 'state',
        state: viewFor(this.state, userId),
        ...(ackedId && { acked: [ackedId] }),
      }),
    );
  }
}
