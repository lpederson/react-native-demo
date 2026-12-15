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
 * Speech-to-text with the phone's own recognizer. `onTranscript` receives
 * the whole phrase heard so far each time it changes. Android stops by
 * itself after a pause; iOS keeps listening until `stop` is called.
 */
export function useSpeechInput(onTranscript: (text: string) => void) {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const onTranscriptRef = useRef(onTranscript);
  onTranscriptRef.current = onTranscript;

  useEffect(() => {
    const handleText = (e: { value?: string[] }) => {
      const text = e.value?.[0];
      if (text) {
        onTranscriptRef.current(text);
      }
    };
    Voice.onSpeechPartialResults = handleText;
    Voice.onSpeechResults = handleText;
    Voice.onSpeechEnd = () => setListening(false);
    Voice.onSpeechError = e => {
      setListening(false);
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
      const locale = Intl.DateTimeFormat().resolvedOptions().locale;
      await Voice.start(locale);
      setListening(true);
    } catch (e) {
      setListening(false);
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  const stop = useCallback(async () => {
    setListening(false);
    try {
      await Voice.stop();
    } catch {
      // Already stopped.
    }
  }, []);

  return { listening, error, start, stop };
}
