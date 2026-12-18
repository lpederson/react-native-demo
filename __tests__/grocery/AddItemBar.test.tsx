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
  cancel: jest.Mock;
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

test('shows what is heard; adding early cancels, so nothing is added twice', async () => {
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

  await act(() => input().props.onSubmitEditing());
  expect(voice.cancel).toHaveBeenCalled();
  expect(onAdd).toHaveBeenCalledTimes(1);
  expect(onAdd).toHaveBeenCalledWith('bread, milk, eggs', 'voice');
  // The recognizer's late final result is ignored.
  await act(() => voice.onSpeechResults({ value: ['milk and eggs'] }));
  await act(() => voice.onSpeechEnd());
  expect(onAdd).toHaveBeenCalledTimes(1);
  expect(input().props.value).toBe('');

  await act(() => app.unmount());
  expect(voice.destroy).toHaveBeenCalled();
  expect(voice.removeAllListeners).toHaveBeenCalled();
});

test('Android: the final result is added once speech has finished', async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  jest
    .spyOn(PermissionsAndroid, 'request')
    .mockResolvedValue(PermissionsAndroid.RESULTS.GRANTED);
  const { app, onAdd, input, mic } = await setup();
  await act(() => input().props.onChangeText('bread rolls'));
  await act(() => mic().props.onPress());
  await act(() => voice.onSpeechPartialResults({ value: ['milk and'] }));
  // Android ends speech first; the final words come after.
  await act(() => voice.onSpeechEnd());
  expect(onAdd).not.toHaveBeenCalled();
  expect(mic().props.accessibilityLabel).toBe('Speak');

  await act(() => voice.onSpeechResults({ value: ['milk and eggs'] }));
  // What was typed first is typed text: split on spaces by the parser.
  expect(onAdd).toHaveBeenNthCalledWith(1, 'bread rolls', 'text');
  expect(onAdd).toHaveBeenNthCalledWith(2, 'milk, eggs', 'voice');
  expect(input().props.value).toBe('');

  // A stray repeat of the result adds nothing more.
  await act(() => voice.onSpeechResults({ value: ['milk and eggs'] }));
  expect(onAdd).toHaveBeenCalledTimes(2);
  await act(() => app.unmount());
  jest.restoreAllMocks();
});

test('iOS: what was heard is added when listening stops', async () => {
  const { app, onAdd, input, mic } = await setup();
  await act(() => mic().props.onPress());
  // iOS sends results on every change: not finished yet.
  await act(() => voice.onSpeechResults({ value: ['apples'] }));
  expect(onAdd).not.toHaveBeenCalled();
  expect(input().props.value).toBe('apples');

  voice.stop.mockRejectedValueOnce(new Error('already stopped'));
  await act(() => mic().props.onPress());
  expect(voice.stop).toHaveBeenCalled();
  await act(() => voice.onSpeechResults({ value: ['apples and pears'] }));
  await act(() => voice.onSpeechEnd());
  expect(onAdd).toHaveBeenCalledTimes(1);
  expect(onAdd).toHaveBeenCalledWith('apples, pears', 'voice');
  expect(input().props.value).toBe('');
  expect(mic().props.accessibilityLabel).toBe('Speak');
  await act(() => app.unmount());
});

test('nothing is added when nothing was heard, or after an error', async () => {
  const { app, onAdd, input, mic } = await setup();
  await act(() => mic().props.onPress());
  await act(() => voice.onSpeechEnd());
  expect(onAdd).not.toHaveBeenCalled();

  // An error keeps what was heard in the box, to add by hand.
  await act(() => mic().props.onPress());
  await act(() => voice.onSpeechPartialResults({ value: ['cheese'] }));
  await act(() => voice.onSpeechError({ error: { message: '2/Network' } }));
  await act(() => voice.onSpeechEnd());
  expect(onAdd).not.toHaveBeenCalled();
  expect(input().props.value).toBe('cheese');

  // Clearing the box makes the next entry typed again.
  await act(() => input().props.onChangeText(''));
  await act(() => input().props.onChangeText('x y'));
  await act(() => input().props.onSubmitEditing());
  expect(onAdd).toHaveBeenCalledWith('x y', 'text');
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

describe('when the recognizer is still busy from the last session', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  test('tries once more, then explains', async () => {
    const { app, onAdd, mic, shown } = await setup();
    await act(() => mic().props.onPress());
    expect(voice.start).toHaveBeenCalledTimes(1);

    await act(() =>
      voice.onSpeechError({ error: { message: '11/Didn’t understand' } }),
    );
    expect(mic().props.accessibilityLabel).toBe('Stop listening');
    expect(shown('Speech recognition is still busy. Please try again.')).toBe(
      false,
    );
    await act(() => jest.advanceTimersByTime(500));
    expect(voice.start).toHaveBeenCalledTimes(2);

    // The retry works: speech is added as usual.
    await act(() => voice.onSpeechPartialResults({ value: ['milk'] }));
    await act(() => voice.onSpeechEnd());
    await act(() => voice.onSpeechResults({ value: ['milk'] }));
    expect(onAdd).toHaveBeenCalledWith('milk', 'voice');

    // A second busy error in one session is shown in plain words.
    await act(() => mic().props.onPress());
    await act(() => voice.onSpeechError({ error: { message: '8/Busy' } }));
    await act(() => jest.advanceTimersByTime(500));
    await act(() => voice.onSpeechError({ error: { message: '8/Busy' } }));
    expect(shown('Speech recognition is still busy. Please try again.')).toBe(
      true,
    );
    expect(mic().props.accessibilityLabel).toBe('Speak');
    await act(() => app.unmount());
  });

  test('does not retry after stop or cancel, and reports a failed retry', async () => {
    const { app, mic, input, shown } = await setup();
    await act(() => mic().props.onPress());
    await act(() => voice.onSpeechError({ error: { message: '11/x' } }));
    await act(() => mic().props.onPress()); // stop
    await act(() => jest.advanceTimersByTime(500));
    expect(voice.start).toHaveBeenCalledTimes(1);

    await act(() => mic().props.onPress());
    await act(() => voice.onSpeechError({ error: { message: '11/x' } }));
    await act(() => input().props.onChangeText('eggs'));
    await act(() => input().props.onSubmitEditing()); // cancels speech
    await act(() => jest.advanceTimersByTime(500));
    expect(voice.start).toHaveBeenCalledTimes(2);

    await act(() => mic().props.onPress());
    voice.start.mockRejectedValueOnce(new Error('Still busy'));
    await act(() => voice.onSpeechError({ error: { message: '11/x' } }));
    await act(() => jest.advanceTimersByTime(500));
    expect(shown('Still busy')).toBe(true);
    expect(mic().props.accessibilityLabel).toBe('Speak');

    // Unmounting while a retry waits does not start the recognizer.
    await act(() => mic().props.onPress());
    await act(() => voice.onSpeechError({ error: { message: '11/x' } }));
    const starts = voice.start.mock.calls.length;
    await act(() => app.unmount());
    jest.advanceTimersByTime(500);
    expect(voice.start).toHaveBeenCalledTimes(starts);
  });
});
