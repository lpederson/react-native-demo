import { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { useColors } from '../../theme';

/**
 * Asks a new account for a name, so the list and history can show who did
 * what. It can be changed later on the profile screen.
 */
export default function NamePrompt({
  onSave,
}: {
  /** May reject with an Error whose message is shown. */
  onSave: (name: string) => void | Promise<void>;
}) {
  const colors = useColors();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canSave = name.trim().length > 0 && !busy;

  const save = async () => {
    if (!canSave) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSave(name.trim());
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not save.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.container}>
      <Text style={[styles.title, { color: colors.text }]}>
        What's your name?
      </Text>
      <Text style={[styles.hint, { color: colors.muted }]}>
        Everyone sharing the list sees who added and checked off each item. You
        can change it later in your profile.
      </Text>
      <TextInput
        accessibilityLabel="Your name"
        value={name}
        onChangeText={setName}
        placeholder="Your name"
        placeholderTextColor={colors.muted}
        autoFocus
        autoCapitalize="words"
        returnKeyType="done"
        onSubmitEditing={save}
        style={[
          styles.input,
          { color: colors.text, backgroundColor: colors.card },
        ]}
      />
      <Pressable
        accessibilityRole="button"
        disabled={!canSave}
        onPress={save}
        style={[
          styles.button,
          { backgroundColor: colors.accent },
          !canSave && styles.disabled,
        ]}
      >
        {busy ? (
          <ActivityIndicator color={colors.accentText} />
        ) : (
          <Text style={[styles.buttonText, { color: colors.accentText }]}>
            Continue
          </Text>
        )}
      </Pressable>
      {error && (
        <Text style={[styles.error, { color: colors.danger }]}>{error}</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { padding: 20 },
  title: { fontSize: 22, fontWeight: '600' },
  hint: { marginTop: 6, fontSize: 15 },
  input: {
    marginTop: 20,
    padding: 14,
    borderRadius: 10,
    fontSize: 17,
  },
  button: {
    marginTop: 12,
    padding: 14,
    borderRadius: 10,
    alignItems: 'center',
  },
  disabled: { opacity: 0.4 },
  error: { marginTop: 12, fontSize: 15 },
  buttonText: { fontSize: 17, fontWeight: '600' },
});
