import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import type { GroceryItem, InputSource } from '../core/types';
import AddItemBar from './AddItemBar';
import { useColors } from '../../theme';

interface Props {
  toBuy: GroceryItem[];
  inMyCart: GroceryItem[];
  inOtherCarts: number;
  shopping: boolean;
  onAdd: (text: string, source: InputSource) => number;
  onDelete: (item: GroceryItem) => void;
  onStartShopping: () => void;
  onFinishShopping: () => void;
  onCheckOff: (item: GroceryItem) => void;
  onUncheck: (item: GroceryItem) => void;
}

export default function GroceryListView(props: Props) {
  const colors = useColors();
  const { toBuy, inMyCart, inOtherCarts, shopping } = props;

  const confirmDelete = (item: GroceryItem) =>
    Alert.alert(`Remove "${item.name}"?`, 'It is removed for everyone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => props.onDelete(item),
      },
    ]);

  const confirmFinish = () => {
    if (inMyCart.length === 0) {
      props.onFinishShopping();
      return;
    }
    const count = `${inMyCart.length} item${inMyCart.length === 1 ? '' : 's'}`;
    Alert.alert('Done shopping?', `${count} will be saved to the history.`, [
      { text: 'Keep shopping', style: 'cancel' },
      { text: 'Done', onPress: props.onFinishShopping },
    ]);
  };

  return (
    <ScrollView
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      <AddItemBar onAdd={props.onAdd} />

      {shopping ? (
        <View style={[styles.banner, { backgroundColor: colors.shopping }]}>
          <Text style={styles.bannerText}>
            Shopping: tap an item once it's in your cart
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={confirmFinish}
            style={styles.bannerButton}
          >
            <Text style={[styles.bannerButtonText, { color: colors.shopping }]}>
              Done
            </Text>
          </Pressable>
        </View>
      ) : (
        <Pressable
          accessibilityRole="button"
          onPress={props.onStartShopping}
          style={[styles.startButton, { borderColor: colors.shopping }]}
        >
          <Text style={[styles.startText, { color: colors.shopping }]}>
            Start shopping
          </Text>
        </Pressable>
      )}

      <View style={[styles.list, { backgroundColor: colors.card }]}>
        {toBuy.length === 0 ? (
          <Text style={[styles.empty, { color: colors.muted }]}>
            {shopping ? 'Everything is in a cart.' : 'The list is empty.'}
          </Text>
        ) : (
          toBuy.map((item, index) => (
            <Pressable
              key={item.id}
              accessibilityRole="button"
              accessibilityHint={
                shopping
                  ? 'Checks the item off'
                  : 'Long-press to remove it from the list'
              }
              onPress={shopping ? () => props.onCheckOff(item) : undefined}
              onLongPress={shopping ? undefined : () => confirmDelete(item)}
              style={({ pressed }) => [
                styles.row,
                index > 0 && {
                  borderTopColor: colors.border,
                  borderTopWidth: StyleSheet.hairlineWidth,
                },
                pressed && styles.pressed,
              ]}
            >
              {shopping && (
                <View style={[styles.circle, { borderColor: colors.muted }]} />
              )}
              <View style={styles.rowText}>
                <Text style={[styles.itemName, { color: colors.text }]}>
                  {item.name}
                </Text>
                <Text style={[styles.meta, { color: colors.muted }]}>
                  {item.source === 'voice' ? '🎤 ' : ''}
                  {item.addedBy.name}
                </Text>
              </View>
            </Pressable>
          ))
        )}
      </View>

      {inOtherCarts > 0 && (
        <Text style={[styles.note, { color: colors.muted }]}>
          {inOtherCarts} item{inOtherCarts === 1 ? ' is' : 's are'} in someone
          else's cart.
        </Text>
      )}

      {shopping && inMyCart.length > 0 && (
        <>
          <Text style={[styles.sectionTitle, { color: colors.muted }]}>
            IN YOUR CART ({inMyCart.length}): TAP TO PUT BACK
          </Text>
          <View style={[styles.list, { backgroundColor: colors.card }]}>
            {inMyCart.map((item, index) => (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                accessibilityHint="Puts the item back on the list"
                onPress={() => props.onUncheck(item)}
                style={({ pressed }) => [
                  styles.row,
                  index > 0 && {
                    borderTopColor: colors.border,
                    borderTopWidth: StyleSheet.hairlineWidth,
                  },
                  pressed && styles.pressed,
                ]}
              >
                <Text style={[styles.check, { color: colors.shopping }]}>
                  ✓
                </Text>
                <Text
                  style={[
                    styles.itemName,
                    styles.done,
                    { color: colors.muted },
                  ]}
                >
                  {item.name}
                </Text>
              </Pressable>
            ))}
          </View>
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 40 },
  banner: {
    marginTop: 16,
    padding: 12,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
  },
  bannerText: { flex: 1, color: '#fff', fontSize: 15, fontWeight: '600' },
  bannerButton: {
    backgroundColor: '#fff',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
  },
  bannerButtonText: { fontSize: 15, fontWeight: '700' },
  startButton: {
    marginTop: 16,
    padding: 12,
    borderRadius: 10,
    borderWidth: 1.5,
    alignItems: 'center',
  },
  startText: { fontSize: 16, fontWeight: '600' },
  list: { marginTop: 16, borderRadius: 10, overflow: 'hidden' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 12,
  },
  pressed: { opacity: 0.5 },
  rowText: { flex: 1 },
  circle: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5 },
  check: { width: 22, fontSize: 18, fontWeight: '700', textAlign: 'center' },
  itemName: { fontSize: 17 },
  done: { textDecorationLine: 'line-through' },
  meta: { marginTop: 2, fontSize: 13 },
  empty: { padding: 16, fontSize: 15, textAlign: 'center' },
  note: { marginTop: 10, fontSize: 13, textAlign: 'center' },
  sectionTitle: {
    marginTop: 24,
    marginLeft: 4,
    fontSize: 12,
    fontWeight: '600',
  },
});
