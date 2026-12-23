import { useEffect, useRef, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import type { InputSource } from '../core/types';
import { transcriptToDraft } from '../parseInput';
import { wordBeingTyped } from '../suggestions';
import type { AddResult } from '../useListController';
import { useSpeechInput } from '../useSpeechInput';
import { useVoiceAddDelay } from '../../storage/voicePreference';
import { useColors } from '../../theme';

/** How long the "already on the list" notice stays. */
export const NOTICE_MS = 4_000;

/** "eggs", "eggs and milk", "eggs, milk and tea". */
function joinNames(names: string[]): string {
  return names.length < 2
    ? names.join('')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/**
 * Text box with a microphone. Typed words are separate items; a number
 * goes with the word after it ("2 milk"). While someone speaks, the box
 * shows what was heard ("milk and eggs" becomes "milk, eggs"); it is added
 * for everyone at each pause (on Android) or when they tap stop, and the
 * mic keeps listening until then. Names already on the list are skipped,
 * with a note saying so. Below the box, past items to add with one tap.
 */
export default function AddItemBar({
  onAdd,
  suggest,
  onAddNames,
  staples,
  example = 'milk, eggs, bread',
}: {
  onAdd: (text: string, source: InputSource) => AddResult;
  /** Example items for the placeholder. */
  example?: string;
  /** Past items matching what is being typed (all of them when empty). */
  suggest?: (query: string) => string[];
  /** Adds items by their exact names. */
  onAddNames?: (names: string[]) => AddResult;
  /** The list's staples not on it now, and adding them all. */
  staples?: { missing: number; onAdd: () => AddResult };
}) {
  const colors = useColors();
  const [text, setText] = useState('');
  const [source, setSource] = useState<InputSource>('text');
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!notice) {
      return;
    }
    const timer = setTimeout(() => setNotice(null), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  /** Says which names were skipped, if any. */
  const report = (...results: AddResult[]) => {
    const skipped = results.flatMap(result => result.alreadyOnList);
    setNotice(
      skipped.length
        ? `${joinNames(skipped)} ${
            skipped.length === 1 ? 'is' : 'are'
          } already on the list.`
        : null,
    );
  };
  // Text typed before the mic was tapped; speech is appended to it.
  const textBeforeSpeech = useRef('');

  const clear = () => {
    setText('');
    setSource('text');
  };

  const speech = useSpeechInput(
    transcript => {
      const draft = transcriptToDraft(transcript);
      const before = textBeforeSpeech.current.trim();
      setText(before && draft ? `${before}, ${draft}` : before || draft);
      setSource('voice');
    },
    // Finished speaking: add what was typed first, then what was said.
    transcript => {
      const draft = transcriptToDraft(transcript);
      if (!draft) {
        return;
      }
      const before = textBeforeSpeech.current.trim();
      const typed = before ? [onAdd(before, 'text')] : [];
      report(...typed, onAdd(draft, 'voice'));
      textBeforeSpeech.current = '';
      clear();
    },
    // How long a pause before it is added: set in Profile.
    useVoiceAddDelay(),
  );

  const toggleMic = () => {
    if (speech.listening) {
      speech.stop();
    } else {
      textBeforeSpeech.current = text;
      speech.start();
    }
  };

  const submit = () => {
    if (speech.listening) {
      // Added here, so the recognizer's final result must not add it again.
      speech.cancel();
    }
    const result = onAdd(text, source);
    report(result);
    if (result.found > 0) {
      clear();
    }
  };

  // While typing: past items starting with the word being typed. With an
  // empty box: what is bought most often.
  const query = wordBeingTyped(text);
  const suggestions =
    suggest && onAddNames && !speech.listening && (query || !text)
      ? suggest(query)
      : [];
  const showStaples =
    !!staples && staples.missing > 0 && !text && !speech.listening;
  const addSuggestion = (name: string) => {
    report(onAddNames!([name]));
    setText(text.slice(0, text.length - query.length));
  };

  return (
    <View>
      <View style={styles.row}>
        <TextInput
          value={text}
          onChangeText={value => {
            setText(value);
            setNotice(null);
            if (!value) {
              setSource('text');
            }
          }}
          placeholder={
            speech.listening ? 'Listening…' : `Add items, e.g. ${example}`
          }
          placeholderTextColor={colors.muted}
          returnKeyType="done"
          onSubmitEditing={submit}
          submitBehavior="submit"
          style={[
            styles.input,
            { color: colors.text, backgroundColor: colors.card },
          ]}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={speech.listening ? 'Stop listening' : 'Speak'}
          onPress={toggleMic}
          style={[
            styles.iconButton,
            {
              backgroundColor: speech.listening ? colors.danger : colors.card,
            },
          ]}
        >
          <Text
            style={[
              styles.iconText,
              { color: speech.listening ? colors.accentText : colors.accent },
            ]}
          >
            {speech.listening ? '■' : '🎤'}
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          disabled={!text.trim()}
          onPress={submit}
          style={[
            styles.addButton,
            { backgroundColor: colors.accent },
            !text.trim() && styles.disabled,
          ]}
        >
          <Text style={[styles.addText, { color: colors.accentText }]}>
            Add
          </Text>
        </Pressable>
      </View>
      {speech.error && (
        <Text style={[styles.error, { color: colors.danger }]}>
          {speech.error}
        </Text>
      )}
      {notice && (
        <Text
          accessibilityLiveRegion="polite"
          style={[styles.notice, { color: colors.muted }]}
        >
          {notice}
        </Text>
      )}
      {(suggestions.length > 0 || showStaples) && (
        <ScrollView
          horizontal
          keyboardShouldPersistTaps="handled"
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chips}
        >
          {showStaples && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Add ${staples!.missing} staple${
                staples!.missing === 1 ? '' : 's'
              }`}
              onPress={() => report(staples!.onAdd())}
              style={({ pressed }) => [
                styles.chip,
                { backgroundColor: colors.accent, borderColor: colors.accent },
                pressed && styles.pressed,
              ]}
            >
              <Text style={[styles.chipText, { color: colors.accentText }]}>
                🔁 Staples ({staples!.missing})
              </Text>
            </Pressable>
          )}
          {!text && suggestions.length > 0 && (
            <Text style={[styles.chipsLabel, { color: colors.muted }]}>
              Buy again:
            </Text>
          )}
          {suggestions.map(name => (
            <Pressable
              key={name}
              accessibilityRole="button"
              accessibilityLabel={`Add ${name}`}
              onPress={() => addSuggestion(name)}
              style={({ pressed }) => [
                styles.chip,
                { backgroundColor: colors.card, borderColor: colors.border },
                pressed && styles.pressed,
              ]}
            >
              <Text style={[styles.chipText, { color: colors.accent }]}>
                + {name}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  input: {
    flex: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 10,
    fontSize: 17,
  },
  iconButton: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconText: { fontSize: 20 },
  addButton: {
    paddingHorizontal: 16,
    height: 46,
    borderRadius: 10,
    justifyContent: 'center',
  },
  disabled: { opacity: 0.4 },
  addText: { fontSize: 17, fontWeight: '600' },
  error: { marginTop: 6, fontSize: 13 },
  notice: { marginTop: 6, fontSize: 13 },
  chips: { marginTop: 10, gap: 8, alignItems: 'center' },
  chipsLabel: { fontSize: 13 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
  },
  chipText: { fontSize: 15 },
  pressed: { opacity: 0.5 },
});
