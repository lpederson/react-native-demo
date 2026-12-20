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

/** How long to wait before trying to start again after a busy recognizer. */
export const RETRY_DELAY_MS = 500;

/**
 * Android recognizer errors that mean the service was not ready rather than
 * that it could not understand: 8 (busy) and 11 (disconnected). Both happen
 * when a new session starts while the last one is still shutting down.
 */
const NOT_READY = /^(8|11)\//;

/** Plain words for the Android errors people can actually run into. */
function errorText(message: string): string {
  if (NOT_READY.test(message)) {
    return 'Speech recognition is still busy. Please try again.';
  }
  return message;
}

/**
 * How long listening goes on with nothing heard before it stops by itself,
 * so a forgotten microphone does not stay on.
 */
export const IDLE_LIMIT_MS = 60_000;

/** Two phrases heard in separate sessions, as one: "milk, eggs". */
const joinPhrases = (a: string, b: string) => (a && b ? `${a}, ${b}` : a || b);

/**
 * Speech-to-text with the phone's own recognizer. Listening goes on until
 * `stop` or `cancel`: when the recognizer ends a session by itself (Android
 * does after every pause), a new session starts. It also stops after an
 * error, or after `IDLE_LIMIT_MS` of silence.
 *
 * - `onTranscript` receives everything heard and not yet handed over, each
 *   time it changes, to show it while the person speaks.
 * - `onFinished` receives what was heard, when `addDelayMs` says:
 *   - 0: at the end of each session (after every pause on Android; iOS
 *     goes on until `stop`).
 *   - more: once nothing has been heard for that long. Phrases from
 *     sessions in between are joined, and iOS's session is ended for it.
 *   - null: only at `stop` (or when listening stops by itself).
 *   It is not called after `cancel`, or if nothing was heard.
 *
 * The recognizer reports the end differently per platform: Android sends
 * "speech ended" first and the final results after it, while iOS sends
 * results on every change and "speech ended" after the final one.
 */
export function useSpeechInput(
  onTranscript: (text: string) => void,
  onFinished?: (text: string) => void,
  addDelayMs: number | null = 0,
) {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const onTranscriptRef = useRef(onTranscript);
  onTranscriptRef.current = onTranscript;
  const onFinishedRef = useRef(onFinished);
  onFinishedRef.current = onFinished;
  const delay = useRef(addDelayMs);
  delay.current = addDelayMs;
  // Heard in sessions that have ended, and not handed over yet.
  const pending = useRef('');
  const quietTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The quiet time is up: hand over once the current session ends.
  const handOverAtEnd = useRef(false);
  // Whether the person wants to be listened to: from start to stop.
  const active = useRef(false);
  // When something was last heard (or listening started).
  const lastHeard = useRef(0);
  // The current session's latest phrase, and whether it has been handed over.
  const latest = useRef('');
  const done = useRef(true);
  // The locale, and whether this session has already retried a busy start.
  const locale = useRef('');
  const retried = useRef(false);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearQuietTimer = () => {
    if (quietTimer.current) {
      clearTimeout(quietTimer.current);
      quietTimer.current = null;
    }
  };

  /** Hands over what is waiting, if anything. */
  const handOver = useCallback(() => {
    clearQuietTimer();
    handOverAtEnd.current = false;
    const text = pending.current;
    pending.current = '';
    if (text) {
      onFinishedRef.current?.(text);
    }
  }, []);

  /** Stops listening for good; `message`, if any, is shown. */
  const end = useCallback((message?: string) => {
    active.current = false;
    done.current = true;
    clearQuietTimer();
    handOverAtEnd.current = false;
    setListening(false);
    if (retryTimer.current) {
      clearTimeout(retryTimer.current);
      retryTimer.current = null;
    }
    if (message) {
      setError(message);
    }
  }, []);

  /** Starts a recognizer session. */
  const begin = useCallback(async () => {
    latest.current = '';
    done.current = false;
    retried.current = false;
    await Voice.start(locale.current);
  }, []);

  useEffect(() => {
    /** The session ended: what it heard waits, or is handed over now. */
    const finish = () => {
      if (done.current) {
        return;
      }
      done.current = true;
      pending.current = joinPhrases(pending.current, latest.current);
      if (!active.current || delay.current === 0 || handOverAtEnd.current) {
        handOver();
      }
    };
    /** After the quiet time: hand over, ending iOS's session if need be. */
    const whenQuiet = () => {
      quietTimer.current = null;
      if (!active.current) {
        return;
      }
      if (!done.current && latest.current) {
        handOverAtEnd.current = true;
        Voice.stop().catch(() => {});
      } else {
        handOver();
      }
    };
    /** Starts the quiet time again from what was last heard. */
    const waitForQuiet = () => {
      clearQuietTimer();
      if (delay.current && active.current) {
        quietTimer.current = setTimeout(
          whenQuiet,
          Math.max(0, lastHeard.current + delay.current - Date.now()),
        );
      }
    };
    // The session ended by itself: listen again, unless it has been quiet
    // for too long.
    const next = () => {
      if (!active.current) {
        return;
      }
      if (Date.now() - lastHeard.current >= IDLE_LIMIT_MS) {
        handOver();
        end();
        return;
      }
      begin().catch(err =>
        end(err instanceof Error ? err.message : String(err)),
      );
    };
    const handleText = (e: { value?: string[] }) => {
      const text = e.value?.[0];
      if (text && !done.current) {
        latest.current = text;
        lastHeard.current = Date.now();
        onTranscriptRef.current(joinPhrases(pending.current, text));
        waitForQuiet();
      }
    };
    Voice.onSpeechPartialResults = handleText;
    Voice.onSpeechResults = e => {
      handleText(e);
      if (Platform.OS === 'android' && !done.current) {
        finish();
        next();
      }
    };
    Voice.onSpeechEnd = () => {
      if (Platform.OS !== 'android' && !done.current) {
        finish();
        next();
      }
    };
    Voice.onSpeechError = e => {
      if (done.current) {
        // A late report from a session already handed over or cancelled.
        return;
      }
      const message = e.error?.message ?? 'Speech recognition failed';
      // Starting again quickly can find the recognizer still shutting down.
      // If nothing was heard yet, try once more after a moment.
      if (NOT_READY.test(message) && !latest.current && !retried.current) {
        retried.current = true;
        retryTimer.current = setTimeout(() => {
          retryTimer.current = null;
          if (!active.current) {
            return;
          }
          Voice.start(locale.current).catch(err =>
            end(err instanceof Error ? err.message : String(err)),
          );
        }, RETRY_DELAY_MS);
        return;
      }
      // Android reports silence as errors 6 (no speech) and 7 (no match):
      // not worth showing, and the person may just be thinking.
      if (/^[67]\//.test(message)) {
        finish();
        if (active.current) {
          next();
        } else {
          end();
        }
        return;
      }
      // What was heard stays in the box (it was shown), to add by hand.
      pending.current = '';
      end(errorText(message));
    };
    return () => {
      active.current = false;
      clearQuietTimer();
      if (retryTimer.current) {
        clearTimeout(retryTimer.current);
      }
      Voice.destroy()
        .catch(() => {})
        .finally(() => Voice.removeAllListeners());
    };
  }, [begin, end, handOver]);

  const start = useCallback(async () => {
    setError(null);
    pending.current = '';
    try {
      if (!(await Voice.isAvailable())) {
        setError('Speech recognition is not available on this device');
        return;
      }
      if (!(await hasMicrophonePermission())) {
        setError('Microphone permission is needed to add items by voice');
        return;
      }
      active.current = true;
      lastHeard.current = Date.now();
      locale.current = Intl.DateTimeFormat().resolvedOptions().locale;
      await begin();
      setListening(true);
    } catch (e) {
      end(e instanceof Error ? e.message : String(e));
    }
  }, [begin, end]);

  /** Stops listening; what was heard still goes to `onFinished`. */
  const stop = useCallback(async () => {
    active.current = false;
    setListening(false);
    clearQuietTimer();
    if (retryTimer.current) {
      // Waiting to retry, so nothing was heard: there is nothing to finish.
      clearTimeout(retryTimer.current);
      retryTimer.current = null;
      done.current = true;
    }
    if (done.current || !latest.current) {
      // Nothing heard in this session yet: hand over what is waiting now.
      // (Words of its own that come after stopping are still added.)
      handOver();
    }
    try {
      await Voice.stop();
    } catch {
      // Already stopped.
    }
  }, [handOver]);

  /** Stops listening without calling `onFinished`. */
  const cancel = useCallback(async () => {
    pending.current = '';
    end();
    try {
      await Voice.cancel();
    } catch {
      // Already stopped.
    }
  }, [end]);

  return { listening, error, start, stop, cancel };
}
