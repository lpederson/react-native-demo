import Voice from '@react-native-voice/voice';
import { useCallback, useEffect, useRef, useState } from 'react';
import { PermissionsAndroid, Platform } from 'react-native';

async function hasMicrophonePermission(): Promise<boolean> {
  if (Platform.OS !== 'android') {
    // iOS asks for microphone and speech access itself on first use.
    return true;
  }
  const result = await PermissionsAndroid.request(
    PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
    {
      title: 'Microphone',
      message: 'Allow the microphone so you can add groceries by voice.',
      buttonPositive: 'Allow',
    },
  );
  return result === PermissionsAndroid.RESULTS.GRANTED;
}

/**
 * Speech-to-text with the phone's own recognizer.
 *
 * - `onTranscript` receives the whole phrase heard so far each time it
 *   changes, to show it while the person speaks.
 * - `onFinished` receives the final phrase once the session is over: Android
 *   ends it after a pause; on iOS it ends when `stop` is called. It is not
 *   called after `cancel`, an error, or if nothing was heard.
 *
 * The recognizer reports the end differently per platform: Android sends
 * "speech ended" first and the final results after it, while iOS sends
 * results on every change and "speech ended" after the final one.
 */
export function useSpeechInput(
  onTranscript: (text: string) => void,
  onFinished?: (text: string) => void,
) {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const onTranscriptRef = useRef(onTranscript);
  onTranscriptRef.current = onTranscript;
  const onFinishedRef = useRef(onFinished);
  onFinishedRef.current = onFinished;
  // This session's latest phrase, and whether it has been handed over.
  const latest = useRef('');
  const done = useRef(true);

  useEffect(() => {
    const finish = () => {
      if (done.current) {
        return;
      }
      done.current = true;
      if (latest.current) {
        onFinishedRef.current?.(latest.current);
      }
    };
    const handleText = (e: { value?: string[] }) => {
      const text = e.value?.[0];
      if (text && !done.current) {
        latest.current = text;
        onTranscriptRef.current(text);
      }
    };
    Voice.onSpeechPartialResults = handleText;
    Voice.onSpeechResults = e => {
      handleText(e);
      if (Platform.OS === 'android') {
        finish();
      }
    };
    Voice.onSpeechEnd = () => {
      setListening(false);
      if (Platform.OS !== 'android') {
        finish();
      }
    };
    Voice.onSpeechError = e => {
      setListening(false);
      done.current = true;
      // Android reports silence as errors 6 (no speech) and 7 (no match);
      // they are not worth showing.
      const message = e.error?.message ?? 'Speech recognition failed';
      if (!/^[67]\//.test(message)) {
        setError(message);
      }
    };
    return () => {
      Voice.destroy()
        .catch(() => {})
        .finally(() => Voice.removeAllListeners());
    };
  }, []);

  const start = useCallback(async () => {
    setError(null);
    try {
      if (!(await Voice.isAvailable())) {
        setError('Speech recognition is not available on this device');
        return;
      }
      if (!(await hasMicrophonePermission())) {
        setError('Microphone permission is needed to add items by voice');
        return;
      }
      latest.current = '';
      done.current = false;
      const locale = Intl.DateTimeFormat().resolvedOptions().locale;
      await Voice.start(locale);
      setListening(true);
    } catch (e) {
      done.current = true;
      setListening(false);
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  /** Stops listening; what was heard still goes to `onFinished`. */
  const stop = useCallback(async () => {
    setListening(false);
    try {
      await Voice.stop();
    } catch {
      // Already stopped.
    }
  }, []);

  /** Stops listening without calling `onFinished`. */
  const cancel = useCallback(async () => {
    done.current = true;
    setListening(false);
    try {
      await Voice.cancel();
    } catch {
      // Already stopped.
    }
  }, []);

  return { listening, error, start, stop, cancel };
}
