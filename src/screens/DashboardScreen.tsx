import {
  Pressable,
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

export default function DashboardScreen({
  onOpenLists,
  onOpenProfile,
}: {
  onOpenLists: () => void;
  onOpenProfile: () => void;
}) {
  const isDarkMode = useColorScheme() === 'dark';
  const textColor = isDarkMode ? styles.lightText : styles.darkText;

  return (
    <SafeAreaView
      style={[styles.container, isDarkMode ? styles.darkBg : styles.lightBg]}
    >
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.titleRow}>
          <Text style={[styles.title, textColor]}>Dashboard</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Profile"
            onPress={onOpenProfile}
            hitSlop={8}
            style={({ pressed }) => [
              styles.profileButton,
              isDarkMode ? styles.darkCard : styles.lightCard,
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.profileIcon}>👤</Text>
          </Pressable>
        </View>
        <Text style={styles.subtitle}>Welcome back</Text>

        <Pressable
          accessibilityRole="button"
          onPress={onOpenLists}
          style={({ pressed }) => [
            styles.card,
            styles.wideCard,
            isDarkMode ? styles.darkCard : styles.lightCard,
            pressed && styles.pressed,
          ]}
        >
          <Text style={styles.cardLabel}>Shared</Text>
          <Text style={[styles.cardValue, textColor]}>Lists ›</Text>
        </Pressable>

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
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  profileButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileIcon: { fontSize: 20 },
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
  wideCard: { width: '100%' },
  pressed: { opacity: 0.6 },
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
