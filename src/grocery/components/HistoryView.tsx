import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { HistoryRecord } from '../core/types';
import { formatDay, formatTime, groupHistoryByDay } from '../historyGroups';
import { itemLabel } from '../parseInput';
import { useColors } from '../../theme';

/** Items shown on each trip's card; the rest are on the trip's own page. */
export const PREVIEW_ITEMS = 3;

/**
 * Finished shopping trips, grouped by date. A date with several trips shows
 * each trip's time so they can be told apart. Tap a trip for all its items.
 * With `listNames`, trips from several lists are shown together, each
 * labelled with its list.
 */
export default function HistoryView({
  history,
  listNames,
  onOpenTrip,
}: {
  history: HistoryRecord[];
  /** The list each trip is from, by trip id. */
  listNames?: Map<string, string>;
  onOpenTrip: (tripId: string) => void;
}) {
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
          {day.records.map(record => {
            const hidden = record.items.length - PREVIEW_ITEMS;
            const listName = listNames?.get(record.id);
            const summary = `${listName ? `${listName} · ` : ''}${
              day.showTimes ? `${formatTime(record.finishedAt)} · ` : ''
            }${record.shopper.name} · ${record.items.length} item${
              record.items.length === 1 ? '' : 's'
            }`;
            return (
              <Pressable
                key={record.id}
                accessibilityRole="button"
                accessibilityLabel={summary}
                accessibilityHint="Shows every item from this trip"
                onPress={() => onOpenTrip(record.id)}
                style={({ pressed }) => [
                  styles.card,
                  { backgroundColor: colors.card },
                  pressed && styles.pressed,
                ]}
              >
                <View style={styles.titleRow}>
                  <Text style={[styles.tripTitle, { color: colors.muted }]}>
                    {summary}
                  </Text>
                  <Text style={[styles.chevron, { color: colors.muted }]}>
                    ›
                  </Text>
                </View>
                {record.items.slice(0, PREVIEW_ITEMS).map(item => (
                  <View key={item.id} style={styles.item}>
                    <Text style={[styles.itemName, { color: colors.text }]}>
                      {itemLabel(item)}
                    </Text>
                    <Text style={[styles.meta, { color: colors.muted }]}>
                      Added by {item.addedBy.name}
                      {item.checkedOffBy.id !== record.shopper.id
                        ? `, checked off by ${item.checkedOffBy.name}`
                        : ''}
                    </Text>
                  </View>
                ))}
                {hidden > 0 && (
                  <Text style={[styles.more, { color: colors.accent }]}>
                    +{hidden} more
                  </Text>
                )}
              </Pressable>
            );
          })}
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
  pressed: { opacity: 0.6 },
  titleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  tripTitle: { fontSize: 13, fontWeight: '600', flexShrink: 1 },
  chevron: { fontSize: 20 },
  more: { fontSize: 14, fontWeight: '600', paddingTop: 6 },
  item: { paddingVertical: 4 },
  itemName: { fontSize: 16 },
  meta: { fontSize: 12, marginTop: 1 },
});
