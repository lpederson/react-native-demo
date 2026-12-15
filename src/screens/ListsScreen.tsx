import { type ReactNode, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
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
import ShareView from '../grocery/components/ShareView';
import { CAN_SWITCH_SERVER } from '../grocery/config';
import { type GroceryStore, useGroceryStore } from '../grocery/useGroceryStore';
import { useListController } from '../grocery/useListController';
import { useColors } from '../theme';

type Route =
  | { view: 'lists' }
  | { view: 'list'; listId: string }
  | { view: 'history'; listId: string }
  | { view: 'share'; listId: string };

interface HeaderAction {
  label: string;
  onPress: () => void;
}

/**
 * The user's lists: an overview, each list, its history and who it is
 * shared with. Asks the user to sign in (and name themselves) first.
 */
export default function ListsScreen({ onBack }: { onBack: () => void }) {
  const auth = useAuth();

  if (auth.session?.user.name) {
    // Keyed so a different account (or server) starts from scratch.
    return (
      <SignedInLists
        key={`${auth.server.target}:${auth.session.user.id}`}
        session={auth.session}
        onBack={onBack}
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
    <Frame backLabel="Dashboard" onBack={onBack} title="Lists">
      {body}
    </Frame>
  );
}

function SignedInLists({
  session,
  onBack,
}: {
  session: Session;
  onBack: () => void;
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

  const openList =
    route.view === 'lists'
      ? null
      : store.lists.find(list => list.id === route.listId) ?? null;

  // The list was deleted, or the user was removed from it: go back.
  const listMissing = route.view !== 'lists' && store.loaded && !openList;
  useEffect(() => {
    if (listMissing) {
      setRoute({ view: 'lists' });
    }
  }, [listMissing]);

  const goBack = () => {
    if (route.view === 'history' || route.view === 'share') {
      setRoute({ view: 'list', listId: route.listId });
    } else if (route.view === 'list') {
      setRoute({ view: 'lists' });
    } else if (editing) {
      setEditing(false);
    } else {
      onBack();
    }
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

  let backLabel = 'Dashboard';
  let title = 'Lists';
  const actions: HeaderAction[] = [];
  if (route.view === 'lists') {
    if (store.lists.length > 0) {
      actions.push({
        label: editing ? 'Done' : 'Edit',
        onPress: () => setEditing(!editing),
      });
    }
  } else if (route.view === 'list') {
    backLabel = 'Lists';
    title = openList?.name ?? '';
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
  } else {
    backLabel = openList?.name ?? 'List';
    title = route.view === 'history' ? 'History' : 'Sharing';
  }

  let body;
  if (!store.loaded) {
    body = <ActivityIndicator style={styles.loading} />;
  } else if (route.view === 'lists' || !openList) {
    body = (
      <ListsOverview
        userId={store.person.id}
        lists={store.lists}
        activeTrips={store.activeTrips}
        editing={editing && store.lists.length > 0}
        onOpen={listId => setRoute({ view: 'list', listId })}
        onCreate={name => {
          const listId = store.createList(name);
          if (listId) {
            setRoute({ view: 'list', listId });
          }
        }}
        onRename={store.renameList}
        onDelete={store.deleteList}
        onLeave={store.leaveList}
        onMove={store.moveList}
        onSortByName={store.sortListsByName}
      />
    );
  } else if (route.view === 'history') {
    body = <HistoryView history={openList.history} />;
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
    </Frame>
  );
}

/** Header with a back link, actions, a large title and an optional status. */
function Frame({
  backLabel,
  onBack,
  title,
  actions = [],
  status,
  children,
}: {
  backLabel: string;
  onBack: () => void;
  title: string;
  actions?: HeaderAction[];
  status?: ReactNode;
  children: ReactNode;
}) {
  const colors = useColors();

  useEffect(() => {
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        onBack();
        return true;
      },
    );
    return () => subscription.remove();
  }, [onBack]);

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: colors.background }]}
    >
      <View style={styles.header}>
        <Pressable accessibilityRole="button" onPress={onBack} hitSlop={10}>
          <Text
            numberOfLines={1}
            style={[styles.headerLink, { color: colors.accent }]}
          >
            ‹ {backLabel}
          </Text>
        </Pressable>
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
        <Text numberOfLines={1} style={[styles.title, { color: colors.text }]}>
          {title}
        </Text>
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
      onAdd={controller.addItems}
      onDelete={controller.deleteItem}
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
  status: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  statusText: { fontSize: 13 },
  loading: { marginTop: 40 },
});
