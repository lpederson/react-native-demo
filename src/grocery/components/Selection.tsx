import { useCallback, useEffect, useState } from 'react';
import { BackHandler, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useColors } from '../../theme';

/**
 * Selection mode for a list of rows: long-press one to start, tap to add or
 * remove, then act on them together. `ids` are the rows on screen now;
 * anything selected that has gone (removed by someone else) is dropped.
 */
export function useSelection(ids: string[], enabled = true) {
  const [selected, setSelected] = useState<Set<string> | null>(null);
  const selecting = selected !== null && enabled;
  const selectedIds = selecting ? ids.filter(id => selected.has(id)) : [];

  // Android back leaves selection mode before leaving the screen.
  useEffect(() => {
    if (!selecting) {
      return;
    }
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        setSelected(null);
        return true;
      },
    );
    return () => subscription.remove();
  }, [selecting]);

  const start = useCallback((id: string) => setSelected(new Set([id])), []);
  const toggle = useCallback(
    (id: string) =>
      setSelected(current => {
        const next = new Set(current);
        if (next.has(id)) {
          next.delete(id);
        } else {
          next.add(id);
        }
        return next;
      }),
    [],
  );
  const cancel = useCallback(() => setSelected(null), []);
  const allSelected = selecting && selectedIds.length === ids.length;
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(ids));

  return {
    selecting,
    isSelected: (id: string) => selecting && selected.has(id),
    selectedIds,
    allSelected,
    start,
    toggle,
    toggleAll,
    cancel,
  };
}

/** The tick circle on a row in selection mode. */
export function SelectCircle({ checked }: { checked: boolean }) {
  const colors = useColors();
  return (
    <View
      style={[
        styles.circle,
        checked
          ? { backgroundColor: colors.accent, borderColor: colors.accent }
          : { borderColor: colors.muted },
      ]}
    >
      {checked && (
        <Text style={[styles.tick, { color: colors.accentText }]}>✓</Text>
      )}
    </View>
  );
}

/**
 * Big, well-spaced buttons pinned to the bottom of the screen, within easy
 * reach of a thumb. Place it after the screen's ScrollView. With `onMove`,
 * the buttons take two rows.
 */
export function SelectionBar({
  count,
  allSelected,
  onToggleAll,
  onDelete,
  onMove,
  onCancel,
}: {
  count: number;
  allSelected: boolean;
  onToggleAll: () => void;
  onDelete: () => void;
  onMove?: () => void;
  onCancel: () => void;
}) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const toggleAll = (
    <Pressable
      accessibilityRole="button"
      onPress={onToggleAll}
      style={({ pressed }) => [
        styles.button,
        { borderColor: colors.accent, borderWidth: 1.5 },
        pressed && styles.pressed,
      ]}
    >
      <Text style={[styles.buttonText, { color: colors.accent }]}>
        {allSelected ? 'Select none' : 'Select all'}
      </Text>
    </Pressable>
  );
  const move = onMove && (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Move ${count} selected`}
      disabled={count === 0}
      onPress={onMove}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: colors.accent },
        count === 0 && styles.disabled,
        pressed && styles.pressed,
      ]}
    >
      <Text style={[styles.buttonText, { color: colors.accentText }]}>
        Move
      </Text>
    </Pressable>
  );
  const remove = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Delete ${count} selected`}
      disabled={count === 0}
      onPress={onDelete}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: colors.danger },
        count === 0 && styles.disabled,
        pressed && styles.pressed,
      ]}
    >
      <Text style={[styles.buttonText, styles.onDanger]}>Delete</Text>
    </Pressable>
  );
  const cancel = (
    <Pressable
      accessibilityRole="button"
      onPress={onCancel}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: colors.background },
        pressed && styles.pressed,
      ]}
    >
      <Text style={[styles.buttonText, { color: colors.text }]}>Cancel</Text>
    </Pressable>
  );
  return (
    <View
      style={[
        styles.bar,
        {
          backgroundColor: colors.card,
          borderTopColor: colors.border,
          paddingBottom: 18 + insets.bottom,
        },
      ]}
    >
      <Text
        accessibilityLiveRegion="polite"
        style={[styles.count, { color: colors.text }]}
      >
        {count} selected
      </Text>
      {move ? (
        <>
          <View style={styles.buttons}>
            {toggleAll}
            {cancel}
          </View>
          <View style={styles.buttons}>
            {move}
            {remove}
          </View>
        </>
      ) : (
        <View style={styles.buttons}>
          {toggleAll}
          {remove}
          {cancel}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    paddingHorizontal: 16,
    paddingTop: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },
  count: { fontSize: 17, fontWeight: '600', textAlign: 'center' },
  buttons: { flexDirection: 'row', gap: 12 },
  button: {
    flex: 1,
    minHeight: 52,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  buttonText: { fontSize: 17, fontWeight: '600' },
  onDanger: { color: '#fff' },
  disabled: { opacity: 0.35 },
  pressed: { opacity: 0.5 },
  circle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tick: { fontSize: 13, fontWeight: '800' },
});
