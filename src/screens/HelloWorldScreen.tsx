import { StyleSheet, Text, useColorScheme, View } from 'react-native';

export default function HelloWorldScreen() {
  const isDarkMode = useColorScheme() === 'dark';

  return (
    <View
      style={[styles.container, isDarkMode ? styles.darkBg : styles.lightBg]}
    >
      <Text style={[styles.title, isDarkMode && styles.lightText]}>
        Hello, World!
      </Text>
      <Text style={styles.subtitle}>Running on React Native</Text>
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
    fontSize: 16,
    color: '#888',
  },
});
