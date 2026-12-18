/**
 * @format
 */

import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { createAsyncStorage } from '@react-native-async-storage/async-storage';
import App from '../App';
import { STORAGE_NAME } from '../src/storage/launchState';

async function renderApp() {
  let renderer!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(async () => {
    renderer = ReactTestRenderer.create(<App />);
  });
  return renderer;
}

function hasText(renderer: ReactTestRenderer.ReactTestRenderer, text: string) {
  return renderer.root.findAll(node => node.props.children === text).length > 0;
}

beforeEach(async () => {
  await createAsyncStorage(STORAGE_NAME).clear();
});

// The lists screen is the only one with a Profile link.
const onLists = (app: ReactTestRenderer.ReactTestRenderer) =>
  hasText(app, 'Profile');
const onWelcome = (app: ReactTestRenderer.ReactTestRenderer) =>
  hasText(app, 'Get started');

test('shows the welcome screen on first launch', async () => {
  const app = await renderApp();
  expect(onWelcome(app)).toBe(true);
  expect(onLists(app)).toBe(false);
  await ReactTestRenderer.act(async () => app.unmount());
});

test('Get started leaves the welcome screen for the lists', async () => {
  const app = await renderApp();
  const button = app.root.find(
    node =>
      typeof node.props.onPress === 'function' &&
      node.findAll(child => child.props.children === 'Get started').length > 0,
  );
  await ReactTestRenderer.act(async () => button.props.onPress());
  expect(onLists(app)).toBe(true);
  expect(onWelcome(app)).toBe(false);
  await ReactTestRenderer.act(async () => app.unmount());
});

test('opens on the lists on every launch after the first', async () => {
  const done = await renderApp();
  await ReactTestRenderer.act(async () => done.unmount());

  for (let launch = 0; launch < 2; launch++) {
    const app = await renderApp();
    expect(onLists(app)).toBe(true);
    expect(onWelcome(app)).toBe(false);
    await ReactTestRenderer.act(async () => app.unmount());
  }
});
