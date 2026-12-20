/**
 * @format
 */

import React from 'react';
import { Alert, Appearance } from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import { createAsyncStorage } from '@react-native-async-storage/async-storage';
import App from '../App';
import { saveSession } from '../src/auth/sessionStore';
import { currentServer } from '../src/grocery/config';
import { STORAGE_NAME } from '../src/storage/launchState';

async function renderApp() {
  let renderer!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(async () => {
    renderer = ReactTestRenderer.create(<App />);
  });
  return renderer;
}

/** Presses the first pressable that contains `text`. */
async function pressText(
  renderer: ReactTestRenderer.ReactTestRenderer,
  text: string,
) {
  const target = renderer.root.find(
    node =>
      typeof node.props.onPress === 'function' &&
      node.findAll(child => child.props.children === text).length > 0,
  );
  await ReactTestRenderer.act(async () => target.props.onPress());
}

const setColorScheme = jest.spyOn(Appearance, 'setColorScheme');
const keychain = require('react-native-keychain').__store as Map<
  string,
  unknown
>;

/** Answers like the local server, for a user called `name`. */
function fakeServer(name: string) {
  const requests: { method: string; url: string; body?: unknown }[] = [];
  let current = name;
  globalThis.fetch = jest.fn(async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    requests.push({ method, url, body });
    if (method === 'PATCH') {
      current = body.name;
    }
    const data = url.endsWith('/me')
      ? { user: { id: 'u1', name: current }, contactHint: 'l•••@example.com' }
      : {};
    return { ok: true, status: 200, json: async () => data };
  }) as unknown as typeof fetch;
  return requests;
}

beforeEach(async () => {
  keychain.clear();
  const storage = createAsyncStorage(STORAGE_NAME);
  await storage.clear();
  // Skip the first-launch hello screen.
  await storage.setItem('hasLaunchedBefore', 'true');
  setColorScheme.mockClear();
});

test('follows the system appearance until a choice is made', async () => {
  const app = await renderApp();
  expect(setColorScheme).toHaveBeenCalledWith('unspecified');
  await ReactTestRenderer.act(async () => app.unmount());
});

test('choosing dark applies it now and on every later launch', async () => {
  const app = await renderApp();
  await pressText(app, 'Profile');
  await pressText(app, 'Dark');
  expect(setColorScheme).toHaveBeenLastCalledWith('dark');
  await ReactTestRenderer.act(async () => app.unmount());

  setColorScheme.mockClear();
  const relaunched = await renderApp();
  expect(setColorScheme).toHaveBeenCalledWith('dark');
  await ReactTestRenderer.act(async () => relaunched.unmount());
});

test('going back to the system setting stops overriding it', async () => {
  const app = await renderApp();
  await pressText(app, 'Profile');
  await pressText(app, 'Light');
  await pressText(app, 'Use system setting');
  expect(setColorScheme).toHaveBeenLastCalledWith('unspecified');
  await ReactTestRenderer.act(async () => app.unmount());
});

test('changing the name saves it on the server', async () => {
  const requests = fakeServer('Luke');
  await saveSession('local', {
    token: 'secret',
    user: { id: 'u1', name: 'Luke' },
    contactHint: 'l•••@example.com',
  });

  const app = await renderApp();
  await pressText(app, 'Profile');
  const input = app.root.find(
    node =>
      node.props.accessibilityLabel === 'Your name' &&
      typeof node.props.onChangeText === 'function',
  );
  expect(input.props.value).toBe('Luke');
  await ReactTestRenderer.act(async () => {
    input.props.onChangeText('  Luke P ');
  });
  await ReactTestRenderer.act(async () => {
    input.props.onEndEditing();
  });

  expect(requests).toContainEqual({
    method: 'PATCH',
    url: 'http://localhost:8787/me',
    body: { name: 'Luke P' },
  });
  expect(input.props.value).toBe('Luke P');
  await ReactTestRenderer.act(async () => app.unmount());
});

test('signing out forgets the session on this phone', async () => {
  const requests = fakeServer('Luke');
  await saveSession('local', {
    token: 'secret',
    user: { id: 'u1', name: 'Luke' },
    contactHint: 'l•••@example.com',
  });
  const app = await renderApp();
  await pressText(app, 'Profile');
  const alert = jest
    .spyOn(Alert, 'alert')
    .mockImplementation((_title, _body, buttons) =>
      buttons?.find(button => button.text === 'Sign out')?.onPress?.(),
    );
  await pressText(app, 'Sign out');
  alert.mockRestore();

  expect(requests.map(r => `${r.method} ${r.url}`)).toContain(
    'POST http://localhost:8787/auth/sign-out',
  );
  expect(keychain.size).toBe(0);
  expect(
    app.root.findAll(node =>
      String(node.props.children).startsWith('Not signed in'),
    ).length,
  ).toBeGreaterThan(0);
  await ReactTestRenderer.act(async () => app.unmount());
});

test('deleting the account asks first, then signs out', async () => {
  const requests = fakeServer('Luke');
  await saveSession('local', {
    token: 'secret',
    user: { id: 'u1', name: 'Luke' },
    contactHint: 'l•••@example.com',
  });
  const app = await renderApp();
  await pressText(app, 'Profile');

  // Cancelled: nothing happens.
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await pressText(app, 'Delete account');
  expect(alert.mock.calls[0][0]).toBe('Delete your account?');
  expect(requests.some(r => r.method === 'DELETE')).toBe(false);

  alert.mockImplementation((_title, _body, buttons) =>
    buttons?.find(button => button.text === 'Delete account')?.onPress?.(),
  );
  await pressText(app, 'Delete account');
  alert.mockRestore();
  expect(requests.map(r => `${r.method} ${r.url}`)).toContain(
    'DELETE http://localhost:8787/me',
  );
  expect(keychain.size).toBe(0);
  expect(
    app.root.findAll(node =>
      String(node.props.children).startsWith('Not signed in'),
    ).length,
  ).toBeGreaterThan(0);
  await ReactTestRenderer.act(async () => app.unmount());
});

test('if the server cannot delete the account, it says so and stays signed in', async () => {
  fakeServer('Luke');
  await saveSession('local', {
    token: 'secret',
    user: { id: 'u1', name: 'Luke' },
    contactHint: 'l•••@example.com',
  });
  const app = await renderApp();
  await pressText(app, 'Profile');
  const ok = globalThis.fetch as jest.Mock;
  globalThis.fetch = jest.fn(async (url: string, init: RequestInit = {}) =>
    init.method === 'DELETE'
      ? { ok: false, status: 500, json: async () => ({ error: 'Try later' }) }
      : ok(url, init),
  ) as unknown as typeof fetch;
  const alert = jest
    .spyOn(Alert, 'alert')
    .mockImplementation((_title, _body, buttons) =>
      buttons?.find(button => button.text === 'Delete account')?.onPress?.(),
    );
  await pressText(app, 'Delete account');
  expect(alert).toHaveBeenLastCalledWith(
    'Could not delete your account',
    'Try later',
  );
  alert.mockRestore();
  expect(keychain.size).toBe(1);
  await ReactTestRenderer.act(async () => app.unmount());
});

test('debug builds can switch the lists to the live server', async () => {
  const app = await renderApp();
  await pressText(app, 'Profile');
  expect(currentServer().target).toBe('local');
  await pressText(app, 'Live (Cloudflare)');
  expect(currentServer().target).toBe('live');
  expect(await createAsyncStorage(STORAGE_NAME).getItem('syncServer')).toBe(
    'live',
  );
  await pressText(app, 'Local (this computer)');
  expect(currentServer().target).toBe('local');
  await ReactTestRenderer.act(async () => app.unmount());
});

test('grouping by section can be turned off for the app, and stays off', async () => {
  const groupingSwitch = (app: ReactTestRenderer.ReactTestRenderer) =>
    app.root.find(
      node =>
        node.props.accessibilityLabel === 'Group grocery lists by section' &&
        node.props.onValueChange,
    );
  const app = await renderApp();
  await pressText(app, 'Profile');
  expect(groupingSwitch(app).props.value).toBe(true);
  await ReactTestRenderer.act(async () =>
    groupingSwitch(app).props.onValueChange(false),
  );
  expect(groupingSwitch(app).props.value).toBe(false);
  await ReactTestRenderer.act(async () => app.unmount());

  const relaunched = await renderApp();
  await pressText(relaunched, 'Profile');
  expect(groupingSwitch(relaunched).props.value).toBe(false);
  await ReactTestRenderer.act(async () =>
    groupingSwitch(relaunched).props.onValueChange(true),
  );
  await ReactTestRenderer.act(async () => relaunched.unmount());
});

test('the pause before voice input adds items can be chosen, and is kept', async () => {
  const app = await renderApp();
  await pressText(app, 'Profile');
  const checked = (label: string) =>
    app.root.find(
      node =>
        node.props.accessibilityRole === 'radio' &&
        node.findAll(child => child.props.children === label).length > 0,
    ).props.accessibilityState.checked;
  expect(checked('Only when you tap stop')).toBe(true);
  await pressText(app, 'After 2 seconds of quiet');
  expect(checked('After 2 seconds of quiet')).toBe(true);
  expect(await createAsyncStorage(STORAGE_NAME).getItem('voiceAddDelay')).toBe(
    '2000',
  );
  await ReactTestRenderer.act(async () => app.unmount());

  const relaunched = await renderApp();
  await pressText(relaunched, 'Profile');
  expect(
    relaunched.root.find(
      node =>
        node.props.accessibilityRole === 'radio' &&
        node.findAll(
          child => child.props.children === 'After 2 seconds of quiet',
        ).length > 0,
    ).props.accessibilityState.checked,
  ).toBe(true);
  await pressText(relaunched, 'Only when you tap stop');
  await ReactTestRenderer.act(async () => relaunched.unmount());
});
