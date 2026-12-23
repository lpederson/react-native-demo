import { type ComponentRef, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';

import type {
  GroceryItem,
  InputSource,
  ItemDetails,
  Shopper,
} from '../core/types';
import type { Section } from '../core/sections';
import type { AddResult, MoveTarget } from '../useListController';
import AddItemBar from './AddItemBar';
import { SelectCircle, SelectionBar, useSelection } from './Selection';
import { type EditedItem, ItemEditor, MoveSheet } from './Sheet';
import { formatPrice } from '../labels';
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
  /** The list's "group by section" switch; left out when not offered. */
  grouping?: { on: boolean; onChange: (on: boolean) => void } | null;
  /** Every section, in order: where items can be dragged to. */
  sectionOrder?: Section[];
  /** Puts an item in another section (dragged there, or in the editor). */
  onSetSection?: (item: GroceryItem, section: Section) => void;
  onAdd: (text: string, source: InputSource) => AddResult;
  /** Example items for the add box, e.g. "milk, eggs, bread". */
  addExample?: string;
  suggest?: (query: string) => string[];
  onAddNames?: (names: string[]) => AddResult;
  onDeleteItems: (ids: string[]) => void;
  onEdit: (item: GroceryItem, details: EditedItem) => void;
  /** Puts an item before another (or last): dragged within its section. */
  onMoveBefore?: (item: GroceryItem, beforeId: string | null) => void;
  /** Others shopping from the list now. */
  otherShoppers?: Shopper[];
  /** What the priced items cost, to show the totals. */
  totals?: {
    toBuy: { sum: number; count: number };
    inMyCart: { sum: number; count: number };
  };
  /** The list's staples that are not on it now, and adding them. */
  staples?: { missing: number; onAdd: () => AddResult };
  /** Staples: which names are, and making one one or not. */
  isStaple?: (name: string) => boolean;
  onSetStaple?: (details: ItemDetails, staple: boolean) => void;
  /** "I'll get it": who the user is, and claiming items. */
  claims?: {
    myId: string;
    /** Owners can free up anyone's claim. */
    isOwner: boolean;
    onClaim: (item: GroceryItem) => void;
    onRelease: (item: GroceryItem) => void;
  };
  /** The user's other lists, to move selected items to. */
  otherLists?: { id: string; name: string }[];
  onMoveItems?: (ids: string[], target: MoveTarget) => void;
  onStartShopping: () => void;
  onFinishShopping: () => void;
  onCheckOff: (item: GroceryItem) => void;
  onUncheck: (item: GroceryItem) => void;
}

type SectionView = ComponentRef<typeof View>;
/** Anything that can say where it is on screen. */
interface Measurable {
  measureInWindow: (
    done: (x: number, y: number, width: number, height: number) => void,
  ) => void;
}

/** Where a view is on screen; null if it does not answer in time. */
function boxOf(
  view: Measurable,
): Promise<{ y: number; height: number } | null> {
  return new Promise(resolve => {
    const timer = setTimeout(() => resolve(null), 500);
    view.measureInWindow((_x, y, _width, height) => {
      clearTimeout(timer);
      resolve({ y, height });
    });
  });
}

/**
 * Where a dropped item goes among `peers` (its section, without it): the
 * id of the first one whose middle is below the drop, or null for last.
 */
export function beforeIdAt(
  peers: { id: string; y: number; height: number }[],
  pageY: number,
): string | null {
  const sorted = [...peers].sort((a, b) => a.y - b.y);
  return sorted.find(peer => peer.y + peer.height / 2 > pageY)?.id ?? null;
}

/** How near the top or bottom edge a drag scrolls the list, and how fast. */
const EDGE = 80;
const MAX_SCROLL_STEP = 14;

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

  // Dragging an item to another section, or to another place in its own.
  const { onSetSection, onMoveBefore } = props;
  const canDrag = (!!onSetSection || !!onMoveBefore) && !selecting;
  const [dragging, setDragging] = useState<GroceryItem | null>(null);
  const rowViews = useRef(new Map<string, Measurable>()).current;
  const rowRef = (id: string) => (view: Measurable | null) => {
    if (view) {
      rowViews.set(id, view);
    } else {
      rowViews.delete(id);
    }
  };
  const autoScroll = useAutoScroll();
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
  /**
   * Moves the item to the section it was dropped on, and (with
   * onMoveBefore) to the place in it. True if it moved.
   */
  const drop = async (item: GroceryItem, pageY: number) => {
    autoScroll.stop();
    const from = shownIn.get(item.id);
    const target = props.sections
      ? sectionAt(await measureSections(), pageY)
      : undefined;
    const peers = (
      props.sections
        ? props.sections.find(group => group.section === target)?.items ?? []
        : toBuy
    ).filter(peer => peer.id !== item.id);
    let beforeId: string | null | undefined;
    if (onMoveBefore && target !== null) {
      const boxes = await Promise.all(
        peers.map(async peer => {
          const view = rowViews.get(peer.id);
          const box = view ? await boxOf(view) : null;
          return box && { id: peer.id, ...box };
        }),
      );
      if (boxes.every(box => box !== null)) {
        beforeId = beforeIdAt(
          boxes as { id: string; y: number; height: number }[],
          pageY,
        );
      }
    }
    setDragging(null);
    let moved = false;
    if (target && onSetSection && target !== from) {
      onSetSection(item, target);
      moved = true;
    }
    if (beforeId !== undefined && onMoveBefore) {
      // Where it is now among the same items, to skip a move to there.
      const group = props.sections
        ? props.sections.find(g => g.section === from)?.items ?? []
        : toBuy;
      const index = group.findIndex(peer => peer.id === item.id);
      const nextId = group[index + 1]?.id ?? null;
      if (moved || beforeId !== nextId) {
        onMoveBefore(item, beforeId);
        moved = true;
      }
    }
    return moved;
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

  const { claims } = props;
  const renderRow = (item: GroceryItem, index: number) => (
    <ItemRow
      key={item.id}
      item={item}
      rowRef={rowRef(item.id)}
      divider={index > 0}
      staple={props.isStaple?.(item.name) ?? false}
      claimedByMe={!!claims && item.claimedBy?.id === claims.myId}
      drag={
        canDrag
          ? {
              active: dragging?.id === item.id,
              scrollShift: autoScroll.shift,
              onStart: () => {
                autoScroll.start();
                setDragging(item);
              },
              onMove: pageY => autoScroll.follow(pageY),
              onDrop: pageY => drop(item, pageY),
              onCancel: () => {
                autoScroll.stop();
                setDragging(null);
              },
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
        {...autoScroll.scrollProps}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        scrollEnabled={!dragging}
      >
        {(props.otherShoppers?.length ?? 0) > 0 && (
          <ShoppersBanner shoppers={props.otherShoppers!} />
        )}
        {!selecting && (
          <AddItemBar
            onAdd={props.onAdd}
            example={props.addExample}
            suggest={shopping ? undefined : props.suggest}
            onAddNames={props.onAddNames}
            staples={shopping ? undefined : props.staples}
          />
        )}
        {modeBar}

        {props.grouping && !selecting && (
          <View style={styles.groupingRow}>
            <Text style={[styles.groupingText, { color: colors.muted }]}>
              Group by section
            </Text>
            <Switch
              accessibilityLabel="Group by section"
              accessibilityHint="Changes it for everyone on this list"
              value={props.grouping.on}
              onValueChange={props.grouping.onChange}
            />
          </View>
        )}

        {rows}

        {(props.totals?.toBuy.count ?? 0) > 0 && (
          <Text
            style={[styles.total, { color: colors.text }]}
            accessibilityLabel={`Total to buy: ${formatPrice(
              props.totals!.toBuy.sum,
            )}`}
          >
            Total to buy: {formatPrice(props.totals!.toBuy.sum)}
            {props.totals!.toBuy.count < toBuy.length
              ? ` (${props.totals!.toBuy.count} of ${toBuy.length} priced)`
              : ''}
          </Text>
        )}

        {!shopping && !selecting && toBuy.length > 0 && (
          <Text style={[styles.note, { color: colors.muted }]}>
            Tap an item to edit it. Long-press to select several.
            {canDrag
              ? onSetSection
                ? ' Drag ≡ to move it.'
                : ' Drag ≡ to reorder.'
              : ''}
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
              {(props.totals?.inMyCart.count ?? 0) > 0
                ? ` · ${formatPrice(props.totals!.inMyCart.sum)}`
                : ''}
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
                  {item.price !== undefined && (
                    <Text style={[styles.price, { color: colors.muted }]}>
                      {formatPrice(item.price)}
                    </Text>
                  )}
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
          staple={
            props.onSetStaple
              ? props.isStaple?.(editing.name) ?? false
              : undefined
          }
          claim={
            claims && {
              claimedBy: editing.claimedBy,
              mine: editing.claimedBy?.id === claims.myId,
              canRelease:
                editing.claimedBy?.id === claims.myId || claims.isOwner,
              onClaim: () => claims.onClaim(editing),
              onRelease: () => claims.onRelease(editing),
            }
          }
          onSave={(details, section, staple) => {
            props.onEdit(editing, details);
            if (section && section !== shownIn.get(editing.id)) {
              onSetSection?.(editing, section);
            }
            const wasStaple = props.isStaple?.(editing.name) ?? false;
            // A renamed staple stays one under its new name.
            if (props.onSetStaple && staple !== undefined) {
              if (wasStaple && (!staple || details.name !== editing.name)) {
                props.onSetStaple(editing, false);
              }
              if (staple && (!wasStaple || details.name !== editing.name)) {
                props.onSetStaple(details, true);
              }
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
  /** How far the list scrolled under the finger since the drag began. */
  scrollShift: Animated.Value;
  onStart: () => void;
  /** The finger is at pageY: scrolls the list near its edges. */
  onMove: (pageY: number) => void;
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
        onPanResponderMove: (_event, gesture) => {
          offset.setValue(gesture.dy);
          dragRef.current?.onMove(gesture.moveY);
        },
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
  rowRef,
  divider,
  staple,
  claimedByMe,
  isNew,
  mode,
  drag,
  onPress,
  onLongPress,
}: {
  item: GroceryItem;
  rowRef: (view: Measurable | null) => void;
  divider: boolean;
  /** One of the list's staples. */
  staple: boolean;
  claimedByMe: boolean;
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

  // The row follows the finger, and the list as it scrolls under it.
  const translateY = useMemo(
    () =>
      drag?.active
        ? Animated.add(handle.offset, drag.scrollShift)
        : handle.offset,
    [drag?.active, drag?.scrollShift, handle.offset],
  );
  const claim = item.claimedBy
    ? claimedByMe
      ? 'You’re getting it'
      : `${item.claimedBy.name || 'Someone'} is getting it`
    : null;

  return (
    <Animated.View
      ref={rowRef}
      testID={`row-${item.id}`}
      style={[
        { transform: [{ translateY }] },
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
            {staple ? '🔁 ' : ''}
            {item.addedBy.name}
          </Text>
          {claim && (
            <Text
              style={[
                styles.meta,
                styles.claim,
                { color: claimedByMe ? colors.accent : colors.text },
              ]}
            >
              🙋 {claim}
            </Text>
          )}
        </View>
        {item.price !== undefined && (
          <Text style={[styles.price, { color: colors.muted }]}>
            {formatPrice(item.price)}
          </Text>
        )}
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

/** "Sam is shopping · started 5 min ago", for others on the list. */
function ShoppersBanner({ shoppers }: { shoppers: Shopper[] }) {
  const colors = useColors();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return (
    <View
      accessibilityRole="summary"
      style={[styles.banner, { borderColor: colors.shopping }]}
    >
      {shoppers.map(shopper => (
        <Text
          key={shopper.tripId}
          style={[styles.bannerText, { color: colors.shopping }]}
        >
          🛒 {shopper.person.name || 'Someone'} is shopping ·{' '}
          {sinceLabel(now - shopper.startedAt)}
        </Text>
      ))}
    </View>
  );
}

/** "started just now", "started 5 min ago", "started 2 h ago". */
export function sinceLabel(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) {
    return 'started just now';
  }
  if (minutes < 60) {
    return `started ${minutes} min ago`;
  }
  return `started ${Math.floor(minutes / 60)} h ago`;
}

/**
 * Scrolls the list while a dragged row is held near its top or bottom
 * edge. `shift` is how far it has scrolled since the drag began, which the
 * dragged row adds to its offset to stay under the finger.
 */
function useAutoScroll() {
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const state = useRef({
    y: 0,
    startY: 0,
    content: 0,
    frame: null as { y: number; height: number } | null,
    step: 0,
    timer: null as ReturnType<typeof setInterval> | null,
  }).current;
  const shift = useRef(new Animated.Value(0)).current;

  const stopTimer = () => {
    if (state.timer) {
      clearInterval(state.timer);
      state.timer = null;
    }
  };
  useEffect(() => stopTimer, []); // eslint-disable-line react-hooks/exhaustive-deps

  const tick = () => {
    const frame = state.frame;
    if (!frame || state.step === 0) {
      stopTimer();
      return;
    }
    const max = Math.max(0, state.content - frame.height);
    const next = Math.min(max, Math.max(0, state.y + state.step));
    if (next === state.y) {
      return;
    }
    state.y = next;
    scrollRef.current?.scrollTo({ y: next, animated: false });
    shift.setValue(next - state.startY);
  };

  return {
    shift,
    scrollProps: {
      ref: scrollRef,
      scrollEventThrottle: 16,
      onScroll: (event: { nativeEvent: { contentOffset: { y: number } } }) => {
        state.y = event.nativeEvent.contentOffset.y;
      },
      onContentSizeChange: (_width: number, height: number) => {
        state.content = height;
      },
    },
    start: () => {
      state.startY = state.y;
      state.frame = null;
      shift.setValue(0);
      const view = scrollRef.current as unknown as Measurable | null;
      if (view) {
        boxOf(view).then(box => {
          state.frame = box;
        });
      }
    },
    /** The finger is at pageY: scroll faster the nearer the edge. */
    follow: (pageY: number) => {
      const frame = state.frame;
      if (!frame) {
        return;
      }
      const fromTop = pageY - frame.y;
      const fromBottom = frame.y + frame.height - pageY;
      state.step =
        fromTop < EDGE
          ? -Math.ceil(((EDGE - fromTop) / EDGE) * MAX_SCROLL_STEP)
          : fromBottom < EDGE
          ? Math.ceil(((EDGE - fromBottom) / EDGE) * MAX_SCROLL_STEP)
          : 0;
      if (state.step !== 0 && !state.timer) {
        state.timer = setInterval(tick, 16);
      }
    },
    stop: () => {
      stopTimer();
      state.step = 0;
      shift.setValue(0);
    },
  };
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  banner: {
    marginBottom: 12,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1.5,
    gap: 2,
  },
  bannerText: { fontSize: 15, fontWeight: '600' },
  claim: { fontWeight: '600' },
  price: { fontSize: 15 },
  total: {
    marginTop: 12,
    fontSize: 15,
    fontWeight: '600',
    textAlign: 'right',
    marginRight: 4,
  },
  selectHint: { marginTop: 16, fontSize: 15, textAlign: 'center' },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  quantity: { fontWeight: '700' },
  nameText: { flexShrink: 1 },
  itemNote: { marginTop: 2, fontSize: 14, fontStyle: 'italic' },
  sectionList: { marginTop: 6 },
  groupingRow: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  groupingText: { fontSize: 15 },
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
