import { type ComponentProps, type ReactNode, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Section } from '../core/sections';
import type { ItemDetails } from '../core/types';
import { useColors } from '../../theme';

/** A panel that slides up from the bottom, with a title and Cancel. */
function Sheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  return (
    <Modal
      visible
      transparent
      animationType="slide"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Pressable
          accessibilityLabel="Close"
          style={StyleSheet.absoluteFill}
          onPress={onClose}
        />
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: colors.background,
              paddingBottom: 16 + insets.bottom,
            },
          ]}
        >
          <View style={styles.header}>
            <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
            <Pressable
              accessibilityRole="button"
              onPress={onClose}
              hitSlop={10}
            >
              <Text style={[styles.link, { color: colors.accent }]}>
                Cancel
              </Text>
            </Pressable>
          </View>
          {children}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function Field({
  label,
  ...props
}: { label: string } & ComponentProps<typeof TextInput>) {
  const colors = useColors();
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: colors.muted }]}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.muted}
        style={[
          styles.input,
          { color: colors.text, backgroundColor: colors.card },
        ]}
        {...props}
      />
    </View>
  );
}

function PrimaryButton({
  label,
  disabled,
  onPress,
}: {
  label: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.primary,
        { backgroundColor: colors.accent },
        disabled && styles.disabled,
        pressed && styles.pressed,
      ]}
    >
      <Text style={[styles.primaryText, { color: colors.accentText }]}>
        {label}
      </Text>
    </Pressable>
  );
}

/** Edits an item's name, quantity, note and (with `sections`) section. */
export function ItemEditor({
  item,
  section: shownSection,
  sections,
  onSave,
  onClose,
}: {
  item: ItemDetails;
  /** The section the item is in now. */
  section?: Section;
  /** The sections to choose from; without them, no choice is shown. */
  sections?: Section[];
  onSave: (details: ItemDetails, section?: Section) => void;
  onClose: () => void;
}) {
  const colors = useColors();
  const [section, setSection] = useState(shownSection);
  const [name, setName] = useState(item.name);
  const [quantity, setQuantity] = useState(item.quantity ?? '');
  const [note, setNote] = useState(item.note ?? '');
  const save = () => {
    if (!name.trim()) {
      return;
    }
    onSave(
      { name: name.trim(), quantity: quantity.trim(), note: note.trim() },
      section,
    );
    onClose();
  };
  return (
    <Sheet title="Edit item" onClose={onClose}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.form}
      >
        <Field
          label="Name"
          value={name}
          onChangeText={setName}
          autoFocus
          maxLength={100}
          returnKeyType="done"
          onSubmitEditing={save}
        />
        <Field
          label="Quantity"
          value={quantity}
          onChangeText={setQuantity}
          placeholder="e.g. 2, 1 lb, 3 cans"
          maxLength={30}
          returnKeyType="done"
          onSubmitEditing={save}
        />
        <Field
          label="Note"
          value={note}
          onChangeText={setNote}
          placeholder="e.g. the ripe ones"
          maxLength={200}
          returnKeyType="done"
          onSubmitEditing={save}
        />
        {sections && (
          <View style={styles.field}>
            <Text style={[styles.label, { color: colors.muted }]}>Section</Text>
            <View style={styles.chips}>
              {sections.map(option => {
                const chosen = option === section;
                return (
                  <Pressable
                    key={option}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: chosen }}
                    onPress={() => setSection(option)}
                    style={[
                      styles.chip,
                      chosen
                        ? { backgroundColor: colors.accent }
                        : { backgroundColor: colors.card },
                    ]}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        { color: chosen ? colors.accentText : colors.text },
                      ]}
                    >
                      {option}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        )}
        <PrimaryButton label="Save" disabled={!name.trim()} onPress={save} />
      </ScrollView>
    </Sheet>
  );
}

/** Picks where selected items go: another list, or a new one. */
export function MoveSheet({
  count,
  lists,
  onMove,
  onClose,
}: {
  count: number;
  lists: { id: string; name: string }[];
  onMove: (target: { listId: string } | { newListName: string }) => void;
  onClose: () => void;
}) {
  const colors = useColors();
  const [newName, setNewName] = useState('');
  const move = (target: { listId: string } | { newListName: string }) => {
    onMove(target);
    onClose();
  };
  const create = () => {
    if (newName.trim()) {
      move({ newListName: newName });
    }
  };
  return (
    <Sheet
      title={`Move ${count} item${count === 1 ? '' : 's'} to`}
      onClose={onClose}
    >
      {lists.length > 0 && (
        <ScrollView
          style={[styles.lists, { backgroundColor: colors.card }]}
          keyboardShouldPersistTaps="handled"
        >
          {lists.map((list, index) => (
            <Pressable
              key={list.id}
              accessibilityRole="button"
              onPress={() => move({ listId: list.id })}
              style={({ pressed }) => [
                styles.listRow,
                index > 0 && {
                  borderTopColor: colors.border,
                  borderTopWidth: StyleSheet.hairlineWidth,
                },
                pressed && styles.pressed,
              ]}
            >
              <Text style={[styles.listName, { color: colors.text }]}>
                {list.name}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      )}
      <Field
        label="Or a new list"
        value={newName}
        onChangeText={setNewName}
        placeholder="List name"
        maxLength={100}
        returnKeyType="done"
        onSubmitEditing={create}
      />
      <PrimaryButton
        label="Create and move"
        disabled={!newName.trim()}
        onPress={create}
      />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.4)',
  },
  sheet: {
    maxHeight: '85%',
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    paddingHorizontal: 16,
    paddingTop: 16,
    gap: 12,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  title: { fontSize: 20, fontWeight: '700', flexShrink: 1 },
  link: { fontSize: 17 },
  field: { gap: 4 },
  label: { fontSize: 13, marginLeft: 4 },
  input: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 10,
    fontSize: 17,
  },
  primary: {
    minHeight: 50,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: { fontSize: 17, fontWeight: '600' },
  lists: { borderRadius: 10, maxHeight: 260 },
  listRow: { paddingHorizontal: 16, paddingVertical: 14 },
  listName: { fontSize: 17 },
  form: { gap: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14 },
  chipText: { fontSize: 14 },
  disabled: { opacity: 0.4 },
  pressed: { opacity: 0.5 },
});
