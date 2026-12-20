import { type ComponentProps, type ReactNode, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Section } from '../core/sections';
import type { ItemDetails, Person } from '../core/types';
import type { ListTemplate } from '../templates';
import { parsePrice } from '../labels';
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

/** What the editor saves: a changed price, or null to remove it. */
export type EditedItem = ItemDetails & { price?: number | null };

/** "I'll get it": who has the item, and what the user can do about it. */
export interface ClaimControl {
  claimedBy?: Person;
  /** The user is the one getting it. */
  mine: boolean;
  /** The user can let it go (they claimed it, or own the list). */
  canRelease: boolean;
  onClaim: () => void;
  onRelease: () => void;
}

/**
 * Edits an item's name, quantity, note, price, (with `sections`) section
 * and (with `staple`) whether the list always needs it.
 */
export function ItemEditor({
  item,
  section: shownSection,
  sections,
  staple: wasStaple,
  claim,
  onSave,
  onClose,
}: {
  item: ItemDetails & { price?: number };
  /** The section the item is in now. */
  section?: Section;
  /** The sections to choose from; without them, no choice is shown. */
  sections?: Section[];
  /** Whether it is one of the list's staples; left out, it is not offered. */
  staple?: boolean;
  claim?: ClaimControl;
  onSave: (details: EditedItem, section?: Section, staple?: boolean) => void;
  onClose: () => void;
}) {
  const colors = useColors();
  const [section, setSection] = useState(shownSection);
  const [name, setName] = useState(item.name);
  const [quantity, setQuantity] = useState(item.quantity ?? '');
  const [note, setNote] = useState(item.note ?? '');
  const [priceText, setPriceText] = useState(
    // Plain digits, so it reads back the same in every locale.
    item.price === undefined ? '' : item.price.toFixed(2),
  );
  const [staple, setStaple] = useState(wasStaple);
  const price = parsePrice(priceText);
  const canSave = !!name.trim() && price !== undefined;
  const save = () => {
    if (!canSave) {
      return;
    }
    onSave(
      {
        name: name.trim(),
        quantity: quantity.trim(),
        note: note.trim(),
        // Only when changed, so an edit does not touch the price otherwise.
        ...((price ?? undefined) !== item.price && { price }),
      },
      section,
      staple,
    );
    onClose();
  };
  let claimRow = null;
  if (claim) {
    const { claimedBy, mine } = claim;
    const label = mine
      ? 'You said you’ll get it'
      : claimedBy
      ? `${claimedBy.name || 'Someone'} is getting it`
      : null;
    const buttonLabel = !claimedBy
      ? '🙋 I’ll get it'
      : claim.canRelease
      ? mine
        ? 'Let someone else get it'
        : 'Free it up'
      : null;
    claimRow = (
      <View style={[styles.field, styles.claimRow]}>
        {label && (
          <Text style={[styles.claimText, { color: colors.text }]}>
            🙋 {label}
          </Text>
        )}
        {buttonLabel && (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              if (claimedBy) {
                claim.onRelease();
              } else {
                claim.onClaim();
              }
              onClose();
            }}
            style={({ pressed }) => [
              styles.chip,
              { backgroundColor: colors.card },
              pressed && styles.pressed,
            ]}
          >
            <Text style={[styles.chipText, { color: colors.accent }]}>
              {buttonLabel}
            </Text>
          </Pressable>
        )}
      </View>
    );
  }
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
        <Field
          label="Price"
          value={priceText}
          onChangeText={setPriceText}
          placeholder="e.g. 4.50"
          keyboardType="decimal-pad"
          maxLength={12}
          returnKeyType="done"
          onSubmitEditing={save}
        />
        {price === undefined && (
          <Text style={[styles.error, { color: colors.danger }]}>
            Type a price like 4.50, or leave it empty.
          </Text>
        )}
        {staple !== undefined && (
          <View style={[styles.field, styles.switchRow]}>
            <View style={styles.switchText}>
              <Text style={[styles.switchLabel, { color: colors.text }]}>
                Staple on this list
              </Text>
              <Text style={[styles.label, { color: colors.muted }]}>
                Always needed: add it again with one tap.
              </Text>
            </View>
            <Switch
              accessibilityLabel="Staple on this list"
              value={staple}
              onValueChange={setStaple}
            />
          </View>
        )}
        {claimRow}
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
        <PrimaryButton label="Save" disabled={!canSave} onPress={save} />
      </ScrollView>
    </Sheet>
  );
}

/** Ready-made lists, and copies of the user's own, to start a list from. */
export function TemplateSheet({
  templates,
  copies,
  onChoose,
  onClose,
}: {
  templates: ListTemplate[];
  /** The user's lists, as templates: "Weekly shop (copy)". */
  copies: ListTemplate[];
  onChoose: (template: ListTemplate) => void;
  onClose: () => void;
}) {
  const colors = useColors();
  const row = (template: ListTemplate, index: number) => (
    <Pressable
      key={template.id}
      accessibilityRole="button"
      accessibilityLabel={`${template.name}, ${template.items.length} item${
        template.items.length === 1 ? '' : 's'
      }`}
      onPress={() => {
        onChoose(template);
        onClose();
      }}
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
        {template.icon} {template.name}
      </Text>
      <Text
        numberOfLines={1}
        style={[styles.label, styles.templateItems, { color: colors.muted }]}
      >
        {template.items.map(item => item.name).join(', ')}
      </Text>
    </Pressable>
  );
  return (
    <Sheet title="Start from a template" onClose={onClose}>
      <ScrollView contentContainerStyle={styles.form}>
        <View style={[styles.group, { backgroundColor: colors.card }]}>
          {templates.map(row)}
        </View>
        {copies.length > 0 && (
          <>
            <Text style={[styles.label, { color: colors.muted }]}>
              COPY ONE OF YOUR LISTS
            </Text>
            <View style={[styles.group, { backgroundColor: colors.card }]}>
              {copies.map(row)}
            </View>
          </>
        )}
      </ScrollView>
    </Sheet>
  );
}

/** One choice from a short list, such as a list's type. */
export function ChoiceSheet<T extends string>({
  title,
  options,
  selected,
  onChoose,
  onClose,
}: {
  title: string;
  options: readonly { id: T; label: string; icon?: string }[];
  selected: T;
  onChoose: (id: T) => void;
  onClose: () => void;
}) {
  const colors = useColors();
  return (
    <Sheet title={title} onClose={onClose}>
      <ScrollView style={[styles.lists, { backgroundColor: colors.card }]}>
        {options.map((option, index) => {
          const chosen = option.id === selected;
          return (
            <Pressable
              key={option.id}
              accessibilityRole="radio"
              accessibilityState={{ checked: chosen }}
              onPress={() => {
                onChoose(option.id);
                onClose();
              }}
              style={({ pressed }) => [
                styles.listRow,
                styles.choiceRow,
                index > 0 && {
                  borderTopColor: colors.border,
                  borderTopWidth: StyleSheet.hairlineWidth,
                },
                pressed && styles.pressed,
              ]}
            >
              <Text style={[styles.listName, { color: colors.text }]}>
                {option.icon ? `${option.icon}  ` : ''}
                {option.label}
              </Text>
              {chosen && (
                <Text style={[styles.listName, { color: colors.accent }]}>
                  ✓
                </Text>
              )}
            </Pressable>
          );
        })}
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
  lists: { borderRadius: 10, maxHeight: 360 },
  listRow: { paddingHorizontal: 16, paddingVertical: 14 },
  listName: { fontSize: 17 },
  choiceRow: { flexDirection: 'row', justifyContent: 'space-between' },
  form: { gap: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14 },
  chipText: { fontSize: 14 },
  disabled: { opacity: 0.4 },
  pressed: { opacity: 0.5 },
  error: { fontSize: 13, marginLeft: 4, marginTop: -6 },
  group: { borderRadius: 10, overflow: 'hidden' },
  templateItems: { marginLeft: 0, marginTop: 2 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  switchText: { flex: 1, gap: 2 },
  switchLabel: { fontSize: 17, marginLeft: 4 },
  claimRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  claimText: { fontSize: 15, marginLeft: 4, flexShrink: 1 },
});
