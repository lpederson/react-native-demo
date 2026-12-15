/**
 * @format
 */

import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { createAsyncStorage } from '@react-native-async-storage/async-storage';
import App from '../App';
import { loadSession } from '../src/auth/sessionStore';
import { STORAGE_NAME } from '../src/storage/launchState';

const keychain = require('react-native-keychain').__store as Map<
  string,
  unknown
>;

/** A socket that never connects. */
class OfflineSocket {
  readyState = 0;
  onopen = null;
  onmessage = null;
  onclose = null;
  onerror = null;
  send() {}
  close() {}
}

type Renderer = ReactTestRenderer.ReactTestRenderer;

async function act(run: () => unknown) {
  await ReactTestRenderer.act(async () => {
    await run();
  });
}

const hasText = (app: Renderer, text: string) =>
  app.root.findAll(node => node.props.children === text).length > 0;

const findInput = (app: Renderer, label: string) =>
  app.root.find(
    node =>
      node.props.accessibilityLabel === label &&
      typeof node.props.onChangeText === 'function',
  );

async function type(app: Renderer, label: string, text: string) {
  await act(() => findInput(app, label).props.onChangeText(text));
}

async function press(app: Renderer, text: string) {
  const target = app.root.find(
    node =>
      typeof node.props.onPress === 'function' &&
      node.findAll(child => child.props.children === text).length > 0,
  );
  await act(() => target.props.onPress());
}

/** Answers like the local Worker in dev mode, for a brand-new user. */
function fakeServer() {
  const requests: { path: string; body?: Record<string, string> }[] = [];
  let name = '';
  globalThis.fetch = jest.fn(async (url: string, init: RequestInit = {}) => {
    const path = url.replace('http://localhost:8787', '');
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    requests.push({ path, body });
    let status = 200;
    let data: unknown = {};
    if (path === '/auth/start') {
      data = { kind: 'email', devCode: '123456' };
    } else if (path === '/auth/verify') {
      if (body.code === '123456') {
        data = {
          token: 'tok',
          user: { id: 'u1', name: '' },
          contactHint: 'n•••@example.com',
          isNewUser: true,
        };
      } else {
        status = 400;
        data = { error: 'That code is wrong or has expired' };
      }
    } else if (path === '/me') {
      name = body?.name ?? name;
      data = { user: { id: 'u1', name }, contactHint: 'n•••@example.com' };
    }
    return { ok: status < 400, status, json: async () => data };
  }) as unknown as typeof fetch;
  return requests;
}

beforeAll(() => {
  (globalThis as { WebSocket: unknown }).WebSocket = OfflineSocket;
});

beforeEach(async () => {
  keychain.clear();
  const settings = createAsyncStorage(STORAGE_NAME);
  await settings.clear();
  await settings.setItem('hasLaunchedBefore', 'true');
});

test('a new user signs in with a code, names themselves, and sees their lists', async () => {
  const requests = fakeServer();
  let app!: Renderer;
  await act(() => {
    app = ReactTestRenderer.create(<App />);
  });
  await press(app, 'Lists ›');
  expect(hasText(app, 'Sign in')).toBe(true);

  await type(app, 'Email or phone number', 'New@Example.com ');
  await press(app, 'Send code');
  expect(requests[0]).toEqual({
    path: '/auth/start',
    body: { contact: 'New@Example.com' },
  });
  // The local server shows the code instead of sending it.
  expect(
    app.root.findAll(
      node =>
        typeof node.props.children === 'object' &&
        String(node.props.children).includes('123456'),
    ).length,
  ).toBeGreaterThan(0);

  await type(app, 'Sign-in code', '111111');
  await press(app, 'Sign in');
  expect(hasText(app, 'That code is wrong or has expired')).toBe(true);

  await type(app, 'Sign-in code', '123456');
  await press(app, 'Sign in');
  expect(hasText(app, "What's your name?")).toBe(true);
  expect(await loadSession('local')).toMatchObject({ token: 'tok' });

  await type(app, 'Your name', 'Nina');
  await press(app, 'Continue');
  expect(requests).toContainEqual({ path: '/me', body: { name: 'Nina' } });
  expect(hasText(app, 'No lists yet. Name one below to get started.')).toBe(
    true,
  );
  await ReactTestRenderer.act(async () => app.unmount());
});
