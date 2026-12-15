/**
 * The add bar and the speech hook behind its microphone, against the mocked
 * recognizer from jest.setup.js.
 */
import Voice from '@react-native-voice/voice';
import React from 'react';
import { PermissionsAndroid, Platform } from 'react-native';
import ReactTestRenderer from 'react-test-renderer';

import AddItemBar from '../../src/grocery/components/AddItemBar';

const voice = Voice as unknown as {
  start: jest.Mock;
  stop: jest.Mock;
  destroy: jest.Mock;
  removeAllListeners: jest.Mock;
  isAvailable: jest.Mock;
  onSpeechPartialResults: (e: { value?: string[] }) => void;
  onSpeechResults: (e: { value?: string[] }) => void;
  onSpeechEnd: () => void;
  onSpeechError: (e: { error?: { message?: string } }) => void;
};

type Renderer = ReactTestRenderer.ReactTestRenderer;
const act = (run: () => unknown) =>
  ReactTestRenderer.act(async () => {
    await run();
  });

async function setup(added = 1) {
  const onAdd = jest.fn(() => added);
  let app!: Renderer;
  await act(() => {
    app = ReactTestRenderer.create(<AddItemBar onAdd={onAdd} />);
  });
  const input = () =>
    app.root.find(
      node => node.props.onChangeText && node.props.placeholder !== undefined,
    );
  const mic = () =>
    app.root.find(
      node =>
        node.props.onPress &&
        /^(Speak|Stop listening)$/.test(node.props.accessibilityLabel ?? ''),
    );
  const add = () =>
    app.root.find(
      node =>
        node.props.onPress &&
        node.findAll(child => child.props.children === 'Add').length > 0,
    );
  const shown = (text: string) =>
    app.root.findAll(node => node.props.children === text).length > 0;
  return { app, onAdd, input, mic, add, shown };
}

beforeEach(() => {
  jest.clearAllMocks();
  voice.isAvailable.mockResolvedValue(1);
  voice.start.mockResolvedValue(undefined);
  voice.stop.mockResolvedValue(undefined);
  voice.destroy.mockResolvedValue(undefined);
});

test('adds typed items and clears the box', async () => {
  const { app, onAdd, input, add } = await setup();
  await act(() => input().props.onChangeText('milk, eggs'));
  await act(() => add().props.onPress());
  expect(onAdd).toHaveBeenCalledWith('milk, eggs', 'text');
  expect(input().props.value).toBe('');
  await act(() => app.unmount());
});

test('keeps the text when nothing could be added', async () => {
  const { app, input } = await setup(0);
  await act(() => input().props.onChangeText(' , '));
  await act(() => input().props.onSubmitEditing());
  expect(input().props.value).toBe(' , ');
  await act(() => app.unmount());
});

test('speech fills the box after what was typed, as voice input', async () => {
  const { app, onAdd, input, mic } = await setup();
  await act(() => input().props.onChangeText('bread'));
  await act(() => mic().props.onPress());
  expect(voice.start).toHaveBeenCalled();
  expect(mic().props.accessibilityLabel).toBe('Stop listening');
  expect(input().props.placeholder).toBe('Listening…');

  await act(() => voice.onSpeechPartialResults({ value: ['milk and eggs'] }));
  expect(input().props.value).toBe('bread, milk, eggs');
  // Empty results are ignored.
  await act(() => voice.onSpeechResults({ value: [] }));
  expect(input().props.value).toBe('bread, milk, eggs');

  // Adding while listening stops the recognizer.
  await act(() => input().props.onSubmitEditing());
  expect(voice.stop).toHaveBeenCalled();
  expect(onAdd).toHaveBeenCalledWith('bread, milk, eggs', 'voice');
  await act(() => app.unmount());
  expect(voice.destroy).toHaveBeenCalled();
  expect(voice.removeAllListeners).toHaveBeenCalled();
});

test('the mic button stops listening, and so does the end of speech', async () => {
  const { app, input, mic } = await setup();
  await act(() => mic().props.onPress());
  await act(() => voice.onSpeechResults({ value: ['apples'] }));
  expect(input().props.value).toBe('apples');
  voice.stop.mockRejectedValueOnce(new Error('already stopped'));
  await act(() => mic().props.onPress());
  expect(mic().props.accessibilityLabel).toBe('Speak');

  await act(() => mic().props.onPress());
  await act(() => voice.onSpeechEnd());
  expect(mic().props.accessibilityLabel).toBe('Speak');

  // Clearing the box makes the next entry typed again.
  await act(() => input().props.onChangeText(''));
  await act(() => app.unmount());
});

test('shows recognizer errors, but not silence', async () => {
  const { app, mic, shown } = await setup();
  await act(() => mic().props.onPress());
  await act(() => voice.onSpeechError({ error: { message: '7/No match' } }));
  expect(mic().props.accessibilityLabel).toBe('Speak');
  expect(shown('7/No match')).toBe(false);

  await act(() => voice.onSpeechError({ error: { message: '5/Client' } }));
  expect(shown('5/Client')).toBe(true);
  await act(() => voice.onSpeechError({}));
  expect(shown('Speech recognition failed')).toBe(true);
  await act(() => app.unmount());
});

test('explains when speech cannot start', async () => {
  const { app, mic, shown } = await setup();
  voice.isAvailable.mockResolvedValueOnce(0);
  await act(() => mic().props.onPress());
  expect(shown('Speech recognition is not available on this device')).toBe(
    true,
  );

  voice.start.mockRejectedValueOnce(new Error('Recognizer busy'));
  await act(() => mic().props.onPress());
  expect(shown('Recognizer busy')).toBe(true);
  expect(mic().props.accessibilityLabel).toBe('Speak');

  voice.start.mockRejectedValueOnce('odd failure');
  await act(() => mic().props.onPress());
  expect(shown('odd failure')).toBe(true);
  await act(() => app.unmount());
});

test('asks for the microphone on Android', async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  const request = jest
    .spyOn(PermissionsAndroid, 'request')
    .mockResolvedValueOnce(PermissionsAndroid.RESULTS.DENIED)
    .mockResolvedValueOnce(PermissionsAndroid.RESULTS.GRANTED);
  const { app, mic, shown } = await setup();

  await act(() => mic().props.onPress());
  expect(shown('Microphone permission is needed to add items by voice')).toBe(
    true,
  );
  expect(voice.start).not.toHaveBeenCalled();

  await act(() => mic().props.onPress());
  expect(voice.start).toHaveBeenCalled();
  expect(request).toHaveBeenCalledTimes(2);
  await act(() => app.unmount());
  jest.restoreAllMocks();
});
