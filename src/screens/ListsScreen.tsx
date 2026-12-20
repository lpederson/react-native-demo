import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '../auth/AuthContext';
import type { Session } from '../auth/sessionStore';
import SignIn from '../auth/SignIn';
import GroceryListView from '../grocery/components/GroceryListView';
import HistoryView from '../grocery/components/HistoryView';
import ListsOverview from '../grocery/components/ListsOverview';
import NamePrompt from '../grocery/components/NamePrompt';
import SearchView from '../grocery/components/SearchView';
import ShareView from '../grocery/components/ShareView';
import TripView from '../grocery/components/TripView';
import UndoBar from '../grocery/components/UndoBar';
import { CAN_SWITCH_SERVER } from '../grocery/config';
import type { HistoryRecord } from '../grocery/core/types';
import { visibleHistory } from '../grocery/historyGroups';
import { type GroceryStore, useGroceryStore } from '../grocery/useGroceryStore';
import { useListController } from '../grocery/useListController';
import { useNameField } from '../grocery/useNameField';
import { setPendingJoin, usePendingJoin } from '../grocery/pendingJoin';
import { ApiError } from '../auth/api';
import { useColors } from '../theme';

type Route =
  | { view: 'lists' }
  | { view: 'list'; listId: string }
  | { view: 'history'; listId: string }
  | { view: 'allHistory' }
  | { view: 'search' }
  /** fromAll: opened from every list's history, so Back goes there. */
  | { view: 'trip'; listId: string; tripId: string; fromAll?: boolean }
  | { view: 'share'; listId: string };

interface HeaderAction {
  label: string;
  onPress: () => void;
}

/**
 * The app's home screen. The user's lists: an overview, each list, its
 * history and who it is shared with. Asks the user to sign in (and name
 * themselves) first.
 */
export default function ListsScreen({
  onOpenProfile,
}: {
  onOpenProfile: () => void;
}) {
  const auth = useAuth();

  if (auth.session?.user.name) {
    // Keyed so a different account (or server) starts from scratch.
    return (
      <SignedInLists
        key={`${auth.server.target}:${auth.session.user.id}`}
        session={auth.session}
        onOpenProfile={onOpenProfile}
      />
    );
  }

  let body;
  if (auth.loading) {
    body = <ActivityIndicator style={styles.loading} />;
  } else if (!auth.session) {
    body = <SignIn />;
  } else {
    body = <NamePrompt onSave={auth.setName} />;
  }
  return (
    <Frame
      onBack={() => false}
      title="Lists"
      actions={[{ label: 'Profile', onPress: onOpenProfile }]}
    >
      {body}
    </Frame>
  );
}

function SignedInLists({
  session,
  onOpenProfile,
}: {
  session: Session;
  onOpenProfile: () => void;
}) {
  const colors = useColors();
  const auth = useAuth();
  const store = useGroceryStore({
    server: auth.server,
    session,
    onSessionEnded: auth.sessionEnded,
  });
  const [route, setRoute] = useState<Route>({ view: 'lists' });
  const [editing, setEditing] = useState(false);

  const routeListId = 'listId' in route ? route.listId : null;
  const openList =
    routeListId === null
      ? null
      : store.lists.find(list => list.id === routeListId) ?? null;

  // Every list's trips, for the history on the overview.
  const allHistory = useMemo(() => {
    const records: HistoryRecord[] = [];
    const listNames = new Map<string, string>();
    const listIds = new Map<string, string>();
    for (const list of store.lists) {
      for (const record of visibleHistory(list.history)) {
        records.push(record);
        listNames.set(record.id, list.name);
        listIds.set(record.id, list.id);
      }
    }
    return { records, listNames, listIds };
  }, [store.lists]);

  const openHistory = useMemo(
    () => (openList ? visibleHistory(openList.history) : []),
    [openList],
  );
  const openTrip =
    route.view === 'trip'
      ? openHistory.find(record => record.id === route.tripId) ?? null
      : null;

  // The trip was deleted (here or elsewhere): back to the history.
  const tripMissing =
    route.view === 'trip' && store.loaded && !!openList && !openTrip;
  useEffect(() => {
    if (tripMissing && route.view === 'trip') {
      setRoute(
        route.fromAll
          ? { view: 'allHistory' }
          : { view: 'history', listId: route.listId },
      );
    }
  }, [tripMissing, route]);

  // Opened with an invite link: join, then open the list once it arrives.
  const joinCode = usePendingJoin();
  const [joinedListId, setJoinedListId] = useState<string | null>(null);
  const { joinWithCode } = store;
  useEffect(() => {
    if (!joinCode) {
      return;
    }
    setPendingJoin(null);
    joinWithCode(joinCode)
      .then(({ listId }) => setJoinedListId(listId))
      .catch(error =>
        Alert.alert(
          'Could not join the list',
          error instanceof ApiError
            ? error.message
            : 'Check your connection and open the link again.',
        ),
      );
  }, [joinCode, joinWithCode]);
  const joinedArrived =
    joinedListId !== null && store.lists.some(list => list.id === joinedListId);
  useEffect(() => {
    if (joinedArrived && joinedListId) {
      setRoute({ view: 'list', listId: joinedListId });
      setJoinedListId(null);
    }
  }, [joinedArrived, joinedListId]);

  // The list was deleted, or the user was removed from it: go back.
  const listMissing = routeListId !== null && store.loaded && !openList;
  useEffect(() => {
    if (listMissing) {
      setRoute({ view: 'lists' });
    }
  }, [listMissing]);

  /** Returns false at the top, so Android's back button leaves the app. */
  const goBack = () => {
    if (route.view === 'trip') {
      setRoute(
        route.fromAll
          ? { view: 'allHistory' }
          : { view: 'history', listId: route.listId },
      );
    } else if (route.view === 'allHistory' || route.view === 'search') {
      setRoute({ view: 'lists' });
    } else if (route.view === 'history' || route.view === 'share') {
      setRoute({ view: 'list', listId: route.listId });
    } else if (route.view === 'list') {
      setRoute({ view: 'lists' });
    } else if (editing) {
      setEditing(false);
    } else {
      return false;
    }
    return true;
  };

  const connection = store.connected
    ? 'Live'
    : store.pendingCount > 0
    ? `Offline · ${store.pendingCount} change${
        store.pendingCount === 1 ? '' : 's'
      } waiting`
    : 'Offline';
  // Debug builds can use either server, so say which one this is.
  const status = CAN_SWITCH_SERVER
    ? `${store.server.shortLabel} · ${connection}`
    : connection;

  let backLabel: string | undefined;
  let title = 'Lists';
  let onRenameTitle: ((name: string) => void) | undefined;
  const actions: HeaderAction[] = [];
  if (route.view === 'lists') {
    if (store.lists.length > 0 && !editing) {
      actions.push({
        label: 'Search',
        onPress: () => setRoute({ view: 'search' }),
      });
    }
    if (allHistory.records.length > 0 && !editing) {
      actions.push({
        label: 'History',
        onPress: () => setRoute({ view: 'allHistory' }),
      });
    }
    if (store.lists.length > 0) {
      actions.push({
        label: editing ? 'Done' : 'Edit',
        onPress: () => setEditing(!editing),
      });
    }
    actions.push({ label: 'Profile', onPress: onOpenProfile });
  } else if (route.view === 'allHistory') {
    backLabel = 'Lists';
    title = 'History';
  } else if (route.view === 'search') {
    backLabel = 'Lists';
    title = 'Search';
  } else if (route.view === 'list') {
    backLabel = 'Lists';
    title = openList?.name ?? '';
    const listId = route.listId;
    onRenameTitle = name => store.renameList(listId, name);
    actions.push(
      {
        label: 'Share',
        onPress: () => setRoute({ view: 'share', listId: route.listId }),
      },
      {
        label: 'History',
        onPress: () => setRoute({ view: 'history', listId: route.listId }),
      },
    );
  } else if (route.view === 'trip') {
    backLabel = 'History';
    title = 'Trip';
  } else {
    backLabel = openList?.name ?? 'List';
    title = route.view === 'history' ? 'History' : 'Sharing';
  }

  let body;
  if (!store.loaded) {
    body = <ActivityIndicator style={styles.loading} />;
  } else if (route.view === 'allHistory') {
    body = (
      <HistoryView
        history={allHistory.records}
        listNames={allHistory.listNames}
        onOpenTrip={tripId => {
          const listId = allHistory.listIds.get(tripId);
          if (listId) {
            setRoute({ view: 'trip', listId, tripId, fromAll: true });
          }
        }}
      />
    );
  } else if (route.view === 'search') {
    body = (
      <SearchView
        lists={store.lists}
        onOpenList={listId => setRoute({ view: 'list', listId })}
      />
    );
  } else if (route.view === 'lists' || !openList) {
    body = (
      <ListsOverview
        userId={store.person.id}
        lists={store.lists}
        activeTrips={store.activeTrips}
        editing={editing && store.lists.length > 0}
        onOpen={listId => setRoute({ view: 'list', listId })}
        onCreate={(name, kind) => {
          const listId = store.createList(name, kind);
          if (listId) {
            setRoute({ view: 'list', listId });
          }
        }}
        onCreateFromTemplate={template => {
          const listId = store.createFromTemplate(template);
          if (listId) {
            setRoute({ view: 'list', listId });
          }
        }}
        onRename={store.renameList}
        onSetKind={store.setListKind}
        onDelete={store.deleteList}
        onLeave={store.leaveList}
        onMove={store.moveList}
        onSortByName={store.sortListsByName}
      />
    );
  } else if (route.view === 'history') {
    const listId = openList.id;
    body = (
      <HistoryView
        history={openHistory}
        onOpenTrip={tripId => setRoute({ view: 'trip', listId, tripId })}
      />
    );
  } else if (route.view === 'trip') {
    const listId = openList.id;
    body = openTrip ? (
      <TripView
        record={openTrip}
        canDelete={
          openList.ownerId === store.person.id ||
          openTrip.shopper.id === store.person.id
        }
        onDeleteTrip={() => store.deleteTrip(listId, openTrip.id)}
        onDeleteItems={itemIds =>
          store.deleteTripItems(listId, openTrip.id, itemIds)
        }
      />
    ) : null;
  } else if (route.view === 'share') {
    const listId = openList.id;
    body = (
      <ShareView
        list={openList}
        userId={store.person.id}
        connected={store.connected}
        onInvite={contact => store.invite(listId, contact)}
        onRemoveMember={userId => store.removeMember(listId, userId)}
        onRevokeInvite={inviteId => store.revokeInvite(listId, inviteId)}
        onCreateLink={() => store.createLink(listId)}
        onRevokeLink={linkId => store.revokeLink(listId, linkId)}
        onLeave={() => store.leaveList(listId)}
      />
    );
  } else {
    body = <ListDetail store={store} listId={openList.id} />;
  }

  return (
    <Frame
      backLabel={backLabel}
      onBack={goBack}
      title={title}
      onRenameTitle={onRenameTitle}
      actions={actions}
      status={
        <View style={styles.status}>
          <View
            style={[
              styles.dot,
              {
                backgroundColor: store.connected
                  ? colors.shopping
                  : colors.muted,
              },
            ]}
          />
          <Text style={[styles.statusText, { color: colors.muted }]}>
            {status}
          </Text>
        </View>
      }
    >
      {body}
      {store.undoable && (
        <UndoBar
          key={store.undoable.id}
          label={store.undoable.label}
          onUndo={store.undoable.undo}
        />
      )}
    </Frame>
  );
}

/** Header with a back link, actions, a large title and an optional status. */
function Frame({
  backLabel,
  onBack,
  title,
  onRenameTitle,
  actions = [],
  status,
  children,
}: {
  /** Shows a back link; leave it out at the top. */
  backLabel?: string;
  /** Also gets Android's back button; returns false to let it through. */
  onBack: () => boolean;
  title: string;
  /** Makes the title a field: tap it to rename. */
  onRenameTitle?: (name: string) => void;
  actions?: HeaderAction[];
  status?: ReactNode;
  children: ReactNode;
}) {
  const colors = useColors();

  // Registered once, so handlers added later by the content (such as
  // leaving selection mode) run before this one.
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () =>
      onBackRef.current(),
    );
    return () => subscription.remove();
  }, []);

  return (
    <SafeAreaView
      // The bottom inset is left to the content, so a toolbar there can
      // reach the screen's edge (scrolling content is padded already).
      edges={['top', 'left', 'right']}
      style={[styles.container, { backgroundColor: colors.background }]}
    >
      <View style={styles.header}>
        {backLabel === undefined ? (
          // Keeps the actions on the right.
          <View />
        ) : (
          <Pressable accessibilityRole="button" onPress={onBack} hitSlop={10}>
            <Text
              numberOfLines={1}
              style={[styles.headerLink, { color: colors.accent }]}
            >
              ‹ {backLabel}
            </Text>
          </Pressable>
        )}
        <View style={styles.actions}>
          {actions.map(action => (
            <Pressable
              key={action.label}
              accessibilityRole="button"
              onPress={action.onPress}
              hitSlop={10}
            >
              <Text style={[styles.headerLink, { color: colors.accent }]}>
                {action.label}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>
      <View style={styles.titleRow}>
        {onRenameTitle ? (
          <TitleField value={title} onSave={onRenameTitle} />
        ) : (
          <Text
            numberOfLines={1}
            style={[styles.title, { color: colors.text }]}
          >
            {title}
          </Text>
        )}
        {status}
      </View>
      <KeyboardAvoidingView
        style={styles.container}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {children}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/** A large title that is also the field for renaming it. */
function TitleField({
  value,
  onSave,
}: {
  value: string;
  onSave: (name: string) => void;
}) {
  const colors = useColors();
  const name = useNameField(value, onSave);
  return (
    <TextInput
      accessibilityLabel="List name"
      accessibilityHint="Edit to rename the list for everyone on it"
      value={name.text}
      onChangeText={name.onChangeText}
      onEndEditing={name.commit}
      onSubmitEditing={name.commit}
      returnKeyType="done"
      autoCapitalize="sentences"
      maxLength={100}
      style={[styles.title, styles.titleInput, { color: colors.text }]}
    />
  );
}

function ListDetail({
  store,
  listId,
}: {
  store: GroceryStore;
  listId: string;
}) {
  const controller = useListController(store, listId);
  return (
    <GroceryListView
      toBuy={controller.toBuy}
      inMyCart={controller.inMyCart}
      inOtherCarts={controller.inOtherCarts}
      shopping={controller.shopping}
      newItemIds={controller.newItemIds}
      sections={controller.sections}
      grouping={controller.grouping}
      sectionOrder={controller.sectionOrder}
      onSetSection={controller.sections ? controller.setSection : undefined}
      onMoveBefore={controller.moveItemBefore}
      otherShoppers={controller.otherShoppers}
      totals={controller.totals}
      staples={{
        missing: controller.missingStaples.length,
        onAdd: controller.addStaples,
      }}
      isStaple={controller.isStaple}
      onSetStaple={controller.setStaple}
      claims={{
        myId: store.person.id,
        isOwner: controller.list?.ownerId === store.person.id,
        onClaim: controller.claimItem,
        onRelease: controller.unclaimItem,
      }}
      addExample={controller.addExample}
      onAdd={controller.addItems}
      suggest={controller.suggest}
      onAddNames={controller.addNames}
      onDeleteItems={controller.deleteItems}
      onEdit={controller.editItem}
      otherLists={controller.otherLists}
      onMoveItems={controller.moveItems}
      onStartShopping={controller.startShopping}
      onFinishShopping={controller.finishShopping}
      onCheckOff={controller.checkOff}
      onUncheck={controller.uncheck}
    />
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 16,
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  headerLink: { fontSize: 17, flexShrink: 1 },
  actions: { flexDirection: 'row', gap: 20 },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  title: { fontSize: 32, fontWeight: 'bold', flexShrink: 1 },
  titleInput: { flex: 1, padding: 0 },
  status: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  statusText: { fontSize: 13 },
  loading: { marginTop: 40 },
});
