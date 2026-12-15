import { useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { useColors } from '../../theme';
import type { GroceryList } from '../core/types';
import type { ActiveTrips } from '../localState';
import { useNameField } from '../useNameField';

interface Props {
  /** The signed-in user, to tell their own lists from shared ones. */
  userId: string;
  lists: GroceryList[];
  activeTrips: ActiveTrips;
  /** Edit mode: rename, delete and reorder instead of opening lists. */
  editing: boolean;
  onOpen: (listId: string) => void;
  onCreate: (name: string) => void;
  onRename: (listId: string, name: string) => void;
  /** Owner only. */
  onDelete: (listId: string) => void;
  /** Members who are not the owner. */
  onLeave: (listId: string) => void;
  onMove: (listId: string, direction: -1 | 1) => void;
  onSortByName: () => void;
}

function toBuyCount(list: GroceryList): number {
  return list.items.filter(item => !item.checkedOff).length;
}

/** "Shared with Sam and Alex", or null for a list only the user is on. */
function sharing(list: GroceryList, userId: string): string | null {
  const others = list.members.filter(member => member.id !== userId);
  if (others.length === 0) {
    return null;
  }
  const names = others.map(member => member.name || 'someone');
  const shown =
    names.length <= 2
      ? names.join(' and ')
      : `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`;
  return `Shared with ${shown}`;
}

export default function ListsOverview(props: Props) {
  const colors = useColors();
  const { lists, editing } = props;
  const [newName, setNewName] = useState('');

  const create = () => {
    if (newName.trim()) {
      props.onCreate(newName);
      setNewName('');
    }
  };

  const confirmLeave = (list: GroceryList) =>
    Alert.alert(
      `Leave "${list.name}"?`,
      'It disappears from your lists. The owner can invite you again.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Leave',
          style: 'destructive',
          onPress: () => props.onLeave(list.id),
        },
      ],
    );

  const confirmDelete = (list: GroceryList) =>
    Alert.alert(
      `Delete "${list.name}"?`,
      'It disappears for everyone. Its items and shopping history are kept on the server for audit.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => props.onDelete(list.id),
        },
      ],
    );

  return (
    <ScrollView
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      {lists.length === 0 ? (
        <Text style={[styles.empty, { color: colors.muted }]}>
          No lists yet. Name one below to get started.
        </Text>
      ) : (
        <View style={[styles.group, { backgroundColor: colors.card }]}>
          {lists.map((list, index) => {
            const divider = index > 0 && {
              borderTopColor: colors.border,
              borderTopWidth: StyleSheet.hairlineWidth,
            };
            if (editing) {
              return (
                <EditRow
                  key={list.id}
                  list={list}
                  isFirst={index === 0}
                  isLast={index === lists.length - 1}
                  style={divider}
                  onRename={name => props.onRename(list.id, name)}
                  onMove={direction => props.onMove(list.id, direction)}
                  isOwner={list.ownerId === props.userId}
                  onDelete={() => confirmDelete(list)}
                  onLeave={() => confirmLeave(list)}
                />
              );
            }
            const count = toBuyCount(list);
            const shared = sharing(list, props.userId);
            return (
              <Pressable
                key={list.id}
                accessibilityRole="button"
                onPress={() => props.onOpen(list.id)}
                style={({ pressed }) => [
                  styles.row,
                  divider,
                  pressed && styles.pressed,
                ]}
              >
                <View style={styles.rowText}>
                  <Text style={[styles.name, { color: colors.text }]}>
                    {list.name}
                  </Text>
                  <Text style={[styles.meta, { color: colors.muted }]}>
                    {count === 0 ? 'Nothing to buy' : `${count} to buy`}
                    {props.activeTrips[list.id] ? ' · You are shopping' : ''}
                  </Text>
                  {shared && (
                    <Text
                      numberOfLines={1}
                      style={[styles.meta, { color: colors.muted }]}
                    >
                      {shared}
                    </Text>
                  )}
                </View>
                <Text style={[styles.chevron, { color: colors.muted }]}>›</Text>
              </Pressable>
            );
          })}
        </View>
      )}

      {editing ? (
        lists.length > 1 && (
          <Pressable
            accessibilityRole="button"
            onPress={props.onSortByName}
            style={[styles.secondaryButton, { borderColor: colors.accent }]}
          >
            <Text style={[styles.secondaryText, { color: colors.accent }]}>
              Sort A–Z
            </Text>
          </Pressable>
        )
      ) : (
        <View style={styles.newRow}>
          <TextInput
            accessibilityLabel="New list name"
            value={newName}
            onChangeText={setNewName}
            placeholder="New list, e.g. Hardware store"
            placeholderTextColor={colors.muted}
            autoCapitalize="sentences"
            returnKeyType="done"
            onSubmitEditing={create}
            style={[
              styles.input,
              { color: colors.text, backgroundColor: colors.card },
            ]}
          />
          <Pressable
            accessibilityRole="button"
            disabled={!newName.trim()}
            onPress={create}
            style={[
              styles.createButton,
              { backgroundColor: colors.accent },
              !newName.trim() && styles.disabled,
            ]}
          >
            <Text style={[styles.createText, { color: colors.accentText }]}>
              Create
            </Text>
          </Pressable>
        </View>
      )}
    </ScrollView>
  );
}

function EditRow({
  list,
  isFirst,
  isLast,
  style,
  isOwner,
  onRename,
  onMove,
  onDelete,
  onLeave,
}: {
  list: GroceryList;
  isFirst: boolean;
  isLast: boolean;
  style: object | false;
  onRename: (name: string) => void;
  onMove: (direction: -1 | 1) => void;
  isOwner: boolean;
  onDelete: () => void;
  onLeave: () => void;
}) {
  const colors = useColors();
  const name = useNameField(list.name, onRename);

  const arrow = (direction: -1 | 1, disabled: boolean) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Move ${list.name} ${direction < 0 ? 'up' : 'down'}`}
      disabled={disabled}
      onPress={() => onMove(direction)}
      hitSlop={6}
      style={[styles.arrow, disabled && styles.disabled]}
    >
      <Text style={[styles.arrowText, { color: colors.accent }]}>
        {direction < 0 ? '↑' : '↓'}
      </Text>
    </Pressable>
  );

  return (
    <View style={[styles.row, style]}>
      {arrow(-1, isFirst)}
      {arrow(1, isLast)}
      <TextInput
        accessibilityLabel={`Name of ${list.name}`}
        value={name.text}
        onChangeText={name.onChangeText}
        onEndEditing={name.commit}
        returnKeyType="done"
        // An inset field, so it is clear the name can be changed.
        style={[
          styles.name,
          styles.nameInput,
          { color: colors.text, backgroundColor: colors.background },
        ]}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${isOwner ? 'Delete' : 'Leave'} ${list.name}`}
        onPress={isOwner ? onDelete : onLeave}
        hitSlop={6}
      >
        <Text style={[styles.delete, { color: colors.danger }]}>
          {isOwner ? 'Delete' : 'Leave'}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 40 },
  empty: { paddingVertical: 24, fontSize: 15, textAlign: 'center' },
  group: { borderRadius: 10, overflow: 'hidden' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 10,
  },
  pressed: { opacity: 0.5 },
  rowText: { flex: 1 },
  name: { fontSize: 17 },
  nameInput: {
    flex: 1,
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: 6,
  },
  meta: { marginTop: 2, fontSize: 13 },
  chevron: { fontSize: 24 },
  arrow: { paddingHorizontal: 4 },
  arrowText: { fontSize: 20, fontWeight: '600' },
  delete: { fontSize: 15, fontWeight: '600' },
  disabled: { opacity: 0.3 },
  newRow: { flexDirection: 'row', gap: 8, marginTop: 16 },
  input: {
    flex: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 10,
    fontSize: 17,
  },
  createButton: {
    paddingHorizontal: 16,
    borderRadius: 10,
    justifyContent: 'center',
  },
  createText: { fontSize: 17, fontWeight: '600' },
  secondaryButton: {
    marginTop: 16,
    padding: 12,
    borderRadius: 10,
    borderWidth: 1.5,
    alignItems: 'center',
  },
  secondaryText: { fontSize: 16, fontWeight: '600' },
});
