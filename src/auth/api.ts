import type { ServerConfig } from '../grocery/config';
import type { Person } from '../grocery/core/types';

/** A request the server answered with an error. */
export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

async function request<T>(
  server: ServerConfig,
  method: string,
  path: string,
  { token, body }: { token?: string; body?: unknown } = {},
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(server.httpUrl + path, {
      method,
      headers: {
        ...(token && { Authorization: `Bearer ${token}` }),
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'Could not reach the server. Check your connection.');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new ApiError(
      response.status,
      (data as { error?: string }).error ??
        `Request failed (${response.status})`,
    );
  }
  return data as T;
}

export interface StartResult {
  kind: 'email' | 'phone';
  /** Only from a local server in dev mode, which does not send codes. */
  devCode?: string;
}

export const startSignIn = (server: ServerConfig, contact: string) =>
  request<StartResult>(server, 'POST', '/auth/start', { body: { contact } });

export interface VerifyResult {
  token: string;
  user: Person;
  contactHint: string;
  isNewUser: boolean;
}

export const verifySignIn = (
  server: ServerConfig,
  contact: string,
  code: string,
) =>
  request<VerifyResult>(server, 'POST', '/auth/verify', {
    body: { contact, code },
  });

export const fetchMe = (server: ServerConfig, token: string) =>
  request<{ user: Person; contactHint: string }>(server, 'GET', '/me', {
    token,
  });

export const updateName = (server: ServerConfig, token: string, name: string) =>
  request<{ user: Person; contactHint: string }>(server, 'PATCH', '/me', {
    token,
    body: { name },
  });

export const signOutOnServer = (server: ServerConfig, token: string) =>
  request<unknown>(server, 'POST', '/auth/sign-out', { token });

export const inviteToList = (
  server: ServerConfig,
  token: string,
  listId: string,
  contact: string,
) =>
  request<{ invited: string; joined: boolean }>(
    server,
    'POST',
    `/lists/${encodeURIComponent(listId)}/invites`,
    { token, body: { contact } },
  );

/** Deletes the account: their name leaves every list, and they are signed out. */
export const deleteAccount = (server: ServerConfig, token: string) =>
  request<{ deleted: boolean }>(server, 'DELETE', '/me', { token });

/** A new invite link for the list (replaces the list's last one). */
export const createInviteLink = (
  server: ServerConfig,
  token: string,
  listId: string,
) =>
  request<{ url: string; expiresAt: number }>(
    server,
    'POST',
    `/lists/${encodeURIComponent(listId)}/link`,
    { token },
  );

/** Joins the list an invite link was made for. */
export const joinByLink = (server: ServerConfig, token: string, code: string) =>
  request<{ listId: string; name: string }>(server, 'POST', '/join', {
    token,
    body: { code },
  });
