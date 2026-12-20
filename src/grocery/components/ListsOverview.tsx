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
import {
  DEFAULT_KIND,
  kindInfo,
  kindOf,
  LIST_KINDS,
  type ListKind,
} from '../core/listKinds';
import type { GroceryList } from '../core/types';
import type { ActiveTrips } from '../localState';
import { useNameField } from '../useNameField';
import { activeShoppers } from '../useListController';
import { type ListTemplate, TEMPLATES, templateFromList } from '../templates';
import { ChoiceSheet, TemplateSheet } from './Sheet';

interface Props {
  /** The signed-in user, to tell their own lists from shared ones. */
  userId: string;
  lists: GroceryList[];
  activeTrips: ActiveTrips;
  /** Edit mode: rename, delete and reorder instead of opening lists. */
  editing: boolean;
  onOpen: (listId: string) => void;
  onCreate: (name: string, kind: ListKind) => void;
  /** Creates a list from a template (or a copy of a list). */
  onCreateFromTemplate?: (template: ListTemplate) => void;
  onRename: (listId: string, name: string) => void;
  onSetKind: (listId: string, kind: ListKind) => void;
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

/** "Sam is shopping", "Sam and Alex are shopping", or null. */
export function shoppingLabel(
  list: GroceryList,
  userId: string,
  now: number,
): string | null {
  const names = activeShoppers(list.shoppers, userId, now).map(
    shopper => shopper.person.name || 'Someone',
  );
  if (names.length === 0) {
    return null;
  }
  return names.length === 1
    ? `${names[0]} is shopping`
    : `${names.slice(0, -1).join(', ')} and ${
        names[names.length - 1]
      } are shopping`;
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
  const [newKind, setNewKind] = useState<ListKind>(DEFAULT_KIND);
  // Which type is being chosen: for the new list, or for a list in Edit.
  const [templates, setTemplates] = useState(false);
  const [choosing, setChoosing] = useState<
    { for: 'new' } | { for: 'list'; list: GroceryList } | null
  >(null);

  const create = () => {
    if (newName.trim()) {
      props.onCreate(newName, newKind);
      setNewName('');
      setNewKind(DEFAULT_KIND);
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
                  onChooseKind={() => setChoosing({ for: 'list', list })}
                  onMove={direction => props.onMove(list.id, direction)}
                  isOwner={list.ownerId === props.userId}
                  onDelete={() => confirmDelete(list)}
                  onLeave={() => confirmLeave(list)}
                />
              );
            }
            const count = toBuyCount(list);
            const shared = sharing(list, props.userId);
            const others = shoppingLabel(list, props.userId, Date.now());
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
                <Text
                  accessibilityLabel={kindInfo(kindOf(list)).label}
                  style={styles.icon}
                >
                  {kindInfo(kindOf(list)).icon}
                </Text>
                <View style={styles.rowText}>
                  <Text style={[styles.name, { color: colors.text }]}>
                    {list.name}
                  </Text>
                  <Text style={[styles.meta, { color: colors.muted }]}>
                    {count === 0 ? 'Nothing to buy' : `${count} to buy`}
                    {props.activeTrips[list.id] ? ' · You are shopping' : ''}
                  </Text>
                  {others && (
                    <Text
                      numberOfLines={1}
                      style={[styles.meta, { color: colors.shopping }]}
                    >
                      🛒 {others}
                    </Text>
                  )}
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
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`New list type: ${kindInfo(newKind).label}`}
            accessibilityHint="Chooses what the new list is for"
            onPress={() => setChoosing({ for: 'new' })}
            style={[styles.kindButton, { backgroundColor: colors.card }]}
          >
            <Text style={[styles.kindText, { color: colors.text }]}>
              {kindInfo(newKind).icon} {kindInfo(newKind).label}
            </Text>
            <Text style={[styles.kindText, { color: colors.muted }]}>▾</Text>
          </Pressable>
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
          {props.onCreateFromTemplate && (
            <Pressable
              accessibilityRole="button"
              onPress={() => setTemplates(true)}
              style={[styles.secondaryButton, { borderColor: colors.accent }]}
            >
              <Text style={[styles.secondaryText, { color: colors.accent }]}>
                Start from a template
              </Text>
            </Pressable>
          )}
        </>
      )}
      {templates && props.onCreateFromTemplate && (
        <TemplateSheet
          templates={TEMPLATES}
          copies={lists
            .filter(list => list.items.some(item => !item.checkedOff))
            .map(templateFromList)}
          onChoose={props.onCreateFromTemplate}
          onClose={() => setTemplates(false)}
        />
      )}
      {choosing && (
        <ChoiceSheet
          title={
            choosing.for === 'new'
              ? 'New list type'
              : `Type of ${choosing.list.name}`
          }
          options={LIST_KINDS}
          selected={choosing.for === 'new' ? newKind : kindOf(choosing.list)}
          onChoose={kind =>
            choosing.for === 'new'
              ? setNewKind(kind)
              : props.onSetKind(choosing.list.id, kind)
          }
          onClose={() => setChoosing(null)}
        />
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
  onChooseKind,
  onMove,
  onDelete,
  onLeave,
}: {
  list: GroceryList;
  onChooseKind: () => void;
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
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Type of ${list.name}: ${
          kindInfo(kindOf(list)).label
        }`}
        accessibilityHint="Changes what the list is for"
        onPress={onChooseKind}
        hitSlop={6}
      >
        <Text style={styles.icon}>{kindInfo(kindOf(list)).icon}</Text>
      </Pressable>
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
  newRow: { flexDirection: 'row', gap: 8, marginTop: 8 },
  icon: { fontSize: 22 },
  kindButton: {
    marginTop: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 10,
  },
  kindText: { fontSize: 17 },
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
