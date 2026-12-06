import {
  ScrollView,
  StyleSheet,
  Text,
  useColorScheme,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

const PLACEHOLDER_CARDS = [
  { label: 'Overview', value: '—' },
  { label: 'Activity', value: '—' },
  { label: 'Messages', value: '—' },
  { label: 'Settings', value: '—' },
];

export default function DashboardScreen() {
  const isDarkMode = useColorScheme() === 'dark';
  const textColor = isDarkMode ? styles.lightText : styles.darkText;

  return (
    <SafeAreaView
      style={[styles.container, isDarkMode ? styles.darkBg : styles.lightBg]}
    >
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={[styles.title, textColor]}>Dashboard</Text>
        <Text style={styles.subtitle}>Welcome back</Text>

        <View style={styles.grid}>
          {PLACEHOLDER_CARDS.map(card => (
            <View
              key={card.label}
              style={[
                styles.card,
                isDarkMode ? styles.darkCard : styles.lightCard,
              ]}
            >
              <Text style={styles.cardLabel}>{card.label}</Text>
              <Text style={[styles.cardValue, textColor]}>{card.value}</Text>
            </View>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  lightBg: { backgroundColor: '#f2f2f7' },
  darkBg: { backgroundColor: '#000' },
  content: { padding: 20 },
  title: {
    fontSize: 32,
    fontWeight: 'bold',
  },
  darkText: { color: '#000' },
  lightText: { color: '#fff' },
  subtitle: {
    marginTop: 4,
    marginBottom: 24,
    fontSize: 16,
    color: '#888',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  card: {
    width: '48%',
    padding: 16,
    marginBottom: 16,
    borderRadius: 12,
  },
  lightCard: { backgroundColor: '#fff' },
  darkCard: { backgroundColor: '#1c1c1e' },
  cardLabel: {
    fontSize: 14,
    color: '#888',
  },
  cardValue: {
    marginTop: 8,
    fontSize: 24,
    fontWeight: '600',
  },
});
