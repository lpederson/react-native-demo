/**
 * The add bar and the speech hook behind its microphone, against the mocked
 * recognizer from jest.setup.js.
 */
import Voice from '@react-native-voice/voice';
import React from 'react';
import { PermissionsAndroid, Platform } from 'react-native';
import ReactTestRenderer from 'react-test-renderer';

import AddItemBar, { NOTICE_MS } from '../../src/grocery/components/AddItemBar';
import { IDLE_LIMIT_MS } from '../../src/grocery/useSpeechInput';
import {
  saveVoicePreference,
  voiceDelayFrom,
  voiceDelayOptions,
  voiceDelayToString,
} from '../../src/storage/voicePreference';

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
  const onAdd = jest.fn(() => ({
    found: added,
    alreadyOnList: [] as string[],
  }));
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

describe('Android', () => {
  beforeEach(() => {
    jest.replaceProperty(Platform, 'OS', 'android');
    jest
      .spyOn(PermissionsAndroid, 'request')
      .mockResolvedValue(PermissionsAndroid.RESULTS.GRANTED);
  });
  afterEach(() => jest.restoreAllMocks());

  test('each pause adds what was said, and listening goes on until stopped', async () => {
    const { app, onAdd, input, mic } = await setup();
    await act(() => input().props.onChangeText('bread rolls'));
    await act(() => mic().props.onPress());
    await act(() => voice.onSpeechPartialResults({ value: ['milk and'] }));
    // Android ends speech first; the final words come after.
    await act(() => voice.onSpeechEnd());
    expect(onAdd).not.toHaveBeenCalled();

    await act(() => voice.onSpeechResults({ value: ['milk and eggs'] }));
    // What was typed first is typed text: split on spaces by the parser.
    expect(onAdd).toHaveBeenNthCalledWith(1, 'bread rolls', 'text');
    expect(onAdd).toHaveBeenNthCalledWith(2, 'milk, eggs', 'voice');
    expect(input().props.value).toBe('');
    // Still listening, in a new session.
    expect(mic().props.accessibilityLabel).toBe('Stop listening');
    expect(voice.start).toHaveBeenCalledTimes(2);

    // The next phrase is shown on its own and added after its pause.
    await act(() => voice.onSpeechPartialResults({ value: ['apples'] }));
    expect(input().props.value).toBe('apples');
    await act(() => voice.onSpeechEnd());
    await act(() => voice.onSpeechResults({ value: ['apples'] }));
    expect(onAdd).toHaveBeenNthCalledWith(3, 'apples', 'voice');
    expect(voice.start).toHaveBeenCalledTimes(3);

    // Stopping adds the last phrase and does not listen again.
    await act(() => voice.onSpeechPartialResults({ value: ['pears'] }));
    await act(() => mic().props.onPress());
    expect(voice.stop).toHaveBeenCalled();
    expect(mic().props.accessibilityLabel).toBe('Speak');
    await act(() => voice.onSpeechEnd());
    await act(() => voice.onSpeechResults({ value: ['pears'] }));
    expect(onAdd).toHaveBeenNthCalledWith(4, 'pears', 'voice');
    expect(voice.start).toHaveBeenCalledTimes(3);

    // A stray repeat of the result adds nothing more.
    await act(() => voice.onSpeechResults({ value: ['pears'] }));
    expect(onAdd).toHaveBeenCalledTimes(4);
    await act(() => app.unmount());
  });

  test('silence keeps listening, until it has been quiet too long', async () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(0);
    const { app, onAdd, mic, shown } = await setup();
    await act(() => mic().props.onPress());

    // No speech: not shown, and listening goes on.
    await act(() => voice.onSpeechError({ error: { message: '7/No match' } }));
    expect(shown('7/No match')).toBe(false);
    expect(mic().props.accessibilityLabel).toBe('Stop listening');
    expect(voice.start).toHaveBeenCalledTimes(2);

    // Hearing something resets the clock.
    now.mockReturnValue(IDLE_LIMIT_MS - 1);
    await act(() => voice.onSpeechPartialResults({ value: ['tea'] }));
    await act(() => voice.onSpeechResults({ value: ['tea'] }));
    expect(onAdd).toHaveBeenCalledWith('tea', 'voice');
    now.mockReturnValue(2 * IDLE_LIMIT_MS - 2);
    await act(() => voice.onSpeechError({ error: { message: '6/No speech' } }));
    expect(voice.start).toHaveBeenCalledTimes(4);

    // A minute of nothing stops listening.
    now.mockReturnValue(2 * IDLE_LIMIT_MS);
    await act(() => voice.onSpeechError({ error: { message: '6/No speech' } }));
    expect(mic().props.accessibilityLabel).toBe('Speak');
    expect(voice.start).toHaveBeenCalledTimes(4);
    expect(shown('6/No speech')).toBe(false);
    await act(() => app.unmount());
  });

  test('a failed restart stops listening and says why', async () => {
    const { app, mic, shown } = await setup();
    await act(() => mic().props.onPress());
    voice.start.mockRejectedValueOnce(new Error('Recognizer gone'));
    await act(() => voice.onSpeechPartialResults({ value: ['jam'] }));
    await act(() => voice.onSpeechResults({ value: ['jam'] }));
    expect(shown('Recognizer gone')).toBe(true);
    expect(mic().props.accessibilityLabel).toBe('Speak');
    await act(() => app.unmount());
  });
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

test('iOS: if the recognizer ends by itself, what was heard is added and listening goes on', async () => {
  const { app, onAdd, mic } = await setup();
  await act(() => mic().props.onPress());
  await act(() => voice.onSpeechResults({ value: ['rice'] }));
  await act(() => voice.onSpeechEnd());
  expect(onAdd).toHaveBeenCalledWith('rice', 'voice');
  expect(mic().props.accessibilityLabel).toBe('Stop listening');
  expect(voice.start).toHaveBeenCalledTimes(2);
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

test('shows recognizer errors, which stop listening', async () => {
  const { app, mic, shown } = await setup();
  await act(() => mic().props.onPress());
  await act(() => voice.onSpeechError({ error: { message: '5/Client' } }));
  expect(shown('5/Client')).toBe(true);
  expect(mic().props.accessibilityLabel).toBe('Speak');
  // Late errors from a finished session are ignored.
  await act(() => voice.onSpeechError({ error: { message: '2/Late' } }));
  expect(shown('2/Late')).toBe(false);
  await act(() => mic().props.onPress());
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

describe('names already on the list', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  test('are named in a note, which goes after a while or when typing', async () => {
    const onAdd = jest
      .fn()
      .mockReturnValueOnce({ found: 3, alreadyOnList: ['eggs'] })
      .mockReturnValueOnce({ found: 2, alreadyOnList: ['milk', 'tea'] })
      .mockReturnValueOnce({ found: 3, alreadyOnList: ['a', 'b', 'c'] });
    let app!: Renderer;
    await act(() => {
      app = ReactTestRenderer.create(<AddItemBar onAdd={onAdd} />);
    });
    const shown = (text: string) =>
      app.root.findAll(node => node.props.children === text).length > 0;
    const input = () =>
      app.root.find(
        node => node.props.onChangeText && node.props.placeholder !== undefined,
      );

    await act(() => input().props.onChangeText('eggs jam ham'));
    await act(() => input().props.onSubmitEditing());
    expect(shown('eggs is already on the list.')).toBe(true);
    await act(() => jest.advanceTimersByTime(NOTICE_MS));
    expect(shown('eggs is already on the list.')).toBe(false);

    await act(() => input().props.onChangeText('milk tea'));
    await act(() => input().props.onSubmitEditing());
    expect(shown('milk and tea are already on the list.')).toBe(true);
    await act(() => input().props.onChangeText('x'));
    expect(shown('milk and tea are already on the list.')).toBe(false);

    await act(() => input().props.onSubmitEditing());
    expect(shown('a, b and c are already on the list.')).toBe(true);
    await act(() => app.unmount());
  });
});

test('suggestions: buy again when empty, matches while typing', async () => {
  const onAdd = jest.fn(() => ({ found: 1, alreadyOnList: [] }));
  const onAddNames = jest.fn(() => ({ found: 1, alreadyOnList: [] }));
  const suggest = jest.fn((query: string) =>
    query ? ['ice cream'] : ['milk', 'eggs'],
  );
  let app!: Renderer;
  await act(() => {
    app = ReactTestRenderer.create(
      <AddItemBar onAdd={onAdd} suggest={suggest} onAddNames={onAddNames} />,
    );
  });
  const shown = (text: string) =>
    app.root.findAll(node => node.props.children === text).length > 0;
  const chip = (name: string) =>
    app.root.find(node => node.props.accessibilityLabel === `Add ${name}`);
  const input = () =>
    app.root.find(
      node => node.props.onChangeText && node.props.placeholder !== undefined,
    );

  expect(shown('Buy again:')).toBe(true);
  await act(() => chip('eggs').props.onPress());
  expect(onAddNames).toHaveBeenCalledWith(['eggs']);

  // The chip replaces the word being typed; the rest stays.
  await act(() => input().props.onChangeText('2 milk ic'));
  expect(suggest).toHaveBeenLastCalledWith('ic');
  expect(shown('Buy again:')).toBe(false);
  await act(() => chip('ice cream').props.onPress());
  expect(onAddNames).toHaveBeenLastCalledWith(['ice cream']);
  expect(input().props.value).toBe('2 milk ');

  // Right after a space, nothing is offered.
  suggest.mockClear();
  expect(
    app.root.findAll(node => /^Add /.test(node.props.accessibilityLabel ?? '')),
  ).toHaveLength(0);
  await act(() => app.unmount());
});

describe('waiting longer before adding (Profile setting)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.replaceProperty(Platform, 'OS', 'android');
    jest
      .spyOn(PermissionsAndroid, 'request')
      .mockResolvedValue(PermissionsAndroid.RESULTS.GRANTED);
  });
  afterEach(async () => {
    await saveVoicePreference(0);
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test('phrases are joined, and added once it has been quiet that long', async () => {
    await saveVoicePreference(2000);
    const { app, onAdd, input, mic } = await setup();
    await act(() => mic().props.onPress());
    await act(() => voice.onSpeechPartialResults({ value: ['milk'] }));
    await act(() => voice.onSpeechResults({ value: ['milk'] }));
    // Android's pause ended the session: not added yet, still listening.
    expect(onAdd).not.toHaveBeenCalled();
    expect(voice.start).toHaveBeenCalledTimes(2);

    await act(() => jest.advanceTimersByTime(1500));
    await act(() => voice.onSpeechPartialResults({ value: ['eggs'] }));
    expect(input().props.value).toBe('milk, eggs');
    await act(() => voice.onSpeechResults({ value: ['eggs'] }));
    // The wait starts again from "eggs".
    await act(() => jest.advanceTimersByTime(1999));
    expect(onAdd).not.toHaveBeenCalled();
    await act(() => jest.advanceTimersByTime(1));
    expect(onAdd).toHaveBeenCalledWith('milk, eggs', 'voice');
    expect(input().props.value).toBe('');
    expect(mic().props.accessibilityLabel).toBe('Stop listening');
    await act(() => app.unmount());
  });

  test('a session still going is ended first (as on iPhone)', async () => {
    await saveVoicePreference(1000);
    jest.replaceProperty(Platform, 'OS', 'ios');
    const { app, onAdd, mic } = await setup();
    await act(() => mic().props.onPress());
    await act(() => voice.onSpeechResults({ value: ['bread'] }));
    await act(() => jest.advanceTimersByTime(1000));
    expect(voice.stop).toHaveBeenCalled();
    expect(onAdd).not.toHaveBeenCalled();
    await act(() => voice.onSpeechEnd());
    expect(onAdd).toHaveBeenCalledWith('bread', 'voice');
    // And listening goes on.
    expect(voice.start).toHaveBeenCalledTimes(2);
    expect(mic().props.accessibilityLabel).toBe('Stop listening');
    await act(() => app.unmount());
  });

  test('"only when you tap stop" adds everything at the end', async () => {
    await saveVoicePreference(null);
    const { app, onAdd, mic } = await setup();
    await act(() => mic().props.onPress());
    for (const phrase of ['tea', 'coffee']) {
      await act(() => voice.onSpeechPartialResults({ value: [phrase] }));
      await act(() => voice.onSpeechResults({ value: [phrase] }));
    }
    await act(() => jest.advanceTimersByTime(30_000));
    expect(onAdd).not.toHaveBeenCalled();
    // Stopped between sessions: added at once.
    await act(() => mic().props.onPress());
    expect(onAdd).toHaveBeenCalledWith('tea, coffee', 'voice');
    await act(() => app.unmount());
  });

  test('cancelling drops what was waiting', async () => {
    await saveVoicePreference(null);
    const { app, onAdd, input, mic } = await setup();
    await act(() => mic().props.onPress());
    await act(() => voice.onSpeechPartialResults({ value: ['jam'] }));
    await act(() => voice.onSpeechResults({ value: ['jam'] }));
    // Adding by hand cancels: the box's text is added once, as typed.
    await act(() => input().props.onSubmitEditing());
    await act(() => mic().props.onPress());
    await act(() => mic().props.onPress());
    expect(onAdd).toHaveBeenCalledTimes(1);
    await act(() => app.unmount());
  });

  test('the choice is read back, and odd saved values fall back', () => {
    expect(voiceDelayFrom('stop')).toBeNull();
    expect(voiceDelayFrom('3000')).toBe(3000);
    expect(voiceDelayFrom('lots')).toBe(0);
    expect(voiceDelayFrom(null)).toBe(0);
    expect(voiceDelayToString(null)).toBe('stop');
    expect(voiceDelayOptions().map(o => o.label)).toEqual([
      'As soon as you pause',
      'After 1 second of quiet',
      'After 2 seconds of quiet',
      'After 3 seconds of quiet',
      'After 5 seconds of quiet',
      'Only when you tap stop',
    ]);
    jest.replaceProperty(Platform, 'OS', 'ios');
    expect(voiceDelayOptions().at(-1)).toEqual({
      value: '0',
      label: 'Only when you tap stop',
    });
  });
});
