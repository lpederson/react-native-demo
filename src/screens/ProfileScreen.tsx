import { useEffect, useState } from 'react';
import {
  Alert,
  BackHandler,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  useColorScheme,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '../auth/AuthContext';
import {
  CAN_SWITCH_SERVER,
  SERVERS,
  type ServerTarget,
} from '../grocery/config';
import {
  saveGroupingPreference,
  useGroupBySection,
} from '../storage/groupingPreference';
import {
  applyThemePreference,
  loadThemePreference,
  saveThemePreference,
  type ThemePreference,
} from '../storage/themePreference';
import {
  saveVoicePreference,
  useVoiceAddDelay,
  voiceDelayFrom,
  voiceDelayOptions,
  voiceDelayToString,
} from '../storage/voicePreference';
import { useColors } from '../theme';

const SERVER_OPTIONS: { value: ServerTarget; label: string }[] = [
  { value: 'live', label: SERVERS.live.label },
  { value: 'local', label: SERVERS.local.label },
];

const OPTIONS: { value: ThemePreference; label: string }[] = [
  { value: 'system', label: 'Use system setting' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

export default function ProfileScreen({ onBack }: { onBack: () => void }) {
  const colors = useColors();
  const scheme = useColorScheme();
  const auth = useAuth();
  const savedName = auth.session?.user.name ?? '';
  const [preference, setPreference] = useState<ThemePreference | null>(null);
  const groupBySection = useGroupBySection();
  const voiceDelay = useVoiceAddDelay();
  const [name, setName] = useState(savedName);
  const [nameNote, setNameNote] = useState<{
    text: string;
    error: boolean;
  } | null>(null);

  // Follow the account (sign-in, sign-out, server switch).
  useEffect(() => {
    setName(savedName);
    setNameNote(null);
  }, [savedName]);

  const chooseServer = (target: ServerTarget) => {
    auth
      .switchServer(target)
      .catch(error =>
        console.warn('Could not save the sync server setting', error),
      );
  };

  useEffect(() => {
    loadThemePreference()
      .then(setPreference)
      .catch(() => setPreference('system'));
  }, []);

  const saveName = () => {
    const trimmed = name.trim();
    if (!trimmed || trimmed === savedName) {
      setName(savedName);
      return;
    }
    auth
      .setName(trimmed)
      .then(() => setNameNote({ text: 'Saved.', error: false }))
      .catch((error: Error) => {
        setName(savedName);
        setNameNote({ text: error.message, error: true });
      });
  };

  const confirmSignOut = () =>
    Alert.alert(
      'Sign out?',
      'Your lists stay on the server. Sign in again with the same email or number to see them.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Sign out', style: 'destructive', onPress: auth.signOut },
      ],
    );

  const [deleting, setDeleting] = useState(false);
  const deleteAccount = () => {
    setDeleting(true);
    auth
      .deleteAccount()
      .catch((error: Error) =>
        Alert.alert('Could not delete your account', error.message),
      )
      .finally(() => setDeleting(false));
  };

  const confirmDelete = () =>
    Alert.alert(
      'Delete your account?',
      'You leave every list you share, and lists only you are in are deleted. Items you added stay on shared lists as “Former member”. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete account',
          style: 'destructive',
          onPress: deleteAccount,
        },
      ],
    );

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

  const choose = (value: ThemePreference) => {
    setPreference(value);
    applyThemePreference(value);
    saveThemePreference(value).catch(error =>
      console.warn('Could not save the appearance setting', error),
    );
  };

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: colors.background }]}
    >
      <ScrollView contentContainerStyle={styles.content}>
        <Pressable accessibilityRole="button" onPress={onBack} hitSlop={10}>
          <Text style={[styles.back, { color: colors.accent }]}>‹ Lists</Text>
        </Pressable>
        <Text style={[styles.title, { color: colors.text }]}>Profile</Text>

        <Text style={[styles.sectionTitle, { color: colors.muted }]}>
          ACCOUNT
        </Text>
        {auth.session ? (
          <>
            <TextInput
              accessibilityLabel="Your name"
              value={name}
              onChangeText={value => {
                setName(value);
                setNameNote(null);
              }}
              onEndEditing={saveName}
              placeholder="Your name"
              placeholderTextColor={colors.muted}
              autoCapitalize="words"
              returnKeyType="done"
              style={[
                styles.input,
                { color: colors.text, backgroundColor: colors.card },
              ]}
            />
            <Text
              style={[
                styles.footnote,
                { color: nameNote?.error ? colors.danger : colors.muted },
              ]}
            >
              {nameNote ? `${nameNote.text} ` : ''}
              Shown to people you share lists with. Past shopping trips keep the
              name used at the time.
            </Text>
            <View
              style={[
                styles.group,
                styles.accountGroup,
                { backgroundColor: colors.card },
              ]}
            >
              <View style={styles.row}>
                <Text style={[styles.rowText, { color: colors.text }]}>
                  Signed in as
                </Text>
                <Text style={[styles.rowValue, { color: colors.muted }]}>
                  {auth.session.contactHint}
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                onPress={confirmSignOut}
                style={({ pressed }) => [
                  styles.row,
                  {
                    borderTopColor: colors.border,
                    borderTopWidth: StyleSheet.hairlineWidth,
                  },
                  pressed && styles.pressed,
                ]}
              >
                <Text style={[styles.rowText, { color: colors.danger }]}>
                  Sign out
                </Text>
              </Pressable>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: deleting }}
              disabled={deleting}
              onPress={confirmDelete}
              style={({ pressed }) => [
                styles.group,
                styles.row,
                styles.deleteRow,
                { backgroundColor: colors.card },
                (pressed || deleting) && styles.pressed,
              ]}
            >
              <Text style={[styles.rowText, { color: colors.danger }]}>
                {deleting ? 'Deleting account…' : 'Delete account'}
              </Text>
            </Pressable>
          </>
        ) : (
          <Text style={[styles.footnote, { color: colors.muted }]}>
            {auth.loading
              ? 'Checking…'
              : 'Not signed in. Open Lists to sign in with your email or phone number.'}
          </Text>
        )}

        <Text style={[styles.sectionTitle, { color: colors.muted }]}>
          APPEARANCE
        </Text>
        <ChoiceGroup
          options={OPTIONS}
          selected={preference}
          onChoose={choose}
        />
        <Text style={[styles.footnote, { color: colors.muted }]}>
          {preference === 'system'
            ? `Follows your phone, which is set to ${
                scheme ?? 'light'
              } mode right now.`
            : 'Always used, whatever your phone is set to.'}
        </Text>

        <Text style={[styles.sectionTitle, { color: colors.muted }]}>
          LISTS
        </Text>
        <View
          style={[styles.group, styles.row, { backgroundColor: colors.card }]}
        >
          <Text style={[styles.rowText, { color: colors.text }]}>
            Group grocery lists by section
          </Text>
          <Switch
            accessibilityLabel="Group grocery lists by section"
            value={groupBySection}
            onValueChange={value =>
              saveGroupingPreference(value).catch(error =>
                console.warn('Could not save the grouping setting', error),
              )
            }
          />
        </View>
        <Text style={[styles.footnote, { color: colors.muted }]}>
          {groupBySection
            ? 'Items are sorted into produce, dairy and so on. Each grocery list can also turn it off for itself.'
            : 'Off on this phone for every list, whatever each list is set to.'}
        </Text>

        <Text style={[styles.sectionTitle, { color: colors.muted }]}>
          VOICE INPUT · ADD WHAT YOU SAID
        </Text>
        <ChoiceGroup
          options={voiceDelayOptions()}
          selected={voiceDelayToString(voiceDelay)}
          onChoose={value =>
            saveVoicePreference(voiceDelayFrom(value)).catch(error =>
              console.warn('Could not save the voice setting', error),
            )
          }
        />
        <Text style={[styles.footnote, { color: colors.muted }]}>
          {voiceDelay === 0
            ? Platform.OS === 'android'
              ? 'Each pause adds what you said. Wait longer if items get added before you finish.'
              : 'The mic keeps listening, and adds everything when you tap stop.'
            : voiceDelay === null
            ? 'The mic keeps listening, and adds everything when you tap stop.'
            : 'The mic keeps listening, and adds what you said once you have been quiet that long.'}
        </Text>

        {CAN_SWITCH_SERVER && (
          <>
            <Text style={[styles.sectionTitle, { color: colors.muted }]}>
              DEVELOPER · SYNC SERVER
            </Text>
            <ChoiceGroup
              options={SERVER_OPTIONS}
              selected={auth.server.target}
              onChoose={chooseServer}
            />
            <Text style={[styles.footnote, { color: colors.muted }]}>
              {auth.server.target === 'local'
                ? 'Start it with npm run dev in worker/. It shows sign-in codes on screen instead of sending them.'
                : 'Your real shared lists.'}{' '}
              Each server has its own accounts, sign-in, lists and offline
              changes on this phone. Only in debug builds; release builds always
              use Live.
            </Text>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

/** A list of options with a checkmark on the selected one. */
function ChoiceGroup<T extends string>({
  options,
  selected,
  onChoose,
}: {
  options: { value: T; label: string }[];
  selected: T | null;
  onChoose: (value: T) => void;
}) {
  const colors = useColors();
  return (
    <View
      accessibilityRole="radiogroup"
      style={[styles.group, { backgroundColor: colors.card }]}
    >
      {options.map((option, index) => {
        const isSelected = option.value === selected;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: isSelected }}
            onPress={() => onChoose(option.value)}
            style={({ pressed }) => [
              styles.row,
              index > 0 && {
                borderTopColor: colors.border,
                borderTopWidth: StyleSheet.hairlineWidth,
              },
              pressed && styles.pressed,
            ]}
          >
            <Text style={[styles.rowText, { color: colors.text }]}>
              {option.label}
            </Text>
            {isSelected && (
              <Text style={[styles.check, { color: colors.accent }]}>✓</Text>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16 },
  back: { fontSize: 17, paddingTop: 8 },
  title: { fontSize: 32, fontWeight: 'bold', marginTop: 8 },
  sectionTitle: {
    marginTop: 28,
    marginBottom: 6,
    marginLeft: 4,
    fontSize: 12,
    fontWeight: '600',
  },
  input: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 10,
    fontSize: 17,
  },
  group: { borderRadius: 10, overflow: 'hidden' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  pressed: { opacity: 0.5 },
  rowText: { flex: 1, fontSize: 17 },
  rowValue: { fontSize: 17 },
  accountGroup: { marginTop: 16 },
  deleteRow: { marginTop: 12 },
  check: { fontSize: 18, fontWeight: '700' },
  footnote: { marginTop: 8, marginHorizontal: 4, fontSize: 13 },
});
