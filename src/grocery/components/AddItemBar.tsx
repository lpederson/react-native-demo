import { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import type { InputSource } from '../core/types';
import { transcriptToDraft } from '../parseInput';
import { useSpeechInput } from '../useSpeechInput';
import { useColors } from '../../theme';

/**
 * Text box with a microphone. Speech fills the box ("milk and eggs" becomes
 * "milk, eggs") so the transcription can be fixed before it is added for
 * everyone.
 */
export default function AddItemBar({
  onAdd,
}: {
  onAdd: (text: string, source: InputSource) => number;
}) {
  const colors = useColors();
  const [text, setText] = useState('');
  const [source, setSource] = useState<InputSource>('text');
  // Text typed before the mic was tapped; speech is appended to it.
  const textBeforeSpeech = useRef('');

  const speech = useSpeechInput(transcript => {
    const draft = transcriptToDraft(transcript);
    const before = textBeforeSpeech.current.trim();
    setText(before && draft ? `${before}, ${draft}` : before || draft);
    setSource('voice');
  });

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
      speech.stop();
    }
    if (onAdd(text, source) > 0) {
      setText('');
      setSource('text');
    }
  };

  return (
    <View>
      <View style={styles.row}>
        <TextInput
          value={text}
          onChangeText={value => {
            setText(value);
            if (!value) {
              setSource('text');
            }
          }}
          placeholder={
            speech.listening ? 'Listening…' : 'Add items, separated by commas'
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
});
