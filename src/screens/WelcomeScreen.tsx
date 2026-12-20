import {
  Pressable,
  StyleSheet,
  Text,
  useColorScheme,
  View,
} from 'react-native';

import { useColors } from '../theme';

/** Shown on the first launch only; "Get started" goes to the lists. */
export default function WelcomeScreen({
  onContinue,
}: {
  onContinue: () => void;
}) {
  const isDarkMode = useColorScheme() === 'dark';
  const colors = useColors();

  return (
    <View
      style={[styles.container, isDarkMode ? styles.darkBg : styles.lightBg]}
    >
      <Text style={[styles.title, isDarkMode && styles.lightText]}>
        Shoplist
      </Text>
      <Text style={styles.subtitle}>
        Shopping lists you share with the people you shop with
      </Text>
      <Pressable
        accessibilityRole="button"
        onPress={onContinue}
        style={({ pressed }) => [
          styles.button,
          { backgroundColor: colors.accent },
          pressed && styles.pressed,
        ]}
      >
        <Text style={[styles.buttonText, { color: colors.accentText }]}>
          Get started
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lightBg: { backgroundColor: '#fff' },
  darkBg: { backgroundColor: '#000' },
  title: {
    fontSize: 32,
    fontWeight: 'bold',
    color: '#000',
  },
  lightText: { color: '#fff' },
  subtitle: {
    marginTop: 8,
    marginHorizontal: 32,
    textAlign: 'center',
    fontSize: 16,
    color: '#888',
  },
  button: {
    marginTop: 40,
    paddingVertical: 14,
    paddingHorizontal: 40,
    borderRadius: 12,
  },
  pressed: { opacity: 0.7 },
  buttonText: { fontSize: 17, fontWeight: '600' },
});
