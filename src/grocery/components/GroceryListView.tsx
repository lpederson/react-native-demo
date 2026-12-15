import { useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import type { GroceryItem, InputSource } from '../core/types';
import { useNameField } from '../useNameField';
import AddItemBar from './AddItemBar';
import { SelectCircle, SelectionBar, useSelection } from './Selection';
import { useColors } from '../../theme';

interface Props {
  toBuy: GroceryItem[];
  inMyCart: GroceryItem[];
  inOtherCarts: number;
  shopping: boolean;
  /** Items others added during this trip; shown with a "New" badge. */
  newItemIds: Set<string>;
  onAdd: (text: string, source: InputSource) => number;
  onDeleteItems: (ids: string[]) => void;
  onRename: (item: GroceryItem, name: string) => void;
  onStartShopping: () => void;
  onFinishShopping: () => void;
  onCheckOff: (item: GroceryItem) => void;
  onUncheck: (item: GroceryItem) => void;
}

/**
 * One list. Outside shopping mode, tap an item to rename it, or long-press
 * to select items and delete them together. In shopping mode, tap an item
 * once it is in the cart.
 */
export default function GroceryListView(props: Props) {
  const colors = useColors();
  const { toBuy, inMyCart, inOtherCarts, shopping } = props;
  // Shopping mode has no selecting or renaming.
  const selection = useSelection(
    toBuy.map(item => item.id),
    !shopping,
  );
  const { selecting } = selection;
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const renaming = shopping || selecting ? null : renamingId;

  const startSelecting = (item: GroceryItem) => {
    setRenamingId(null);
    selection.start(item.id);
  };

  const deleteSelected = () => {
    if (selection.selectedIds.length === 0) {
      return;
    }
    props.onDeleteItems(selection.selectedIds);
    selection.cancel();
  };

  let modeBar;
  if (shopping) {
    modeBar = (
      <>
        {/* Same size and place as Start shopping, filled while shopping. */}
        <Pressable
          accessibilityRole="button"
          accessibilityHint="Saves what is in your cart to the history"
          onPress={props.onFinishShopping}
          style={({ pressed }) => [
            styles.startButton,
            { borderColor: colors.shopping, backgroundColor: colors.shopping },
            pressed && styles.pressed,
          ]}
        >
          <Text style={[styles.startText, styles.onShopping]}>
            Done shopping
          </Text>
        </Pressable>
        <Text style={[styles.shoppingHint, { color: colors.shopping }]}>
          Tap an item once it's in your cart.
        </Text>
      </>
    );
  } else if (selecting) {
    modeBar = (
      <Text style={[styles.selectHint, { color: colors.muted }]}>
        Tap items to select them.
      </Text>
    );
  } else {
    modeBar = (
      <Pressable
        accessibilityRole="button"
        onPress={props.onStartShopping}
        style={[styles.startButton, { borderColor: colors.shopping }]}
      >
        <Text style={[styles.startText, { color: colors.shopping }]}>
          Start shopping
        </Text>
      </Pressable>
    );
  }

  const selectionBar = selecting && (
    <SelectionBar
      count={selection.selectedIds.length}
      allSelected={selection.allSelected}
      onToggleAll={selection.toggleAll}
      onDelete={deleteSelected}
      onCancel={selection.cancel}
    />
  );

  return (
    <View style={styles.container}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        {!selecting && <AddItemBar onAdd={props.onAdd} />}
        {modeBar}

        <View style={[styles.list, { backgroundColor: colors.card }]}>
          {toBuy.length === 0 ? (
            <Text style={[styles.empty, { color: colors.muted }]}>
              {shopping ? 'Everything is in a cart.' : 'The list is empty.'}
            </Text>
          ) : (
            toBuy.map((item, index) => (
              <ItemRow
                key={item.id}
                item={item}
                divider={index > 0}
                isNew={props.newItemIds.has(item.id)}
                mode={
                  shopping
                    ? 'shopping'
                    : selecting
                    ? selection.isSelected(item.id)
                      ? 'selected'
                      : 'unselected'
                    : renaming === item.id
                    ? 'renaming'
                    : 'normal'
                }
                onPress={() => {
                  if (shopping) {
                    props.onCheckOff(item);
                  } else if (selecting) {
                    selection.toggle(item.id);
                  } else {
                    setRenamingId(item.id);
                  }
                }}
                onLongPress={() => startSelecting(item)}
                onRename={name => props.onRename(item, name)}
                onRenameDone={() =>
                  setRenamingId(current =>
                    current === item.id ? null : current,
                  )
                }
              />
            ))
          )}
        </View>

        {!shopping && !selecting && toBuy.length > 0 && (
          <Text style={[styles.note, { color: colors.muted }]}>
            Tap an item to rename it. Long-press to select several.
          </Text>
        )}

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
      {selectionBar}
    </View>
  );
}

type RowMode = 'normal' | 'renaming' | 'shopping' | 'selected' | 'unselected';

function ItemRow({
  item,
  divider,
  isNew,
  mode,
  onPress,
  onLongPress,
  onRename,
  onRenameDone,
}: {
  item: GroceryItem;
  divider: boolean;
  isNew: boolean;
  mode: RowMode;
  onPress: () => void;
  onLongPress: () => void;
  onRename: (name: string) => void;
  onRenameDone: () => void;
}) {
  const colors = useColors();
  const name = useNameField(item.name, onRename);
  const selectable = mode === 'selected' || mode === 'unselected';
  const rowStyle = [
    styles.row,
    divider && {
      borderTopColor: colors.border,
      borderTopWidth: StyleSheet.hairlineWidth,
    },
  ];

  if (mode === 'renaming') {
    return (
      <View style={rowStyle}>
        <TextInput
          accessibilityLabel={`Name of ${item.name}`}
          value={name.text}
          onChangeText={name.onChangeText}
          onEndEditing={() => {
            name.commit();
            onRenameDone();
          }}
          autoFocus
          selectTextOnFocus
          returnKeyType="done"
          style={[
            styles.itemName,
            styles.renameInput,
            { color: colors.text, backgroundColor: colors.background },
          ]}
        />
      </View>
    );
  }

  const hint = {
    shopping: 'Checks the item off',
    normal: 'Renames the item. Long-press to select several items.',
    selected: 'Deselects the item',
    unselected: 'Selects the item',
  }[mode];

  return (
    <Pressable
      accessibilityRole={selectable ? 'checkbox' : 'button'}
      accessibilityState={selectable ? { checked: mode === 'selected' } : {}}
      accessibilityLabel={
        isNew ? `${item.name}, new, added by ${item.addedBy.name}` : undefined
      }
      accessibilityHint={hint}
      // Screen readers have no long-press gesture; offer it as an action.
      accessibilityActions={
        mode === 'normal' ? [{ name: 'longpress', label: 'Select' }] : []
      }
      onAccessibilityAction={event => {
        if (event.nativeEvent.actionName === 'longpress') {
          onLongPress();
        }
      }}
      onPress={onPress}
      onLongPress={mode === 'normal' ? onLongPress : undefined}
      style={({ pressed }) => [rowStyle, pressed && styles.pressed]}
    >
      {mode === 'shopping' && (
        <View style={[styles.circle, { borderColor: colors.muted }]} />
      )}
      {selectable && <SelectCircle checked={mode === 'selected'} />}
      <View style={styles.rowText}>
        <View style={styles.nameRow}>
          <Text style={[styles.itemName, { color: colors.text }]}>
            {item.name}
          </Text>
          {isNew && (
            <View style={[styles.badge, { backgroundColor: colors.accent }]}>
              <Text style={[styles.badgeText, { color: colors.accentText }]}>
                New
              </Text>
            </View>
          )}
        </View>
        <Text style={[styles.meta, { color: colors.muted }]}>
          {item.source === 'voice' ? '🎤 ' : ''}
          {item.addedBy.name}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  selectHint: { marginTop: 16, fontSize: 15, textAlign: 'center' },
  renameInput: {
    flex: 1,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 6,
  },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  badge: { borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  badgeText: { fontSize: 12, fontWeight: '700' },
  content: { padding: 16, paddingBottom: 40 },
  onShopping: { color: '#fff' },
  shoppingHint: {
    marginTop: 8,
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
  },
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
  circle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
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
