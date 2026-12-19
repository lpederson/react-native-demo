import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/**
 * Says what was just done ("3 items deleted") with an Undo button, at the
 * bottom of the screen. Shown for as long as the change can be undone.
 */
export default function UndoBar({
  label,
  onUndo,
}: {
  label: string;
  onUndo: () => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View
      accessibilityLiveRegion="polite"
      style={[styles.bar, { marginBottom: 12 + insets.bottom }]}
    >
      <Text style={styles.label} numberOfLines={2}>
        {label}
      </Text>
      <Pressable accessibilityRole="button" onPress={onUndo} hitSlop={12}>
        <Text style={styles.undo}>Undo</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 12,
    // The same in light and dark mode, so it stands out from both.
    backgroundColor: '#323232',
  },
  label: { flex: 1, color: '#fff', fontSize: 15 },
  undo: { color: '#64b5ff', fontSize: 16, fontWeight: '700' },
});
