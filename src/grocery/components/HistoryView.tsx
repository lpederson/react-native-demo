import { ScrollView, StyleSheet, Text, View } from 'react-native';

import type { HistoryRecord } from '../core/types';
import { formatDay, formatTime, groupHistoryByDay } from '../historyGroups';
import { useColors } from '../../theme';

/**
 * Finished shopping trips, grouped by date. A date with several trips shows
 * each trip's time so they can be told apart.
 */
export default function HistoryView({ history }: { history: HistoryRecord[] }) {
  const colors = useColors();
  const days = groupHistoryByDay(history);

  if (days.length === 0) {
    return (
      <Text style={[styles.empty, { color: colors.muted }]}>
        No shopping trips yet. Items checked off in shopping mode are saved here
        when you tap Done.
      </Text>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.content}>
      {days.map(day => (
        <View key={day.dateKey} style={styles.day}>
          <Text style={[styles.date, { color: colors.text }]}>
            {formatDay(day.dateKey)}
          </Text>
          {day.records.map(record => (
            <View
              key={record.id}
              style={[styles.card, { backgroundColor: colors.card }]}
            >
              <Text style={[styles.tripTitle, { color: colors.muted }]}>
                {day.showTimes ? `${formatTime(record.finishedAt)} · ` : ''}
                {record.shopper.name} · {record.items.length} item
                {record.items.length === 1 ? '' : 's'}
              </Text>
              {record.items.map(item => (
                <View key={item.id} style={styles.item}>
                  <Text style={[styles.itemName, { color: colors.text }]}>
                    {item.name}
                  </Text>
                  <Text style={[styles.meta, { color: colors.muted }]}>
                    Added by {item.addedBy.name}
                    {item.checkedOffBy.id !== record.shopper.id
                      ? `, checked off by ${item.checkedOffBy.name}`
                      : ''}
                  </Text>
                </View>
              ))}
            </View>
          ))}
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 40 },
  empty: { padding: 32, fontSize: 15, textAlign: 'center' },
  day: { marginBottom: 20 },
  date: { fontSize: 20, fontWeight: '700', marginBottom: 8 },
  card: { borderRadius: 10, padding: 14, marginBottom: 8 },
  tripTitle: { fontSize: 13, fontWeight: '600', marginBottom: 6 },
  item: { paddingVertical: 4 },
  itemName: { fontSize: 16 },
  meta: { fontSize: 12, marginTop: 1 },
});
