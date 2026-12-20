import { type ComponentRef, useMemo, useRef, useState } from 'react';
import {
  Animated,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import type { GroceryItem, InputSource, ItemDetails } from '../core/types';
import type { Section } from '../core/sections';
import type { AddResult, MoveTarget } from '../useListController';
import AddItemBar from './AddItemBar';
import { SelectCircle, SelectionBar, useSelection } from './Selection';
import { ItemEditor, MoveSheet } from './Sheet';
import { useColors } from '../../theme';

interface Props {
  toBuy: GroceryItem[];
  inMyCart: GroceryItem[];
  inOtherCarts: number;
  shopping: boolean;
  /** Items others added during this trip; shown with a "New" badge. */
  newItemIds: Set<string>;
  /** `toBuy` by store section, to show it that way. */
  sections?: { section: Section; items: GroceryItem[] }[] | null;
  /** Every section, in order: where items can be dragged to. */
  sectionOrder?: Section[];
  /** Puts an item in another section (dragged there, or in the editor). */
  onSetSection?: (item: GroceryItem, section: Section) => void;
  onAdd: (text: string, source: InputSource) => AddResult;
  suggest?: (query: string) => string[];
  onAddNames?: (names: string[]) => AddResult;
  onDeleteItems: (ids: string[]) => void;
  onEdit: (item: GroceryItem, details: ItemDetails) => void;
  /** The user's other lists, to move selected items to. */
  otherLists?: { id: string; name: string }[];
  onMoveItems?: (ids: string[], target: MoveTarget) => void;
  onStartShopping: () => void;
  onFinishShopping: () => void;
  onCheckOff: (item: GroceryItem) => void;
  onUncheck: (item: GroceryItem) => void;
}

type SectionView = ComponentRef<typeof View>;

/** Where on screen a section's box is, to see where an item was dropped. */
export interface SectionBox {
  section: Section;
  y: number;
  height: number;
}

/** The section whose box `pageY` is in, if any. */
export function sectionAt(boxes: SectionBox[], pageY: number): Section | null {
  return (
    boxes.find(box => pageY >= box.y && pageY < box.y + box.height)?.section ??
    null
  );
}

/**
 * One list, its items grouped by store section. Drag an item by its handle
 * (≡) into another section to move it there for everyone. Outside shopping
 * mode, tap an item to edit it (name, quantity, note, section), or
 * long-press to select items to delete or move together. In shopping mode,
 * tap one once it is in the cart.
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
  const [editingId, setEditingId] = useState<string | null>(null);
  const editing =
    shopping || selecting
      ? null
      : toBuy.find(item => item.id === editingId) ?? null;
  const [moving, setMoving] = useState(false);

  // Dragging an item to another section.
  const { onSetSection } = props;
  const canDrag = !!onSetSection && !selecting;
  const [dragging, setDragging] = useState<GroceryItem | null>(null);
  const sectionViews = useRef(new Map<Section, SectionView>()).current;
  const sectionRef = (section: Section) => (view: SectionView | null) => {
    if (view) {
      sectionViews.set(section, view);
    } else {
      sectionViews.delete(section);
    }
  };
  const measureSections = () =>
    Promise.all(
      [...sectionViews].map(
        ([section, view]) =>
          new Promise<SectionBox>(resolve =>
            view.measureInWindow((_x, y, _width, height) =>
              resolve({ section, y, height }),
            ),
          ),
      ),
    );
  /** Moves the item to the section it was dropped on, if another one. */
  const drop = async (item: GroceryItem, pageY: number) => {
    const target = sectionAt(await measureSections(), pageY);
    setDragging(null);
    if (target && onSetSection && target !== shownIn.get(item.id)) {
      onSetSection(item, target);
      return true;
    }
    return false;
  };
  // Which section each item is shown in, to compare with the drop.
  const shownIn = useMemo(() => {
    const map = new Map<string, Section>();
    for (const group of props.sections ?? []) {
      for (const item of group.items) {
        map.set(item.id, group.section);
      }
    }
    return map;
  }, [props.sections]);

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

  const { onMoveItems } = props;
  const selectionBar = selecting && (
    <SelectionBar
      count={selection.selectedIds.length}
      allSelected={selection.allSelected}
      onToggleAll={selection.toggleAll}
      onDelete={deleteSelected}
      onMove={onMoveItems && (() => setMoving(true))}
      onCancel={selection.cancel}
    />
  );

  const renderRow = (item: GroceryItem, index: number) => (
    <ItemRow
      key={item.id}
      item={item}
      divider={index > 0}
      drag={
        canDrag
          ? {
              active: dragging?.id === item.id,
              onStart: () => setDragging(item),
              onDrop: pageY => drop(item, pageY),
              onCancel: () => setDragging(null),
            }
          : undefined
      }
      isNew={props.newItemIds.has(item.id)}
      mode={
        shopping
          ? 'shopping'
          : selecting
          ? selection.isSelected(item.id)
            ? 'selected'
            : 'unselected'
          : 'normal'
      }
      onPress={() => {
        if (shopping) {
          props.onCheckOff(item);
        } else if (selecting) {
          selection.toggle(item.id);
        } else {
          setEditingId(item.id);
        }
      }}
      onLongPress={() => selection.start(item.id)}
    />
  );

  let rows;
  if (toBuy.length === 0) {
    rows = (
      <View style={[styles.list, { backgroundColor: colors.card }]}>
        <Text style={[styles.empty, { color: colors.muted }]}>
          {shopping ? 'Everything is in a cart.' : 'The list is empty.'}
        </Text>
      </View>
    );
  } else if (props.sections) {
    const shown = new Set(props.sections.map(group => group.section));
    // While dragging, the empty sections are offered too, after the rest,
    // so nothing already on screen moves.
    const empty = dragging
      ? (props.sectionOrder ?? []).filter(section => !shown.has(section))
      : [];
    rows = (
      <>
        {props.sections.map(group => (
          <View
            key={group.section}
            ref={sectionRef(group.section)}
            testID={`section-${group.section}`}
            style={
              dragging && shownIn.get(dragging.id) === group.section
                ? styles.raised
                : undefined
            }
          >
            <Text
              accessibilityRole="header"
              style={[styles.sectionTitle, { color: colors.muted }]}
            >
              {group.section.toUpperCase()}
            </Text>
            <View
              style={[
                styles.list,
                styles.sectionList,
                styles.visible,
                { backgroundColor: colors.card },
              ]}
            >
              {group.items.map(renderRow)}
            </View>
          </View>
        ))}
        {empty.length > 0 && (
          <Text style={[styles.sectionTitle, { color: colors.muted }]}>
            OR DROP IN
          </Text>
        )}
        {empty.map(section => (
          <View
            key={section}
            ref={sectionRef(section)}
            testID={`section-${section}`}
            style={[styles.dropZone, { borderColor: colors.border }]}
          >
            <Text style={[styles.dropText, { color: colors.muted }]}>
              {section}
            </Text>
          </View>
        ))}
      </>
    );
  } else {
    rows = (
      <View style={[styles.list, { backgroundColor: colors.card }]}>
        {toBuy.map(renderRow)}
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        scrollEnabled={!dragging}
      >
        {!selecting && (
          <AddItemBar
            onAdd={props.onAdd}
            suggest={shopping ? undefined : props.suggest}
            onAddNames={props.onAddNames}
          />
        )}
        {modeBar}

        {rows}

        {!shopping && !selecting && toBuy.length > 0 && (
          <Text style={[styles.note, { color: colors.muted }]}>
            Tap an item to edit it. Long-press to select several. Drag ≡ to move
            it to another section.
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
                    {item.quantity
                      ? `${item.quantity} ${item.name}`
                      : item.name}
                  </Text>
                </Pressable>
              ))}
            </View>
          </>
        )}
      </ScrollView>
      {selectionBar}
      {editing && (
        <ItemEditor
          item={editing}
          section={shownIn.get(editing.id)}
          sections={onSetSection ? props.sectionOrder : undefined}
          onSave={(details, section) => {
            props.onEdit(editing, details);
            if (section && section !== shownIn.get(editing.id)) {
              onSetSection?.(editing, section);
            }
          }}
          onClose={() => setEditingId(null)}
        />
      )}
      {moving && selecting && onMoveItems && (
        <MoveSheet
          count={selection.selectedIds.length}
          lists={props.otherLists ?? []}
          onMove={target => {
            onMoveItems(selection.selectedIds, target);
            selection.cancel();
          }}
          onClose={() => setMoving(false)}
        />
      )}
    </View>
  );
}

type RowMode = 'normal' | 'shopping' | 'selected' | 'unselected';

interface Drag {
  /** This row is the one being dragged. */
  active: boolean;
  onStart: () => void;
  /** Resolves true if the item moved, so the row need not slide back. */
  onDrop: (pageY: number) => Promise<boolean>;
  onCancel: () => void;
}

/**
 * The ≡ handle: moving a finger on it drags the row. Hidden from screen
 * readers, which set the section in the item editor instead.
 */
function useDragHandle(drag: Drag | undefined) {
  const offset = useRef(new Animated.Value(0)).current;
  const dragRef = useRef(drag);
  dragRef.current = drag;
  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        // Keep the gesture: the list must not scroll it away.
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => dragRef.current?.onStart(),
        onPanResponderMove: (_event, gesture) => offset.setValue(gesture.dy),
        onPanResponderRelease: (_event, gesture) => {
          const current = dragRef.current;
          if (!current) {
            offset.setValue(0);
            return;
          }
          current.onDrop(gesture.moveY).then(moved => {
            if (moved) {
              offset.setValue(0);
            } else {
              Animated.spring(offset, {
                toValue: 0,
                useNativeDriver: true,
              }).start();
            }
          });
        },
        onPanResponderTerminate: () => {
          offset.setValue(0);
          dragRef.current?.onCancel();
        },
      }),
    [offset],
  );
  return { offset, handlers: responder.panHandlers };
}

function ItemRow({
  item,
  divider,
  isNew,
  mode,
  drag,
  onPress,
  onLongPress,
}: {
  item: GroceryItem;
  divider: boolean;
  isNew: boolean;
  mode: RowMode;
  drag?: Drag;
  onPress: () => void;
  onLongPress: () => void;
}) {
  const colors = useColors();
  const handle = useDragHandle(drag);
  const selectable = mode === 'selected' || mode === 'unselected';
  const hint = {
    shopping: 'Checks the item off',
    normal:
      'Edits the name, quantity and note. Long-press to select several items.',
    selected: 'Deselects the item',
    unselected: 'Selects the item',
  }[mode];

  return (
    <Animated.View
      style={[
        { transform: [{ translateY: handle.offset }] },
        drag?.active && [styles.lifted, { backgroundColor: colors.card }],
      ]}
    >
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
        style={({ pressed }) => [
          styles.row,
          divider && {
            borderTopColor: colors.border,
            borderTopWidth: StyleSheet.hairlineWidth,
          },
          pressed && styles.pressed,
        ]}
      >
        {mode === 'shopping' && (
          <View style={[styles.circle, { borderColor: colors.muted }]} />
        )}
        {selectable && <SelectCircle checked={mode === 'selected'} />}
        <View style={styles.rowText}>
          <View style={styles.nameRow}>
            {item.quantity ? (
              <Text
                style={[
                  styles.itemName,
                  styles.quantity,
                  { color: colors.text },
                ]}
              >
                {item.quantity}
              </Text>
            ) : null}
            <Text
              style={[styles.itemName, styles.nameText, { color: colors.text }]}
            >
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
          {item.note ? (
            <Text style={[styles.itemNote, { color: colors.text }]}>
              {item.note}
            </Text>
          ) : null}
          <Text style={[styles.meta, { color: colors.muted }]}>
            {item.source === 'voice' ? '🎤 ' : ''}
            {item.addedBy.name}
          </Text>
        </View>
        {drag && (
          <View
            {...handle.handlers}
            testID={`drag-${item.id}`}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            hitSlop={8}
            style={styles.handle}
          >
            <Text style={[styles.handleText, { color: colors.muted }]}>≡</Text>
          </View>
        )}
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  selectHint: { marginTop: 16, fontSize: 15, textAlign: 'center' },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  quantity: { fontWeight: '700' },
  nameText: { flexShrink: 1 },
  itemNote: { marginTop: 2, fontSize: 14, fontStyle: 'italic' },
  sectionList: { marginTop: 6 },
  // A dragged row must show outside its section's box.
  visible: { overflow: 'visible' },
  raised: { zIndex: 10, elevation: 10 },
  lifted: {
    zIndex: 10,
    elevation: 8,
    borderRadius: 10,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
  },
  handle: { paddingHorizontal: 4, paddingVertical: 6 },
  handleText: { fontSize: 22 },
  dropZone: {
    marginTop: 8,
    padding: 16,
    borderRadius: 10,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    alignItems: 'center',
  },
  dropText: { fontSize: 15, fontWeight: '600' },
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
