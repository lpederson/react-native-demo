/**
 * The Shoplist sync server on Cloudflare.
 *
 *   POST  /auth/start          { contact }        send a sign-in code
 *   POST  /auth/verify         { contact, code }  -> { token, user, ... }
 *   POST  /auth/sign-out                          end this session
 *   GET   /me                                     who is signed in
 *   PATCH /me                  { name }
 *   DELETE /me                                    delete the account
 *   POST  /lists/:id/invites   { contact }        invite by email or phone
 *   POST  /lists/:id/link                         a new invite link
 *   POST  /join                { code }           join with an invite link
 *   GET   /join/:code          (web page)         opens the link in the app
 *   GET   /sync                (WebSocket)        the lists, live
 *   GET   /admin/export, PUT /admin/import, POST /admin/claim { contact }
 *
 * Everything except /auth/start, /auth/verify and the /join page needs
 * "Authorization: Bearer <session token>"; /admin needs ADMIN_TOKEN instead.
 * The Durable Objects are reachable only through here.
 */
import type { Invite, InviteLink, Person } from '../../src/grocery/core/types';
import { type Contact, parseContact } from './contacts';
import { keyedHash, randomCode, randomToken, safeEqual } from './crypto';
import type { SessionUser } from './directory';
import type { Env } from './env';
import { type ConnectionInfo, SESSION_HEADER } from './lists';
import {
  checkPhoneVerification,
  SendError,
  sendEmailCode,
  startPhoneVerification,
} from './senders';

export { AuthDirectory } from './directory';
export { ListsServer } from './lists';

const MAX_NAME_LENGTH = 60;
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '10.0.2.2']);

class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

const json = (body: unknown, status = 200) => Response.json(body, { status });

async function readJson(request: Request): Promise<Record<string, unknown>> {
  const length = Number(request.headers.get('Content-Length') ?? 0);
  if (length > 10_000) {
    throw new HttpError(413, 'Request too large');
  }
  try {
    const body = await request.json();
    if (body && typeof body === 'object') {
      return body as Record<string, unknown>;
    }
  } catch {
    // fall through
  }
  throw new HttpError(400, 'Body must be a JSON object');
}

function bearer(request: Request): string {
  const header = request.headers.get('Authorization') ?? '';
  return header.startsWith('Bearer ') ? header.slice(7).trim() : '';
}

const directory = (env: Env) => env.DIRECTORY.getByName('directory');
const lists = (env: Env) => env.LISTS.getByName('household');

function contactHash(env: Env, contact: Contact) {
  return keyedHash(env.PII_PEPPER, `contact:${contact.value}`);
}

function codeHash(env: Env, hashOfContact: string, code: string) {
  return keyedHash(env.PII_PEPPER, `code:${hashOfContact}:${code}`);
}

function linkCodeHash(env: Env, code: string) {
  return keyedHash(env.PII_PEPPER, `link:${code}`);
}

/** How long an invite link works. */
const LINK_LIFETIME = 14 * 24 * 60 * 60 * 1000;
const LINK_CODE = /^[\w-]{16,64}$/;

const phoneSignIn = (env: Env) => env.PHONE_SIGN_IN === 'true';

/**
 * The email or phone number in a request. `phoneRefused` is the answer
 * when phone sign-in is off; leave it out where any contact will do.
 */
function requireContact(
  env: Env,
  value: unknown,
  phoneRefused?: string,
): Contact {
  const contact = parseContact(value);
  const phones = phoneSignIn(env) || phoneRefused === undefined;
  if (!contact) {
    throw new HttpError(
      400,
      phones
        ? 'Enter an email address, or a phone number with its country code (+1 …)'
        : 'Enter an email address',
    );
  }
  if (contact.kind === 'phone' && !phones) {
    throw new HttpError(400, phoneRefused);
  }
  return contact;
}

const PHONE_SIGN_IN_OFF =
  'Signing in with a phone number is not available yet. Use your email address.';

/**
 * Dev mode (worker/.dev.vars) prints codes instead of sending them. It is
 * refused unless the request came to this computer, so a stray secret on
 * the live Worker cannot turn it on.
 */
function isDevMode(env: Env, url: URL): boolean {
  return env.AUTH_DEV_MODE === 'true' && LOCAL_HOSTS.has(url.hostname);
}

async function requireSession(
  request: Request,
  env: Env,
): Promise<SessionUser & { token: string }> {
  const token = bearer(request);
  const session = token ? await directory(env).authenticate(token) : null;
  if (!session) {
    throw new HttpError(401, 'Sign in again');
  }
  return { ...session, token };
}

async function startSignIn(request: Request, env: Env, url: URL) {
  const contact = requireContact(
    env,
    (await readJson(request)).contact,
    PHONE_SIGN_IN_OFF,
  );
  const hash = await contactHash(env, contact);
  if (!(await directory(env).allowSend(hash))) {
    throw new HttpError(429, 'Too many codes. Try again in an hour.');
  }
  if (contact.kind === 'phone' && !isDevMode(env, url)) {
    await startPhoneVerification(env, contact.value);
    return json({ sent: true, kind: contact.kind });
  }
  const code = randomCode();
  await directory(env).storeCode(hash, await codeHash(env, hash, code));
  if (isDevMode(env, url)) {
    console.log(`[dev] sign-in code for ${contact.hint}: ${code}`);
    return json({ sent: true, kind: contact.kind, devCode: code });
  }
  await sendEmailCode(env, contact.value, code);
  return json({ sent: true, kind: contact.kind });
}

async function verifySignIn(request: Request, env: Env, url: URL) {
  const body = await readJson(request);
  const contact = requireContact(env, body.contact, PHONE_SIGN_IN_OFF);
  const code = typeof body.code === 'string' ? body.code.trim() : '';
  if (!/^\d{6}$/.test(code)) {
    throw new HttpError(400, 'The code is 6 digits');
  }
  const hash = await contactHash(env, contact);
  const dir = directory(env);

  if (contact.kind === 'phone' && !isDevMode(env, url)) {
    if (!(await dir.canTryCode(hash))) {
      throw new HttpError(429, 'Too many wrong codes. Try again in an hour.');
    }
    if (!(await checkPhoneVerification(env, contact.value, code))) {
      await dir.recordFailure(hash);
      throw new HttpError(401, 'That code is wrong or has expired');
    }
  } else {
    const result = await dir.checkCode(hash, await codeHash(env, hash, code));
    if (result === 'locked') {
      throw new HttpError(429, 'Too many wrong codes. Try again in an hour.');
    }
    if (result !== 'ok') {
      throw new HttpError(401, 'That code is wrong or has expired');
    }
  }

  const { token, session, isNewUser } = await dir.signIn(
    hash,
    contact.kind,
    contact.hint,
  );
  return json({
    token,
    user: session.user,
    contactHint: session.contactHint,
    isNewUser,
  });
}

async function invite(request: Request, env: Env, listId: string) {
  const session = await requireSession(request, env);
  const contact = requireContact(
    env,
    (await readJson(request)).contact,
    'Inviting by phone number is not available yet. Use their email address.',
  );
  const hash = await contactHash(env, contact);
  const existingUser = await directory(env).findUserByContact(hash);
  const newInvite: Invite = {
    id: crypto.randomUUID(),
    hint: contact.hint,
    by: session.user,
    at: Date.now(),
    contactHash: hash,
  };
  const result = await lists(env).invite(
    session.user,
    listId,
    newInvite,
    existingUser,
  );
  if (result === 'forbidden') {
    throw new HttpError(403, 'You are not a member of that list');
  }
  return json({ invited: contact.hint, joined: existingUser !== null });
}

/** A new invite link for the list; the last one stops working. */
async function createLink(
  request: Request,
  env: Env,
  url: URL,
  listId: string,
) {
  const session = await requireSession(request, env);
  const code = randomToken(16);
  const link: InviteLink = {
    id: crypto.randomUUID(),
    by: session.user,
    at: Date.now(),
    expiresAt: Date.now() + LINK_LIFETIME,
    codeHash: await linkCodeHash(env, code),
  };
  if ((await lists(env).setInviteLink(session.user, listId, link)) !== 'ok') {
    throw new HttpError(403, 'You are not a member of that list');
  }
  return json({ url: `${url.origin}/join/${code}`, expiresAt: link.expiresAt });
}

async function join(request: Request, env: Env) {
  const session = await requireSession(request, env);
  const code = (await readJson(request)).code;
  if (typeof code !== 'string' || !LINK_CODE.test(code)) {
    throw new HttpError(400, 'That invite link is not right');
  }
  const joined = await lists(env).joinByLink(
    session.user,
    await linkCodeHash(env, code),
  );
  if (!joined) {
    throw new HttpError(404, 'That invite link has expired or was replaced');
  }
  return json(joined);
}

/**
 * The page an invite link opens in a browser (or from a QR code): it hands
 * the code to the app. It shows nothing about the list.
 */
function joinPage(code: string): Response {
  const appLink = `shoplist://join/${code}`;
  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Join a Shoplist list</title>
<style>
  body { font: 17px -apple-system, system-ui, sans-serif; margin: 0;
    display: grid; place-items: center; min-height: 100vh; background: #f2f2f7; }
  main { max-width: 360px; padding: 32px 24px; text-align: center; }
  a { display: block; margin-top: 24px; padding: 14px; border-radius: 12px;
    background: #007aff; color: #fff; text-decoration: none; font-weight: 600; }
  p { color: #555; }
  @media (prefers-color-scheme: dark) {
    body { background: #000; color: #fff; } p { color: #aaa; } }
</style></head>
<body><main>
  <h1>🛒 Shoplist</h1>
  <p>You've been invited to a shared shopping list.</p>
  <a href="${appLink}">Open in Shoplist</a>
  <p>Don't have the app yet? Install it, then open this link again.</p>
</main></body></html>`;
  return new Response(html, {
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}

async function sync(request: Request, env: Env) {
  if (request.headers.get('Upgrade') !== 'websocket') {
    throw new HttpError(426, 'Expected a WebSocket');
  }
  const session = await requireSession(request, env);
  const info: ConnectionInfo = {
    user: session.user,
    contactHashes: session.contactHashes,
    tokenHash: session.tokenHash,
    expiresAt: session.expiresAt,
  };
  // Always overwrite: whatever the phone sent in this header is ignored.
  const headers = new Headers(request.headers);
  headers.set(SESSION_HEADER, JSON.stringify(info));
  return lists(env).fetch(new Request(request, { headers }));
}

async function admin(request: Request, env: Env, path: string) {
  if (!env.ADMIN_TOKEN || !safeEqual(bearer(request), env.ADMIN_TOKEN)) {
    throw new HttpError(403, 'Forbidden');
  }
  if (path === '/admin/export' && request.method === 'GET') {
    return json(await lists(env).exportData());
  }
  if (path === '/admin/import' && request.method === 'PUT') {
    const body = await request.json<{ state: unknown; appliedIds: string[] }>();
    return json({ lists: await lists(env).importData(body) });
  }
  if (path === '/admin/claim' && request.method === 'POST') {
    const contact = requireContact(env, (await readJson(request)).contact);
    const owner = await directory(env).findUserByContact(
      await contactHash(env, contact),
    );
    if (!owner) {
      throw new HttpError(404, 'Nobody has signed in with that address yet');
    }
    return json({ claimed: await lists(env).claimUnowned(owner) });
  }
  throw new HttpError(404, 'Not found');
}

async function route(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const { pathname: path } = url;
  const method = request.method;

  if (path === '/auth/start' && method === 'POST') {
    return startSignIn(request, env, url);
  }
  if (path === '/auth/verify' && method === 'POST') {
    return verifySignIn(request, env, url);
  }
  if (path === '/auth/sign-out' && method === 'POST') {
    const token = bearer(request);
    if (token) {
      lists(env).closeSession(await directory(env).signOut(token));
    }
    return json({ signedOut: true });
  }
  if (path === '/me' && method === 'GET') {
    const { user, contactHint } = await requireSession(request, env);
    return json({ user, contactHint });
  }
  if (path === '/me' && method === 'PATCH') {
    const session = await requireSession(request, env);
    const raw = (await readJson(request)).name;
    const name = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : '';
    if (!name || name.length > MAX_NAME_LENGTH) {
      throw new HttpError(
        400,
        `Enter a name of up to ${MAX_NAME_LENGTH} characters`,
      );
    }
    const person: Person = await directory(env).setName(session.user.id, name);
    await lists(env).renameUser(person);
    return json({ user: person, contactHint: session.contactHint });
  }
  if (path === '/me' && method === 'DELETE') {
    const session = await requireSession(request, env);
    await lists(env).forgetUser(session.user.id);
    await directory(env).deleteUser(session.user.id);
    return json({ deleted: true });
  }
  const inviteMatch = path.match(/^\/lists\/([\w-]{1,100})\/invites$/);
  if (inviteMatch && method === 'POST') {
    return invite(request, env, inviteMatch[1]);
  }
  const linkMatch = path.match(/^\/lists\/([\w-]{1,100})\/link$/);
  if (linkMatch && method === 'POST') {
    return createLink(request, env, url, linkMatch[1]);
  }
  if (path === '/join' && method === 'POST') {
    return join(request, env);
  }
  const joinPageMatch = path.match(/^\/join\/([\w-]{16,64})$/);
  if (joinPageMatch && method === 'GET') {
    return joinPage(joinPageMatch[1]);
  }
  if (path === '/sync') {
    return sync(request, env);
  }
  if (path.startsWith('/admin/')) {
    return admin(request, env, path);
  }
  throw new HttpError(404, 'Not found');
}

export default {
  async fetch(request, env): Promise<Response> {
    try {
      return await route(request, env);
    } catch (error) {
      if (error instanceof HttpError) {
        return json({ error: error.message }, error.status);
      }
      if (error instanceof SendError) {
        return json({ error: error.message }, 502);
      }
      console.error(error);
      return json({ error: 'Something went wrong' }, 500);
    }
  },
} satisfies ExportedHandler<Env>;
