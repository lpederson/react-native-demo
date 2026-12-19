import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useColors } from '../../theme';
import type { HistoryItem, HistoryRecord } from '../core/types';
import { formatDay, formatTime, localDateKey } from '../historyGroups';
import { itemLabel } from '../parseInput';
import { SelectCircle, SelectionBar, useSelection } from './Selection';

/** When something happened: the time, plus the date if not the trip's day. */
function when(timestamp: number, tripDay: string): string {
  const day = localDateKey(timestamp);
  return day === tripDay
    ? formatTime(timestamp)
    : `${formatDay(day)}, ${formatTime(timestamp)}`;
}

/**
 * Every item from one finished shopping trip, for the audit trail. The
 * list's owner and the trip's shopper can delete items (long-press to
 * select) or the whole trip; the server keeps them, hidden.
 */
export default function TripView({
  record,
  canDelete,
  onDeleteTrip,
  onDeleteItems,
}: {
  /** Without deleted items. */
  record: HistoryRecord;
  canDelete: boolean;
  onDeleteTrip: () => void;
  onDeleteItems: (itemIds: string[]) => void;
}) {
  const colors = useColors();
  const tripDay = localDateKey(record.finishedAt);
  const selection = useSelection(
    record.items.map(item => item.id),
    canDelete,
  );
  const { selecting } = selection;

  const deleteSelected = () => {
    if (selection.selectedIds.length === 0) {
      return;
    }
    onDeleteItems(selection.selectedIds);
    selection.cancel();
  };

  const details = (item: HistoryItem) => (
    <View style={styles.itemText}>
      <Text style={[styles.itemName, { color: colors.text }]}>
        {itemLabel(item)}
      </Text>
      {item.note ? (
        <Text style={[styles.note, { color: colors.text }]}>{item.note}</Text>
      ) : null}
      <Text style={[styles.meta, { color: colors.muted }]}>
        Added by {item.addedBy.name}, {when(item.addedAt, tripDay)}
      </Text>
      <Text style={[styles.meta, { color: colors.muted }]}>
        In the cart{' '}
        {item.checkedOffBy.id !== record.shopper.id
          ? `(by ${item.checkedOffBy.name}) `
          : ''}
        at {when(item.checkedOffAt, tripDay)}
      </Text>
    </View>
  );

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={[styles.date, { color: colors.text }]}>
          {formatDay(tripDay)}
        </Text>
        <Text style={[styles.summary, { color: colors.muted }]}>
          {record.shopper.name} shopped from {when(record.startedAt, tripDay)}{' '}
          to {formatTime(record.finishedAt)} · {record.items.length} item
          {record.items.length === 1 ? '' : 's'}
        </Text>
        <View style={[styles.card, { backgroundColor: colors.card }]}>
          {record.items.map((item, index) => {
            const rowStyle = [
              styles.item,
              index > 0 && {
                borderTopColor: colors.border,
                borderTopWidth: StyleSheet.hairlineWidth,
              },
            ];
            if (!canDelete) {
              return (
                <View key={item.id} style={rowStyle}>
                  {details(item)}
                </View>
              );
            }
            const checked = selection.isSelected(item.id);
            return (
              <Pressable
                key={item.id}
                accessibilityRole={selecting ? 'checkbox' : undefined}
                accessibilityState={selecting ? { checked } : undefined}
                accessibilityHint={
                  selecting ? undefined : 'Long-press to select items to delete'
                }
                accessibilityActions={
                  selecting ? [] : [{ name: 'longpress', label: 'Select' }]
                }
                onAccessibilityAction={event => {
                  if (event.nativeEvent.actionName === 'longpress') {
                    selection.start(item.id);
                  }
                }}
                onPress={
                  selecting ? () => selection.toggle(item.id) : undefined
                }
                onLongPress={
                  selecting ? undefined : () => selection.start(item.id)
                }
                style={({ pressed }) => [rowStyle, pressed && styles.pressed]}
              >
                {selecting && <SelectCircle checked={checked} />}
                {details(item)}
              </Pressable>
            );
          })}
        </View>

        {canDelete && !selecting && (
          <>
            <Text style={[styles.hint, { color: colors.muted }]}>
              Long-press an item to select items to delete.
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityHint="Removes this trip from everyone's history"
              onPress={onDeleteTrip}
              style={({ pressed }) => [
                styles.deleteTrip,
                { borderColor: colors.danger },
                pressed && styles.pressed,
              ]}
            >
              <Text style={[styles.deleteTripText, { color: colors.danger }]}>
                Delete trip
              </Text>
            </Pressable>
          </>
        )}
      </ScrollView>
      {selecting && (
        <SelectionBar
          count={selection.selectedIds.length}
          allSelected={selection.allSelected}
          onToggleAll={selection.toggleAll}
          onDelete={deleteSelected}
          onCancel={selection.cancel}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, paddingBottom: 40 },
  date: { fontSize: 20, fontWeight: '700' },
  summary: { fontSize: 14, marginTop: 4, marginBottom: 12 },
  card: { borderRadius: 10, paddingHorizontal: 14 },
  item: {
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  itemText: { flex: 1 },
  itemName: { fontSize: 16 },
  meta: { fontSize: 12, marginTop: 2 },
  note: { fontSize: 13, marginTop: 2, fontStyle: 'italic' },
  pressed: { opacity: 0.5 },
  hint: { marginTop: 10, fontSize: 13, textAlign: 'center' },
  deleteTrip: {
    marginTop: 24,
    padding: 12,
    borderRadius: 10,
    borderWidth: 1.5,
    alignItems: 'center',
  },
  deleteTripText: { fontSize: 16, fontWeight: '600' },
});
