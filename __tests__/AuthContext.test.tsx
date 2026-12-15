/**
 * Who is signed in: reading the saved session, checking it with the
 * server, renaming, signing out and switching servers.
 */
import React from 'react';
import ReactTestRenderer from 'react-test-renderer';

import { ApiError } from '../src/auth/api';
import { type Auth, AuthProvider, useAuth } from '../src/auth/AuthContext';
import { loadSession, saveSession } from '../src/auth/sessionStore';
import { setServerTarget } from '../src/grocery/config';

const keychain = require('react-native-keychain').__store as Map<
  string,
  unknown
>;

const luke = { id: 'u1', name: 'Luke' };
const saved = { token: 'tok', user: luke, contactHint: 'l•••' };
/** What verifying a sign-in code returns. */
const verified = (user = luke) => ({ ...saved, user, isNewUser: false });

const fetchMock = jest.fn();
globalThis.fetch = fetchMock as unknown as typeof fetch;
const reply = (status: number, body: unknown = {}) =>
  Promise.resolve({
    ok: status < 400,
    status,
    json: () => Promise.resolve(body),
  });

let auth!: Auth;
function Probe() {
  auth = useAuth();
  return null;
}

type Renderer = ReactTestRenderer.ReactTestRenderer;
const act = (run: () => unknown) =>
  ReactTestRenderer.act(async () => {
    await run();
  });
async function settle() {
  for (let i = 0; i < 3; i++) {
    await act(
      () => new Promise<void>(resolve => setTimeout(() => resolve(), 0)),
    );
  }
}
async function mount() {
  let app!: Renderer;
  await act(() => {
    app = ReactTestRenderer.create(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );
  });
  await settle();
  return app;
}

beforeEach(async () => {
  keychain.clear();
  fetchMock.mockReset();
  await setServerTarget('local');
});

test('useAuth needs the provider', () => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  expect(() =>
    ReactTestRenderer.act(() => {
      ReactTestRenderer.create(<Probe />);
    }),
  ).toThrow('useAuth must be used inside <AuthProvider>');
  jest.restoreAllMocks();
});

test('no saved session: signed out', async () => {
  const app = await mount();
  expect(auth.loading).toBe(false);
  expect(auth.session).toBeNull();
  // Renaming needs a session.
  await expect(auth.setName('Luke')).rejects.toBeInstanceOf(ApiError);
  // Signing out does nothing on the server.
  await act(() => auth.signOut());
  expect(fetchMock).not.toHaveBeenCalled();
  await act(() => app.unmount());
});

test('a saved session is refreshed from the server', async () => {
  await saveSession('local', saved);
  fetchMock.mockReturnValueOnce(
    reply(200, { user: { ...luke, name: 'Luke P' }, contactHint: 'l•••' }),
  );
  const app = await mount();
  expect(auth.session?.user.name).toBe('Luke P');
  expect((await loadSession('local'))?.user.name).toBe('Luke P');
  await act(() => app.unmount());
});

test('offline, the saved session is kept', async () => {
  await saveSession('local', saved);
  fetchMock.mockRejectedValueOnce(new TypeError('Network request failed'));
  const app = await mount();
  expect(auth.session).toEqual(saved);
  await act(() => app.unmount());
});

test('a session the server refuses is forgotten', async () => {
  await saveSession('local', saved);
  fetchMock.mockReturnValueOnce(reply(401, { error: 'Signed out' }));
  const app = await mount();
  expect(auth.session).toBeNull();
  expect(await loadSession('local')).toBeNull();
  await act(() => app.unmount());
});

test('signing in, naming yourself and signing out', async () => {
  const app = await mount();
  await act(() => auth.completeSignIn(verified({ ...luke, name: '' })));
  expect(auth.session?.user.name).toBe('');

  fetchMock.mockReturnValueOnce(
    reply(200, { user: luke, contactHint: 'l•••' }),
  );
  await act(() => auth.setName('Luke'));
  expect(fetchMock).toHaveBeenLastCalledWith(
    expect.stringMatching(/\/me$/),
    expect.objectContaining({ method: 'PATCH', body: '{"name":"Luke"}' }),
  );
  expect(auth.session?.user.name).toBe('Luke');

  // The server being unreachable does not stop signing out here.
  fetchMock.mockRejectedValueOnce(new TypeError('offline'));
  await act(() => auth.signOut());
  expect(auth.session).toBeNull();
  expect(await loadSession('local')).toBeNull();
  await act(() => app.unmount());
});

test('the server ending the session signs out', async () => {
  const app = await mount();
  await act(() => auth.completeSignIn(verified()));
  await act(() => auth.sessionEnded());
  await settle();
  expect(auth.session).toBeNull();
  await act(() => app.unmount());
});

test('each server has its own session', async () => {
  await saveSession('live', saved);
  fetchMock.mockReturnValue(reply(200, { user: luke, contactHint: 'l•••' }));
  const app = await mount();
  expect(auth.server.target).toBe('local');
  expect(auth.session).toBeNull();

  await act(() => auth.switchServer('live'));
  await settle();
  expect(auth.server.target).toBe('live');
  expect(auth.session?.token).toBe('tok');
  await act(() => app.unmount());
});
