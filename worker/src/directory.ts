/**
 * Users, sessions and sign-in codes, in one SQLite-backed Durable Object.
 *
 * Personal data at rest:
 * - emails and phone numbers: only a keyed hash (contacts.hash), plus a
 *   masked hint ("s•••@gmail.com") that is itself encrypted;
 * - names: encrypted (AES-GCM, DATA_KEY);
 * - sign-in codes and session tokens: only hashes.
 */
import { DurableObject } from 'cloudflare:workers';

import type { Person } from '../../src/grocery/core/types';
import type { ContactKind } from './contacts';
import { decrypt, encrypt, randomToken, safeEqual, sha256 } from './crypto';
import type { Env } from './env';

const MINUTE = 60_000;
const CODE_LIFETIME = 10 * MINUTE;
const SESSION_LIFETIME = 90 * 24 * 60 * MINUTE;
const LIMIT_WINDOW = 60 * MINUTE;
/** Codes sent to one address per hour. */
const MAX_SENDS = 5;
/** Wrong codes for one address per hour, before it is locked out. */
const MAX_FAILURES = 5;

export interface SessionUser {
  user: Person;
  /** Masked address the user signed in with. */
  contactHint: string;
  contactHashes: string[];
  tokenHash: string;
  expiresAt: number;
}

export type CodeCheck = 'ok' | 'wrong' | 'expired' | 'locked';

export class AuthDirectory extends DurableObject<Env> {
  private sql: SqlStorage;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        name_enc TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS contacts (
        hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        hint_enc TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS contacts_user ON contacts (user_id);
      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        expires_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS codes (
        contact_hash TEXT PRIMARY KEY,
        code_hash TEXT NOT NULL,
        expires_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS limits (
        contact_hash TEXT PRIMARY KEY,
        window_start INTEGER NOT NULL,
        sends INTEGER NOT NULL,
        failures INTEGER NOT NULL
      );
    `);
  }

  private limitsFor(contactHash: string) {
    const now = Date.now();
    const row = this.sql
      .exec<{ window_start: number; sends: number; failures: number }>(
        'SELECT window_start, sends, failures FROM limits WHERE contact_hash = ?',
        contactHash,
      )
      .toArray()[0];
    if (!row || now - row.window_start > LIMIT_WINDOW) {
      return { window_start: now, sends: 0, failures: 0 };
    }
    return row;
  }

  private saveLimits(
    contactHash: string,
    limits: { window_start: number; sends: number; failures: number },
  ) {
    this.sql.exec(
      `INSERT OR REPLACE INTO limits (contact_hash, window_start, sends, failures)
       VALUES (?, ?, ?, ?)`,
      contactHash,
      limits.window_start,
      limits.sends,
      limits.failures,
    );
  }

  /** Counts a code being sent; false if this address has had too many. */
  allowSend(contactHash: string): boolean {
    const limits = this.limitsFor(contactHash);
    if (limits.sends >= MAX_SENDS || limits.failures >= MAX_FAILURES) {
      return false;
    }
    this.saveLimits(contactHash, { ...limits, sends: limits.sends + 1 });
    return true;
  }

  /** Whether another code may be tried for this address right now. */
  canTryCode(contactHash: string): boolean {
    return this.limitsFor(contactHash).failures < MAX_FAILURES;
  }

  recordFailure(contactHash: string): void {
    const limits = this.limitsFor(contactHash);
    this.saveLimits(contactHash, { ...limits, failures: limits.failures + 1 });
  }

  storeCode(contactHash: string, codeHash: string): void {
    this.sql.exec(
      `INSERT OR REPLACE INTO codes (contact_hash, code_hash, expires_at)
       VALUES (?, ?, ?)`,
      contactHash,
      codeHash,
      Date.now() + CODE_LIFETIME,
    );
  }

  /** Checks a code made by us (email, or any code in dev mode). */
  checkCode(contactHash: string, codeHash: string): CodeCheck {
    if (!this.canTryCode(contactHash)) {
      return 'locked';
    }
    const row = this.sql
      .exec<{ code_hash: string; expires_at: number }>(
        'SELECT code_hash, expires_at FROM codes WHERE contact_hash = ?',
        contactHash,
      )
      .toArray()[0];
    if (!row || row.expires_at < Date.now()) {
      return 'expired';
    }
    if (!safeEqual(row.code_hash, codeHash)) {
      this.recordFailure(contactHash);
      return 'wrong';
    }
    // Each code works once.
    this.sql.exec('DELETE FROM codes WHERE contact_hash = ?', contactHash);
    return 'ok';
  }

  /**
   * Called once the code is right: finds or creates the user for this
   * address and starts a session. Returns the session token, which is
   * stored only as a hash.
   */
  async signIn(
    contactHash: string,
    kind: ContactKind,
    hint: string,
  ): Promise<{ token: string; session: SessionUser; isNewUser: boolean }> {
    const now = Date.now();
    this.sql.exec('DELETE FROM sessions WHERE expires_at < ?', now);
    this.sql.exec('DELETE FROM codes WHERE expires_at < ?', now);
    this.sql.exec('DELETE FROM limits WHERE contact_hash = ?', contactHash);

    let userId = this.sql
      .exec<{ user_id: string }>(
        'SELECT user_id FROM contacts WHERE hash = ?',
        contactHash,
      )
      .toArray()[0]?.user_id;
    const isNewUser = !userId;
    if (!userId) {
      userId = crypto.randomUUID();
      this.sql.exec(
        'INSERT INTO users (id, name_enc, created_at) VALUES (?, ?, ?)',
        userId,
        await encrypt(this.env.DATA_KEY, ''),
        now,
      );
      this.sql.exec(
        'INSERT INTO contacts (hash, user_id, kind, hint_enc) VALUES (?, ?, ?, ?)',
        contactHash,
        userId,
        kind,
        await encrypt(this.env.DATA_KEY, hint),
      );
    }

    const token = randomToken();
    const tokenHash = await sha256(token);
    this.sql.exec(
      'INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)',
      tokenHash,
      userId,
      now + SESSION_LIFETIME,
    );
    const session = (await this.sessionFor(tokenHash))!;
    return { token, session, isNewUser };
  }

  /** The signed-in user for a session token, or null. */
  async authenticate(token: string): Promise<SessionUser | null> {
    if (!token || token.length > 100) {
      return null;
    }
    return this.sessionFor(await sha256(token));
  }

  private async sessionFor(tokenHash: string): Promise<SessionUser | null> {
    const row = this.sql
      .exec<{ user_id: string; expires_at: number; name_enc: string }>(
        `SELECT s.user_id, s.expires_at, u.name_enc
         FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ?`,
        tokenHash,
      )
      .toArray()[0];
    if (!row || row.expires_at < Date.now()) {
      return null;
    }
    const contacts = this.sql
      .exec<{ hash: string; hint_enc: string }>(
        'SELECT hash, hint_enc FROM contacts WHERE user_id = ?',
        row.user_id,
      )
      .toArray();
    return {
      user: {
        id: row.user_id,
        name: await decrypt(this.env.DATA_KEY, row.name_enc),
      },
      contactHint: contacts[0]
        ? await decrypt(this.env.DATA_KEY, contacts[0].hint_enc)
        : '',
      contactHashes: contacts.map(contact => contact.hash),
      tokenHash,
      expiresAt: row.expires_at,
    };
  }

  async setName(userId: string, name: string): Promise<Person> {
    this.sql.exec(
      'UPDATE users SET name_enc = ? WHERE id = ?',
      await encrypt(this.env.DATA_KEY, name),
      userId,
    );
    return { id: userId, name };
  }

  /** Ends one session; returns its hash so open connections can be closed. */
  async signOut(token: string): Promise<string> {
    const tokenHash = await sha256(token);
    this.sql.exec('DELETE FROM sessions WHERE token_hash = ?', tokenHash);
    return tokenHash;
  }

  /**
   * Deletes a user's account: their name, addresses and every session.
   * (Their lists are handled by ListsServer.forgetUser.)
   */
  async deleteUser(userId: string): Promise<void> {
    const hashes = this.sql
      .exec<{ hash: string }>(
        'SELECT hash FROM contacts WHERE user_id = ?',
        userId,
      )
      .toArray()
      .map(row => row.hash);
    for (const hash of hashes) {
      this.sql.exec('DELETE FROM codes WHERE contact_hash = ?', hash);
      this.sql.exec('DELETE FROM limits WHERE contact_hash = ?', hash);
    }
    this.sql.exec('DELETE FROM sessions WHERE user_id = ?', userId);
    this.sql.exec('DELETE FROM contacts WHERE user_id = ?', userId);
    this.sql.exec('DELETE FROM users WHERE id = ?', userId);
  }

  /** The user who signed in with this address, if anyone has. */
  async findUserByContact(contactHash: string): Promise<Person | null> {
    const row = this.sql
      .exec<{ id: string; name_enc: string }>(
        `SELECT u.id, u.name_enc FROM contacts c JOIN users u ON u.id = c.user_id
         WHERE c.hash = ?`,
        contactHash,
      )
      .toArray()[0];
    return row
      ? { id: row.id, name: await decrypt(this.env.DATA_KEY, row.name_enc) }
      : null;
  }
}
