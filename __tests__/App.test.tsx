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

test('shows the hello screen on first launch', async () => {
  const app = await renderApp();
  expect(hasText(app, 'Hello, World!')).toBe(true);
  expect(hasText(app, 'Dashboard')).toBe(false);
});

test('shows the dashboard on every launch after the first', async () => {
  const done = await renderApp();
  await ReactTestRenderer.act(async () => done.unmount());

  for (let launch = 0; launch < 2; launch++) {
    const app = await renderApp();
    expect(hasText(app, 'Dashboard')).toBe(true);
    expect(hasText(app, 'Hello, World!')).toBe(false);
    await ReactTestRenderer.act(async () => app.unmount());
  }
});
