import type { ClientMessage, ServerMessage } from '../core/protocol';
import { migrateAction, migrateState } from '../core/migrate';
import { applyAction } from '../core/reducer';
import { EMPTY_STATE } from '../core/types';
import type { GroceryAction, GroceryState } from '../core/types';
import { createId } from '../ids';

/** The parts of the WebSocket API the client uses, so tests can fake it. */
export interface SocketLike {
  readyState: number;
  send(data: string): void;
  close(): void;
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { code?: number }) => void) | null;
  onerror: ((event: unknown) => void) | null;
}

export interface KeyValueStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

export interface ClientOptions {
  /** Session token, sent as "Authorization: Bearer". */
  token?: string;
  /** The server closed the connection because the session has ended. */
  onSessionEnded?: () => void;
  /**
   * A connection closed before it opened. Usually the network, but it may
   * be a session the server no longer accepts; the app checks which.
   */
  onConnectFailed?: () => void;
  createSocket?: (url: string) => SocketLike;
}

/** Close code from the server meaning "sign in again". */
export const SESSION_ENDED = 4001;

export interface ClientSnapshot {
  /** The server's state with this device's unconfirmed changes applied. */
  state: GroceryState;
  connected: boolean;
  /** Changes made on this device that the server has not confirmed yet. */
  pendingCount: number;
  /** False until the cached copy has been read from storage. */
  loaded: boolean;
}

interface PendingAction {
  actionId: string;
  action: GroceryAction;
  at: number;
}

const OPEN = 1;
const SERVER_STATE_KEY = 'serverState';
const PENDING_KEY = 'pendingActions';
const MAX_RETRY_DELAY_MS = 30_000;

/**
 * Keeps this device in step with the sync server. Changes show at once and
 * are queued until the server confirms them; the queue and the last known
 * state are saved, so the list still works offline and across restarts.
 */
export class GroceryClient {
  private serverState: GroceryState = EMPTY_STATE;
  private pending: PendingAction[] = [];
  private snapshot: ClientSnapshot = {
    state: EMPTY_STATE,
    connected: false,
    pendingCount: 0,
    loaded: false,
  };
  private listeners = new Set<(snapshot: ClientSnapshot) => void>();
  private socket: SocketLike | null = null;
  private retryDelay = 1000;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private stopped = true;

  private readonly createSocket: (url: string) => SocketLike;

  constructor(
    private readonly url: string,
    private readonly storage: KeyValueStorage,
    private readonly options: ClientOptions = {},
  ) {
    this.createSocket =
      options.createSocket ??
      (address =>
        // React Native's WebSocket takes headers as a third argument.
        new (WebSocket as unknown as new (
          url: string,
          protocols: undefined,
          options: { headers: Record<string, string> },
        ) => SocketLike)(address, undefined, {
          headers: options.token
            ? { Authorization: `Bearer ${options.token}` }
            : {},
        }));
  }

  getSnapshot = (): ClientSnapshot => this.snapshot;

  subscribe = (listener: (snapshot: ClientSnapshot) => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  async start(): Promise<void> {
    if (!this.stopped) {
      return;
    }
    this.stopped = false;
    await this.loadCache();
    if (!this.stopped) {
      this.connect();
    }
  }

  stop(): void {
    this.stopped = true;
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    const socket = this.socket;
    this.socket = null;
    if (socket) {
      socket.onclose = null;
      socket.close();
    }
    this.update({ connected: false });
  }

  dispatch(action: GroceryAction): void {
    const entry: PendingAction = {
      actionId: createId(),
      action,
      at: Date.now(),
    };
    this.pending = [...this.pending, entry];
    // Until the saved queue has been read, saving would overwrite it;
    // loadCache saves the merged queue instead.
    if (this.snapshot.loaded) {
      this.persist(PENDING_KEY, this.pending);
    }
    this.recompute();
    this.sendAction(entry);
  }

  private async loadCache(): Promise<void> {
    try {
      const [state, pending] = await Promise.all([
        this.storage.getItem(SERVER_STATE_KEY),
        this.storage.getItem(PENDING_KEY),
      ]);
      // Both may have been saved by the single-list version.
      if (state) {
        this.serverState = migrateState(JSON.parse(state));
      }
      if (pending) {
        const saved: PendingAction[] = JSON.parse(pending);
        const upgraded = saved.map(entry => ({
          ...entry,
          action: migrateAction(entry.action),
        }));
        // Keep anything dispatched while the cache was loading.
        this.pending = [...upgraded, ...this.pending];
      }
    } catch (error) {
      console.warn('Could not read the saved grocery list', error);
    }
    this.snapshot = { ...this.snapshot, loaded: true };
    if (this.pending.length) {
      this.persist(PENDING_KEY, this.pending);
    }
    this.recompute();
  }

  private connect(): void {
    const socket = this.createSocket(this.url);
    this.socket = socket;
    let opened = false;

    socket.onopen = () => {
      opened = true;
      this.retryDelay = 1000;
      this.send({ type: 'hello' });
      // Resend in order; the server ignores any it has already applied.
      this.pending.forEach(entry => this.sendAction(entry));
    };
    socket.onmessage = event => this.handleMessage(event.data);
    socket.onerror = () => {
      // onclose follows and schedules the reconnect.
    };
    socket.onclose = event => {
      if (this.socket !== socket) {
        return;
      }
      this.socket = null;
      this.update({ connected: false });
      if (event?.code === SESSION_ENDED) {
        // Reconnecting would only be refused again.
        this.stopped = true;
        this.options.onSessionEnded?.();
        return;
      }
      if (!opened) {
        this.options.onConnectFailed?.();
      }
      this.scheduleReconnect();
    };
  }

  private scheduleReconnect(): void {
    if (this.stopped || this.retryTimer) {
      return;
    }
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (!this.stopped) {
        this.connect();
      }
    }, this.retryDelay);
    this.retryDelay = Math.min(this.retryDelay * 2, MAX_RETRY_DELAY_MS);
  }

  private handleMessage(data: unknown): void {
    let message: ServerMessage;
    try {
      message = JSON.parse(String(data));
    } catch {
      console.warn('Ignoring a malformed message from the grocery server');
      return;
    }
    if (message.type !== 'state') {
      return;
    }
    this.serverState = message.state;
    this.persist(SERVER_STATE_KEY, this.serverState);
    if (message.acked?.length) {
      const acked = new Set(message.acked);
      this.pending = this.pending.filter(entry => !acked.has(entry.actionId));
      this.persist(PENDING_KEY, this.pending);
    }
    this.snapshot = { ...this.snapshot, connected: true };
    this.recompute();
  }

  private sendAction(entry: PendingAction): void {
    this.send({
      type: 'action',
      actionId: entry.actionId,
      action: entry.action,
    });
  }

  private send(message: ClientMessage): void {
    if (this.socket?.readyState === OPEN) {
      this.socket.send(JSON.stringify(message));
    }
  }

  private recompute(): void {
    const state = this.pending.reduce(
      (current, entry) => applyAction(current, entry.action, entry.at),
      this.serverState,
    );
    this.update({ state, pendingCount: this.pending.length });
  }

  private update(changes: Partial<ClientSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...changes };
    this.listeners.forEach(listener => listener(this.snapshot));
  }

  private persist(key: string, value: unknown): void {
    this.storage.setItem(key, JSON.stringify(value)).catch(error => {
      console.warn('Could not save the grocery list', error);
    });
  }
}
